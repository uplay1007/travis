import type { Layout } from '../../types/schema'

/** Bounds in diagram coordinates, using the new positions before React Flow renders them. */
export function layoutBounds(positions: Layout['positions'], sizes: Map<string, { width: number; height: number }>) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
  for (const [name, { x, y }] of Object.entries(positions)) {
    const size = sizes.get(name)!
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x + size.width)
    bottom = Math.max(bottom, y + size.height)
  }
  if (left === Infinity) return { x: 0, y: 0, width: 0, height: 0 }
  return { x: left, y: top, width: right - left, height: bottom - top }
}
