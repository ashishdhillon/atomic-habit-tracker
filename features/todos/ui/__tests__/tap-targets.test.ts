import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Every control in the todos views must be at least 44px tall and wide where
 * it is tapped (design-system/atomicly/MASTER.md). Small icons may stay small
 * as long as the area that reacts to a tap is 44px. These tests read the
 * stylesheets and check the declared sizes of each rule.
 */

const UI_DIR = path.resolve(__dirname, "..");

/** The declarations inside the first `selector { ... }` rule of a stylesheet. */
function rule(file: string, selector: string): string {
  const css = readFileSync(path.join(UI_DIR, file), "utf8");
  const start = css.indexOf(`${selector} {`);
  if (start === -1) throw new Error(`${selector} not found in ${file}`);
  return css.slice(start, css.indexOf("}", start));
}

describe("todos tap targets", () => {
  it("makes the Move to button at least 44px tall", () => {
    // Given / When: the trigger rule of the Move to menu
    const trigger = rule("dnd/MoveMenu.module.css", ".trigger");
    // Then
    expect(trigger).toMatch(/min-height:\s*44px/);
  });

  it("makes each Move to menu choice at least 44px tall", () => {
    // Given / When: the menu item rule
    const item = rule("dnd/MoveMenu.module.css", ".item");
    // Then
    expect(item).toMatch(/min-height:\s*44px/);
  });
});