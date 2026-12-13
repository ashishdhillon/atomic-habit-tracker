/**
 * features/todos/ui — client views for /todos. The page view (list, board and week tabs) and its editor;
 * route files stay thin and render these.
 *
 * The sibling package.json declares this folder side-effect free (except
 * CSS) so each route only bundles the view it imports, not the whole barrel.
 */
export { TodosView } from "./todos/TodosView";