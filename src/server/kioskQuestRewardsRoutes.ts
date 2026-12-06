import {Router} from 'express';
import crypto from 'node:crypto';
import {getPool,withTransaction} from './postgres.ts';

export const kioskQuestRewardsRouter=Router();
const attempts=new Map<string,{count:number;until:number}>();
const normalizeMobile=(value:unknown):string|null=>{
 if(typeof value!=='string'||value.length>24)return null;
 const digits=value.replace(/[\s()-]/g,'');
 const mobile=digits.startsWith('+65')?digits:digits.startsWith('65')&&digits.length===10?'+'+digits:'+65'+digits;
 return /^\+65[89]\d{7}$/.test(mobile)?mobile:null;
};
const goodieBagMode=()=>process.env.NELBD_GOODIE_BAG_ENABLED==='YES';
const enabled=()=>process.env.NELBD_EZLINK_ENABLED==='YES'&&process.env.DRAW_BACKEND==='postgres';
kioskQuestRewardsRouter.use((req,res,next)=>{
 res.setHeader('Cache-Control','no-store, private');
 if(!enabled())return res.status(423).json({error:'17-stamp reward redemption is temporarily unavailable'});
 if(!['GET','HEAD'].includes(req.method)){
  const origin=req.get('origin');
  const expected=(process.env.NODE_ENV==='production'?'https':req.protocol)+'://'+req.get('host');
  if(!origin||origin!==expected)return res.status(403).json({error:'Invalid request origin'});
 }
 next();
});
const limit=(req:any,operation:'lookup'|'redeem'):boolean=>{
 const key=operation+':'+(req.ip||req.socket.remoteAddress||'unknown');
 const now=Date.now();
 if(attempts.size>5000)for(const [k,v] of attempts)if(v.until<now)attempts.delete(k);
 const old=attempts.get(key);
 const current=old&&old.until>now?old:{count:0,until:now+15*60_000};
 current.count++;
 attempts.set(key,current);
 return current.count<=(operation==='lookup'?400:100);
};
async function verifyPin(pin:unknown):Promise<boolean>{
 if(typeof pin!=='string'||!/^\d{6,12}$/.test(pin))return false;
 const {rows}=await getPool().query('SELECT pin_salt,pin_hash FROM ezlink_staff_config WHERE id=1');
 if(!rows.length)return false;
 const calculated=crypto.scryptSync(pin,rows[0].pin_salt,64);
 const reference=Buffer.from(rows[0].pin_hash,'hex');
 return reference.length===calculated.length&&crypto.timingSafeEqual(reference,calculated);
}
const allowedConsolationMerch=['nelbd-fan','nelbd-pencil','nelbd-enamel-pin','nelbd-towel','nelbd-mosquito-patch'];
const merchAtSite=async(site:string)=>{
 const {rows}=await getPool().query(`SELECT p.id,p.name,i.remaining_quantity AS "remaining"
  FROM prizes p JOIN site_inventory i ON i.prize_id=p.id
  WHERE i.site=$1 AND p.id=ANY($2::text[]) ORDER BY p.name`,[site,allowedConsolationMerch]);
 return rows.map(r=>({id:r.id,name:r.name,remaining:Number(r.remaining)}));
};
kioskQuestRewardsRouter.get('/merchandise',async(req,res)=>{
 if(!goodieBagMode())return res.status(423).json({error:'Consolation is not enabled'});
 const site=req.query.site;
 if(site!=='PDD'&&site!=='PS')return res.status(400).json({error:'Invalid redemption location'});
 try{return res.json({items:await merchAtSite(site),limit:3});}
 catch{return res.status(503).json({error:'Cannot load merchandise stock'});}
});
kioskQuestRewardsRouter.get('/status',async(_req,res)=>{
 try{
  const [stock,pin,merch]=await Promise.all([
   getPool().query(goodieBagMode()?
    'SELECT site,(total_quantity-redeemed_quantity)>0 AS available FROM goodie_bag_inventory':
    'SELECT site,(allocated_quantity-redeemed_quantity)>0 AS available FROM ezlink_hub_inventory'),
   goodieBagMode()?Promise.resolve({rowCount:0}):getPool().query('SELECT 1 FROM ezlink_staff_config WHERE id=1'),
   goodieBagMode()?getPool().query(`SELECT site,COALESCE(SUM(remaining_quantity),0)::int AS quantity
    FROM site_inventory WHERE prize_id=ANY($1::text[]) GROUP BY site`,[allowedConsolationMerch]):Promise.resolve({rows:[]})
  ]);
  const hasBag=Object.fromEntries(stock.rows.map(r=>[r.site,Boolean(r.available)]));
  const hasMerch=Object.fromEntries(merch.rows.map(r=>[r.site,Number(r.quantity)>0]));
  // Don't promise a S$10 voucher when the normal delivery pipeline, general
  // stock, or two active S$5 codes are unavailable.
  const [grabStock,grabCodes]=goodieBagMode()?await Promise.all([
   getPool().query(`SELECT i.site,i.remaining_quantity,COALESCE(l.paused,false) AS paused
      FROM site_inventory i LEFT JOIN prize_site_limits l ON l.prize_id=i.prize_id AND l.site=i.site
      WHERE i.prize_id='grab-voucher'`),
   getPool().query(`SELECT count(*)::int AS total FROM grab_voucher_codes
     WHERE assigned_draw_id IS NULL AND denomination_cents=500
      AND starts_at<=now() AND expires_at>now()`)
  ]):[{rows:[]},{rows:[]}];
  const hasGrab=Object.fromEntries(grabStock.rows.map(r=>[r.site,Number(r.remaining_quantity)>0&&!r.paused]));
  const voucherReady=process.env.NELBD_GRAB_FULFILMENT_ENABLED==='YES'&&
   process.env.NELBD_POWER_AUTOMATE_ENABLED==='YES'&&Number(grabCodes.rows[0]?.total||0)>=2;
  const bySite=goodieBagMode()
   ?{PDD:Boolean(hasMerch.PDD&&hasGrab.PDD&&voucherReady),
     PS:Boolean(hasMerch.PS&&hasGrab.PS&&voucherReady)}
   :{PDD:Boolean(hasBag.PDD),PS:Boolean(hasBag.PS)};
  return res.json({available:Object.values(bySite).some(Boolean),bySite,
   goodieBagFullyRedeemed:goodieBagMode(),staffPinConfigured:goodieBagMode()||Boolean(pin.rowCount),
   staffPinRequired:!goodieBagMode(),
   rewardName:goodieBagMode()?'NELBD merchandise consolation':'ez-link Card'});
 }catch{return res.status(503).json({error:'Reward status unavailable'});}
});
/** Phone lookup gives only a minimal eligibility flag, not participant PII. */
kioskQuestRewardsRouter.post('/lookup',async(req,res)=>{
 const mobile=normalizeMobile(req.body?.mobileNumber);
 if(!mobile)return res.status(400).json({error:'Enter a valid Singapore mobile number'});
 if(!limit(req,'lookup'))return res.status(429).json({error:'Too many requests. Ask booth staff for help'});
 try{
  const {rows:[r]}=await getPool().query(
   goodieBagMode()?'SELECT d.status,((e.id IS NOT NULL) OR (g.id IS NOT NULL) OR (o.id IS NOT NULL) OR (con.id IS NOT NULL)) AS already_redeemed FROM participants p JOIN draws d ON d.participant_id=p.id LEFT JOIN ezlink_redemptions e ON e.participant_id=p.id LEFT JOIN goodie_bag_redemptions g ON g.participant_id=p.id LEFT JOIN goodie_bag_offline_handovers o ON o.mobile_number=p.mobile_number LEFT JOIN goodie_bag_merch_consolations con ON con.mobile_number=p.mobile_number WHERE p.mobile_number=$1 LIMIT 1':'SELECT d.status,(e.id IS NOT NULL) AS already_redeemed FROM participants p JOIN draws d ON d.participant_id=p.id LEFT JOIN ezlink_redemptions e ON e.participant_id=p.id WHERE p.mobile_number=$1 LIMIT 1',[mobile]);
  if(!r)return res.json({eligible:false,reason:'NO_PREVIOUS_LUCKY_DIP'});
  if(r.already_redeemed)return res.json({eligible:false,reason:'ALREADY_REDEEMED'});
  return res.json({eligible:r.status==='claimed',reason:r.status==='claimed'?'READY':'LUCKY_DIP_NOT_CLAIMED'});
 }catch{return res.status(503).json({error:'Unable to verify earlier redemption'});}
});
/** Goodie Bag handover is a staff-confirmed physical action with no PIN. Legacy card mode retains its PIN. Server still enforces eligibility, unique claims and hub stock. */
kioskQuestRewardsRouter.post('/redeem',async(req,res)=>{
 const scenario=req.body?.scenario,mobile=normalizeMobile(req.body?.mobileNumber),site=req.body?.site;
 if(!['17_fresh','17_returning'].includes(scenario)||!mobile||!['PDD','PS'].includes(site))
  return res.status(400).json({error:'Invalid redemption details or hub'});
 if(!limit(req,'redeem'))return res.status(429).json({error:'Too many attempts. Ask an administrator for help'});
 if(goodieBagMode()){
  if(req.body?.handoverConfirmed!==true)return res.status(400).json({error:'Staff must confirm the physical Goodie Bag handover'});
 }else{
  let verified=false;
  try{verified=await verifyPin(req.body?.staffPin);}catch{return res.status(503).json({error:'Staff verification unavailable'});}
  if(!verified)return res.status(403).json({error:'Invalid staff PIN or staff PIN not configured'});
 }
 try{
  const recorded=await withTransaction(async c=>{
   await c.query('SELECT pg_advisory_xact_lock($1)',[7102027]);
   const {rows:[r]}=await c.query(
    goodieBagMode()?'SELECT p.id AS participant_id,d.id AS draw_id,d.site,d.status,e.id AS ezlink_id,g.id AS goodie_bag_id,o.id AS offline_goodie_bag_id,con.id AS consolation_id FROM participants p JOIN draws d ON d.participant_id=p.id LEFT JOIN ezlink_redemptions e ON e.participant_id=p.id LEFT JOIN goodie_bag_redemptions g ON g.participant_id=p.id LEFT JOIN goodie_bag_offline_handovers o ON o.mobile_number=p.mobile_number LEFT JOIN goodie_bag_merch_consolations con ON con.mobile_number=p.mobile_number WHERE p.mobile_number=$1 FOR UPDATE OF p,d':'SELECT p.id AS participant_id,d.id AS draw_id,d.site,d.status,e.id AS ezlink_id FROM participants p JOIN draws d ON d.participant_id=p.id LEFT JOIN ezlink_redemptions e ON e.participant_id=p.id WHERE p.mobile_number=$1 FOR UPDATE OF p,d',[mobile]);
   if(!r)throw new Error('NO_PREVIOUS_LUCKY_DIP');
   if(r.ezlink_id||r.goodie_bag_id||r.offline_goodie_bag_id||r.consolation_id)throw new Error('ALREADY_REDEEMED');
   if(r.status!=='claimed')throw new Error('LUCKY_DIP_NOT_CLAIMED');
   const useBag=goodieBagMode();
   const stock=useBag
    ?await c.query('UPDATE goodie_bag_inventory SET redeemed_quantity=redeemed_quantity+1,updated_at=now() WHERE site=$1 AND redeemed_quantity<total_quantity RETURNING total_quantity-redeemed_quantity AS remaining',[site])
    :await c.query('UPDATE ezlink_hub_inventory SET redeemed_quantity=redeemed_quantity+1,updated_at=now() WHERE site=$1 AND redeemed_quantity<allocated_quantity RETURNING allocated_quantity-redeemed_quantity AS remaining',[site]);
   if(!stock.rowCount)throw new Error('OUT_OF_STOCK');
   if(useBag){
    await c.query('INSERT INTO goodie_bag_redemptions(participant_id,draw_id,site,scenario,issued_by) VALUES($1,$2,$3,$4,$5)',
      [r.participant_id,r.draw_id,site,scenario,'kiosk_staff_confirmation']);
   }else{
    await c.query('UPDATE ezlink_inventory SET redeemed_quantity=redeemed_quantity+1,updated_at=now() WHERE id=1');
    await c.query('INSERT INTO ezlink_redemptions(participant_id,draw_id,site,scenario,issued_by,booklet_17_verified,second_punch_confirmed) VALUES($1,$2,$3,$4,$5,true,true)',
      [r.participant_id,r.draw_id,site,scenario,'kiosk_staff_pin']);
   }
   return {recorded:true,remaining:Number(stock.rows[0].remaining)};
  });
  return res.json(recorded);
 }catch(e){
  const reason=e instanceof Error?e.message:'';
  if(['NO_PREVIOUS_LUCKY_DIP','ALREADY_REDEEMED','LUCKY_DIP_NOT_CLAIMED','OUT_OF_STOCK'].includes(reason))
   return res.status(409).json({error:reason});
  return res.status(503).json({error:'Redemption status uncertain. Ask an administrator to check the history before retrying'});
 }
});

