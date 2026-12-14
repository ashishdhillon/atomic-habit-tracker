import "dotenv/config";

import { hashPassword, verifyPassword } from "../../lib/auth/password";
import { registerSchema } from "../../lib/contracts/auth";
import { db } from "../../lib/db/client";

/**
 * Local account helper for manual and Playwright testing.
 *
 * Passwords are stored only as bcrypt hashes, so the plaintext of an account
 * can never be read back. `list` therefore checks each hash against the
 * password every local seeder uses and prints it when it still matches;
 * anything else is shown as "(custom)". Use `reset-password` to put an
 * account back on a password you know.
 *
 * Usage (normally via scripts/local-db.ps1):
 *   tsx scripts/local/accounts.ts list [email-filter|--all]
 *   tsx scripts/local/accounts.ts create <email> <password> [name]
 *   tsx scripts/local/accounts.ts reset-password <email|--all> <password>
 */

/** Password used by prisma/seed.ts and both local demo-data seeders. */
export const SEED_PASSWORD = "Atomicly1!";

/** Throwaway sign-ups created by e2e/helpers.ts; hidden from `list` by default. */
const E2E_EMAIL_SUFFIX = "@atomicly.test";

/**
 * Print local accounts with the password to sign in with. `filter` narrows by
 * email substring; "--all" also includes the throwaway E2E sign-ups.
 */
async function listAccounts(filter?: string) {
  const showAll = filter === "--all";
  const users = await db.user.findMany({
    where: filter && !showAll ? { email: { contains: filter.toLowerCase() } } : {},
    orderBy: { email: "asc" },
    select: {
      email: true,
      name: true,
      passwordHash: true,
      _count: { select: { habits: true, todos: true } },
    },
  });

  const visible = showAll || filter ? users : users.filter((user) => !user.email.endsWith(E2E_EMAIL_SUFFIX));
  const hidden = users.length - visible.length;

  // Seeders reuse one hash for every account they create, so checking each
  // distinct hash once keeps this fast even with hundreds of accounts.
  const seedMatch = new Map<string, Promise<boolean>>();
  const passwordFor = async (hash: string | null) => {
    if (!hash) return "(none)";
    if (!seedMatch.has(hash)) seedMatch.set(hash, verifyPassword(SEED_PASSWORD, hash));
    return (await seedMatch.get(hash)) ? SEED_PASSWORD : "(custom)";
  };

  const rows = await Promise.all(
    visible.map(async (user) => [
      user.email,
      await passwordFor(user.passwordHash),
      `${user._count.habits}`,
      `${user._count.todos}`,
      user.name ?? "",
    ]),
  );

  if (rows.length > 0) {
    const header = ["EMAIL", "PASSWORD", "HABITS", "TODOS", "NAME"];
    const widths = header.map((title, i) => Math.max(title.length, ...rows.map((row) => row[i].length)));
    for (const row of [header, ...rows]) {
      console.log(row.map((cell, i) => cell.padEnd(widths[i])).join("  ").trimEnd());
    }
  }

  console.log(`\n${rows.length} account(s) shown.`);
  if (hidden > 0) console.log(`${hidden} throwaway E2E account(s) (*${E2E_EMAIL_SUFFIX}) hidden; use "accounts list --all".`);
  if (users.length === 0) console.log("No matching accounts. Run: .\\scripts\\local-db.ps1 setup");
  console.log('"(custom)" = password was changed; set a known one with "accounts reset-password <email>".');
}
async function createAccount(email: string, password: string, name: string) {
  // Same rules as the register form, so a created account can always sign in.
  const parsed = registerSchema.safeParse({ email, password, name });
  if (!parsed.success) throw new Error(parsed.error.issues.map((issue) => issue.message).join(" "));
  const input = parsed.data;
  if (await db.user.findUnique({ where: { email: input.email }, select: { id: true } })) {
    throw new Error(`${input.email} already exists. Use "accounts reset-password" to change its password.`);
  }
  const passwordHash = await hashPassword(input.password);

  // Same defaults as createUserWithDefaults() in lib/repositories/users.ts
  // (server-only, so it can't be imported here): every real sign-up gets
  // preferences and an empty identity profile.
  await db.user.create({
    data: {
      email: input.email,
      name: input.name,
      passwordHash,
      preferences: { create: {} },
      identityProfile: { create: { statement: "", values: [] } },
    },
  });
  console.log(`Created ${input.email} / ${input.password}`);
}

async function resetPassword(target: string, password: string) {
  const passwordHash = await hashPassword(password);
  const where = target === "--all" ? {} : { email: target.trim().toLowerCase() };
  const result = await db.user.updateMany({ where, data: { passwordHash } });

  if (result.count === 0) {
    throw new Error(`No local account matches "${target}".`);
  }
  console.log(`Password set to ${password} for ${result.count} account(s).`);
}

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to manage accounts in production.");
  }

  const [command = "list", ...args] = process.argv.slice(2);
  switch (command) {
    case "list":
      return listAccounts(args[0]);
    case "create": {
      const [email, password, ...nameParts] = args;
      if (!email || !password) throw new Error("Usage: create <email> <password> [name]");
      return createAccount(email, password, nameParts.join(" ") || "Local Tester");
    }
    case "reset-password": {
      const [target, password = SEED_PASSWORD] = args;
      if (!target) throw new Error("Usage: reset-password <email|--all> [password]");
      return resetPassword(target, password);
    }
    default:
      throw new Error(`Unknown accounts command "${command}". Use list, create or reset-password.`);
  }
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
