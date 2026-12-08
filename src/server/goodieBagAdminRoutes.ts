import {Router} from 'express';
import {getPool,withTransaction} from './postgres.ts';

export const goodieBagAdminRouter=Router();
goodieBagAdminRouter.use((_req,res,next)=>{
 res.setHeader('Cache-Control','no-store, private');
 if(process.env.NELBD_GOODIE_BAG_ENABLED!=='YES')return res.status(423).json({error:'Goodie Bag reward is not enabled'});
 next();
});
// Count confirmed post-Goodie Bag redemptions across the full ledger.
goodieBagAdminRouter.get('/consolation-summary',async(_req,res)=>{
 try{
  const {rows:[summary,...daily]}=await getPool().query(`SELECT
   TO_CHAR((handed_over_at AT TIME ZONE 'Asia/Singapore')::date,'YYYY-MM-DD') AS date,
   COUNT(*)::int AS total,
   COUNT(*) FILTER (WHERE site='PDD')::int AS pdd,
   COUNT(*) FILTER (WHERE site='PS')::int AS ps,
   COUNT(*) FILTER (WHERE scenario='17_fresh')::int AS "firstTime",
   COUNT(*) FILTER (WHERE scenario='17_returning')::int AS returning,
   COUNT(*) FILTER (WHERE grab_award_draw_id IS NOT NULL)::int AS "grab10Allocated"
   FROM goodie_bag_merch_consolations
   GROUP BY ROLLUP ((handed_over_at AT TIME ZONE 'Asia/Singapore')::date)
   ORDER BY date DESC NULLS FIRST`);
  const {date: _date,...totals}=summary;
  return res.json({...totals,daily});
 }catch(e){
  console.error('Goodie Bag consolation summary unavailable',e instanceof Error?e.message:'Unknown error');
  return res.status(503).json({error:'Consolation totals temporarily unavailable'});
 }
});
goodieBagAdminRouter.get('/inventory',async(_req,res)=>{
 try{
  const {rows}=await getPool().query('SELECT site,total_quantity AS total,redeemed_quantity AS redeemed,(total_quantity-redeemed_quantity) AS remaining FROM goodie_bag_inventory ORDER BY site');
  if(rows.length!==2)return res.status(503).json({error:'Goodie Bag inventory migration 015 required'});
  return res.json(Object.fromEntries(rows.map(r=>[r.site,{total:Number(r.total),redeemed:Number(r.redeemed),remaining:Number(r.remaining)}])));
 }catch{return res.status(503).json({error:'Goodie Bag inventory unavailable'});}
});
goodieBagAdminRouter.get('/adjustments',async(_req,res)=>{
 if(res.locals.admin.role!=='super_admin')return res.status(403).json({error:'Super admin required'});
 try{
  const {rows}=await getPool().query('SELECT id,site,previous_total AS "previousTotal",new_total AS "newTotal",actor,note,happened_at AS "happenedAt" FROM goodie_bag_stock_audit ORDER BY happened_at DESC,id DESC LIMIT 100');
  return res.json(rows);
 }catch{return res.status(503).json({error:'Stock history unavailable'});}
});
goodieBagAdminRouter.put('/inventory',async(req,res)=>{
 if(res.locals.admin.role!=='super_admin')return res.status(403).json({error:'Super admin required'});
 const {site,total,expectedTotal}=req.body||{};
 const note=typeof req.body?.note==='string'?req.body.note.trim():'';
 if(!['PDD','PS'].includes(site)||!Number.isSafeInteger(total)||total<0||total>100000||
    !Number.isSafeInteger(expectedTotal)||expectedTotal<0||!note||note.length>500)
  return res.status(400).json({error:'Invalid stock adjustment; include hub, current total and reason'});
 try{
  const result=await withTransaction(async c=>{
   await c.query('SELECT pg_advisory_xact_lock($1)',[7102027]);
   const {rows:[before]}=await c.query('SELECT total_quantity,redeemed_quantity FROM goodie_bag_inventory WHERE site=$1 FOR UPDATE',[site]);
   if(!before)throw Error('NOT_READY');
   if(before.total_quantity!==expectedTotal)throw Error('STOCK_CHANGED');
   if(total<before.redeemed_quantity)throw Error('BELOW_REDEEMED');
   if(total===before.total_quantity)throw Error('NO_CHANGE');
   await c.query('UPDATE goodie_bag_inventory SET total_quantity=$2,updated_at=now() WHERE site=$1',[site,total]);
   await c.query('INSERT INTO goodie_bag_stock_audit(site,previous_total,new_total,actor,note) VALUES($1,$2,$3,$4,$5)',
    [site,before.total_quantity,total,res.locals.admin.email,note]);
   return {site,total,redeemed:before.redeemed_quantity,remaining:total-before.redeemed_quantity};
  });
  return res.json(result);
 }catch(e){
  const why=e instanceof Error?e.message:'';
  return res.status(why==='NOT_READY'?503:409).json({error:
   why==='STOCK_CHANGED'?'Hub inventory changed. Refresh and try again':
   why==='BELOW_REDEEMED'?'Cannot reduce inventory below handed-over Goodie Bags':
   why==='NO_CHANGE'?'No change requested':'Unable to update Goodie Bag stock'});
 }
});
goodieBagAdminRouter.post('/transfer',async(req,res)=>{
 if(res.locals.admin.role!=='super_admin')return res.status(403).json({error:'Super admin required'});
 const {from,to,quantity,expectedFrom,expectedTo}=req.body||{};
 const note=typeof req.body?.note==='string'?req.body.note.trim():'';
 if(!['PDD','PS'].includes(from)||!['PDD','PS'].includes(to)||from===to||
    !Number.isSafeInteger(quantity)||quantity<=0||quantity>100000||
    !Number.isSafeInteger(expectedFrom)||expectedFrom<0||!Number.isSafeInteger(expectedTo)||expectedTo<0||
    !note||note.length>500)return res.status(400).json({error:'Invalid transfer'});
 try{
  const result=await withTransaction(async c=>{
   await c.query('SELECT pg_advisory_xact_lock($1)',[7102027]);
   const {rows}=await c.query('SELECT site,total_quantity,redeemed_quantity FROM goodie_bag_inventory ORDER BY site FOR UPDATE');
   if(rows.length!==2)throw Error('NOT_READY');
   const source=rows.find(x=>x.site===from),dest=rows.find(x=>x.site===to);
   if(!source||!dest)throw Error('NOT_READY');
   if(source.total_quantity!==expectedFrom||dest.total_quantity!==expectedTo)throw Error('STOCK_CHANGED');
   if(source.total_quantity-source.redeemed_quantity<quantity)throw Error('NO_STOCK');
   await c.query('UPDATE goodie_bag_inventory SET total_quantity=total_quantity-$2,updated_at=now() WHERE site=$1',[from,quantity]);
   await c.query('UPDATE goodie_bag_inventory SET total_quantity=total_quantity+$2,updated_at=now() WHERE site=$1',[to,quantity]);
   await c.query('INSERT INTO goodie_bag_stock_audit(site,previous_total,new_total,actor,note) VALUES($1,$2,$3,$4,$5)',
    [from,source.total_quantity,source.total_quantity-quantity,res.locals.admin.email,'Transfer to '+to+': '+note]);
   await c.query('INSERT INTO goodie_bag_stock_audit(site,previous_total,new_total,actor,note) VALUES($1,$2,$3,$4,$5)',
    [to,dest.total_quantity,dest.total_quantity+quantity,res.locals.admin.email,'Transfer from '+from+': '+note]);
   return {transferred:true,from,to,quantity};
  });
  return res.json(result);
 }catch(e){const why=e instanceof Error?e.message:'';
  return res.status(why==='NOT_READY'?503:409).json({error:why==='STOCK_CHANGED'?'Stock changed; refresh and retry':why==='NO_STOCK'?'Not enough Goodie Bags at source':'Transfer failed'});
 }
});

