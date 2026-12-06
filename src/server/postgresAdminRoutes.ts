import { Router } from 'express';
import {buildDailyReport,reportEmail,singaporeDate} from './dailyLuckyDipReport.ts';
import {FINAL_REPORT_DATE,SIGN_OFF_DATE,SIGN_OFF_MESSAGE,sendDailyReportTestEmail,latestDailyReportTest} from './dailyLuckyDipEmail.ts';
import {sendDailyCsvBackupTest} from './dailyCsvBackupEmail.ts';
import {questManualOutlookRouter} from './questManualOutlookRoutes.ts';
import {ezlinkAdminRouter} from './ezlinkAdminRoutes.ts';
import {goodieBagAdminRouter} from './goodieBagAdminRoutes.ts';
import {goodieBagConsolationRouter} from './goodieBagConsolationRoutes.ts';
import {luckyDipCorrectionsRouter} from './luckyDipCorrectionsRoutes.ts';
import {grabStaffAdminRouter} from './grabStaffAdminRoutes.ts';
import {questAdminRouter} from './questRoutes.ts';
import {questFulfilmentAdminRouter} from './questFulfilmentRoutes.ts';
import {encryptVoucher,fingerprint} from './grabVoucherCrypto.ts';
import {decryptGrabCredential} from './grabVoucherDecrypt.ts';
import { getPool, withTransaction } from './postgres.ts';
import { loginAdmin, logoutAdmin, requireAdmin, requireSameOrigin } from './postgresAdminAuth.ts';

export const postgresAdminRouter = Router();
postgresAdminRouter.use(requireSameOrigin);
postgresAdminRouter.post('/login', async (req,res) => {
  try { await loginAdmin(req,res); } catch(e) { console.error('Admin login error',e); res.status(503).json({error:'Admin sign-in unavailable'}); }
});
postgresAdminRouter.use(async (req,res,next) => {
  try { await requireAdmin(req,res,next); } catch(e) { console.error('Admin session error',e); res.status(503).json({error:'Admin session unavailable'}); }
});
postgresAdminRouter.use('/quest',questAdminRouter);
postgresAdminRouter.use('/quest',questFulfilmentAdminRouter);
postgresAdminRouter.use('/quest',questManualOutlookRouter);
postgresAdminRouter.use('/ezlink',ezlinkAdminRouter);
postgresAdminRouter.use('/goodie-bag',goodieBagAdminRouter);
postgresAdminRouter.use('/goodie-bag-consolation',goodieBagConsolationRouter);
postgresAdminRouter.use('/lucky-dip-corrections',luckyDipCorrectionsRouter);
postgresAdminRouter.use('/grab-vouchers/staff',grabStaffAdminRouter);
postgresAdminRouter.post('/logout', async (req,res) => {
  try { await logoutAdmin(req,res); } catch { res.status(503).json({error:'Logout unavailable'}); }
});
postgresAdminRouter.get('/me',(req,res)=>res.json(res.locals.admin));
/** Explicit super-admin smoke test, sends synthetic counts to the NELBD mailbox only. */
postgresAdminRouter.post('/daily-report/send-test',async(req,res)=>{
 res.setHeader('Cache-Control','no-store, private');
 if(res.locals.admin.role!=='super_admin')return res.status(403).json({error:'Super admin required'});
 if(req.body?.confirmed!==true)return res.status(400).json({error:'Confirm sending one test email to nelbd2026@gmail.com'});
 try{
  const result=await sendDailyReportTestEmail(res.locals.admin.email);
  return res.json(result);
 }catch(e){
  const reason=e instanceof Error?e.message:'UNKNOWN';
  if(reason==='TEST_RATE_LIMITED')return res.status(429).json({error:'A test was attempted in the past 60 seconds. Please check Run history before trying again.'});
  if(reason==='POWER_AUTOMATE_EMAIL_FLOW_UNAVAILABLE')return res.status(423).json({error:'Power Automate email trigger or callback secret is not configured on Render.'});
  console.error('Daily report synthetic email test failed',reason);
  return res.status(503).json({error:'Test handoff could not be confirmed. Check Power Automate Run history before retrying.'});
 }
});
postgresAdminRouter.get('/daily-report/test-status',async(_req,res)=>{
 res.setHeader('Cache-Control','no-store, private');
 if(res.locals.admin.role!=='super_admin')return res.status(403).json({error:'Super admin required'});
 try{return res.json({latest:await latestDailyReportTest()});}
 catch{return res.status(503).json({error:'Daily email test status unavailable'});}
});
/** Explicit private operational CSV smoke test; only NELBD mailbox receives files. */
postgresAdminRouter.post('/daily-report/send-csv-test',async(req,res)=>{
 res.setHeader('Cache-Control','no-store, private');
 if(res.locals.admin.role!=='super_admin')return res.status(403).json({error:'Super admin required'});
 if(req.body?.confirmed!==true)return res.status(400).json({error:'Confirm emailing sensitive backup CSV files to nelbd2026@gmail.com only'});
 try{return res.json(await sendDailyCsvBackupTest(res.locals.admin.email));}
 catch(e){
  const reason=e instanceof Error?e.message:'UNKNOWN';
  if(reason==='TEST_RATE_LIMITED')return res.status(429).json({error:'A test was attempted in the past 60 seconds. Check Run history before retrying.'});
  if(reason==='CSV_BACKUP_FLOW_UNAVAILABLE')return res.status(423).json({error:'Power Automate flow is not configured'});
  console.error('NELBD CSV backup test handoff failed',reason);
  return res.status(503).json({error:'CSV backup email handoff not confirmed. Check Power Automate Run history before retrying.'});
 }
});
/** Super-admin report preview. No participant PII, no email side effects. */
postgresAdminRouter.get('/daily-report/preview',async(_req,res)=>{
 if(res.locals.admin.role!=='super_admin')return res.status(403).json({error:'Super admin required'});
 try{
  const report=await buildDailyReport(singaporeDate());
  res.setHeader('Cache-Control','no-store, private');
  return res.json({report,text:reportEmail(report),scheduledAt:'22:30 Asia/Singapore',
   recipients:['nelbd2026@gmail.com','bernando@farm.sg','selwyn@farm.sg'],
   deliveryEnabled:process.env.NELBD_DAILY_REPORT_ENABLED==='YES' && process.env.NELBD_DAILY_REPORT_POWER_AUTOMATE_ENABLED==='YES',
   transport:'Power Automate',finalReportDate:FINAL_REPORT_DATE,finalSignoffDate:SIGN_OFF_DATE,
   finalSignoffMessage:SIGN_OFF_MESSAGE});
 }catch(e){console.error('Daily report preview error',e instanceof Error?e.message:'unknown');
  return res.status(503).json({error:'Daily report preview unavailable'});}
});


/** Read-only effective odds for the next eligible draw at each hub.
 * Mirrors postgresDrawEngine's eligibility filters and its stock-weighted
 * low=1 / normal=2 / high=4 selection factors. No codes or PII returned.
 */
