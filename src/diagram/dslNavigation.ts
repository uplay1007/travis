import type { ReactFlowInstance } from '@xyflow/react'
import type { DSLTarget } from '../utils/schemaDSL'
import { foreignKeyId } from './edges/foreignKeyEdges'
import type { OrthoEdgeData } from './edges/OrthoEdge'

// Use the displayed nodes (including layout overrides) and already routed path.
// Navigation never changes the selection, filters or saved positions.
type Camera = Pick<ReactFlowInstance, 'getNode' | 'getEdge' | 'getViewport' | 'setViewport'>

export function frameDSLTarget(flow: Camera, canvas: HTMLElement, target: DSLTarget) {
  const { table, relation } = target
  const names = relation ? [table, relation.target] : [table]
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
  function include(x: number, y: number) {
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x)
    bottom = Math.max(bottom, y)
  }
  for (const name of names) {
    const node = flow.getNode(name)
    if (!node || node.hidden) return
    const { x, y } = node.position
    include(x, y)
    include(x + (node.measured?.width ?? 280), y + (node.measured?.height ?? 120))
  }
  const edgeId = relation && foreignKeyId(table, relation.target, relation.column)
  const data = edgeId ? flow.getEdge(edgeId)?.data as OrthoEdgeData | undefined : undefined
  for (const point of data?.points ?? []) include(point.x, point.y)

  const width = canvas.clientWidth
  const height = canvas.clientHeight
  const current = flow.getViewport()
  const zoom = Math.max(0.05, Math.min(current.zoom, width * 0.88 / (right - left), height * 0.88 / (bottom - top)))
  const x = (width - (left + right) * zoom) / 2
  const y = (height - (top + bottom) * zoom) / 2
  if (Math.abs(current.x - x) > 1 || Math.abs(current.y - y) > 1 || zoom !== current.zoom) {
    const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 280
    void flow.setViewport({ x, y, zoom }, { duration, interpolate: 'linear' })
  }
  return { names, edgeId }
}
