import { routeOrtho, segHitsRect, spreadOverlappingSegments, type Pt, type Rect as TableRect, type Side } from './orthoRoute'

export interface Connection { id: string; source: string; target: string }
type AnchorKey = 'sourcePoint' | 'targetPoint'
interface Slot { edgeId: string; end: 'source' | 'target'; otherMid: Pt }

// Below this gap, routeOrtho's obstacle clearance (MARGIN=14 each side,
// ESCAPE=60 outer ring — see utils/orthoRoute.ts) doesn't leave a clean
// corridor between the two tables, so a route facing straight across that
// gap ends up hugging one of their borders instead of passing cleanly
// between them.
export const SIDE_GAP_CLEARANCE = 60

const SIDES: readonly Side[] = ['top', 'bottom', 'left', 'right']

// The point where a connection touches a given side of a table's box —
// always that side's midpoint. Exactly where along the side an edge is
// actually drawn is decided later, once every edge sharing that side is
// known (see fanOutSideAnchors below).
function sideMidpoint(r: TableRect, side: Side): { x: number; y: number } {
  switch (side) {
    case 'top': return { x: r.x + r.width / 2, y: r.y }
    case 'bottom': return { x: r.x + r.width / 2, y: r.y + r.height }
    case 'left': return { x: r.x, y: r.y + r.height / 2 }
    case 'right': return { x: r.x + r.width, y: r.y + r.height / 2 }
  }
}

// The gap between two tables when sideA/sideB face each other directly
// across a straight corridor (a right→left pair, or a top→bottom pair) —
// null for any other combination, since those don't share a corridor at all.
function facingGap(a: TableRect, b: TableRect, sideA: Side, sideB: Side): number | null {
  if (sideA === 'right' && sideB === 'left') return b.x - (a.x + a.width)
  if (sideA === 'left' && sideB === 'right') return a.x - (b.x + b.width)
  if (sideA === 'bottom' && sideB === 'top') return b.y - (a.y + a.height)
  if (sideA === 'top' && sideB === 'bottom') return a.y - (b.y + b.height)
  return null
}

// Which side of each table an FK edge should connect to — picked purely by
// distance, like a straight ruler between the two boxes: try every one of
// the 4×4 side combinations and keep whichever pair of side-midpoints ends
// up closest together. Inspired by the open-source erd-editor VS Code
// extension's relationship anchoring (see the roadmap doc) — it ignores
// which specific column an edge represents when picking a side, same as
// here; exactly which column an edge is still shows in its hover label, it's
// just no longer where the dot physically sits.
//
// A facing pair (right→left, top→bottom) closer than SIDE_GAP_CLEARANCE is
// disqualified even when it's the shortest distance on paper — the router
// can't keep clear of both borders through a corridor that narrow, so a
// straight shot across a near-touching gap is exactly the case that used to
// clip a table's edge (see the routing gotcha in the roadmap doc).
function pickBestSides(a: TableRect, b: TableRect): { aSide: Side; bSide: Side } {
  let best: { aSide: Side; bSide: Side } = { aSide: 'right', bSide: 'left' }
  let bestDist = Infinity
  for (const aSide of SIDES) {
    for (const bSide of SIDES) {
      const gap = facingGap(a, b, aSide, bSide)
      if (gap !== null && gap < SIDE_GAP_CLEARANCE) continue
      const pa = sideMidpoint(a, aSide)
      const pb = sideMidpoint(b, bSide)
      const dist = Math.hypot(pa.x - pb.x, pa.y - pb.y)
      if (dist < bestDist) { bestDist = dist; best = { aSide, bSide } }
    }
  }
  return best
}

export interface EdgeAnchors {
  sourcePoint: { x: number; y: number }
  targetPoint: { x: number; y: number }
  sourceSide: Side
  targetSide: Side
}