postgresAdminRouter.get('/draw-probabilities',async(_req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if(process.env.DRAW_BACKEND!=='postgres')
    return res.json({available:false,reason:'PostgreSQL is not the active draw backend',sites:[]});
  try{
    const throttlingEnabled=process.env.NELBD_PRIZE_THROTTLING_ENABLED==='YES';
    const fulfilmentEnabled=process.env.NELBD_GRAB_FULFILMENT_ENABLED==='YES';
    const earlyTestEnabled=process.env.NELBD_GRAB_EARLY_TEST_20==='YES';
    const [top,eligible,codeCount]=await Promise.all([
      getPool().query(`SELECT 1 FROM daily_top_awards
        WHERE singapore_date=(now() AT TIME ZONE 'Asia/Singapore')::date LIMIT 1`),
      getPool().query(`SELECT p.id AS "prizeId",p.name,p.tier,p.probability,
        i.site,i.remaining_quantity AS "remainingQuantity"
        FROM prizes p JOIN site_inventory i ON i.prize_id=p.id
        WHERE p.is_active=true AND i.remaining_quantity>0
          AND (p.tier<>'TOP' OR NOT EXISTS (
             SELECT 1 FROM daily_top_awards
             WHERE singapore_date=(now() AT TIME ZONE 'Asia/Singapore')::date))
          AND (p.id NOT IN ('grab-voucher','grab-voucher-5','grab-voucher-10','grab-voucher-50')
            OR ($1::boolean=true AND (
              SELECT count(*) FROM grab_voucher_codes v
              WHERE v.assigned_draw_id IS NULL AND v.denomination_cents=500
                AND v.expires_at>now() AND (
                  v.starts_at<=now() OR
                  ($2::boolean=true AND now()<TIMESTAMPTZ '2026-11-14 00:00:00+08'
                   AND v.starts_at=TIMESTAMPTZ '2026-11-14 00:00:00+08'
                   AND (SELECT count(*) FROM grab_voucher_codes used
                      WHERE used.assigned_at IS NOT NULL AND used.assigned_at<used.starts_at)<20)
                )
              ) >= CASE p.id WHEN 'grab-voucher-50' THEN 10
                   WHEN 'grab-voucher-10' THEN 2 ELSE 1 END))
          AND ($3::boolean=false OR NOT EXISTS (
            SELECT 1 FROM prize_site_limits lim
            WHERE lim.prize_id=p.id AND lim.site=i.site AND
              (lim.paused OR (lim.daily_cap IS NOT NULL AND
                (SELECT count(*) FROM draws d WHERE d.prize_id=p.id AND d.site=i.site
                  AND (d.drawn_at AT TIME ZONE 'Asia/Singapore')::date =
                    (now() AT TIME ZONE 'Asia/Singapore')::date) >= lim.daily_cap))
          ))
        ORDER BY i.site,p.id`,[fulfilmentEnabled,earlyTestEnabled,throttlingEnabled]),
      getPool().query(`SELECT count(*)::int AS count FROM grab_voucher_codes v
        WHERE v.assigned_draw_id IS NULL AND v.denomination_cents=500
          AND v.expires_at>now() AND (v.starts_at<=now() OR
           ($1::boolean=true AND now()<TIMESTAMPTZ '2026-11-14 00:00:00+08'
            AND v.starts_at=TIMESTAMPTZ '2026-11-14 00:00:00+08'
            AND (SELECT count(*) FROM grab_voucher_codes used
              WHERE used.assigned_at IS NOT NULL AND used.assigned_at<used.starts_at)<20))`,
        [earlyTestEnabled])
    ]);
    const sites=(['PDD','PS'] as const).map(site=>{
      const rows=eligible.rows.filter(row=>row.site===site);
      const weights=rows.map(row=>({
        prizeId:String(row.prizeId),name:String(row.name),
        weight:Number(row.remainingQuantity)*(row.probability==='low'?1:row.probability==='high'?4:2)
      }));
      const totalWeight=weights.reduce((sum,row)=>sum+row.weight,0);
      return {site,totalWeight,prizes:weights.map(row=>({
        prizeId:row.prizeId,name:row.name,
        probability:totalWeight>0?row.weight/totalWeight*100:0
      }))};
    });
    return res.json({
      available:true,sites,
      eligibleGrabCodes:Number(codeCount.rows[0]?.count||0),
      topPrizeAvailable:!top.rowCount,
      calculatedAt:new Date().toISOString(),
      note:'Next-draw probabilities from current saved inventory, availability, and active restrictions.'
    });
  }catch(e){
    console.error('Draw probability preview unavailable',e);
    return res.status(503).json({error:'Unable to calculate current draw probabilities'});
  }
});

/** Prize-site throttles. NULL daily_cap means unlimited; zero means no awards. */
postgresAdminRouter.get('/prize-limits',async (_req,res)=>{
  try {
    const {rows}=await getPool().query(`SELECT l.prize_id AS "prizeId",l.site,l.daily_cap AS "dailyCap",l.paused,
      i.allocated_quantity AS "allocatedQuantity",i.remaining_quantity AS "remainingQuantity",
      i.claimed_quantity AS "claimedQuantity",
      (SELECT count(*)::int FROM draws d WHERE d.prize_id=l.prize_id AND d.site=l.site
       AND (d.drawn_at AT TIME ZONE 'Asia/Singapore')::date =
       (now() AT TIME ZONE 'Asia/Singapore')::date) AS "awardedToday"
      FROM prize_site_limits l JOIN site_inventory i ON i.prize_id=l.prize_id AND i.site=l.site
      ORDER BY l.prize_id,l.site`);
    res.json(rows);
  } catch(e) {console.error('Prize limits read failed',e);res.status(503).json({error:'Prize limits unavailable'});}
});
postgresAdminRouter.put('/prize-limits/:prizeId/:site',async (req,res)=>{
  if(res.locals.admin.role!=='super_admin')return res.status(403).json({error:'Super admin required'});
  const {prizeId,site}=req.params;
  const {dailyCap,paused}=req.body||{};
  if(!['PDD','PS'].includes(site)||typeof paused!=='boolean'||
     !(dailyCap===null||(Number.isSafeInteger(dailyCap)&&dailyCap>=0&&dailyCap<=1000000)))
    return res.status(400).json({error:'Invalid daily cap or pause setting'});
  try {
    const {rows}=await getPool().query(`UPDATE prize_site_limits
      SET daily_cap=$3,paused=$4,updated_at=now()
      WHERE prize_id=$1 AND site=$2 RETURNING prize_id AS "prizeId",site,daily_cap AS "dailyCap",paused`,
      [prizeId,site,dailyCap,paused]);
    if(!rows.length)return res.status(404).json({error:'Prize-site allocation not found'});
    res.json(rows[0]);
  }catch(e){console.error('Prize limit update failed',e);res.status(503).json({error:'Prize limit update unavailable'});}
});


/** Super-admin setup: creates denomination prize categories without issuing any codes.
 * Existing draw history is preserved. Explicit setup retires the legacy
 * single Grab prize from future draws; existing claim sessions remain valid.
 */
