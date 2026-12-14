import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(testDir, "../..");
const scriptPath = resolve(repoRoot, "scripts/local-db.ps1");

/**
 * Runs local-db.ps1 with `docker` and `npx` replaced by stubs that only log
 * their arguments (plus the env vars the script is expected to set), so we can
 * assert what the script dispatches without touching Docker or a database.
 */
function runWithStubs(args: string[]) {
  const tempDir = mkdtempSync(join(tmpdir(), "atomicly-local-db-"));
  const logPath = join(tempDir, "commands.log");
  writeFileSync(join(tempDir, "docker.cmd"), '@echo off\r\necho docker:%*>>"%ATOMICLY_TEST_LOG%"\r\nexit /b 0\r\n');
  writeFileSync(
    join(tempDir, "npx.cmd"),
    [
      "@echo off",
      'echo npx:%*>>"%ATOMICLY_TEST_LOG%"',
      'echo env:%ATOMICLY_HISTORY_USERS%^|%ATOMICLY_HISTORY_HABITS%^|%ATOMICLY_HISTORY_DAYS%^|%RATE_LIMIT_DISABLED%>>"%ATOMICLY_TEST_LOG%"',
      "exit /b 0",
      "",
    ].join("\r\n"),
  );

  const result = spawnSync(
    "powershell",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", scriptPath, ...args],
    {
      cwd: repoRoot,
      encoding: "utf8",
      input: "",
      env: {
        ...process.env,
        PATH: `${tempDir};${process.env.PATH ?? ""}`,
        DATABASE_URL: "postgresql://postgres:postgres@localhost:55432/atomicly?schema=public",
        NODE_ENV: "development",
        ATOMICLY_TEST_LOG: logPath,
      },
    },
  );
  expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
  return readFileSync(logPath, "utf8").split(/\r?\n/).filter(Boolean);
}

describe.skipIf(process.platform !== "win32")("scripts/local-db.ps1", () => {
  it("runs the fake-history seeder with positional counts passed as env vars", () => {
    // Given the npm-style positional form "fake-history <users> <habits> <days>"
    const log = runWithStubs(["fake-history", "1", "2", "10"]);

    // Then Postgres is started, and the real seeder file runs with those counts
    expect(log).toContain("docker:compose up -d --wait postgres");
    const seedIndex = log.indexOf("npx:tsx scripts/local/seed-fake-history.ts");
    expect(seedIndex).toBeGreaterThan(-1);
    expect(log[seedIndex + 1]).toBe("env:1|2|10|");
  });

  it("forwards accounts sub-commands to the accounts CLI", () => {
    // When resetting every account back to the seed password
    const log = runWithStubs(["accounts", "reset-password", "--all"]);

    // Then the flag reaches accounts.ts untouched (not eaten by PowerShell)
    expect(log).toContain("npx:tsx scripts/local/accounts.ts reset-password --all");
  });

  it("prepares a clean dev user, then runs Playwright with extra args and rate limiting off", () => {
    // When running a focused E2E spec
    const log = runWithStubs(["e2e", "e2e/todos.spec.ts", "--project=chromium"]);

    // Then migrations, the dev-user reset and Playwright run in that order
    const migrate = log.indexOf("npx:prisma migrate deploy");
    const reset = log.indexOf("npx:tsx prisma/reset-dev-data.ts");
    const playwright = log.indexOf("npx:playwright test e2e/todos.spec.ts --project=chromium");
    expect(migrate).toBeGreaterThan(-1);
    expect(reset).toBeGreaterThan(migrate);
    expect(playwright).toBeGreaterThan(reset);
    // And the app Playwright starts cannot rate-limit repeated sign-ins
    expect(log[playwright + 1]).toBe("env:|||true");
  });
});
