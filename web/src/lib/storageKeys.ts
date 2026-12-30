/**
 * The project was renamed from "Go Academy" to "Design with Machines Lab", and its
 * localStorage keys moved from the `go-academy:` prefix to `dwm-lab:`. This moves a
 * learner's saved data to the new key once, so nobody loses progress, and returns
 * the new key for use as a zustand `persist` name.
 */
export function renamedKey(oldKey: string, newKey: string): string {
  try {
    if (localStorage.getItem(newKey) === null) {
      const old = localStorage.getItem(oldKey)
      if (old !== null) {
        localStorage.setItem(newKey, old)
        localStorage.removeItem(oldKey)
      }
    }
  } catch {
    // No localStorage (Node scripts) or storage blocked: nothing to move.
  }
  return newKey
}