postgresAdminRouter.post('/grab-denominations/setup',async(req,res)=>{
  if(res.locals.admin.role!=='super_admin')return res.status(403).json({error:'Super admin required'});
  if(req.body?.confirmed!==true)return res.status(400).json({error:'Explicit setup confirmation required'});
  try{
    await withTransaction(async client=>{
      await client.query('SELECT pg_advisory_xact_lock($1)',[7102026]);
      // Original schema allowed only one voucher per draw. Explicit super-admin
      // setup converts that link to one-to-many, preserving every existing code
      // and historical assignment. Never change this constraint implicitly.
      await client.query('ALTER TABLE grab_voucher_codes DROP CONSTRAINT IF EXISTS grab_voucher_codes_assigned_draw_id_key');
      await client.query(`CREATE INDEX IF NOT EXISTS grab_voucher_codes_draw_idx
        ON grab_voucher_codes(assigned_draw_id) WHERE assigned_draw_id IS NOT NULL`);
      const original=await client.query("SELECT image_url FROM prizes WHERE id='grab-voucher'");
      if(!original.rowCount)throw Error('LEGACY_GRAB_MISSING');
      const variants=[
        ['grab-voucher-5','$5 Grab Voucher','One S$5 Grab gift code'],
        ['grab-voucher-10','$10 Grab Voucher Bundle','Two separate S$5 Grab gift codes'],
        ['grab-voucher-50','$50 Grab Voucher Bundle','Ten separate S$5 Grab gift codes']
      ];
      for(const [id,name,description] of variants){
        await client.query(`INSERT INTO prizes(id,name,description,tier,icon,image_url,is_active,probability)
          VALUES($1,$2,$3,'STANDARD','gift',$4,false,'normal')
          ON CONFLICT(id) DO NOTHING`,[id,name,description,original.rows[0].image_url||'']);
        await client.query(`INSERT INTO site_inventory(prize_id,site)
          SELECT $1,site FROM (VALUES('PDD'),('PS')) as hubs(site)
          ON CONFLICT(prize_id,site) DO NOTHING`,[id]);
        await client.query(`INSERT INTO prize_site_limits(prize_id,site)
          SELECT $1,site FROM (VALUES('PDD'),('PS')) as hubs(site)
          ON CONFLICT(prize_id,site) DO NOTHING`,[id]);
      }
      await client.query("UPDATE prizes SET is_active=false,updated_at=now() WHERE id='grab-voucher'");
    });
    return res.json({initialized:true});
  }catch(e){
    return res.status(e instanceof Error&&e.message==='LEGACY_GRAB_MISSING'?409:503)
      .json({error:e instanceof Error&&e.message==='LEGACY_GRAB_MISSING'?'Existing Grab Voucher prize is missing':'Grab denominations setup failed'});
  }
});

/** One atomic configuration save per prize: enable, relative odds, per-hub remaining award quantities.
 * Counts are prize awards, not individual S$5 codes. Real code stock is checked at draw time.
 */
postgresAdminRouter.put('/grab-denominations/:id',async(req,res)=>{
  if(res.locals.admin.role!=='super_admin')return res.status(403).json({error:'Super admin required'});
  const {id}=req.params;
  if(!['grab-voucher-5','grab-voucher-10','grab-voucher-50'].includes(id))
    return res.status(404).json({error:'Unknown Grab voucher denomination'});
  const {enabled,probability,pddRemaining,psRemaining}=req.body||{};
  if(typeof enabled!=='boolean'||!['low','normal','high'].includes(probability)||
    ![pddRemaining,psRemaining].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=100000))
    return res.status(400).json({error:'Invalid quantity, odds or enable setting'});
  try{
    await withTransaction(async client=>{
      await client.query('SELECT pg_advisory_xact_lock($1)',[7102026]);
      const prize=await client.query('SELECT id FROM prizes WHERE id=$1 FOR UPDATE',[id]);
      if(!prize.rowCount)throw Error('DENOMINATION_NOT_INITIALIZED');
      for(const [site,remaining] of [['PDD',pddRemaining],['PS',psRemaining]] as const){
        const old=await client.query('SELECT remaining_quantity,claimed_quantity FROM site_inventory WHERE prize_id=$1 AND site=$2 FOR UPDATE',[id,site]);
        if(!old.rowCount)throw Error('DENOMINATION_NOT_INITIALIZED');
        const previous=Number(old.rows[0].remaining_quantity);
        await client.query(`UPDATE site_inventory SET remaining_quantity=$3,
          allocated_quantity=claimed_quantity+$3,updated_at=now()
          WHERE prize_id=$1 AND site=$2`,[id,site,remaining]);
        if(previous!==remaining){
          await client.query(`INSERT INTO inventory_adjustments
          (prize_id,site,previous_quantity,new_quantity,delta,reason,adjusted_by)
          VALUES($1,$2,$3,$4,$5,'manual_adjustment',$6)`,
          [id,site,previous,remaining,remaining-previous,res.locals.admin.email||'admin']);
        }
      }
      await client.query('UPDATE prizes SET is_active=$2,probability=$3,updated_at=now() WHERE id=$1',
        [id,enabled,probability]);
    });
    return res.json({saved:true});
  }catch(e){return res.status(e instanceof Error&&e.message==='DENOMINATION_NOT_INITIALIZED'?409:503)
    .json({error:e instanceof Error&&e.message==='DENOMINATION_NOT_INITIALIZED'?'Initialize Grab denominations first':'Unable to save Grab denomination'});}
});

/** Grab voucher credentials are never returned by inventory endpoints. */

/** Outlook Email Centre: draft-only, manually sent by authorized staff. */
postgresAdminRouter.get('/outlook-centre',async (_req,res)=>{
  if(res.locals.admin.role!=='super_admin')return res.status(403).json({error:'Super admin required'});
  try {
    const {rows}=await getPool().query(`SELECT c.draw_id AS "drawId",
      d.ticket_number AS "ticketNumber",d.site,c.recipient_email AS "recipientEmail",
      d.prize_id AS "prizeId",d.kiosk_id='STAFF_INPUT' AS "staffInput",
      staff.collection_site AS "staffCollectionSite",
      CASE d.prize_id WHEN 'grab-voucher-50' THEN 5000
        WHEN 'grab-voucher-10' THEN 1000
        WHEN 'grab-voucher-5' THEN 500
        WHEN 'grab-voucher' THEN 500 ELSE NULL END AS "awardCents",
      CASE d.prize_id WHEN 'grab-voucher-50' THEN 10
        WHEN 'grab-voucher-10' THEN 2
        WHEN 'grab-voucher-5' THEN 1
        WHEN 'grab-voucher' THEN 1 ELSE NULL END AS "codeCount",
      c.status,c.created_at AS "createdAt",c.updated_at AS "updatedAt",
      c.delivery_started_at AS "deliveryStartedAt",
      c.delivery_error_code AS "handoffState"
      FROM grab_voucher_claim_sessions c JOIN draws d ON d.id=c.draw_id
      LEFT JOIN grab_staff_contact_submissions staff ON staff.draw_id=d.id
      ORDER BY c.created_at DESC LIMIT 200`);
    res.setHeader('Cache-Control','no-store');
    res.json(rows);
  }catch {res.status(503).json({error:'Outlook draft queue unavailable; check database migration'});}
});
/** Separate list: awaiting-email claims may fall outside the recent 200 queue rows. */
postgresAdminRouter.get('/outlook-centre/awaiting-email',async(_req,res)=>{
 if(res.locals.admin.role!=='super_admin')return res.status(403).json({error:'Super-admin required'});
 try{
  const {rows}=await getPool().query(`SELECT c.draw_id AS "drawId",
    d.ticket_number AS "ticketNumber",d.site,c.created_at AS "createdAt"
    FROM grab_voucher_claim_sessions c
    JOIN draws d ON d.id=c.draw_id
    WHERE c.status='awaiting_email' AND c.recipient_email IS NULL
      AND d.participant_id IS NOT NULL
    ORDER BY c.created_at DESC LIMIT 1000`);
  return res.json(rows);
 }catch{return res.status(503).json({error:'Cannot load pending recipient recovery list'});}
});

