// Orthogonal edge routing that goes *around* table cards instead of straight
// through them.
//
// Approach is the classic orthogonal-connector one (same family as draw.io /
// libavoid): every obstacle is inflated by a clearance margin, the candidate
// turning lines are exactly the inflated obstacle borders (plus the two
// endpoints' own lines and an outer escape ring), and the route is the
// cheapest path through that sparse grid — cost being length plus a penalty
// per bend, so paths come out with as few turns as possible rather than
// staircasing.

export interface Rect { x: number; y: number; width: number; height: number }
export type Side = 'left' | 'right' | 'top' | 'bottom'
export interface Pt { x: number; y: number }

const MARGIN = 14       // clearance kept between a route and a table
const STUB = 22         // straight run out of a handle before the first turn
const TURN_COST = 60    // bend penalty in px-equivalent — keeps routes tidy
const ESCAPE = 60       // outer ring so a route can always go around everything
// obstacles far from the endpoints can't affect the route; capping keeps the
// grid small (and the search fast) on big schemas
const MAX_OBSTACLES = 40

const DIRS: Pt[] = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }]

function sideDir(side: Side): Pt {
  if (side === 'left') return { x: -1, y: 0 }
  if (side === 'right') return { x: 1, y: 0 }
  if (side === 'top') return { x: 0, y: -1 }
  return { x: 0, y: 1 }
}

function dirIndex(d: Pt): number {
  return DIRS.findIndex(v => v.x === d.x && v.y === d.y)
}

// axis-aligned segment vs rect. Boundary-touching is allowed on purpose: a
// route is meant to be able to run exactly along an inflated border.
export function segHitsRect(a: Pt, b: Pt, r: Rect): boolean {
  const rx2 = r.x + r.width
  const ry2 = r.y + r.height
  if (a.y === b.y) {
    if (a.y <= r.y || a.y >= ry2) return false
    const lo = Math.min(a.x, b.x)
    const hi = Math.max(a.x, b.x)
    return lo < rx2 && hi > r.x
  }
  if (a.x <= r.x || a.x >= rx2) return false
  const lo = Math.min(a.y, b.y)
  const hi = Math.max(a.y, b.y)
  return lo < ry2 && hi > r.y
}

// Keep the exact stub coordinates in the search grid, even for narrow gaps.
function uniqSorted(values: number[]): number[] {
  return [...new Set(values)].sort((a, b) => a - b)
}

function exitStub(point: Pt, side: Side, cards: Rect[]): Pt {
  const d = sideDir(side)
  let length = STUB
  for (const r of cards) {
    let gap: number
    if (d.x) {
      if (point.y <= r.y || point.y >= r.y + r.height) continue
      gap = d.x > 0 ? r.x - point.x : point.x - (r.x + r.width)
    } else {
      if (point.x <= r.x || point.x >= r.x + r.width) continue
      gap = d.y > 0 ? r.y - point.y : point.y - (r.y + r.height)
    }
    if (gap >= 0) length = Math.min(length, gap / 2)
  }
  return { x: point.x + d.x * length, y: point.y + d.y * length }
}

function distanceToRect(p: Pt, r: Rect) {
  return Math.max(0, r.x - p.x, p.x - r.x - r.width, r.y - p.y, p.y - r.y - r.height)
}

// minimal binary heap over [cost, state] pairs
class Heap {
  private cost: number[] = []
  private state: number[] = []
  get size() { return this.cost.length }
  push(c: number, s: number) {
    this.cost.push(c); this.state.push(s)
    let i = this.cost.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (this.cost[p] <= this.cost[i]) break
      this.swap(p, i); i = p
    }
  }
  pop(): { cost: number; state: number } {
    const cost = this.cost[0]
    const state = this.state[0]
    const lastC = this.cost.pop()!
    const lastS = this.state.pop()!
    if (this.cost.length > 0) {
      this.cost[0] = lastC; this.state[0] = lastS
      let i = 0
      for (;;) {
        const l = 2 * i + 1, r = l + 1
        let m = i
        if (l < this.cost.length && this.cost[l] < this.cost[m]) m = l
        if (r < this.cost.length && this.cost[r] < this.cost[m]) m = r
        if (m === i) break
        this.swap(m, i); i = m
      }
    }
    return { cost, state }
  }
  private swap(a: number, b: number) {
    const c = this.cost[a]; this.cost[a] = this.cost[b]; this.cost[b] = c
    const s = this.state[a]; this.state[a] = this.state[b]; this.state[b] = s
  }
}

