// Keep traversal order deterministic while giving input and rendering a turn
// between expensive module transforms and ZIP chunks.
export function createYieldPoint() {
  let start = performance.now()
  return async () => {
    if (performance.now() - start < 12) return
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    start = performance.now()
  }
}