const mobile=(value:unknown):string|null=>{
 if(typeof value!=='string'||value.length>32)return null;
 const compact=value.replace(/[\s()-]/g,'');
 const number=compact.startsWith('+65')?compact:compact.startsWith('65')&&compact.length===10?'+'+compact:'+65'+compact;
 return /^\+65[89][0-9]{7}$/.test(number)?number:null;
};
const isSuper=(res:any)=>res.locals.admin?.role==='super_admin';
const siteValid=(s:unknown)=>s==='PDD'||s==='PS';

// Each offline handover consumes exactly one physical Goodie Bag.
// If the phone belongs to an existing claimed Lucky Dip, use the ORIGINAL
// redemption table so the kiosk immediately recognises it as already redeemed.
goodieBagAdminRouter.post('/manual-handover',async(req,res)=>{
 if(!isSuper(res))return res.status(403).json({error:'Super-admin access required'});
 const {site,scenario,confirmed,handoverAt}=req.body||{};
 const phone=mobile(req.body?.mobileNumber);
 const nickname=typeof req.body?.nickname==='string'?req.body.nickname.trim():'';
 const note=typeof req.body?.note==='string'?req.body.note.trim():'';
 const date=typeof handoverAt==='string'?new Date(handoverAt):new Date(NaN);
 if(!siteValid(site)||!['17_fresh','17_returning'].includes(scenario)||!phone||
    nickname.length>64||!note||note.length>500||confirmed!==true||
    !Number.isFinite(date.getTime())||date.getTime()>Date.now()+60_000||
    date.getTime()<Date.now()-180*86400_000)
  return res.status(400).json({error:'Enter a valid hub, Singapore phone, handover date, path and reason'});
 try{
  const result=await withTransaction(async client=>{
   await client.query('SELECT pg_advisory_xact_lock($1)',[7102027]);
   const participant=await client.query('SELECT id,nickname FROM participants WHERE mobile_number=$1 FOR UPDATE',[phone]);
   if((await client.query('SELECT 1 FROM goodie_bag_offline_handovers WHERE mobile_number=$1 UNION ALL SELECT 1 FROM goodie_bag_merch_consolations WHERE mobile_number=$1',[phone])).rowCount)
    throw Error('ALREADY_RECORDED');
   let drawId:string|null=null,participantId:string|null=null;
   if(participant.rowCount){
    participantId=participant.rows[0].id;
    const draw=await client.query('SELECT id,status FROM draws WHERE participant_id=$1',[participantId]);
    if((await client.query('SELECT 1 FROM goodie_bag_redemptions WHERE participant_id=$1',[participantId])).rowCount ||
       (await client.query('SELECT 1 FROM ezlink_redemptions WHERE participant_id=$1',[participantId])).rowCount)
      throw Error('ALREADY_RECORDED');
    if(!draw.rowCount||draw.rows[0].status!=='claimed')throw Error('DRAW_NOT_CLAIMED');
    drawId=draw.rows[0].id;
   }
   const stock=await client.query(`UPDATE goodie_bag_inventory
     SET redeemed_quantity=redeemed_quantity+1,updated_at=now()
     WHERE site=$1 AND redeemed_quantity<total_quantity RETURNING total_quantity-redeemed_quantity AS remaining`,[site]);
   if(!stock.rowCount)throw Error('OUT_OF_STOCK');
   let id:string,recordType:'participant'|'offline';
   if(participantId&&drawId){
    const rec=await client.query(`INSERT INTO goodie_bag_redemptions
      (participant_id,draw_id,site,scenario,issued_by,redeemed_at)
      VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
      [participantId,drawId,site,scenario,'admin_manual_offline',date]);
    id=rec.rows[0].id;recordType='participant';
    await client.query(`INSERT INTO goodie_bag_manual_notes(redemption_id,handover_at,recorded_by,note)
      VALUES($1,$2,$3,$4)`,[id,date,res.locals.admin.email,note]);
   }else{
    const rec=await client.query(`INSERT INTO goodie_bag_offline_handovers
      (site,mobile_number,nickname,scenario,handover_at,recorded_by,note)
      VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [site,phone,nickname,scenario,date,res.locals.admin.email,note]);
    id=rec.rows[0].id;recordType='offline';
   }
   return {recorded:true,id,recordType,remaining:Number(stock.rows[0].remaining)};
  });
  return res.json(result);
 }catch(e){
  const why=e instanceof Error?e.message:'';
  if(why==='ALREADY_RECORDED'||why==='23505')return res.status(409).json({error:'This phone already has a recorded Goodie Bag or 17-stamp reward'});
  if(why==='DRAW_NOT_CLAIMED')return res.status(409).json({error:'This phone has an unfinished Lucky Dip; review its draw before entering the handover'});
  if(why==='OUT_OF_STOCK')return res.status(409).json({error:'No Goodie Bags remain at this hub'});
  return res.status(503).json({error:'Manual handover could not be saved. Check history before retrying'});
 }
});
// Preview does no writes. Commit is all-or-nothing to prevent partial stock
// deductions on invalid or duplicated rows.
type BulkRow={name:string;phone:string;email:string|null;handoverAt:Date};
const parsedBulk=(body:any)=>{
 const rows=body?.rows;
 if(!Array.isArray(rows)||rows.length<1||rows.length>100)throw Error('Provide 1–100 rows');
 const parsed:BulkRow[]=[];
 const seen=new Set<string>();
 for(let i=0;i<rows.length;i++){
  const r=rows[i];
  const name=typeof r?.name==='string'?r.name.trim():'';
  const phone=mobile(r?.phone);
  const email=typeof r?.email==='string'&&r.email.trim()?r.email.trim().toLowerCase():null;
  const when=typeof r?.date==='string'?new Date(r.date):new Date(NaN);
  if(!name||name.length>64||!phone||email&&(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))||
   !Number.isFinite(when.getTime())||when.getTime()>Date.now()+60_000||
   when.getTime()<Date.now()-180*86400_000)throw Error('Invalid name, phone, email or date on row '+(i+1));
  if(seen.has(phone))throw Error('Duplicate phone in upload at row '+(i+1));
  seen.add(phone);parsed.push({name,phone,email,handoverAt:when});
 }
 return parsed;
};
goodieBagAdminRouter.post('/bulk-preview',async(req,res)=>{
 if(!isSuper(res))return res.status(403).json({error:'Super-admin access required'});
 let rows:BulkRow[];
 try{rows=parsedBulk(req.body);}catch(e){return res.status(400).json({error:e instanceof Error?e.message:'Invalid rows'});}
 try{
  const site=req.body?.site;
  if(!siteValid(site)||!['17_fresh','17_returning'].includes(req.body?.scenario))
   return res.status(400).json({error:'Choose PDD/PS and a redemption path'});
  const phones=rows.map(r=>r.phone);
  const existing=await getPool().query(`SELECT p.mobile_number, p.nickname,d.status,
    (g.id IS NOT NULL OR e.id IS NOT NULL) AS already_redeemed
    FROM participants p LEFT JOIN draws d ON d.participant_id=p.id
    LEFT JOIN goodie_bag_redemptions g ON g.participant_id=p.id
    LEFT JOIN ezlink_redemptions e ON e.participant_id=p.id
    WHERE p.mobile_number=ANY($1::text[])`,[phones]);
  const offline=await getPool().query('SELECT mobile_number FROM goodie_bag_offline_handovers WHERE mobile_number=ANY($1::text[]) UNION ALL SELECT mobile_number FROM goodie_bag_merch_consolations WHERE mobile_number=ANY($1::text[])',[phones]);
  const known=new Map(existing.rows.map(r=>[r.mobile_number,r]));
  const logged=new Set(offline.rows.map(r=>r.mobile_number));
  const results=rows.map((r,i)=>{
   const old=known.get(r.phone) as any;
   const problem=logged.has(r.phone)||old?.already_redeemed?'Already redeemed':
    old&&old.status!=='claimed'?'Lucky Dip not claimed':
    old&&old.nickname&&old.nickname.trim().toLowerCase()!==r.name.toLowerCase()?'Name differs from existing Lucky Dip':
    null;
   return {row:i+1,name:r.name,phone:r.phone,email:r.email,date:r.handoverAt.toISOString(),
    match:old?'Existing Lucky Dip':'Offline only',issue:problem};
  });
  const stock=await getPool().query('SELECT total_quantity-redeemed_quantity AS remaining FROM goodie_bag_inventory WHERE site=$1',[site]);
  return res.json({rows:results,remaining:Number(stock.rows[0]?.remaining||0),canCommit:results.every(r=>!r.issue)&&Number(stock.rows[0]?.remaining||0)>=rows.length});
 }catch{return res.status(503).json({error:'Unable to preview handovers'});}
});
goodieBagAdminRouter.post('/bulk-commit',async(req,res)=>{
 if(!isSuper(res))return res.status(403).json({error:'Super-admin access required'});
 if(req.body?.confirmed!==true)return res.status(400).json({error:'Explicit confirmation required'});
 const {site,scenario}=req.body||{};
 const note=typeof req.body?.note==='string'?req.body.note.trim():'';
 if(!siteValid(site)||!['17_fresh','17_returning'].includes(scenario)||!note||note.length>500)
  return res.status(400).json({error:'Choose hub, redemption path and a reason'});
 let rows:BulkRow[];
 try{rows=parsedBulk(req.body);}catch(e){return res.status(400).json({error:e instanceof Error?e.message:'Invalid rows'});}
 try{
  const output=await withTransaction(async c=>{
   await c.query('SELECT pg_advisory_xact_lock($1)',[7102027]);
   const stock=await c.query(`UPDATE goodie_bag_inventory
     SET redeemed_quantity=redeemed_quantity+$2,updated_at=now()
     WHERE site=$1 AND total_quantity-redeemed_quantity >=$2
     RETURNING total_quantity-redeemed_quantity AS remaining`,[site,rows.length]);
   if(!stock.rowCount)throw Error('OUT_OF_STOCK');
   for(let i=0;i<rows.length;i++){
    const r=rows[i];
    const old=await c.query('SELECT id,nickname FROM participants WHERE mobile_number=$1 FOR UPDATE',[r.phone]);
    const offline=await c.query('SELECT 1 FROM goodie_bag_offline_handovers WHERE mobile_number=$1 UNION ALL SELECT 1 FROM goodie_bag_merch_consolations WHERE mobile_number=$1',[r.phone]);
    if(offline.rowCount)throw Error('Row '+(i+1)+': already logged');
    if(old.rowCount){
     const person=old.rows[0];
     if(person.nickname&&person.nickname.trim().toLowerCase()!==r.name.toLowerCase())
      throw Error('Row '+(i+1)+': name conflicts with existing participant');
     const draw=await c.query('SELECT id,status FROM draws WHERE participant_id=$1',[person.id]);
     if(!draw.rowCount||draw.rows[0].status!=='claimed')throw Error('Row '+(i+1)+': Lucky Dip not claimed');
     const claimed=await c.query(`SELECT 1 FROM goodie_bag_redemptions WHERE participant_id=$1
       UNION ALL SELECT 1 FROM ezlink_redemptions WHERE participant_id=$1 LIMIT 1`,[person.id]);
     if(claimed.rowCount)throw Error('Row '+(i+1)+': already redeemed');
     const inserted=await c.query(`INSERT INTO goodie_bag_redemptions
       (participant_id,draw_id,site,scenario,issued_by,redeemed_at)
       VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
       [person.id,draw.rows[0].id,site,scenario,'admin_bulk_offline',r.handoverAt]);
     await c.query(`INSERT INTO goodie_bag_manual_notes
       (redemption_id,handover_at,recorded_by,note,contact_email)
       VALUES($1,$2,$3,$4,$5)`,[inserted.rows[0].id,r.handoverAt,res.locals.admin.email,note,r.email]);
    }else{
     await c.query(`INSERT INTO goodie_bag_offline_handovers
       (site,mobile_number,nickname,scenario,handover_at,recorded_by,note,contact_email)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
       [site,r.phone,r.name,scenario,r.handoverAt,res.locals.admin.email,note,r.email]);
    }
   }
   return {recorded:rows.length,remaining:Number(stock.rows[0].remaining)};
  });
  return res.json(output);
 }catch(e){
  const message=e instanceof Error?e.message:'';
  if(message==='OUT_OF_STOCK')return res.status(409).json({error:'Insufficient stock. No entries recorded'});
  if(message.startsWith('Row '))return res.status(409).json({error:message+'. No entries recorded; refresh the preview'});
  return res.status(503).json({error:'Batch not saved. Verify stock and records before retrying'});
 }
});
goodieBagAdminRouter.get('/history',async(_req,res)=>{
 try{
  const superAdmin=isSuper(res);
  const {rows}=await getPool().query(`SELECT * FROM (
    SELECT g.id,g.site,g.scenario,g.redeemed_at AS "redeemedAt",g.issued_by AS "issuedBy",
      right(p.mobile_number,4) AS "phoneLast4",
      CASE WHEN $1::boolean THEN p.mobile_number ELSE NULL END AS "mobileNumber",
      CASE WHEN g.issued_by='admin_manual_offline' THEN 'manual' ELSE 'kiosk' END AS "recordSource",
      'participant' AS "recordType",
      CASE WHEN $1::boolean THEN notes.note ELSE NULL END AS note,
      p.nickname,
      CASE WHEN $1::boolean THEN notes.contact_email ELSE NULL END AS "contactEmail"
    FROM goodie_bag_redemptions g
    JOIN participants p ON p.id=g.participant_id
    LEFT JOIN goodie_bag_manual_notes notes ON notes.redemption_id=g.id
    UNION ALL
    SELECT o.id,o.site,o.scenario,o.handover_at,o.recorded_by,
      right(o.mobile_number,4),
      CASE WHEN $1::boolean THEN o.mobile_number ELSE NULL END,
      'manual','offline',
      CASE WHEN $1::boolean THEN o.note ELSE NULL END,
      o.nickname,
      CASE WHEN $1::boolean THEN o.contact_email ELSE NULL END
    FROM goodie_bag_offline_handovers o
  ) entries ORDER BY "redeemedAt" DESC LIMIT 100`,[superAdmin]);
  return res.json(rows);
 }catch{return res.status(503).json({error:'Goodie Bag history unavailable'});}
});
// Correct the participant's source phone (or an offline-only phone) without
// touching the draw, stock, issued vouchers, or redemption timestamp.
goodieBagAdminRouter.post('/correct-phone',async(req,res)=>{
 if(!isSuper(res))return res.status(403).json({error:'Super-admin access required'});
 const {recordType,recordId,confirmed}=req.body||{};
 const oldPhone=mobile(req.body?.oldMobile),newPhone=mobile(req.body?.newMobile);
 const reason=typeof req.body?.reason==='string'?req.body.reason.trim():'';
 if(!['participant','offline'].includes(recordType)||typeof recordId!=='string'||
    !/^[0-9a-f-]{36}$/i.test(recordId)||!oldPhone||!newPhone||oldPhone===newPhone||
    !reason||reason.length>500||confirmed!==true)
  return res.status(400).json({error:'Provide an existing record, current phone, different valid new phone and reason'});
 try{
  const result=await withTransaction(async client=>{
   await client.query('SELECT pg_advisory_xact_lock($1)',[7102027]);
   const exists=await client.query('SELECT 1 FROM participants WHERE mobile_number=$1 UNION ALL SELECT 1 FROM goodie_bag_offline_handovers WHERE mobile_number=$1 UNION ALL SELECT 1 FROM goodie_bag_merch_consolations WHERE mobile_number=$1 LIMIT 1',[newPhone]);
   if(exists.rowCount)throw Error('PHONE_IN_USE');
   const current=recordType==='offline'?
    await client.query('SELECT id,mobile_number FROM goodie_bag_offline_handovers WHERE id=$1 FOR UPDATE',[recordId]):
    await client.query(`SELECT p.id,p.mobile_number FROM participants p
      JOIN goodie_bag_redemptions g ON g.participant_id=p.id WHERE g.id=$1 FOR UPDATE OF p`,[recordId]);
   if(!current.rowCount)throw Error('NOT_FOUND');
   if(current.rows[0].mobile_number!==oldPhone)throw Error('PHONE_CHANGED');
   if(recordType==='offline')
    await client.query('UPDATE goodie_bag_offline_handovers SET mobile_number=$2 WHERE id=$1',[current.rows[0].id,newPhone]);
   else await client.query('UPDATE participants SET mobile_number=$2 WHERE id=$1',[current.rows[0].id,newPhone]);
   await client.query(`INSERT INTO goodie_bag_phone_change_audit
     (record_type,record_id,old_mobile,new_mobile,changed_by,reason)
     VALUES($1,$2,$3,$4,$5,$6)`,[recordType,recordId,oldPhone,newPhone,res.locals.admin.email,reason]);
   return {updated:true};
  });
  return res.json(result);
 }catch(e){
  const why=e instanceof Error?e.message:'';
  return res.status(why==='PHONE_IN_USE'||why==='PHONE_CHANGED'?409:why==='NOT_FOUND'?404:503)
   .json({error:why==='PHONE_IN_USE'?'New phone is already registered or redeemed':
     why==='PHONE_CHANGED'?'Current phone differs from the saved record. Refresh before editing':
     why==='NOT_FOUND'?'Redemption record not found':'Unable to correct phone. No stock was changed'});
 }
});
goodieBagAdminRouter.get('/phone-audit',async(_req,res)=>{
 if(!isSuper(res))return res.status(403).json({error:'Super-admin access required'});
 try{
  const {rows}=await getPool().query(`SELECT id,record_type AS "recordType",old_mobile AS "oldMobile",
   new_mobile AS "newMobile",changed_by AS "changedBy",reason,changed_at AS "changedAt"
   FROM goodie_bag_phone_change_audit ORDER BY changed_at DESC LIMIT 100`);
  return res.json(rows);
 }catch{return res.status(503).json({error:'Phone correction audit unavailable'});}
});