/**
 * Route from `source` (leaving via `sourceSide`) to `target` (arriving at
 * `targetSide`) without crossing any of `obstacles`. Returns the polyline
 * corner points, or null when no clear route exists (caller should fall back
 * to a direct path).
 */
export function routeOrtho(
  source: Pt,
  sourceSide: Side,
  target: Pt,
  targetSide: Side,
  obstacles: Rect[],
): Pt[] | null {
  const sStub = exitStub(source, sourceSide, obstacles)
  const tStub = exitStub(target, targetSide, obstacles)
  const boxX1 = Math.min(sStub.x, tStub.x) - ESCAPE * 3
  const boxX2 = Math.max(sStub.x, tStub.x) + ESCAPE * 3
  const boxY1 = Math.min(sStub.y, tStub.y) - ESCAPE * 3
  const boxY2 = Math.max(sStub.y, tStub.y) + ESCAPE * 3
  const local = obstacles.filter(r =>
    r.x - MARGIN < boxX2 && r.x + r.width + MARGIN > boxX1 &&
    r.y - MARGIN < boxY2 && r.y + r.height + MARGIN > boxY1
  ).slice(0, MAX_OBSTACLES)

  // A detour can meet a card outside the initial window or the obstacle cap.
  // Add only the missed blockers to the grid. Retry with less clearance if
  // inflated boxes have closed a real corridor between non-overlapping cards.
  const active = new Set(local)
  for (const margin of [MARGIN, 2, 0]) {
    while (true) {
      const inflated = [...active].map(r => {
        const pad = Math.min(margin, distanceToRect(sStub, r), distanceToRect(tStub, r))
        return { x: r.x - pad, y: r.y - pad, width: r.width + 2 * pad, height: r.height + 2 * pad }
      })
      const path = searchGrid(source, sourceSide, sStub, target, targetSide, tStub, inflated)
      if (!path) break
      const blockers = obstacles.filter(r => path.some((p, i) => i > 0 && segHitsRect(path[i - 1], p, r)))
      if (!blockers.length) return path
      if (blockers.every(r => active.has(r))) break
      for (const r of blockers) active.add(r)
    }
  }
  return null
}

function searchGrid(source: Pt, sourceSide: Side, sStub: Pt, target: Pt, targetSide: Side, tStub: Pt, near: Rect[]): Pt[] | null {
  const sDir = sideDir(sourceSide)
  const tDir = sideDir(targetSide)
  const xsRaw = [sStub.x, tStub.x]
  const ysRaw = [sStub.y, tStub.y]
  for (const o of near) {
    xsRaw.push(o.x, o.x + o.width)
    ysRaw.push(o.y, o.y + o.height)
  }
  // halfway lines give a clean channel when the tables face each other
  xsRaw.push((sStub.x + tStub.x) / 2)
  ysRaw.push((sStub.y + tStub.y) / 2)
  // outer ring guarantees there is always a way around the whole cluster
  xsRaw.push(Math.min(...xsRaw) - ESCAPE, Math.max(...xsRaw) + ESCAPE)
  ysRaw.push(Math.min(...ysRaw) - ESCAPE, Math.max(...ysRaw) + ESCAPE)

  const xs = uniqSorted(xsRaw)
  const ys = uniqSorted(ysRaw)
  const nx = xs.length
  const ny = ys.length

  const ix = (v: number) => {
    let best = 0
    let bestD = Infinity
    for (let i = 0; i < nx; i++) {
      const d = Math.abs(xs[i] - v)
      if (d < bestD) { bestD = d; best = i }
    }
    return best
  }
  const iy = (v: number) => {
    let best = 0
    let bestD = Infinity
    for (let i = 0; i < ny; i++) {
      const d = Math.abs(ys[i] - v)
      if (d < bestD) { bestD = d; best = i }
    }
    return best
  }

  const sx = ix(sStub.x), sy = iy(sStub.y)
  const gx = ix(tStub.x), gy = iy(tStub.y)

  const free = (a: Pt, b: Pt) => {
    for (const o of near) if (segHitsRect(a, b, o)) return false
    return true
  }

  const stateCount = nx * ny * 4
  const dist = new Float64Array(stateCount).fill(Infinity)
  const prev = new Int32Array(stateCount).fill(-1)
  const heap = new Heap()

  const startDir = dirIndex(sDir)
  const startState = (sy * nx + sx) * 4 + startDir
  dist[startState] = 0
  heap.push(0, startState)

  // arriving at the target stub should already point into the target
  const finalDir = dirIndex({ x: -tDir.x, y: -tDir.y })
  let bestGoal = -1
  let bestGoalCost = Infinity

  while (heap.size > 0) {
    const { cost, state } = heap.pop()
    if (cost >= bestGoalCost) break
    if (cost > dist[state]) continue
    const dir = state % 4
    const cell = (state - dir) / 4
    const cx = cell % nx
    const cy = (cell - cx) / nx

    if (cx === gx && cy === gy) {
      const total = cost + (dir === finalDir ? 0 : TURN_COST)
      if (total < bestGoalCost) { bestGoalCost = total; bestGoal = state }
      continue
    }

    const here: Pt = { x: xs[cx], y: ys[cy] }
    for (let nd = 0; nd < 4; nd++) {
      const d = DIRS[nd]
      const ncx = cx + d.x
      const ncy = cy + d.y
      if (ncx < 0 || ncx >= nx || ncy < 0 || ncy >= ny) continue
      const there: Pt = { x: xs[ncx], y: ys[ncy] }
      if (!free(here, there)) continue
      const step = Math.abs(there.x - here.x) + Math.abs(there.y - here.y)
      const next = cost + step + (nd === dir ? 0 : TURN_COST)
      const nState = (ncy * nx + ncx) * 4 + nd
      if (next < dist[nState]) {
        dist[nState] = next
        prev[nState] = state
        heap.push(next, nState)
      }
    }
  }

  if (bestGoal < 0) return null

  const cells: Pt[] = []
  for (let s = bestGoal; s !== -1; s = prev[s]) {
    const dir = s % 4
    const cell = (s - dir) / 4
    const cx = cell % nx
    const cy = (cell - cx) / nx
    cells.push({ x: xs[cx], y: ys[cy] })
  }
  cells.reverse()

  const pts: Pt[] = [source, ...cells, target]

  // collapse collinear/duplicate corners the grid may have introduced
  const out: Pt[] = []
  for (const p of pts) {
    const n = out.length
    if (n > 0 && out[n - 1].x === p.x && out[n - 1].y === p.y) continue
    if (n >= 2) {
      const a = out[n - 2], b = out[n - 1]
      const collinearX = a.x === b.x && b.x === p.x
      const collinearY = a.y === b.y && b.y === p.y
      if (collinearX || collinearY) { out[n - 1] = p; continue }
    }
    out.push(p)
  }
  return out
}

