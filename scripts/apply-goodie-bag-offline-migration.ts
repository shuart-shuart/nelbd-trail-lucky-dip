import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {getPool} from '../src/server/postgres.ts';
async function main(){
 if(process.env.APPLY_NELBD_GOODIE_BAG_OFFLINE_MIGRATION!=='YES')
  throw Error('Goodie Bag offline migration not authorized');
 const pool=getPool();
 try{
  await pool.query(readFileSync(resolve(process.cwd(),'migrations/023_goodie_bag_offline_and_phone_corrections.sql'),'utf8'));
  console.log('NELBD_GOODIE_BAG_OFFLINE_SCHEMA_READY');
 }finally{await pool.end();}
}
main().catch(e=>{console.error(e instanceof Error?e.message:'Migration failed');process.exitCode=1;});