/** Recover an unsent Grab award against its original ticket and declared value.
 *  No draw, code or stock is created; this is a one-time audited email update.
 */
postgresAdminRouter.post('/outlook-centre/:drawId/recover-email',async(req,res)=>{
 if(res.locals.admin.role!=='super_admin')return res.status(403).json({error:'Super-admin required'});
 const id=req.params.drawId;
 const ticket=typeof req.body?.ticketNumber==='string'?req.body.ticketNumber.trim():'';
 const email=typeof req.body?.email==='string'?req.body.email.trim().toLowerCase():'';
 const declaredAmount=req.body?.voucherAmount;
 if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)||
    !/^NELBD-(PDD|PS)-[0-9]{6}$/.test(ticket))
  return res.status(400).json({error:'Select a valid original Lucky Dip ticket'});
 if(![5,10,50].includes(declaredAmount))
  return res.status(400).json({error:'Select the original Grab voucher value'});
 if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
  return res.status(400).json({error:'Enter a valid recipient email address'});
 if(req.body?.confirmed!==true)
  return res.status(400).json({error:'Confirm the original award and recipient email before queueing'});
 try{
  const result=await withTransaction(async client=>{
   const {rows:[claim]}=await client.query(`SELECT c.draw_id,d.ticket_number,d.prize_id,c.status
     FROM grab_voucher_claim_sessions c
     JOIN draws d ON d.id=c.draw_id
     WHERE c.draw_id=$1 AND d.ticket_number=$2
       AND d.participant_id IS NOT NULL
       AND d.prize_id IN ('grab-voucher','grab-voucher-5','grab-voucher-10','grab-voucher-50')
       AND c.status='awaiting_email'
       AND c.recipient_email IS NULL
     FOR UPDATE OF c`,[id,ticket]);
   if(!claim)throw Error('CLAIM_NOT_ELIGIBLE');
   const expected=claim.prize_id==='grab-voucher-50'?10:claim.prize_id==='grab-voucher-10'?2:1;
   if(expected*5!==declaredAmount)throw Error('AMOUNT_MISMATCH');
   const {rows:codes}=await client.query(`SELECT starts_at,expires_at FROM grab_voucher_codes
     WHERE assigned_draw_id=$1 AND denomination_cents=500`,[id]);
   if(codes.length!==expected)throw Error('BUNDLE_INCOMPLETE');
   if(codes.some(code=>new Date(code.starts_at).getTime()>Date.now()||
        new Date(code.expires_at).getTime()<=Date.now()))
    throw Error('BUNDLE_INACTIVE');
   const updated=await client.query(`UPDATE grab_voucher_claim_sessions
     SET recipient_email=$2,status='queued',updated_at=now()
     WHERE draw_id=$1 AND status='awaiting_email' AND recipient_email IS NULL
     RETURNING draw_id`,[id,email]);
   if(updated.rowCount!==1)throw Error('CLAIM_NOT_ELIGIBLE');
   await client.query(`INSERT INTO grab_awaiting_email_recovery_audit(draw_id,recovered_email,recovered_by)
     VALUES($1,$2,$3)`,[id,email,res.locals.admin.email||'super_admin']);
   return {recovered:true,ticketNumber:ticket,delivery:'queued'};
  });
  return res.json(result);
 }catch(e){
  const reason=e instanceof Error?e.message:'';
  if(reason==='CLAIM_NOT_ELIGIBLE')return res.status(409).json({error:'Ticket does not match an awaiting-email prize, or this claim was already completed'});
  if(reason==='AMOUNT_MISMATCH')return res.status(409).json({error:'Declared voucher amount does not match the original Lucky Dip award'});
  if(reason==='BUNDLE_INCOMPLETE'||reason==='BUNDLE_INACTIVE')
   return res.status(409).json({error:'Existing voucher bundle is incomplete, not active or expired. No changes saved; ask a supervisor to reconcile the assigned codes'});
  console.error('Grab awaiting email recovery failed',reason==='23505'?'ALREADY_RECOVERED':'DATABASE_ERROR');
  return res.status(503).json({error:'Recovery unavailable. Check the existing claim status before retrying'});
 }
});

postgresAdminRouter.get('/outlook-centre/:drawId/draft',async (req,res)=>{
  if(res.locals.admin.role!=='super_admin')return res.status(403).json({error:'Super admin required'});
  if(!/^[0-9a-f-]{36}$/i.test(req.params.drawId))return res.status(400).json({error:'Invalid draw'});
  try {
    const {rows}=await getPool().query(`SELECT c.recipient_email,c.status,d.ticket_number,d.prize_id
      FROM grab_voucher_claim_sessions c
      JOIN draws d ON d.id=c.draw_id WHERE c.draw_id=$1`,[req.params.drawId]);
    if(!rows.length)return res.status(404).json({error:'Draft not found'});
    const row=rows[0];
    if(!row.recipient_email)return res.status(409).json({error:'Winner has not submitted an email'});
    if(row.status==='processing'||row.status==='sent'||process.env.NELBD_POWER_AUTOMATE_ENABLED==='YES')
      return res.status(409).json({error:'This voucher is managed by automatic fulfilment or has already been sent'});
    const vouchers=await getPool().query(`SELECT code_ciphertext,url_ciphertext,expires_at
      FROM grab_voucher_codes WHERE assigned_draw_id=$1 AND denomination_cents=500 ORDER BY id`,[req.params.drawId]);
    const units=row.prize_id==='grab-voucher-50'?10:row.prize_id==='grab-voucher-10'?2:1;
    if(vouchers.rows.length!==units)return res.status(409).json({error:'Incomplete Grab voucher bundle; ask an administrator to reconcile the codes'});
    const lines=vouchers.rows.map((v,index)=>{
      const code=decryptGrabCredential(v.code_ciphertext);
      const link=decryptGrabCredential(v.url_ciphertext);
      const expires=new Intl.DateTimeFormat('en-SG',{timeZone:'Asia/Singapore',dateStyle:'long'}).format(new Date(v.expires_at));
      return 'S$5 voucher '+(index+1)+' of '+units+'\nGift code: '+code+
        '\nOfficial Grab gift link: '+link+'\nExpires: '+expires+' (Singapore time)';
    });
    res.setHeader('Cache-Control','no-store, private');
    return res.json({to:row.recipient_email,subject:'Your NELBD S$'+(units*5)+' Grab vouchers',
      body:'Congratulations on winning S$'+(units*5)+' in Grab vouchers at NELBD Trail Lucky Dip!\n\n'+
        'Your prize contains '+units+' separate S$5 voucher'+(units===1?'':'s')+'.\n\n'+
        lines.join('\n\n')+'\n\nOpen each link or redeem each code using the Grab app.\n'+
        'Please keep this email private. Terms and conditions apply.',
      status:row.status,ticketNumber:row.ticket_number});
  }catch {res.status(503).json({error:'Unable to prepare draft'});}
});
postgresAdminRouter.post('/outlook-centre/:drawId/mark-sent',async(req,res)=>{
  if(process.env.NELBD_POWER_AUTOMATE_ENABLED==='YES') return res.status(423).json({error:'Manual sending is disabled during automatic fulfilment'});
  if(res.locals.admin.role!=='super_admin')return res.status(403).json({error:'Super admin required'});
  if(!/^[0-9a-f-]{36}$/i.test(req.params.drawId)||req.body?.confirmed!==true)
    return res.status(400).json({error:'Explicit confirmation required'});
  try {
    const {rows}=await getPool().query(`UPDATE grab_voucher_claim_sessions
      SET status='sent',updated_at=now() WHERE draw_id=$1 AND status IN ('queued','failed')
      RETURNING draw_id`,[req.params.drawId]);
    if(!rows.length)return res.status(409).json({error:'Draft is not ready or already marked sent'});
    res.json({markedSent:true,deliveryVerification:'manual_confirmation_only'});
  }catch {res.status(503).json({error:'Unable to update draft status'});}
});

