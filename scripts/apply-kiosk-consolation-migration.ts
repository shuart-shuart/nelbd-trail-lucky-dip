import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {getPool} from '../src/server/postgres.ts';
async function main(){
 if(process.env.APPLY_NELBD_KIOSK_CONSOLATION_MIGRATION!=='YES')
  throw Error('Kiosk consolation migration not authorized');
 const pool=getPool();
 try{
  await pool.query(readFileSync(resolve(process.cwd(),'migrations/026_kiosk_merch_consolation_1_or_2.sql'),'utf8'));
  console.log('NELBD_KIOSK_CONSOLATION_SCHEMA_READY');
 }finally{await pool.end();}
}
main().catch(e=>{console.error(e instanceof Error?e.message:'Kiosk consolation migration failed');process.exitCode=1;});
