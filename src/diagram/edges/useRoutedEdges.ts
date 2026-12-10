import { useEffect, useMemo, useRef } from 'react'
import type { Edge, Node } from '@xyflow/react'
import { planRoutes, type RoutingPlan } from './edgeRouting'
import { pointsToPath, type Rect as TableRect } from './orthoRoute'
import type { OrthoEdgeData } from './OrthoEdge'

export function useRoutedEdges(
  edges: Edge[],
  displayNodes: Node[],
  sizeOf: (id: string) => { width: number; height: number },
  sizesVersion: number,
) {
  const lastPlan = useRef<RoutingPlan>()
  const routing = useMemo(() => {
    const rects = new Map<string, TableRect>()
    for (const n of displayNodes) {
      if (!n.hidden) rects.set(n.id, { ...n.position, ...sizeOf(n.id) })
    }
    const visibleEdges = edges.filter(edge => rects.has(edge.source) && rects.has(edge.target))
    const plan = planRoutes(visibleEdges, rects, displayNodes.some(n => n.dragging), lastPlan.current)
    const obstacles = [...rects.values()]
    const routedEdges = visibleEdges.map(e => {
      const a = plan.anchors.get(e.id)
      if (!a) return e
      const points = plan.paths.get(e.id)
      return {
        ...e,
        sourceHandle: a.sourceSide,
        targetHandle: a.targetSide,
        data: {
          ...(e.data as OrthoEdgeData),
          sourcePoint: a.sourcePoint,
          targetPoint: a.targetPoint,
          sourceSide: a.sourceSide,
          targetSide: a.targetSide,
          points,
          path: points && pointsToPath(points, 8, obstacles),
        } satisfies OrthoEdgeData,
      }
    })
    return { plan, routedEdges }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sizesVersion stands in for sizesRef
  }, [edges, displayNodes, sizeOf, sizesVersion])

  useEffect(() => { lastPlan.current = routing.plan }, [routing])
  return routing.routedEdges
}
