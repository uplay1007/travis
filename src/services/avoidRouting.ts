import { AvoidLib, type ShapeRef } from 'libavoid-js'
import type { Connection, RoutingPlan } from '../utils/edgeRouting'
import { pathHitsCard } from '../utils/hybridRouting'
import { segHitsRect, type Pt, type Side } from '../utils/orthoRoute'

const wasmUrl = new URL('../../node_modules/libavoid-js/dist/libavoid.wasm', import.meta.url).href
const CARD_CLEARANCE = 14
const PORTS: Record<Side, Pt> = {
  top: { x: 0.5, y: 0 },
  bottom: { x: 0.5, y: 1 },
  left: { x: 0, y: 0.5 },
  right: { x: 1, y: 0.5 },
}

export async function findAvoidRoutes(edges: Connection[], plan: RoutingPlan): Promise<Map<string, Pt[]>> {
  await AvoidLib.load(wasmUrl)
  const avoid = AvoidLib.getInstance()
  const router = new avoid.Router(avoid.RouterFlag.OrthogonalRouting)
  try {
    router.setRoutingParameter(avoid.RoutingParameter.shapeBufferDistance, CARD_CLEARANCE)
    router.setRoutingParameter(avoid.RoutingParameter.idealNudgingDistance, 10)
    router.setRoutingParameter(avoid.RoutingParameter.segmentPenalty, 60)
    router.setRoutingParameter(avoid.RoutingParameter.crossingPenalty, 120)
    router.setRoutingOption(avoid.RoutingOption.nudgeOrthogonalTouchingColinearSegments, true)

    const shapes = new Map([...plan.rects].map(([id, rect]) => [id, router.addShape(rect)]))
    const paddedCards = [...plan.rects].map(([id, r]) => [id, {
      x: r.x - CARD_CLEARANCE, y: r.y - CARD_CLEARANCE,
      width: r.width + 2 * CARD_CLEARANCE, height: r.height + 2 * CARD_CLEARANCE,
    }] as const)
    const directions = {
      top: avoid.ConnDirFlag.ConnDirUp,
      bottom: avoid.ConnDirFlag.ConnDirDown,
      left: avoid.ConnDirFlag.ConnDirLeft,
      right: avoid.ConnDirFlag.ConnDirRight,
    }
    let nextPin = 1
    const pinEnd = (shape: ShapeRef, table: string, point: Pt, side: Side, allowOtherSides: boolean) => {
      const rect = plan.rects.get(table)!
      const pin = nextPin++
      const choices = [{ side, offset: { x: (point.x - rect.x) / rect.width, y: (point.y - rect.y) / rect.height }, cost: 0 }]
      if (allowOtherSides) {
        for (const alternate of Object.keys(PORTS) as Side[]) {
          if (alternate === side) continue
          choices.push({ side: alternate, offset: PORTS[alternate], cost: 160 })
        }
      }
      const free = allowOtherSides ? choices.filter(({ side, offset }) => {
        const start = { x: rect.x + offset.x * rect.width, y: rect.y + offset.y * rect.height }
        const outward = PORTS[side]
        const end = {
          x: start.x + (outward.x - 0.5) * 2 * CARD_CLEARANCE,
          y: start.y + (outward.y - 0.5) * 2 * CARD_CLEARANCE,
        }
        return !paddedCards.some(([id, r]) => id !== table && segHitsRect(start, end, r))
      }) : choices
      // libavoid can choose a pin inside another shape's buffer and return
      // an obstructed route. Offer unobstructed exits first when recovering.
      for (const choice of free.length ? free : choices) {
        shape.addPin({ classId: pin, ...choice.offset, directions: directions[choice.side] }).setConnectionCost(choice.cost)
      }
      return { shape, pin }
    }
    const connectors = edges.flatMap(({ id, source, target }) => {
      const a = plan.anchors.get(id)
      const src = shapes.get(source), dst = shapes.get(target)
      if (!a || !src || !dst) return []
      const path = plan.paths.get(id)
      // Preserve exact slots for valid routes. Blocked connectors may use a
      // different side when their original exit is obstructed.
      const blocked = !path || pathHitsCard(path, plan.rects.values())
      const start = pinEnd(src, source, a.sourcePoint, a.sourceSide, blocked)
      const end = pinEnd(dst, target, a.targetPoint, a.targetSide, blocked)
      return [{ id, connector: router.addConnector(start, end) }]
    })

    router.processTransaction()
    const paths = new Map<string, Pt[]>()
    for (const { id, connector } of connectors) {
      if (connector.hasValidRoute() && !connector.hasCrossingObstacles()) {
        paths.set(id, connector.displayRoute().map(({ x, y }) => ({ x, y })))
      }
    }
    return paths
  } finally {
    router.delete()
  }
}
