import {Router} from 'express';
import {getPool,withTransaction} from './postgres.ts';

export const luckyDipCorrectionsRouter=Router();
const normalize=(v:unknown):string|null=>{
 if(typeof v!=='string'||v.length>32)return null;
 const x=v.replace(/[\s()-]/g,'');
 const value=x.startsWith('+65')?x:x.startsWith('65')&&x.length===10?'+'+x:'+65'+x;
 return /^\+65[89][0-9]{7}$/.test(value)?value:null;
};
luckyDipCorrectionsRouter.use((_req,res,next)=>{
 res.setHeader('Cache-Control','private,no-store');
 if(res.locals.admin?.role!=='super_admin')return res.status(403).json({error:'Super-admin required'});
 next();
});
// Search by a verified ticket OR an exact Singapore handphone number.
// Super-admin authentication is required by router middleware above.
luckyDipCorrectionsRouter.post('/lookup',async(req,res)=>{
 const ticket=typeof req.body?.ticketNumber==='string'?req.body.ticketNumber.trim().toUpperCase():'';
 const hasPhone=typeof req.body?.mobileNumber==='string'&&req.body.mobileNumber.trim().length>0;
 const phone=hasPhone?normalize(req.body.mobileNumber):null;
 if(hasPhone&&!phone)return res.status(400).json({error:'Enter a valid Singapore mobile number'});
 if(!hasPhone&&!/^NELBD-(PDD|PS)-[0-9]{6}$/.test(ticket))
  return res.status(400).json({error:'Enter a Lucky Dip ticket number or Singapore handphone number'});
 try{
  const {rows}=await getPool().query(`SELECT p.id AS "participantId",p.nickname,p.mobile_number AS "mobileNumber",
    d.ticket_number AS "ticketNumber",d.site,d.prize_name AS "prizeName"
    FROM participants p JOIN draws d ON d.participant_id=p.id
    WHERE ${hasPhone?'p.mobile_number=$1':'d.ticket_number=$1'}
    ORDER BY d.drawn_at DESC LIMIT 1`,[hasPhone?phone:ticket]);
  if(!rows.length)return res.status(404).json({error:hasPhone?'No Lucky Dip participant found for this handphone number':'No Lucky Dip participant found for this ticket'});
  return res.json(rows[0]);
 }catch{return res.status(503).json({error:'Participant lookup unavailable'});}
});
luckyDipCorrectionsRouter.post('/correct-phone',async(req,res)=>{
 const ticket=typeof req.body?.ticketNumber==='string'?req.body.ticketNumber.trim().toUpperCase():'';
 const oldPhone=normalize(req.body?.oldMobile),newPhone=normalize(req.body?.newMobile);
 const reason=typeof req.body?.reason==='string'?req.body.reason.trim():'';
 if(!/^NELBD-(PDD|PS)-[0-9]{6}$/.test(ticket)||!oldPhone||!newPhone||oldPhone===newPhone||
    !reason||reason.length>500||req.body?.confirmed!==true)
  return res.status(400).json({error:'Provide ticket, original phone, different valid phone and correction reason'});
 try{
  const output=await withTransaction(async c=>{
   // Coordinate with Goodie Bag edits and existing participant uniqueness checks.
   await c.query('SELECT pg_advisory_xact_lock($1)',[7102027]);
   const {rows}=await c.query(`SELECT p.id,p.mobile_number AS old
      FROM participants p JOIN draws d ON d.participant_id=p.id
      WHERE d.ticket_number=$1 FOR UPDATE OF p`,[ticket]);
   if(!rows.length)throw Error('NOT_FOUND');
   if(rows[0].old!==oldPhone)throw Error('OLD_MISMATCH');
   const inUse=await c.query(`SELECT 1 FROM participants WHERE mobile_number=$1
      UNION ALL SELECT 1 FROM goodie_bag_offline_handovers WHERE mobile_number=$1 UNION ALL SELECT 1 FROM goodie_bag_merch_consolations WHERE mobile_number=$1 LIMIT 1`,[newPhone]);
   if(inUse.rowCount)throw Error('PHONE_IN_USE');
   await c.query('UPDATE participants SET mobile_number=$2 WHERE id=$1',[rows[0].id,newPhone]);
   await c.query('UPDATE goodie_bag_merch_consolations SET mobile_number=$2 WHERE draw_id IN (SELECT id FROM draws WHERE participant_id=$1)',[rows[0].id,newPhone]);
   await c.query(`INSERT INTO lucky_dip_phone_change_audit
     (participant_id,ticket_number,old_mobile,new_mobile,changed_by,reason)
     VALUES($1,$2,$3,$4,$5,$6)`,[rows[0].id,ticket,oldPhone,newPhone,res.locals.admin.email,reason]);
   return {updated:true,ticketNumber:ticket};
  });
  return res.json(output);
 }catch(e){
  const error=e instanceof Error?e.message:'';
  if(error==='NOT_FOUND')return res.status(404).json({error:'Ticket not found'});
  if(error==='OLD_MISMATCH')return res.status(409).json({error:'Saved phone has changed. Look up the ticket again'});
  if(error==='PHONE_IN_USE'||error==='23505')return res.status(409).json({error:'New phone is already registered. No changes saved'});
  return res.status(503).json({error:'Unable to correct phone. Check current participant details before retrying'});
 }
});
luckyDipCorrectionsRouter.get('/audit',async(_req,res)=>{
 try{
  const {rows}=await getPool().query(`SELECT ticket_number AS "ticketNumber",old_mobile AS "oldMobile",
   new_mobile AS "newMobile",changed_by AS "changedBy",reason,changed_at AS "changedAt"
   FROM lucky_dip_phone_change_audit ORDER BY changed_at DESC LIMIT 100`);
  return res.json(rows);
 }catch{return res.status(503).json({error:'Phone correction audit unavailable'});}
});