// Spreads multiple edges that land on the same side of the same table along
// that side (evenly, like slats in a blind) instead of bunching them at one
// point — and orders them by where each edge's OTHER end sits, so parallel
// lines fan out in the same order they'll eventually run rather than
// crossing right next to the shared table. Same idea as erd-editor's
// relationship-overlay sort.
function fanOutSideAnchors(
  edgeEndpoints: Connection[],
  rects: Map<string, TableRect>,
) {
  const sides = new Map<string, { aSide: Side; bSide: Side }>()
  for (const e of edgeEndpoints) {
    const a = rects.get(e.source)
    const b = rects.get(e.target)
    if (a && b) sides.set(e.id, pickBestSides(a, b))
  }

  // group every edge-endpoint by which (table, side) it lands on, keeping
  // the far endpoint's un-fanned-out midpoint for ordering
  const groups = new Map<string, Slot[]>()
  const addSlot = (tableId: string, side: Side, slot: Slot) => {
    const key = `${tableId}::${side}`
    const list = groups.get(key)
    if (list) list.push(slot)
    else groups.set(key, [slot])
  }
  for (const e of edgeEndpoints) {
    const pick = sides.get(e.id)
    const a = rects.get(e.source)
    const b = rects.get(e.target)
    if (!pick || !a || !b) continue
    addSlot(e.source, pick.aSide, { edgeId: e.id, end: 'source', otherMid: sideMidpoint(b, pick.bSide) })
    addSlot(e.target, pick.bSide, { edgeId: e.id, end: 'target', otherMid: sideMidpoint(a, pick.aSide) })
  }

  // for each (table, side) group, spread its slots evenly across that side
  // (never touching the corners), ordered by the other end's position along
  // the axis being spread
  const points = new Map<string, { x: number; y: number }>() // key: `${edgeId}::${end}`
  for (const [key, slots] of groups) {
    const sepIdx = key.lastIndexOf('::')
    const tableId = key.slice(0, sepIdx)
    const side = key.slice(sepIdx + 2) as Side
    const r = rects.get(tableId)
    if (!r) continue
    const vertical = side === 'left' || side === 'right'
    slots.sort((s1, s2) => vertical ? s1.otherMid.y - s2.otherMid.y : s1.otherMid.x - s2.otherMid.x)
    const n = slots.length
    slots.forEach((slot, i) => {
      const t = (i + 1) / (n + 1)
      const x = vertical ? (side === 'left' ? r.x : r.x + r.width) : r.x + r.width * t
      const y = vertical ? r.y + r.height * t : (side === 'top' ? r.y : r.y + r.height)
      points.set(`${slot.edgeId}::${slot.end}`, { x, y })
    })
  }

  const result = new Map<string, EdgeAnchors>()
  for (const e of edgeEndpoints) {
    const pick = sides.get(e.id)
    const sourcePoint = points.get(`${e.id}::source`)
    const targetPoint = points.get(`${e.id}::target`)
    if (!pick || !sourcePoint || !targetPoint) continue
    result.set(e.id, { sourcePoint, targetPoint, sourceSide: pick.aSide, targetSide: pick.bSide })
  }
  return { anchors: result, groups }
}

export interface RoutingPlan {
  anchors: Map<string, EdgeAnchors>
  routes: Map<string, Pt[]>
  paths: Map<string, Pt[]>
  rects: Map<string, TableRect>
  dragging: boolean
  engines?: Map<string, 'elk' | 'libavoid'>
}

// Count visible contacts, including a bend touching another line. A shared
// stretch also counts: replacing a crossing with two superimposed edges hides it.
function contacts(a: Pt[], b: Pt[], clearance: number) {
  let count = 0
  let crowding = 0
  for (let i = 1; i < a.length; i++) {
    const p = a[i - 1], q = a[i]
    for (let j = 1; j < b.length; j++) {
      const r = b[j - 1], s = b[j]
      const overlapX = Math.min(Math.max(p.x, q.x), Math.max(r.x, s.x)) - Math.max(Math.min(p.x, q.x), Math.min(r.x, s.x))
      const overlapY = Math.min(Math.max(p.y, q.y), Math.max(r.y, s.y)) - Math.max(Math.min(p.y, q.y), Math.min(r.y, s.y))
      if (overlapX >= 0 && overlapY >= 0) count++
      if (clearance) {
        if (p.y === q.y && r.y === s.y && overlapX > 0) {
          crowding += overlapX * Math.max(0, 1 - Math.abs(p.y - r.y) / clearance)
        }
        if (p.x === q.x && r.x === s.x && overlapY > 0) {
          crowding += overlapY * Math.max(0, 1 - Math.abs(p.x - r.x) / clearance)
        }
      }
    }
  }
  return { count, crowding }
}

export function scorePaths(paths: Map<string, Pt[]>, obstacles: TableRect[], clearance = 0) {
  const entries = [...paths]
  const conflicts = new Set<string>()
  const crowded = new Set<string>()
  let count = 0
  let crowding = 0
  let cost = 0
  let cardHits = 0
  for (let i = 0; i < entries.length; i++) {
    const [id, path] = entries[i]
    cost += (path.length - 2) * 60
    for (let k = 1; k < path.length; k++) {
      if (obstacles.some(rect => segHitsRect(path[k - 1], path[k], rect))) cardHits++
      cost += Math.abs(path[k].x - path[k - 1].x) + Math.abs(path[k].y - path[k - 1].y)
    }
    for (let j = 0; j < i; j++) {
      const pair = contacts(path, entries[j][1], clearance)
      if (pair.count) {
        count += pair.count
        conflicts.add(id)
        conflicts.add(entries[j][0])
      }
      if (pair.crowding) {
        crowding += pair.crowding
        crowded.add(id)
        crowded.add(entries[j][0])
      }
    }
  }
  return { count, cost, conflicts, cardHits, crowding, crowded }
}

