import "dotenv/config";
import { prisma, isDatabaseConfigured } from "../src/prisma.js";
import { hashPassword } from "../src/authService.js";

/**
 * Prepares MongoDB indexes and default system settings without inserting any dummy data.
 * Optionally bootstraps a Super Admin account ONLY if ADMIN_USERNAME and ADMIN_PASSWORD
 * are explicitly provided in the environment.
 */
async function main() {
  if (!isDatabaseConfigured()) {
    throw new Error("DATABASE_URL (or MONGODB_URI) must be set before running seed.");
  }

  await prisma.$runCommandRaw({ ping: 1 });
  await prisma.setting.upsert({
    where: { singleton: "system" },
    update: {},
    create: { singleton: "system" },
  });

  const envUser = String(process.env.ADMIN_USERNAME || "").trim();
  const envPass = String(process.env.ADMIN_PASSWORD || "").trim();
  if (envUser && envPass) {
    if (envPass.length < 8) {
      throw new Error("ADMIN_PASSWORD must be at least 8 characters.");
    }
    await prisma.admin.upsert({
      where: { username: envUser },
      update: { password: hashPassword(envPass), role: "Super Admin" },
      create: {
        name: "System Administrator",
        username: envUser,
        password: hashPassword(envPass),
        role: "Super Admin",
      },
    });
    console.log(`Bootstrapped Super Admin account: ${envUser}`);
  }

  console.log("MongoDB indexes and default settings are ready. No dummy data was inserted.");
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error(error.message || error);
    await prisma.$disconnect();
    process.exit(1);
  });
