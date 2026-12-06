/**
 * Render-compatible one-time migration entrypoint. The default path simply starts
 * the existing server; migrations run only when explicitly authorized.
 * Once the migration deploy succeeds, remove APPLY_NELBD_MIGRATIONS from Render.
 */
import { spawn } from 'node:child_process';

function run(args: string[]): Promise<void> {
  return new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,['--import','tsx',...args],{stdio:'inherit',env:process.env});
    child.once('error',reject);
    child.once('exit',(code,signal)=>code===0?resolve():reject(new Error(`Process failed: ${code??signal}`)));
  });
}
async function main() {
  if (process.env.APPLY_NELBD_MIGRATIONS === 'YES') {
    console.log('Explicitly authorized PostgreSQL migration starting.');
    await run(['scripts/apply-postgres-migrations.ts']);
    console.log('PostgreSQL migration completed. Starting server.');
  }
  if (process.env.APPLY_NELBD_QUEST_MIGRATIONS === 'YES') {
    console.log('Explicitly authorized Quest-only schema migration starting.');
    await run(['scripts/apply-quest-migrations.ts']);
    console.log('Quest schema verified. Starting existing app.');
  }
  if (process.env.APPLY_NELBD_EZLINK_MIGRATIONS === 'YES') {
    console.log('Explicitly authorized isolated ez-link migration starting.');
    await run(['scripts/apply-ezlink-migrations.ts']);
    console.log('ez-link schema verified.');
  }
  if (process.env.APPLY_NELBD_GOODIE_BAG_MIGRATION === 'YES') {
    console.log('Explicitly authorized Goodie Bag-only migration starting.');
    await run(['scripts/apply-goodie-bag-migration.ts']);
    console.log('Goodie Bag stock initialized; historical ez-link inventory unchanged.');
  }
  if (process.env.APPLY_NELBD_EZLINK_LUCKY_DIP_MIGRATION === 'YES') {
    console.log('Explicitly authorized 440-card ez-link Lucky Dip conversion starting.');
    await run(['scripts/apply-ezlink-lucky-dip-migration.ts']);
    console.log('ez-link Lucky Dip physical stock conversion checked.');
  }
  if (process.env.APPLY_NELBD_DAILY_REPORT_MIGRATION === 'YES') {
    console.log('Explicitly authorized daily report ledger migration starting.');
    await run(['scripts/apply-daily-report-migration.ts']);
  }
  if (process.env.APPLY_NELBD_GRAB_STAFF_MIGRATION === 'YES') {
    console.log('Explicit Grab staff contact migration requested.');
    await run(['scripts/apply-grab-staff-migration.ts']);
  }
  if (process.env.APPLY_NELBD_GOODIE_BAG_OFFLINE_MIGRATION === 'YES') {
    console.log('Explicit Goodie Bag offline handover migration requested.');
    await run(['scripts/apply-goodie-bag-offline-migration.ts']);
  }
  if (process.env.APPLY_NELBD_GOODIE_BAG_BULK_MIGRATION === 'YES') {
    console.log('Explicit Goodie Bag bulk and Lucky Dip corrections migration requested.');
    await run(['scripts/apply-goodie-bag-bulk-migration.ts']);
  }
  if (process.env.APPLY_NELBD_GOODIE_BAG_CONSOLATION_MIGRATION === 'YES') {
    console.log('Explicit Goodie Bag consolation schema migration requested.');
    await run(['scripts/apply-goodie-bag-consolation-migration.ts']);
  }
  if (process.env.APPLY_NELBD_KIOSK_CONSOLATION_MIGRATION === 'YES') {
    console.log('Explicit kiosk 17-stamp merchandise migration requested.');
    await run(['scripts/apply-kiosk-consolation-migration.ts']);
  }
  if (process.env.APPLY_NELBD_CONSOLATION_GRAB10_MIGRATION === 'YES') {
    console.log('Explicit three-merch Grab $10 consolation migration requested.');
    await run(['scripts/apply-consolation-grab10-migration.ts']);
  }
  if (process.env.APPLY_NELBD_GRAB_AWAITING_RECOVERY_MIGRATION === 'YES') {
    console.log('Explicit Grab awaiting-email recovery audit migration requested.');
    await run(['scripts/apply-grab-awaiting-recovery-migration.ts']);
  }
  if (process.env.CONFIRM_NELBD_ADMIN_BOOTSTRAP === 'YES') {
    console.log('One-time PostgreSQL administrator bootstrap requested.');
    await run(['scripts/bootstrap-postgres-admin.ts']);
    console.log('Administrator bootstrap completed.');
  }
  await run(['server.ts']);
}
main().catch(error=>{console.error(error);process.exitCode=1;});