/** Staff-confirmed S$10 Grab redemption with up to three optional merchandise items.
 * Atomic with inventory and redemption checks; no Goodie Bag units are touched.
 */
kioskQuestRewardsRouter.post('/redeem-consolation',async(req,res)=>{
 if(!goodieBagMode())return res.status(423).json({error:'Consolation is unavailable'});
 if(process.env.NELBD_GRAB_FULFILMENT_ENABLED!=='YES'||
    process.env.NELBD_POWER_AUTOMATE_ENABLED!=='YES')
  return res.status(423).json({error:'Grab voucher delivery is not configured; ask a supervisor'});
 const mobile=normalizeMobile(req.body?.mobileNumber);
 const {scenario,site,items,handoverConfirmed}=req.body||{};
 const email=typeof req.body?.email==='string'?req.body.email.trim().toLowerCase():'';
 if(!mobile||!['17_fresh','17_returning'].includes(scenario)||!['PDD','PS'].includes(site)||
    !Array.isArray(items)||items.length>3||
    items.some((id:unknown)=>typeof id!=='string'||!allowedConsolationMerch.includes(id))||
    new Set(items).size!==items.length||handoverConfirmed!==true||
    !email||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
  return res.status(400).json({error:'Staff must confirm up to three different merchandise items and a valid Grab voucher recipient email'});
 if(!limit(req,'redeem'))return res.status(429).json({error:'Too many attempts. Ask booth staff'});
 try{
  const result=await withTransaction(async client=>{
   await client.query('SELECT pg_advisory_xact_lock($1)',[7102027]);
   await client.query('SELECT pg_advisory_xact_lock($1)',[7102026]);
   const {rows:[person]}=await client.query(`SELECT p.id,p.nickname,d.id AS draw_id,d.status
    FROM participants p JOIN draws d ON d.participant_id=p.id
    WHERE p.mobile_number=$1 FOR UPDATE OF p,d`,[mobile]);
   if(!person)throw Error('NO_PREVIOUS_LUCKY_DIP');
   if(person.status!=='claimed')throw Error('LUCKY_DIP_NOT_CLAIMED');
   const checked=await client.query(`SELECT
    EXISTS(SELECT 1 FROM ezlink_redemptions WHERE participant_id=$1) OR
    EXISTS(SELECT 1 FROM goodie_bag_redemptions WHERE participant_id=$1) OR
    EXISTS(SELECT 1 FROM goodie_bag_offline_handovers WHERE mobile_number=$2) OR
    EXISTS(SELECT 1 FROM goodie_bag_merch_consolations WHERE mobile_number=$2) AS used`,
    [person.id,mobile]);
   if(checked.rows[0]?.used)throw Error('ALREADY_REDEEMED');

   // A $10 Grab bundle is issued through the SAME general Grab Voucher
   // inventory and two distinct $5 codes as the staff-input fallback.
   const award=await client.query(`SELECT p.id AS prize_id,p.name,p.tier,
      i.remaining_quantity AS stock_before
    FROM prizes p JOIN site_inventory i ON i.prize_id='grab-voucher' AND i.site=$1
    LEFT JOIN prize_site_limits lim ON lim.prize_id=i.prize_id AND lim.site=i.site
    WHERE p.id='grab-voucher-10' AND i.remaining_quantity>0
      AND NOT COALESCE(lim.paused,false)
      AND (lim.daily_cap IS NULL OR
        (SELECT count(*) FROM inventory_adjustments adj
         WHERE adj.prize_id='grab-voucher' AND adj.site=i.site AND adj.reason='draw'
          AND (adj.created_at AT TIME ZONE 'Asia/Singapore')::date =
              (now() AT TIME ZONE 'Asia/Singapore')::date)<lim.daily_cap)
    FOR UPDATE OF i`,[site]);
   if(!award.rowCount)throw Error('NO_GRAB_STOCK');
   const codes=await client.query(`SELECT id FROM grab_voucher_codes
     WHERE assigned_draw_id IS NULL AND denomination_cents=500
       AND starts_at<=now() AND expires_at>now()
     ORDER BY id LIMIT 2 FOR UPDATE SKIP LOCKED`);
   if(codes.rows.length!==2)throw Error('NO_GRAB_CODES');

   // Deduct only the selected merchandise SKUs.
   for(const id of [...items].sort()){
    const updated=await client.query(`UPDATE site_inventory SET remaining_quantity=remaining_quantity-1,
     claimed_quantity=claimed_quantity+1,updated_at=now()
     WHERE prize_id=$1 AND site=$2 AND remaining_quantity>0 RETURNING remaining_quantity`,[id,site]);
    if(!updated.rowCount)throw Error('OUT_OF_STOCK');
    const remaining=Number(updated.rows[0].remaining_quantity);
    await client.query(`INSERT INTO inventory_adjustments
      (prize_id,site,previous_quantity,new_quantity,delta,reason,adjusted_by)
      VALUES($1,$2,$3,$4,-1,'manual_adjustment','kiosk-17stamp-consolation')`,
      [id,site,remaining+1,remaining]);
   }

   let ticket='';
   for(let n=0;n<20;n++){
    const candidate='NELBD-'+site+'-'+crypto.randomInt(100000,1000000);
    const taken=await client.query('SELECT 1 FROM draws WHERE ticket_number=$1',[candidate]);
    if(!taken.rowCount){ticket=candidate;break;}
   }
   if(!ticket)throw Error('TICKET_EXHAUSTED');
   const voucherDraw=await client.query(`INSERT INTO draws
     (ticket_number,participant_id,prize_id,prize_name,prize_tier,site,status,kiosk_id,claimed_at)
     VALUES($1,NULL,$2,$3,$4,$5,'claimed','STAFF_INPUT',now()) RETURNING id`,
     [ticket,award.rows[0].prize_id,award.rows[0].name,award.rows[0].tier,site]);
   const voucherDrawId=voucherDraw.rows[0].id;
   const stock=await client.query(`UPDATE site_inventory
      SET remaining_quantity=remaining_quantity-1,claimed_quantity=claimed_quantity+1,updated_at=now()
      WHERE prize_id='grab-voucher' AND site=$1 AND remaining_quantity>0
      RETURNING remaining_quantity`,[site]);
   if(!stock.rowCount)throw Error('NO_GRAB_STOCK');
   await client.query(`UPDATE grab_voucher_codes
     SET assigned_draw_id=$1,assigned_at=now() WHERE id=ANY($2::uuid[])`,
     [voucherDrawId,codes.rows.map(r=>r.id)]);
   await client.query(`INSERT INTO grab_voucher_claim_sessions
     (draw_id,voucher_id,token_hash,recipient_email,status)
     VALUES($1,$2,$3,$4,'queued')`,
     [voucherDrawId,codes.rows[0].id,crypto.createHash('sha256').update(crypto.randomBytes(32)).digest('hex'),email]);
   await client.query(`INSERT INTO inventory_adjustments
     (prize_id,site,previous_quantity,new_quantity,delta,reason,adjusted_by)
     VALUES('grab-voucher',$1,$2,$3,-1,'draw','kiosk-17stamp-consolation')`,
     [site,award.rows[0].stock_before,stock.rows[0].remaining_quantity]);
   await client.query(`INSERT INTO goodie_bag_merch_consolations
     (site,mobile_number,nickname,draw_id,scenario,merch_first,merch_second,merch_third,
      recorded_by,note,grab_recipient_email,grab_award_draw_id)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,'kiosk_staff_confirmation',$9,$10,$11)`,
     [site,mobile,person.nickname,person.draw_id,scenario,items[0]??null,items[1]??null,items[2]??null,
      items.length===0?'Goodie Bags fully redeemed; S$10 Grab voucher only':
       'Goodie Bags fully redeemed; '+items.length+' loose NELBD merchandise and S$10 Grab voucher awarded',email,voucherDrawId]);
   return {recorded:true,itemCount:items.length,grabVoucher:'queued'};
  });
  return res.json(result);
 }catch(e){
  const reason=e instanceof Error?e.message:'';
  if(['NO_PREVIOUS_LUCKY_DIP','LUCKY_DIP_NOT_CLAIMED','ALREADY_REDEEMED','OUT_OF_STOCK','NO_GRAB_STOCK','NO_GRAB_CODES','23505'].includes(reason))
   return res.status(409).json({error:reason==='23505'?'ALREADY_REDEEMED':reason});
  console.error('17-stamp consolation redemption failed',reason==='TICKET_EXHAUSTED'?'TICKET_EXHAUSTED':'UNKNOWN');
  return res.status(503).json({error:'Redemption status uncertain. Ask an administrator to check history before retrying'});
 }
});
