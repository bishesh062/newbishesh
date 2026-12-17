/**
 * Creates the database indexes the models declare. Run it on every deployment, before the new
 * version starts, when production runs with MONGODB_AUTO_INDEX=false (recommended: building
 * indexes at start-up can slow the first requests on a large database).
 *
 *   npm run db:indexes -w server
 *
 * It only creates missing indexes. Indexes in the database that no model declares are listed but
 * never dropped: drop them by hand after checking nothing uses them.
 */
import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { loadModels } from '../src/config/models.js';

async function main() {
  await connectDatabase();
  try {
    await loadModels();
    let extras = 0;
    for (const model of Object.values(mongoose.models)) {
      await model.createCollection().catch(() => {});
      await model.createIndexes();
      const { toDrop } = await model.diffIndexes();
      console.log(`${model.collection.name.padEnd(28)} ${Object.keys(model.schema.indexes()).length + 1} declared${toDrop.length ? `, not declared: ${toDrop.join(', ')}` : ''}`);
      extras += toDrop.length;
    }
    console.log(extras ? `\nDone. ${extras} index(es) exist that no model declares (left in place).` : '\nDone. All declared indexes exist.');
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