postgresAdminRouter.get('/grab-vouchers/summary',async (_req,res)=>{
  try {
    const {rows}=await getPool().query(`SELECT count(*)::int AS total,
      count(*) FILTER(WHERE assigned_draw_id IS NULL)::int AS unassigned,
      count(*) FILTER(WHERE assigned_draw_id IS NOT NULL)::int AS assigned,
      count(*) FILTER(WHERE assigned_draw_id IS NULL AND starts_at<=now() AND expires_at>now())::int AS currently_eligible,
      min(starts_at) AS earliest_start,max(expires_at) AS latest_expiry,
      count(*) FILTER (WHERE assigned_at IS NOT NULL AND assigned_at<starts_at)::int AS early_assigned,
      count(*) FILTER (WHERE assigned_draw_id IS NULL
        AND starts_at=TIMESTAMPTZ '2026-11-14 00:00:00+08'
        AND expires_at>now())::int AS eligible_early_pool
      FROM grab_voucher_codes`);
    const earlyEnabled=process.env.NELBD_GRAB_EARLY_TEST_20==='YES' &&
      Date.now()<Date.parse('2026-11-13T16:00:00Z');
    const raw=rows[0];
    const earlyTestRemaining=earlyEnabled
      ? Math.min(Math.max(0,20-Number(raw.early_assigned||0)),Number(raw.eligible_early_pool||0))
      : 0;
    res.setHeader('Cache-Control','no-store');
    res.json({...raw,early_test_remaining:earlyTestRemaining});
  }catch {res.status(503).json({error:'Voucher summary unavailable'});}
});
/** Read-only delivery diagnostics. No tokens, voucher codes, URLs or recipient addresses returned. */
postgresAdminRouter.get('/grab-vouchers/delivery-diagnostics',async (_req,res)=>{
  if(res.locals.admin.role!=='super_admin') return res.status(403).json({error:'Super admin required'});
  res.setHeader('Cache-Control','no-store');
  const triggerUrl=process.env.NELBD_POWER_AUTOMATE_TRIGGER_URL||'';
  let triggerHttps=false;
  try {triggerHttps=new URL(triggerUrl).protocol==='https:';}catch {}
  const configuration={
    drawBackendPostgres:process.env.DRAW_BACKEND==='postgres',
    fulfilmentEnabled:process.env.NELBD_GRAB_FULFILMENT_ENABLED==='YES',
    automationEnabled:process.env.NELBD_POWER_AUTOMATE_ENABLED==='YES',
    triggerConfigured:triggerHttps,
    callbackKeyConfigured:(process.env.NELBD_POWER_AUTOMATE_CALLBACK_KEY||'').length>=32,
    earlyTestEnabled:process.env.NELBD_GRAB_EARLY_TEST_20==='YES'
  };
  try {
    const {rows}=await getPool().query(`SELECT
      count(*) FILTER(WHERE c.status='awaiting_email')::int AS "awaitingEmail",
      count(*) FILTER(WHERE c.status='queued')::int AS queued,
      count(*) FILTER(WHERE c.status='processing')::int AS processing,
      count(*) FILTER(WHERE c.status='sent')::int AS sent,
      count(*) FILTER(WHERE c.status='failed')::int AS failed,
      count(*) FILTER(WHERE c.status='queued' AND c.recipient_email IS NOT NULL
        AND v.expires_at>now() AND (v.starts_at<=now() OR (
          $1::boolean=true AND now()<TIMESTAMPTZ '2026-11-14 00:00:00+08'
          AND v.starts_at=TIMESTAMPTZ '2026-11-14 00:00:00+08'
          AND v.assigned_at IS NOT NULL AND v.assigned_at<v.starts_at)))::int AS "readyToDispatch",
      min(c.updated_at) FILTER(WHERE c.status='queued') AS "oldestQueuedAt",
      max(c.delivery_started_at) AS "mostRecentDispatchAt"
      FROM grab_voucher_claim_sessions c
      JOIN grab_voucher_codes v ON v.id=c.voucher_id
    `,[configuration.earlyTestEnabled]);
    return res.json({configuration,queue:rows[0]});
  }catch{
    return res.status(503).json({configuration,error:'Delivery queue diagnostics unavailable'});
  }
});

/** Narrow one-time recovery for the two Power Automate HTTP 400s on 2026-11-04 UTC.
 *  This is NOT a general retry for uncertain Outlook sends. No voucher allocation changes.
 *  Require super-admin acknowledgement that the flow was OFF, and leave a durable retry
 *  marker so the same claim cannot be resubmitted again if the new outcome is unknown.
 */
const offlineTestWindowStart='2026-11-04T00:10:20.000Z';
const offlineTestWindowEnd='2026-11-04T00:10:56.000Z';
postgresAdminRouter.get('/grab-vouchers/offline-retry-candidates',async (_req,res)=>{
  if(res.locals.admin.role!=='super_admin')return res.status(403).json({error:'Super admin required'});
  res.setHeader('Cache-Control','no-store');
  try{
    const {rows}=await getPool().query(`SELECT c.draw_id AS "drawId",
      d.ticket_number AS "ticketNumber",c.delivery_started_at AS "attemptedAt",
      (c.delivery_error_code IS NULL AND c.provider_message_id IS NULL
       AND c.delivery_started_at BETWEEN $1::timestamptz AND $2::timestamptz) AS "canRetry",
      (c.delivery_error_code LIKE 'OFFLINE_FLOW_RETRY_ONCE%') AS "alreadyRetried"
      FROM grab_voucher_claim_sessions c JOIN draws d ON d.id=c.draw_id
      WHERE c.status='processing'
        AND ((c.delivery_started_at BETWEEN $1::timestamptz AND $2::timestamptz
              AND c.delivery_error_code IS NULL AND c.provider_message_id IS NULL)
          OR c.delivery_error_code LIKE 'OFFLINE_FLOW_RETRY_ONCE%')
      ORDER BY c.delivery_started_at ASC LIMIT 2`,
      [offlineTestWindowStart,offlineTestWindowEnd]);
    return res.json(rows);
  }catch{return res.status(503).json({error:'Retry candidates unavailable'});}
});
postgresAdminRouter.post('/grab-vouchers/offline-retry/:drawId',async (req,res)=>{
  if(res.locals.admin.role!=='super_admin')return res.status(403).json({error:'Super admin required'});
  if(req.body?.confirmedOffline!==true ||
     req.body?.confirmedNoSend!==true ||
     !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(req.params.drawId))
    return res.status(400).json({error:'Explicit confirmation and valid draw ID required'});
  try{
    const {rows}=await getPool().query(`UPDATE grab_voucher_claim_sessions
      SET status='queued',delivery_error_code='OFFLINE_FLOW_RETRY_ONCE',updated_at=now()
      WHERE draw_id=$1
        AND status='processing' AND delivery_error_code IS NULL
        AND provider_message_id IS NULL
        AND delivery_started_at >= $2::timestamptz
        AND delivery_started_at <= $3::timestamptz
      RETURNING draw_id`,
      [req.params.drawId,offlineTestWindowStart,offlineTestWindowEnd]);
    if(!rows.length)return res.status(409).json({error:'Not an eligible one-time offline-flow retry, or already retried'});
    return res.json({queuedForRetry:true});
  }catch{return res.status(503).json({error:'Unable to request one-time retry'});}
});

