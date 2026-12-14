import { expect, test, type Page } from "@playwright/test";

import { registerUser, seedHabit, unique } from "./helpers";

/**
 * Todos journey (openspec change `add-todos`): a todo that supports a habit
 * and an identity is quick-added by title, linked in the editor, moved on the Board with the
 * "Move to..." menu (the no-drag path), and completed. Finishing it earns
 * pet food and counts as a "todo done" for its identity.
 *
 * The test registers its own brand-new user so the food pool and identity
 * counts start from zero and nothing leaks between tests or projects.
 */
test.use({ storageState: { cookies: [], origins: [] } });

/** Open /todos fresh from the server and switch to the given view tab. */
async function openTodosView(page: Page, view: "List" | "Board") {
  await page.goto("/todos");
  await expect(page.getByRole("heading", { level: 1, name: "Todos" })).toBeVisible();
  await page.getByRole("tab", { name: view }).click();
}

test.describe("todos", () => {
  test("a todo linked to a habit is moved on the board, completed, and feeds the pet and identity", async ({
    page,
  }) => {
    // Given: a new user with one habit voting for "a runner" and no todos
    await registerUser(page, { prefix: "todos" });
    const habit = unique("Run a mile");
    await seedHabit(page, habit, "a runner");
    await page.goto("/todos");
    await expect(page.getByRole("heading", { name: "No todos yet" })).toBeVisible();

    // When: they quick-add a todo by typing just its title and pressing Enter
    const title = unique("Lay out running shoes");
    const quickAdd = page.getByRole("textbox", { name: "New todo title" });
    await quickAdd.fill(title);
    await quickAdd.press("Enter");

    // Then: it is saved (its actions unlock once the server returns it)
    const row = page.getByRole("listitem").filter({ hasText: title });
    await expect(row.getByRole("button", { name: `Edit "${title}"` })).toBeEnabled();

    // When: they open Edit and link the habit and its identity
    await row.getByRole("button", { name: `Edit "${title}"` }).click();
    const editor = page.getByRole("dialog", { name: "Edit todo" });
    await expect(editor).toBeVisible();
    await editor.getByRole("checkbox", { name: habit }).check();
    await editor.getByRole("checkbox", { name: "I am a runner" }).check();
    await editor.getByRole("button", { name: "Save changes" }).click();

    // Then: the editor closes and the List shows the todo with its habit and identity
    await expect(editor).toBeHidden();
    await expect(row).toContainText(habit);
    await expect(row).toContainText("I am a runner");
    await expect(row.getByRole("checkbox", { name: `Mark "${title}" as done` })).toBeEnabled();

    // When: they open the Board and move it to Doing with the "Move to..." menu
    await page.getByRole("tab", { name: "Board" }).click();
    const toDo = page.getByRole("region", { name: "To do", exact: true });
    await expect(toDo).toContainText(title);
    await toDo.getByRole("button", { name: `Move "${title}" to` }).click();
    await page.getByRole("menu", { name: `Move "${title}" to` }).getByRole("menuitem", { name: "Doing" }).click();

    // Then: the card is in Doing, also once the page is reloaded from the server
    const doing = page.getByRole("region", { name: "Doing", exact: true });
    await expect(doing).toContainText(title);
    await expect(toDo).not.toContainText(title);
    await expect(async () => {
      await openTodosView(page, "Board");
      await expect(page.getByRole("region", { name: "Doing", exact: true })).toContainText(title, { timeout: 2_000 });
    }).toPass();

    // When: they tick it off in the List
    await page.getByRole("tab", { name: "List" }).click();
    await page.getByRole("checkbox", { name: `Mark "${title}" as done` }).click();

    // Then: it leaves the open sections, and stays done after a reload
    await expect(page.getByRole("checkbox", { name: `Mark "${title}" as done` })).toHaveCount(0);
    await expect(async () => {
      await openTodosView(page, "List");
      await expect(page.getByText(/^Done\s*1$/)).toBeVisible({ timeout: 2_000 });
    }).toPass();

    // And: the pet page shows the food earned by finishing the todo
    await page.goto("/pet");
    await expect(page.getByRole("region", { name: "Food available today" })).toContainText(
      /^\s*1\s*Food available today/,
    );

    // And: the identity's Progress card counts one todo done without adding votes
    await page.goto("/identity");
    await page.getByRole("tab", { name: "Progress" }).click();
    const card = page.getByRole("region", { name: "I am a runner" });
    await expect(card).toContainText("1 todo done");
    await expect(card).toContainText("0 votes");
  });
});
