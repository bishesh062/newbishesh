/**
 * Adds clearly labelled demonstration data to a development database.
 *
 *   npm run seed -w server              add demo data (refuses if it already exists)
 *   npm run seed -w server -- --reset   remove earlier demo data first
 *   npm run seed -w server -- --remove  only remove demo data
 *
 * Refuses to run when NODE_ENV=production, and against a database that is not on this machine
 * unless --allow-remote is given. Demo accounts share one password: SEED_PASSWORD if set,
 * otherwise a random one printed at the end. No administrator is created (npm run create-admin).
 * What is created, and the rules it follows: src/seed/demoData.js.
 */
import crypto from 'node:crypto';
import { parseArgs } from 'node:util';
import { env } from '../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { isLocalMongoUri, removeDemoData, seedDemoData } from '../src/seed/demoData.js';

const { values } = parseArgs({
  options: {
    reset: { type: 'boolean', default: false },
    remove: { type: 'boolean', default: false },
    'allow-remote': { type: 'boolean', default: false },
  },
});

async function main() {
  if (env.isProduction) throw new Error('Refusing to add demonstration data: NODE_ENV is production.');
  if (!isLocalMongoUri(env.MONGODB_URI) && !values['allow-remote']) {
    throw new Error('MONGODB_URI is not on this machine. Re-run with --allow-remote if this really is a development database.');
  }
  await connectDatabase();
  try {
    if (values.reset || values.remove) {
      const removed = await removeDemoData();
      console.log(`Removed demo data: ${removed.users} accounts, ${removed.organizations} organizations, ${removed.medicines} medicines.`);
      if (values.remove) return;
    }
    const password = process.env.SEED_PASSWORD || `Demo-${crypto.randomBytes(6).toString('base64url')}-7a`;
    const result = await seedDemoData({ password });
    console.log('\nDemonstration data added (every record is marked "Demo data" in the app):');
    for (const a of result.accounts) console.log(`  ${a.role.padEnd(52)} ${a.email}`);
    console.log(`\nPassword for every demo account: ${password}`);
    console.log('These accounts exist only in this development database. No administrator was created.');
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