/** Explicitly gated, authenticated and batched. Never returns plaintext codes or links. */
postgresAdminRouter.post('/grab-vouchers/import-batch',async (req,res)=>{
  if(res.locals.admin.role!=='super_admin')return res.status(403).json({error:'Super admin required'});
  if(process.env.NELBD_GRAB_IMPORT_ENABLED!=='YES')
    return res.status(423).json({error:'Voucher import is disabled pending security approval'});
  const {batch,rows}=req.body||{};
  if(typeof batch!=='string'||!/^[-_a-zA-Z0-9.]{1,100}$/.test(batch)||
     !Array.isArray(rows)||rows.length<1||rows.length>100)
    return res.status(400).json({error:'Invalid import batch'});
  const normalized: Array<{code:string;url:string;codeHash:string;urlHash:string;from:Date;to:Date}>=[];
  const seenCodes=new Set<string>(),seenUrls=new Set<string>();
  for(const row of rows) {
    const code=row?.code,url=row?.url,start=row?.startsAt,expiry=row?.expiresAt;
    if(typeof code!=='string'||!/^[A-Z0-9_-]{5,80}$/.test(code)||
       typeof url!=='string'||url.length>1000||
       typeof start!=='string'||typeof expiry!=='string'||
       row.country!=='SG'||row.status!=='ISSUED'||row.denominationCents!==500)
      return res.status(400).json({error:'Invalid voucher row'});
    let parsed:URL;
    try{parsed=new URL(url);}catch{return res.status(400).json({error:'Invalid redemption URL'});}
    if(parsed.protocol!=='https:'||parsed.hostname!=='api.grab.com'||
       !parsed.pathname.startsWith('/gifts/'))
      return res.status(400).json({error:'Unexpected Grab redemption URL'});
    const from=new Date(start),to=new Date(expiry);
    if(!Number.isFinite(from.getTime())||!Number.isFinite(to.getTime())||from>=to)
      return res.status(400).json({error:'Invalid voucher validity dates'});
    const codeHash=fingerprint(code),urlHash=fingerprint(url);
    if(seenCodes.has(codeHash)||seenUrls.has(urlHash))
      return res.status(400).json({error:'Duplicate voucher in batch'});
    seenCodes.add(codeHash);seenUrls.add(urlHash);
    normalized.push({code:encryptVoucher(code),url:encryptVoucher(url),codeHash,urlHash,from,to});
  }
  try {
    const imported=await withTransaction(async client=>{
      let count=0;
      for(const v of normalized) {
        const inserted=await client.query(`INSERT INTO grab_voucher_codes
          (code_ciphertext,url_ciphertext,code_fingerprint,url_fingerprint,denomination_cents,starts_at,expires_at,source_batch)
          VALUES($1,$2,$3,$4,500,$5,$6,$7)
          ON CONFLICT DO NOTHING RETURNING id`,
          [v.code,v.url,v.codeHash,v.urlHash,v.from,v.to,batch]);
        count+=inserted.rowCount||0;
      }
      return count;
    });
    res.setHeader('Cache-Control','no-store');
    res.json({imported,duplicates:normalized.length-imported});
  }catch {res.status(503).json({error:'Voucher import failed; batch rolled back'});}
});

postgresAdminRouter.get('/inventory',async (_req,res)=>{
  try {
    const {rows}=await getPool().query(`SELECT p.id,p.name,p.description,p.tier,p.icon,p.image_url AS "imageUrl",
      p.is_active AS "isActive",p.probability,i.site,i.allocated_quantity AS "allocatedQuantity",
      i.remaining_quantity AS "remainingQuantity",i.claimed_quantity AS "claimedQuantity"
      FROM prizes p JOIN site_inventory i ON i.prize_id=p.id ORDER BY p.name,i.site`);
    res.json(rows);
  } catch {res.status(503).json({error:'Inventory unavailable'});}
});
/** Complete daily Lucky Dip counts, by site and Singapore calendar day.
 * Read-only aggregation over all draws (not the paginated history cache).
 * Operator-labelled test/error draws are excluded from operational totals.
 */
postgresAdminRouter.get('/draws/daily',async(req,res)=>{
 const period=String(req.query.period||'30');
 if(!['7','14','30','all'].includes(period))
  return res.status(400).json({error:'Invalid chart period'});
 try{
  const {rows}=await getPool().query(`
   WITH limits AS (
    SELECT (now() AT TIME ZONE 'Asia/Singapore')::date AS today,
      (SELECT min((d.drawn_at AT TIME ZONE 'Asia/Singapore')::date)
       FROM draws d LEFT JOIN draw_review_labels r ON r.draw_id=d.id
       WHERE r.classification IS NULL OR r.classification NOT IN ('test','error')) AS first_day
   ), days AS (
    SELECT generate_series(
      CASE WHEN $1::boolean THEN coalesce(first_day,today)
       ELSE today-($2::int-1) END,
      today, interval '1 day')::date AS day
    FROM limits
   ), counts AS (
    SELECT (d.drawn_at AT TIME ZONE 'Asia/Singapore')::date AS day,d.site,
      count(*)::int AS total
    FROM draws d LEFT JOIN draw_review_labels r ON r.draw_id=d.id
    WHERE r.classification IS NULL OR r.classification NOT IN ('test','error')
    GROUP BY 1,2
   )
   SELECT to_char(days.day,'YYYY-MM-DD') AS date,
    coalesce(max(counts.total) FILTER (WHERE counts.site='PDD'),0)::int AS pdd,
    coalesce(max(counts.total) FILTER (WHERE counts.site='PS'),0)::int AS ps
   FROM days LEFT JOIN counts ON counts.day=days.day
   GROUP BY days.day ORDER BY days.day
  `,[period==='all',period==='all'?30:Number(period)]);
  res.setHeader('Cache-Control','no-store, private');
  return res.json(rows);
 }catch {
  return res.status(503).json({error:'Daily draw summary unavailable'});
 }
});
/** Completed Goodie Bag handovers by Singapore calendar day and hub.
 * Uses the dedicated reward ledger, never historical ez-link redemptions.
 * Separate from Lucky Dip draw counts; no double-counting.
 */
