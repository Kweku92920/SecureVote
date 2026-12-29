/**
 * One-time database index migration script.
 * Run during deployment/CI (`npm run db:indexes`) so serverless cold starts
 * never trigger dozens of createIndex() calls on the first live user request.
 */

import "dotenv/config";
import { ensureDatabaseIndexes, isDatabaseConfigured, closeDatabaseConnection } from "./prisma.js";

const run = async () => {
  if (!isDatabaseConfigured()) {
    console.log("No DATABASE_URL/MONGODB_URI configured — skipping index creation.");
    return;
  }
  const startedAt = Date.now();
  await ensureDatabaseIndexes({ force: true });
  console.log(`Database indexes verified in ${Date.now() - startedAt} ms.`);
};

run()
  .catch((err) => {
    console.error("Failed to ensure database indexes:", err?.message || err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDatabaseConnection().catch(() => {});
  });
