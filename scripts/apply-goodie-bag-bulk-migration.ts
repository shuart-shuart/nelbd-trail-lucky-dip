import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {getPool} from '../src/server/postgres.ts';
async function main(){
 if(process.env.APPLY_NELBD_GOODIE_BAG_BULK_MIGRATION!=='YES')throw Error('Bulk migration not authorized');
 const pool=getPool();
 try{
  await pool.query(readFileSync(resolve(process.cwd(),'migrations/024_bulk_goodie_lucky_phone.sql'),'utf8'));
  console.log('NELBD_BULK_GOODIE_AND_PHONE_SCHEMA_READY');
 }finally{await pool.end();}
}
main().catch(e=>{console.error(e instanceof Error?e.message:'Migration failed');process.exitCode=1;});