postgresAdminRouter.get('/goodie-bag/daily',async(req,res)=>{
 const period=String(req.query.period||'30');
 if(!['7','14','30','all'].includes(period))
  return res.status(400).json({error:'Invalid chart period'});
 if(process.env.NELBD_GOODIE_BAG_ENABLED!=='YES')
  return res.status(423).json({error:'Goodie Bag reward is not enabled'});
 try{
  const {rows}=await getPool().query(`
   WITH limits AS (
     SELECT (now() AT TIME ZONE 'Asia/Singapore')::date AS today,
       (SELECT min((redeemed_at AT TIME ZONE 'Asia/Singapore')::date)
        FROM goodie_bag_redemptions) AS first_day
   ), days AS (
     SELECT generate_series(
       CASE WHEN $1::boolean THEN coalesce(first_day,today)
        ELSE today-($2::int-1) END,
       today, interval '1 day')::date AS day
     FROM limits
   ), counts AS (
     SELECT (redeemed_at AT TIME ZONE 'Asia/Singapore')::date AS day,
       site,count(*)::int AS total
     FROM goodie_bag_redemptions
     GROUP BY 1,2
   )
   SELECT to_char(days.day,'YYYY-MM-DD') AS date,
     coalesce(max(counts.total) FILTER (WHERE counts.site='PDD'),0)::int AS pdd,
     coalesce(max(counts.total) FILTER (WHERE counts.site='PS'),0)::int AS ps
   FROM days LEFT JOIN counts ON counts.day=days.day
   GROUP BY days.day ORDER BY days.day
  `,[period==='all',period==='all'?30:Number(period)]);
  res.setHeader('Cache-Control','no-store, private');
  return res.json(rows);
 }catch{
  return res.status(503).json({error:'Daily Goodie Bag redemptions unavailable'});
 }
});
postgresAdminRouter.get('/draws',async (req,res)=>{
  try {
    const limit=Math.min(500,Math.max(1,Number(req.query.limit)||50));
    const offset=Math.max(0,Math.min(1000000,Number(req.query.offset)||0));
    const {rows}=await getPool().query(`SELECT d.id,d.ticket_number AS "ticketNumber",
      COALESCE(p.nickname,CASE WHEN d.kiosk_id='STAFF_INPUT' THEN 'staff-input' END) AS "participantNickname",d.prize_id AS "prizeId",d.prize_name AS "prizeName",
      d.prize_tier AS "prizeTier",d.site,d.status,d.kiosk_id AS "kioskId",
      d.drawn_at AS "drawnAt",d.claimed_at AS "claimedAt",
      rev.classification AS "reviewLabel",rev.note AS "reviewNote"
      FROM draws d LEFT JOIN participants p ON p.id=d.participant_id
      LEFT JOIN draw_review_labels rev ON rev.draw_id=d.id
      ORDER BY d.drawn_at DESC,d.id DESC LIMIT $1 OFFSET $2`,[limit,offset]);
    res.json(rows);
  } catch {res.status(503).json({error:'Draw history unavailable'});}
});

/** Annotate draw history only; never undo awarded inventory, eligibility or voucher allocation. */
postgresAdminRouter.put('/draws/:id/review',async(req,res)=>{
  if(res.locals.admin.role!=='super_admin')return res.status(403).json({error:'Super admin required'});
  const {id}=req.params,{classification,note}=req.body||{};
  if(!/^[0-9a-f-]{36}$/i.test(id)||
    !(classification===null||classification==='test'||classification==='error')||
    typeof note!=='string'||note.length>500)
    return res.status(400).json({error:'Invalid draw review label'});
  try {
    const result=await withTransaction(async client=>{
      const existing=await client.query('SELECT id FROM draws WHERE id=$1',[id]);
      if(!existing.rowCount)return null;
      if(classification===null){
        await client.query('DELETE FROM draw_review_labels WHERE draw_id=$1',[id]);
      }else{
        await client.query(`INSERT INTO draw_review_labels(draw_id,classification,note,updated_by)
          VALUES($1,$2,$3,$4)
          ON CONFLICT(draw_id) DO UPDATE SET classification=EXCLUDED.classification,
            note=EXCLUDED.note,updated_by=EXCLUDED.updated_by,updated_at=now()`,
          [id,classification,note,res.locals.admin.email||'admin']);
      }
      return {id,classification,note:classification===null?'':note};
    });
    if(!result)return res.status(404).json({error:'Draw not found'});
    return res.json(result);
  }catch{return res.status(503).json({error:'Unable to update review label'});}
});

postgresAdminRouter.get('/settings',async (_req,res)=>{
  try {const {rows}=await getPool().query('SELECT * FROM kiosk_settings WHERE id=1');res.json(rows[0]||null);}
  catch {res.status(503).json({error:'Settings unavailable'});}
});
/** Change allocated starting stock while preserving all existing claims. */
postgresAdminRouter.post('/inventory/:id/:site/starting',async (req,res)=>{
  const {id,site}=req.params;
  const starting=req.body?.startingQuantity;
  if (!['PDD','PS'].includes(site)||!Number.isSafeInteger(starting)||starting<0||starting>1000000)
    return res.status(400).json({error:'Invalid starting inventory quantity'});
  const admin=res.locals.admin;
  if(admin.site_access!=='ALL'&&admin.site_access!==site)
    return res.status(403).json({error:'Site access denied'});
  try {
    const result=await withTransaction(async client=>{
      const existing=await client.query('SELECT allocated_quantity,remaining_quantity,claimed_quantity FROM site_inventory WHERE prize_id=$1 AND site=$2 FOR UPDATE',[id,site]);
      if(!existing.rowCount)return {notFound:true};
      const {allocated_quantity,remaining_quantity,claimed_quantity}=existing.rows[0];
      const claimed=Number(claimed_quantity);
      if(starting<claimed) return {belowClaimed:claimed};
      const newRemaining=starting-claimed;
      const updated=await client.query(`UPDATE site_inventory SET allocated_quantity=$3,remaining_quantity=$4,updated_at=now()
        WHERE prize_id=$1 AND site=$2 RETURNING *`,[id,site,starting,newRemaining]);
      if(starting!==Number(allocated_quantity)) {
        await client.query(`INSERT INTO inventory_adjustments
          (prize_id,site,previous_quantity,new_quantity,delta,reason,adjusted_by)
          VALUES($1,$2,$3,$4,$5,'manual_adjustment',$6)`,
          [id,site,Number(remaining_quantity),newRemaining,newRemaining-Number(remaining_quantity),admin.email]);
      }
      return {row:updated.rows[0]};
    });
    if('notFound' in result)return res.status(404).json({error:'Inventory item not found'});
    if('belowClaimed' in result)return res.status(409).json({error:'Starting quantity cannot be below already claimed units ('+result.belowClaimed+').'});
    return res.json(result.row);
  } catch {
    return res.status(503).json({error:'Starting inventory update unavailable'});
  }
});

