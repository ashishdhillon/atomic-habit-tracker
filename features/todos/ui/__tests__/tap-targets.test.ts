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

  it("gives the small drag handle an invisible 44px square to grab", () => {
    // Given / When: the handle and its hit-area pseudo-element
    const handle = rule("dnd/TodoCard.module.css", ".handle");
    const hitArea = rule("dnd/TodoCard.module.css", ".handle::before");
    // Then: the icon stays small, but the area that reacts to a tap is 44px square around it
    expect(handle).toMatch(/width:\s*24px/);
    expect(handle).toMatch(/position:\s*relative/);
    expect(hitArea).toMatch(/position:\s*absolute/);
    expect(hitArea).toMatch(/width:\s*44px/);
    expect(hitArea).toMatch(/height:\s*44px/);
  });

  it("wraps the 20px tick box in a 44px tap area", () => {
    // Given / When: the list row's tick box and its wrapper
    const box = rule("todos/TodoRow.module.css", ".check");
    const hitArea = rule("todos/TodoRow.module.css", ".checkHit");
    // Then
    expect(box).toMatch(/width:\s*20px/);
    expect(hitArea).toMatch(/width:\s*44px/);
    expect(hitArea).toMatch(/height:\s*44px/);
  });
});