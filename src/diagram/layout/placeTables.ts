import type { Layout } from '../../types/schema'
import { SIDE_GAP_CLEARANCE } from '../spacing'
import { resolveOverlaps, type Rect } from './separateNodes'

type Positions = Layout['positions']
type SizeOf = (id: string) => { width: number; height: number }

export function placeAddedTables(
  existingNames: string[],
  existingPositions: Positions,
  newPositions: Positions,
  newNames: string[],
  heights: Record<string, number>,
  sizeOf: SizeOf,
): Positions {
  const rects = new Map<string, Rect>()
  let right = -Infinity
  let top = Infinity
  for (const name of existingNames) {
    const position = existingPositions[name]
    if (!position) continue
    const { width, height } = sizeOf(name)
    rects.set(name, { ...position, w: width, h: height })
    right = Math.max(right, position.x + width)
    top = Math.min(top, position.y)
  }

  const offsetX = rects.size ? right + 200 : 0
  const offsetY = rects.size ? top : 0
  for (const name of newNames) {
    const p = newPositions[name]
    if (!p) continue
    rects.set(name, { x: p.x + offsetX, y: p.y + offsetY, w: 280, h: heights[name] ?? 160 })
  }

  const resolved = resolveOverlaps(rects, new Set(existingNames))
  const positions = { ...existingPositions }
  for (const name of newNames) {
    const p = resolved.get(name)
    if (p) positions[name] = p
  }
  return positions
}

export function placeNewTable(
  name: string, savedPositions: Positions,
  nodes: { id: string; position: { x: number; y: number } }[], sizeOf: SizeOf,
) {
  const positions = { ...savedPositions }
  let rightmost: { id: string; right: number; y: number } | undefined
  for (const node of nodes) {
    const position = positions[node.id] ?? node.position
    positions[node.id] = position
    const right = position.x + sizeOf(node.id).width
    if (!rightmost || right > rightmost.right) rightmost = { id: node.id, right, y: position.y }
  }
  // Assign a position before schemaToFlow lays out the new table by itself.
  positions[name] = rightmost
    ? { x: rightmost.right + SIDE_GAP_CLEARANCE, y: rightmost.y }
    : { x: 0, y: 0 }
  return { positions, neighborId: rightmost?.id }
}
