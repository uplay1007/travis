import { segHitsRect, type Pt, type Rect } from './orthoRoute'

const GAP = 12
const MAX_SHIFT = 6 * GAP

const laneOffsets = [0]
for (let offset = GAP; offset <= MAX_SHIFT; offset += GAP) laneOffsets.push(-offset, offset)

interface Segment {
  vertical: boolean
  fixed: number
  lo: number
  hi: number
}

function segment(a: Pt, b: Pt): Segment {
  const vertical = a.x === b.x
  const start = vertical ? a.y : a.x
  const end = vertical ? b.y : b.x
  return { vertical, fixed: vertical ? a.x : a.y, lo: Math.min(start, end), hi: Math.max(start, end) }
}

// Short contacts at a bend cost less than two edges sharing a long stretch.
// Count perpendicular contacts too, so neighboring turns fan out in order.
function proximityCost(a: Segment, b: Segment): number {
  if (a.vertical !== b.vertical) {
    return a.lo <= b.fixed && b.fixed <= a.hi && b.lo <= a.fixed && a.fixed <= b.hi ? 70 : 0
  }
  const gap = Math.abs(a.fixed - b.fixed)
  if (gap >= GAP) return 0
  const overlap = Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo)
  return Math.max(0, Math.min(300, overlap)) * (1 - gap / GAP)
}

export function spaceParallelRuns(routes: Map<string, Pt[]>, cards: Rect[]) {
  const paths = new Map<string, Pt[]>()
  const runs: { id: string; i: number; line: Segment }[] = []
  const linesByEdge = new Map<string, Segment[]>()
  for (const [id, route] of routes) {
    const points = route.map(p => ({ ...p }))
    paths.set(id, points)
    const lines: Segment[] = []
    linesByEdge.set(id, lines)
    for (let i = 0; i + 1 < points.length; i++) {
      const line = segment(points[i], points[i + 1])
      lines.push(line)
      runs.push({ id, i, line })
    }
  }

  // Move long trunks first. The first and last runs stay on their anchors.
  const movable = runs.filter(r => r.i > 0 && r.i + 2 < paths.get(r.id)!.length)
    .sort((a, b) => (b.line.hi - b.line.lo) - (a.line.hi - a.line.lo))
  for (const { id, i, line } of movable) {
    const points = paths.get(id)!
    const lines = linesByEdge.get(id)!
    const axis = line.vertical ? 'x' : 'y'
    const a = points[i], b = points[i + 1]
    const prev = points[i - 1], next = points[i + 2]
    const origin = line.fixed
    // An isolated lane may still cut across other lines at its elbows.
    const adjacent = lines.slice(i - 1, i + 2)
    if (!runs.some(r => r.id !== id && adjacent.some(s => proximityCost(s, r.line) > 0))) continue

    // Only the two elbows and the run between them change. Keep the four
    // corners in order and test the swept area against nearby cards and edges.
    const minX = Math.min(prev.x, a.x, b.x, next.x) - (line.vertical ? MAX_SHIFT : 0)
    const maxX = Math.max(prev.x, a.x, b.x, next.x) + (line.vertical ? MAX_SHIFT : 0)
    const minY = Math.min(prev.y, a.y, b.y, next.y) - (line.vertical ? 0 : MAX_SHIFT)
    const maxY = Math.max(prev.y, a.y, b.y, next.y) + (line.vertical ? 0 : MAX_SHIFT)
    const obstacles = cards.filter(r => r.x < maxX && r.x + r.width > minX && r.y < maxY && r.y + r.height > minY)
    const neighbors = runs.filter(r => {
      if (r.id === id) return false
      const s = r.line
      return s.vertical
        ? s.fixed >= minX - GAP && s.fixed <= maxX + GAP && s.hi >= minY - GAP && s.lo <= maxY + GAP
        : s.fixed >= minY - GAP && s.fixed <= maxY + GAP && s.hi >= minX - GAP && s.lo <= maxX + GAP
    })
    let best = Infinity
    let bestFixed = origin
    for (const offset of laneOffsets) {
      const fixed = origin + offset
      if ((origin - prev[axis]) * (fixed - prev[axis]) <= 0 ||
          (origin - next[axis]) * (fixed - next[axis]) <= 0) continue
      const p = { ...a, [axis]: fixed }, q = { ...b, [axis]: fixed }
      if (obstacles.some(r => segHitsRect(prev, p, r) || segHitsRect(p, q, r) || segHitsRect(q, next, r))) continue
      const changed = [segment(prev, p), segment(p, q), segment(q, next)]
      let cost = Math.abs(offset) * 0.3
      for (const neighbor of neighbors) {
        for (const run of changed) cost += proximityCost(run, neighbor.line)
      }
      if (cost < best) { best = cost; bestFixed = fixed }
    }
    a[axis] = b[axis] = bestFixed
    for (let j = i - 1; j <= i + 1; j++) Object.assign(lines[j], segment(points[j], points[j + 1]))
  }
  return paths
}
