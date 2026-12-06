import type { ElkRoutes } from '../services/layoutService'
import { scorePaths, type Connection, type EdgeAnchors, type RoutingPlan } from './edgeRouting'
import { segHitsRect, type Pt, type Rect, type Side } from './orthoRoute'

const TRACK_CLEARANCE = 10
const PORT_TOLERANCE = 3
const MAX_INDIVIDUAL_TRIALS = 48

export function elkMatchesView(routes: ElkRoutes, rects: Map<string, Rect>) {
  if (routes.bounds.size !== rects.size) return false
  for (const [id, r] of rects) {
    const expected = routes.bounds.get(id)
    if (!expected || Math.abs(expected.x - r.x) > 0.1 || Math.abs(expected.y - r.y) > 0.1 ||
        Math.abs(expected.width - r.width) > 2 || Math.abs(expected.height - r.height) > 2) return false
  }
  return true
}

export function pathHitsCard(points: Pt[], rects: Iterable<Rect>) {
  for (const rect of rects) {
    if (points.some((p, i) => i > 0 && segHitsRect(points[i - 1], p, rect))) return true
  }
  return false
}

// ELK ports can end a pixel beyond the card border. Extend the first or
// last segment to the border and take the visible handle side from it.
function snapAnchor(point: Pt, next: Pt, rect: Rect): Side | undefined {
  const horizontal = point.y === next.y
  if (horizontal) {
    if (point.y < rect.y || point.y > rect.y + rect.height) return
    const right = next.x > point.x
    const x = right ? rect.x + rect.width : rect.x
    if (Math.abs(point.x - x) > PORT_TOLERANCE || (right ? next.x <= x : next.x >= x)) return
    point.x = x
    return right ? 'right' : 'left'
  }
  if (point.x !== next.x || point.x < rect.x || point.x > rect.x + rect.width) return
  const bottom = next.y > point.y
  const y = bottom ? rect.y + rect.height : rect.y
  if (Math.abs(point.y - y) > PORT_TOLERANCE || (bottom ? next.y <= y : next.y >= y)) return
  point.y = y
  return bottom ? 'bottom' : 'top'
}

function validatePath(raw: Pt[], source: Rect, target: Rect, obstacles: Rect[]) {
  const points: Pt[] = []
  for (const original of raw) {
    if (!Number.isFinite(original.x) || !Number.isFinite(original.y)) return
    const previous = points[points.length - 1]
    const point = { ...original }
    if (previous) {
      if (Math.abs(point.x - previous.x) < 0.001) point.x = previous.x
      if (Math.abs(point.y - previous.y) < 0.001) point.y = previous.y
      if (point.x === previous.x && point.y === previous.y) continue
      if (point.x !== previous.x && point.y !== previous.y) return
    }
    const before = points[points.length - 2]
    if (before && ((before.x === previous.x && previous.x === point.x) ||
                   (before.y === previous.y && previous.y === point.y))) {
      points[points.length - 1] = point
    } else {
      points.push(point)
    }
  }
  if (points.length < 2) return
  const sourcePoint = points[0]
  const targetPoint = points[points.length - 1]
  const sourceSide = snapAnchor(sourcePoint, points[1], source)
  const targetSide = snapAnchor(targetPoint, points[points.length - 2], target)
  if (!sourceSide || !targetSide || pathHitsCard(points, obstacles)) return
  const anchors: EdgeAnchors = { sourcePoint, sourceSide, targetPoint, targetSide }
  return { points, anchors }
}

export function needsAvoidRoutes(plan: RoutingPlan) {
  const score = scorePaths(plan.paths, [...plan.rects.values()], TRACK_CLEARANCE)
  return plan.paths.size < plan.anchors.size || score.cardHits > 0 || score.count > 0 || score.crowding > 0
}

function improvesRoutes(
  before: ReturnType<typeof scorePaths>, after: ReturnType<typeof scorePaths>, recoveredPath: boolean,
) {
  if (recoveredPath || after.cardHits < before.cardHits) return true
  const fewerConflicts = after.count < before.count
  const sameConflicts = after.count === before.count
  const crowdingSaved = before.crowding - after.crowding
  const detourBudget = (before.count - after.count) * 240 + crowdingSaved * 0.5
  return ((fewerConflicts || (sameConflicts && crowdingSaved > 1)) && after.cost <= before.cost + detourBudget)
    || (sameConflicts && Math.abs(crowdingSaved) <= 1 && after.cost + 1 < before.cost)
}

export function preferCandidateRoutes(
  base: RoutingPlan, edges: Connection[], candidates: Map<string, Pt[]>, engine: 'elk' | 'libavoid',
): RoutingPlan {
  if (!candidates.size) return base
  const obstacles = [...base.rects.values()]
  const baseline = scorePaths(base.paths, obstacles, TRACK_CLEARANCE)
  let paths = new Map(base.paths)
  const routes = new Map(base.routes)
  const anchors = new Map(base.anchors)
  const engines = new Map(base.engines)
  const valid = new Map<string, NonNullable<ReturnType<typeof validatePath>>>()

  for (const { id, source, target } of edges) {
    const raw = candidates.get(id)
    const sourceRect = base.rects.get(source)
    const targetRect = base.rects.get(target)
    if (!raw || !sourceRect || !targetRect) continue
    const existing = base.paths.get(id)
    if (engine === 'libavoid' && existing && !baseline.conflicts.has(id) && !baseline.crowded.has(id) &&
        !pathHitsCard(existing, obstacles)) continue
    const candidate = validatePath(raw, sourceRect, targetRect, obstacles)
    if (candidate) valid.set(id, candidate)
  }
  if (!valid.size) return base

  for (const [id, candidate] of valid) paths.set(id, candidate.points)
  const accepted = new Set<string>()
  const combined = scorePaths(paths, obstacles, TRACK_CLEARANCE)
  // Recover a missing line on its own if adopting the entire candidate set
  // would also make the existing intersections worse.
  if (combined.count <= baseline.count && improvesRoutes(baseline, combined, paths.size > base.paths.size)) {
    for (const id of valid.keys()) accepted.add(id)
  } else {
    // A whole set can introduce congestion at shared ports. Salvage useful
    // routes individually, scoring them against the paths already accepted.
    paths = new Map(base.paths)
    let best = baseline
    let trials = 0
    for (const [id, candidate] of valid) {
      const previous = paths.get(id)
      paths.set(id, candidate.points)
      const score = scorePaths(paths, obstacles, TRACK_CLEARANCE)
      if (improvesRoutes(best, score, !previous)) {
        accepted.add(id)
        best = score
      } else if (previous) {
        paths.set(id, previous)
      }
      if (++trials >= MAX_INDIVIDUAL_TRIALS) break
    }
  }

  if (!accepted.size) return base
  for (const id of accepted) {
    const candidate = valid.get(id)!
    routes.set(id, candidate.points)
    anchors.set(id, candidate.anchors)
    engines.set(id, engine)
  }
  return { ...base, paths, routes, anchors, engines }
}