postgresAdminRouter.post('/inventory/:id/:site/quantity',async (req,res)=>{
  const {id,site}=req.params;
  const remaining=req.body?.remainingQuantity;
  if (!['PDD','PS'].includes(site)||!Number.isSafeInteger(remaining)||remaining<0||remaining>1000000)
    return res.status(400).json({error:'Invalid inventory quantity'});
  const admin=res.locals.admin;
  if (admin.site_access!=='ALL'&&admin.site_access!==site) return res.status(403).json({error:'Site access denied'});
  try {
    const row=await withTransaction(async(client)=>{
      const old=await client.query('SELECT * FROM site_inventory WHERE prize_id=$1 AND site=$2 FOR UPDATE',[id,site]);
      if (!old.rowCount) return null;
      const previous=old.rows[0].remaining_quantity;
      const updated=await client.query(`UPDATE site_inventory SET remaining_quantity=$3,
        allocated_quantity=claimed_quantity+$3,updated_at=now()
        WHERE prize_id=$1 AND site=$2 RETURNING *`,[id,site,remaining]);
      await client.query(`INSERT INTO inventory_adjustments
        (prize_id,site,previous_quantity,new_quantity,delta,reason,adjusted_by)
        VALUES($1,$2,$3,$4,$5,'manual_adjustment',$6)`,
        [id,site,previous,remaining,remaining-previous,admin.email]);
      return updated.rows[0];
    });
    if (!row) return res.status(404).json({error:'Inventory item not found'});
    return res.json(row);
  } catch(e) {console.error('Inventory adjustment failed',e);return res.status(503).json({error:'Inventory update failed'});}
});

postgresAdminRouter.put('/settings',async (req,res)=>{
  const admin=res.locals.admin;
  if(admin.role!=='super_admin') return res.status(403).json({error:'Super admin required'});
  const b=req.body||{};
  if(typeof b.festivalName!=='string'||b.festivalName.trim().length<1||b.festivalName.length>120||
     typeof b.kioskActive!=='boolean'||!['PDD','PS'].includes(b.activeSite)||
     typeof b.welcomeMessage!=='string'||b.welcomeMessage.length>2000||
     typeof b.termsSummary!=='string'||b.termsSummary.length>4000||
     b.maxDrawsPerParticipant!==1)
    return res.status(400).json({error:'Invalid settings; maximum draws per participant must remain one'});
  try {
    const {rows}=await getPool().query(`UPDATE kiosk_settings
      SET festival_name=$1,kiosk_active=$2,active_site=$3,welcome_message=$4,
          terms_summary=$5,max_draws_per_participant=1,updated_at=now()
      WHERE id=1 RETURNING *`,
      [b.festivalName.trim(),b.kioskActive,b.activeSite,b.welcomeMessage,b.termsSummary]);
    return res.json(rows[0]);
  } catch {return res.status(503).json({error:'Settings update unavailable'});}
});

postgresAdminRouter.get('/dashboard-stats',async (_req,res)=>{
  try {
    const [drawCount,participantCount,today]=await Promise.all([
      getPool().query('SELECT count(*)::integer AS count FROM draws'),
      getPool().query('SELECT count(*)::integer AS count FROM participants'),
      getPool().query(`SELECT d.id,d.ticket_number AS "ticketNumber",
        p.nickname AS "participantNickname",d.prize_id AS "prizeId",
        d.prize_name AS "prizeName",d.prize_tier AS "prizeTier",d.site,d.status,
        d.kiosk_id AS "kioskId",d.drawn_at AS "drawnAt",d.claimed_at AS "claimedAt"
        FROM draws d JOIN participants p ON p.id=d.participant_id
        WHERE (d.drawn_at AT TIME ZONE 'Asia/Singapore')::date =
              (now() AT TIME ZONE 'Asia/Singapore')::date ORDER BY d.drawn_at DESC`)
    ]);
    return res.json({totalDraws:drawCount.rows[0].count,totalParticipants:participantCount.rows[0].count,todayDraws:today.rows});
  } catch {return res.status(503).json({error:'Dashboard statistics unavailable'});}
});

postgresAdminRouter.get('/participants',async (req,res)=>{
  try {
    const limit=Math.min(1000,Math.max(1,Number(req.query.limit)||500));
    const offset=Math.max(0,Math.min(1000000,Number(req.query.offset)||0));
    const {rows}=await getPool().query(`SELECT id,nickname,mobile_number AS "mobileNumber",
      site,created_at AS "createdAt" FROM participants ORDER BY created_at DESC,id DESC LIMIT $1 OFFSET $2`,[limit,offset]);
    return res.json(rows);
  } catch {return res.status(503).json({error:'Participants unavailable'});}
});
postgresAdminRouter.get('/inventory-adjustments',async (req,res)=>{
  try {
    const limit=Math.min(1000,Math.max(1,Number(req.query.limit)||500));
    const {rows}=await getPool().query(`SELECT a.id,a.prize_id AS "prizeId",p.name AS "prizeName",
      a.site,a.previous_quantity AS "previousQuantity",a.new_quantity AS "newQuantity",
      a.delta,a.reason,a.adjusted_by AS "adjustedByEmail",a.created_at AS "createdAt"
      FROM inventory_adjustments a JOIN prizes p ON p.id=a.prize_id
      ORDER BY a.created_at DESC LIMIT $1`,[limit]);
    return res.json(rows);
  } catch {return res.status(503).json({error:'Inventory audit unavailable'});}
});


postgresAdminRouter.patch('/prizes/:id',async(req,res)=>{
  if(res.locals.admin.role!=='super_admin')return res.status(403).json({error:'Super admin required'});
  const {name,description,tier,isActive,imageUrl,icon,probability}=req.body||{};
  if(name!==undefined&&(typeof name!=='string'||!name.trim()||name.length>120)||
     description!==undefined&&(typeof description!=='string'||description.length>2000)||
     tier!==undefined&&!['TOP','STANDARD'].includes(tier)||
     probability!==undefined&&!['low','normal','high'].includes(probability)||
     isActive!==undefined&&typeof isActive!=='boolean'||
     imageUrl!==undefined&&(typeof imageUrl!=='string'||imageUrl.length>2000000)||
     icon!==undefined&&(typeof icon!=='string'||icon.length>100))
    return res.status(400).json({error:'Invalid prize fields'});
  if(Object.keys(req.body||{}).some(k=>!['name','description','tier','isActive','imageUrl','icon','probability'].includes(k)))
    return res.status(400).json({error:'Unsupported prize field'});
  try{
    const result=await withTransaction(async client=>{
      const current=await client.query('SELECT * FROM prizes WHERE id=$1 FOR UPDATE',[req.params.id]);
      if(!current.rowCount)return null;
      const old=current.rows[0];
      const nextTier=tier??old.tier;
      const nextActive=isActive??old.is_active;
      if(nextTier==='TOP'&&nextActive){
        const other=await client.query("SELECT id FROM prizes WHERE tier='TOP' AND is_active=true AND id<>$1 LIMIT 1",[req.params.id]);
        if(other.rowCount)throw new Error('ONLY_ONE_TOP');
      }
      const updated=await client.query(`UPDATE prizes SET name=$2,description=$3,tier=$4,is_active=$5,
        image_url=$6,icon=$7,probability=$8,updated_at=now() WHERE id=$1 RETURNING *`,
        [req.params.id,name?.trim()??old.name,description??old.description,nextTier,nextActive,imageUrl??old.image_url,icon??old.icon,probability??old.probability]);
      return updated.rows[0];
    });
    return result?res.json(result):res.status(404).json({error:'Prize not found'});
  }catch(e){
    if(e instanceof Error&&e.message==='ONLY_ONE_TOP')return res.status(409).json({error:'Only one active TOP prize is allowed'});
    return res.status(503).json({error:'Prize update unavailable'});
  }
});
