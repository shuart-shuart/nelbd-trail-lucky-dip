import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {getPool} from '../src/server/postgres.ts';
async function main(){
 if(process.env.APPLY_NELBD_CONSOLATION_GRAB10_MIGRATION!=='YES')throw Error('Consolation Grab migration not authorized');
 const pool=getPool();
 try{
  await pool.query(readFileSync(resolve(process.cwd(),'migrations/027_kiosk_three_merch_grab10_email.sql'),'utf8'));
  await pool.query(readFileSync(resolve(process.cwd(),'migrations/029_kiosk_grab_only_consolation.sql'),'utf8'));
  console.log('NELBD_THREE_MERCH_GRAB10_SCHEMA_READY');
 }finally{await pool.end();}
}
main().catch(e=>{console.error(e instanceof Error?e.message:'Consolation migration failed');process.exitCode=1;});
