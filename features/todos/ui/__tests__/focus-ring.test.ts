import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * `--focus-ring` (app/styles/tokens.css) is a box-shadow value: two rings
 * stacked as shadows. Used inside `outline` it is invalid CSS, the browser
 * drops the rule and keyboard users see no focus at all. This test reads every
 * todos stylesheet and checks the token is only ever used as a box-shadow.
 */

const TODOS_DIR = path.resolve(__dirname, "../..");

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return cssFiles(full);
    return name.endsWith(".css") ? [full] : [];
  });
}

describe("todos focus styles", () => {
  it("uses the focus ring token only as a box-shadow, so keyboard focus is visible", () => {
    // Given: every stylesheet in the todos feature
    const files = cssFiles(TODOS_DIR);
    expect(files.length).toBeGreaterThan(0);

    // When: we collect each declaration that mentions the focus ring token
    const misuses = files.flatMap((file) =>
      readFileSync(file, "utf8")
        .split(/\r?\n/)
        .filter((line) => line.includes("var(--focus-ring)") && !/^\s*box-shadow\s*:/.test(line))
        .map((line) => `${path.relative(TODOS_DIR, file)}: ${line.trim()}`),
    );

    // Then: none of them is an outline (or any other property)
    expect(misuses).toEqual([]);
  });
});