function sameRect(a: TableRect | undefined, b: TableRect) {
  return a && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

function movePoint(p: Pt, from: TableRect, to: TableRect): Pt {
  return {
    x: to.x + (p.x - from.x) * to.width / from.width,
    y: to.y + (p.y - from.y) * to.height / from.height,
  }
}

export function planRoutes(edges: Connection[], rects: Map<string, TableRect>, dragging: boolean, previous?: RoutingPlan): RoutingPlan {
  const sameEdges = previous && previous.anchors.size === edges.length && edges.every(e => previous.anchors.has(e.id))
  const changed = [...rects].filter(([id, r]) => !sameRect(previous?.rects.get(id), r))
  if (sameEdges && !changed.length && previous.rects.size === rects.size && previous.dragging === dragging) return previous

  const { anchors, groups } = fanOutSideAnchors(edges, rects)
  const routes = new Map<string, Pt[]>()
  const obstacles = [...rects]
  const byId = new Map(edges.map(e => [e.id, e]))
  const route = (id: string, a: EdgeAnchors) => {
    const e = byId.get(id)!
    return routeOrtho(a.sourcePoint, a.sourceSide, a.targetPoint, a.targetSide,
      obstacles.filter(([name]) => name !== e.source && name !== e.target).map(([, r]) => r))
  }
  for (const e of edges) {
    let a = anchors.get(e.id)
    if (!a) continue
    // Keep the accepted side and slot under the pointer. Reuse an unrelated
    // path unless a moving obstacle approaches one of its segments.
    if (dragging && sameEdges) {
      const old = previous.anchors.get(e.id)!
      const src = previous.rects.get(e.source)
      const tgt = previous.rects.get(e.target)
      if (src && tgt) {
        a = { ...old, sourcePoint: movePoint(old.sourcePoint, src, rects.get(e.source)!),
          targetPoint: movePoint(old.targetPoint, tgt, rects.get(e.target)!) }
        anchors.set(e.id, a)
        const path = previous.routes.get(e.id)
        if (path && !changed.some(([id, r]) => id === e.source || id === e.target || path.some((p, i) => {
          if (!i) return false
          const q = path[i - 1]
          return Math.max(p.x, q.x) >= r.x - 14 && Math.min(p.x, q.x) <= r.x + r.width + 14
            && Math.max(p.y, q.y) >= r.y - 14 && Math.min(p.y, q.y) <= r.y + r.height + 14
        }))) {
          routes.set(e.id, path)
          continue
        }
      }
    }
    const path = route(e.id, a)
    if (path) routes.set(e.id, path)
  }

  const paths = dragging ? spreadOverlappingSegments(routes) : improveSlotOrder(anchors, groups, routes, route, [...rects.values()])
  return { rects, anchors, routes, paths, dragging }
}

// Bound full-canvas work on busy hubs. Extra detours cost pixels of travel
// plus 60 per bend, the same units used to select each orthogonal route.
const MAX_SWAP_TRIALS = 64
const MAX_EXTRA_COST_PER_CONTACT = 240

function improveSlotOrder(
  anchors: Map<string, EdgeAnchors>, groups: Map<string, Slot[]>,
  routes: Map<string, Pt[]>, route: (id: string, a: EdgeAnchors) => Pt[] | null,
  obstacles: TableRect[],
) {
  let paths = spreadOverlappingSegments(routes)
  let best = scorePaths(paths, obstacles)
  // Each trial reroutes just two edges. Score the final, spaced polylines,
  // including other tables' edges, so a conflict cannot simply move elsewhere.
  let trials = 0
  for (let pass = 0; pass < 3 && best.count && trials < MAX_SWAP_TRIALS; pass++) {
    let improved = false
    for (const slots of groups.values()) {
      for (let i = 0; i < slots.length; i++) {
        for (let j = i + 1; j < slots.length && best.count && trials < MAX_SWAP_TRIALS; j++) {
          const left = slots[i], right = slots[j]
          if (!best.conflicts.has(left.edgeId) && !best.conflicts.has(right.edgeId)) continue
          if (!routes.has(left.edgeId) || !routes.has(right.edgeId)) continue
          trials++
          const first = anchors.get(left.edgeId)!
          const second = anchors.get(right.edgeId)!
          const firstKey: AnchorKey = left.end === 'source' ? 'sourcePoint' : 'targetPoint'
          const secondKey: AnchorKey = right.end === 'source' ? 'sourcePoint' : 'targetPoint'
          const firstSwap = { ...first, [firstKey]: second[secondKey] }
          const secondSwap = { ...second, [secondKey]: first[firstKey] }
          const firstPath = route(left.edgeId, firstSwap)
          const secondPath = route(right.edgeId, secondSwap)
          if (!firstPath || !secondPath) continue
          const trial = new Map(routes).set(left.edgeId, firstPath).set(right.edgeId, secondPath)
          const spaced = spreadOverlappingSegments(trial)
          const score = scorePaths(spaced, obstacles)
          if (score.cardHits > best.cardHits || score.count >= best.count) continue
          if (score.cost > best.cost + MAX_EXTRA_COST_PER_CONTACT * (best.count - score.count)) continue
          anchors.set(left.edgeId, firstSwap).set(right.edgeId, secondSwap)
          routes.set(left.edgeId, firstPath).set(right.edgeId, secondPath)
          paths = spaced
          best = score
          improved = true
        }
      }
    }
    if (!improved) break
  }
  return paths
}
