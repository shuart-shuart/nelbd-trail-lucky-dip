import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {getPool} from '../src/server/postgres.ts';
async function main(){
 if(process.env.APPLY_NELBD_GOODIE_BAG_CONSOLATION_MIGRATION!=='YES')throw Error('Consolation migration not authorized');
 const pool=getPool();
 try{
  await pool.query(readFileSync(resolve(process.cwd(),'migrations/025_goodie_bag_merch_consolations.sql'),'utf8'));
  console.log('NELBD_GOODIE_BAG_CONSOLATION_SCHEMA_READY');
 }finally{await pool.end();}
}
main().catch(e=>{console.error(e instanceof Error?e.message:'Consolation migration failed');process.exitCode=1;});
