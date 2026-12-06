import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {getPool} from '../src/server/postgres.ts';

async function main(){
 if(process.env.APPLY_NELBD_GRAB_AWAITING_RECOVERY_MIGRATION!=='YES')
  throw Error('Grab awaiting email recovery migration not authorized');
 const pool=getPool();
 try{
  await pool.query(readFileSync(resolve(process.cwd(),'migrations/028_grab_awaiting_email_recovery.sql'),'utf8'));
  console.log('NELBD_GRAB_AWAITING_RECOVERY_SCHEMA_READY');
 }finally{await pool.end();}
}
main().catch(e=>{console.error(e instanceof Error?e.message:'Grab recovery migration failed');process.exitCode=1;});
