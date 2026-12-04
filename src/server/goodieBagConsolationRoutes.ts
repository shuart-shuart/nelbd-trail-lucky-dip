import {Router} from 'express';
import {getPool,withTransaction} from './postgres.ts';
export const goodieBagConsolationRouter=Router();
const merchIds=['nelbd-fan','nelbd-pencil','nelbd-enamel-pin','nelbd-towel','nelbd-mosquito-patch'];
function normalize(v:unknown){
 if(typeof v!=='string'||v.length>24)return null;
 const x=v.replace(/[\s()-]/g,'');
 const p=x.startsWith('+65')?x:x.startsWith('65')&&x.length===10?'+'+x:'+65'+x;
 return /^\+65[89]\d{7}$/.test(p)?p:null;
}
goodieBagConsolationRouter.use((_req,res,next)=>{
 res.setHeader('Cache-Control','private,no-store');
 if(res.locals.admin?.role!=='super_admin')return res.status(403).json({error:'Super-admin required'});
 if(process.env.NELBD_GOODIE_BAG_ENABLED!=='YES')return res.status(423).json({error:'Goodie Bag not enabled'});
 next();
});
goodieBagConsolationRouter.get('/merchandise',async(_req,res)=>{
 try{
  const {rows}=await getPool().query('SELECT p.id,p.name,i.site,i.remaining_quantity AS "remaining" FROM prizes p JOIN site_inventory i ON i.prize_id=p.id WHERE p.id=ANY($1::text[]) ORDER BY p.name,i.site',[merchIds]);
  return res.json(rows);
 }catch{return res.status(503).json({error:'Merchandise inventory unavailable'});}
});
goodieBagConsolationRouter.get('/history',async(_req,res)=>{
 try{
  const {rows}=await getPool().query('SELECT c.id,c.site,c.mobile_number AS "mobileNumber",c.nickname,c.scenario,c.handed_over_at AS "handedOverAt",c.merch_first AS "firstItem",c.merch_second AS "secondItem",c.merch_third AS "thirdItem",c.grab_recipient_email AS "grabRecipientEmail",c.grab_award_draw_id AS "grabAwardDrawId",c.recorded_by AS "recordedBy",c.note FROM goodie_bag_merch_consolations c ORDER BY c.handed_over_at DESC LIMIT 100');
  return res.json(rows);
 }catch{return res.status(503).json({error:'Consolation history unavailable'});}
});
goodieBagConsolationRouter.post('/record',async(req,res)=>{
 const {site,scenario,firstItem,secondItem,confirmed}=req.body||{};
 const phone=normalize(req.body?.mobileNumber);
 const nickname=typeof req.body?.nickname==='string'?req.body.nickname.trim():'';
 const note=typeof req.body?.note==='string'?req.body.note.trim():'';
 if(!['PDD','PS'].includes(site)||!['17_fresh','17_returning'].includes(scenario)||!phone||
   nickname.length>64||!note||note.length>500||!merchIds.includes(firstItem)||
   !merchIds.includes(secondItem)||confirmed!==true)
  return res.status(400).json({error:'Enter hub, redemption path, phone, 2 merchandise items and a reason'});
 try{
  const result=await withTransaction(async c=>{
   await c.query('SELECT pg_advisory_xact_lock($1)',[7102027]);
   await c.query('SELECT pg_advisory_xact_lock($1)',[7102026]);
   const participant=await c.query('SELECT id FROM participants WHERE mobile_number=$1 FOR UPDATE',[phone]);
   if((await c.query('SELECT 1 FROM goodie_bag_merch_consolations WHERE mobile_number=$1',[phone])).rowCount||
      (await c.query('SELECT 1 FROM goodie_bag_offline_handovers WHERE mobile_number=$1',[phone])).rowCount)
    throw Error('ALREADY_REDEEMED');
   let drawId:null|string=null;
   if(participant.rowCount){
    const id=participant.rows[0].id;
    const previous=await c.query('SELECT 1 FROM goodie_bag_redemptions WHERE participant_id=$1 UNION ALL SELECT 1 FROM ezlink_redemptions WHERE participant_id=$1 LIMIT 1',[id]);
    if(previous.rowCount)throw Error('ALREADY_REDEEMED');
    const draw=await c.query('SELECT id,status FROM draws WHERE participant_id=$1',[id]);
    if(!draw.rowCount||draw.rows[0].status!=='claimed')throw Error('DRAW_NOT_CLAIMED');
    drawId=draw.rows[0].id;
   }
   const counts=new Map<string,number>();
   counts.set(firstItem,1);counts.set(secondItem,(counts.get(secondItem)||0)+1);
   for(const [prizeId,qty] of [...counts.entries()].sort(([a],[b])=>a.localeCompare(b))){
    const updated=await c.query('UPDATE site_inventory SET remaining_quantity=remaining_quantity-$3,claimed_quantity=claimed_quantity+$3,updated_at=now() WHERE prize_id=$1 AND site=$2 AND remaining_quantity>=$3 RETURNING remaining_quantity',[prizeId,site,qty]);
    if(!updated.rowCount)throw Error('NO_STOCK');
    const remaining=Number(updated.rows[0].remaining_quantity);
    await c.query('INSERT INTO inventory_adjustments(prize_id,site,previous_quantity,new_quantity,delta,reason,adjusted_by) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [prizeId,site,remaining+qty,remaining,-qty,'manual_adjustment','goodie-bag-consolation:'+res.locals.admin.email]);
   }
   const saved=await c.query('INSERT INTO goodie_bag_merch_consolations(site,mobile_number,nickname,draw_id,scenario,merch_first,merch_second,recorded_by,note) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id',
    [site,phone,nickname,drawId,scenario,firstItem,secondItem,res.locals.admin.email,note]);
   return {recorded:true,id:saved.rows[0].id};
  });
  return res.json(result);
 }catch(e){
  const reason=e instanceof Error?e.message:'';
  if(reason==='ALREADY_REDEEMED'||reason==='23505')return res.status(409).json({error:'This phone already has a 17-stamp redemption'});
  if(reason==='DRAW_NOT_CLAIMED')return res.status(409).json({error:'Existing Lucky Dip is not claimed'});
  if(reason==='NO_STOCK')return res.status(409).json({error:'Insufficient merchandise stock at this hub'});
  return res.status(503).json({error:'Unable to save consolation. Check history before retrying'});
 }
});