/** Polyline -> SVG path with softly rounded corners. */
export function pointsToPath(pts: Pt[], radius = 8, obstacles: readonly Rect[] = []): string {
  if (pts.length < 2) return ''
  let d = `M ${pts[0].x},${pts[0].y}`
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1], cur = pts[i], next = pts[i + 1]
    const inLen = Math.abs(cur.x - prev.x) + Math.abs(cur.y - prev.y)
    const outLen = Math.abs(next.x - cur.x) + Math.abs(next.y - cur.y)
    let r = Math.min(radius, inLen / 2, outLen / 2)
    // The rounded turn stays inside a square of radius r around the bend.
    for (const card of obstacles) {
      r = Math.min(r, distanceToRect(cur, card))
      if (r < 0.5) break
    }
    if (r < 0.5) { d += ` L ${cur.x},${cur.y}`; continue }
    const inDir = { x: Math.sign(cur.x - prev.x), y: Math.sign(cur.y - prev.y) }
    const outDir = { x: Math.sign(next.x - cur.x), y: Math.sign(next.y - cur.y) }
    d += ` L ${cur.x - inDir.x * r},${cur.y - inDir.y * r}`
    d += ` Q ${cur.x},${cur.y} ${cur.x + outDir.x * r},${cur.y + outDir.y * r}`
  }
  const last = pts[pts.length - 1]
  return `${d} L ${last.x},${last.y}`
}

/** Point halfway along a polyline — used to place the edge's hover label. */
export function pathMidpoint(pts: Pt[]): Pt {
  let total = 0
  for (let i = 1; i < pts.length; i++) {
    total += Math.abs(pts[i].x - pts[i - 1].x) + Math.abs(pts[i].y - pts[i - 1].y)
  }
  let walked = 0
  const half = total / 2
  for (let i = 1; i < pts.length; i++) {
    const len = Math.abs(pts[i].x - pts[i - 1].x) + Math.abs(pts[i].y - pts[i - 1].y)
    if (walked + len >= half) {
      const t = len === 0 ? 0 : (half - walked) / len
      return {
        x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t,
        y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t,
      }
    }
    walked += len
  }
  return pts[pts.length - 1]
}
