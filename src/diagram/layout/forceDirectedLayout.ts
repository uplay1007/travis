import ELK, { type ElkExtendedEdge } from 'elkjs/lib/elk.bundled.js'
import type { Layout, Table } from '../../types/schema'
import { SIDE_GAP_CLEARANCE } from '../spacing'
import { neighborsOf } from '../tableGraph'
import { resolveOverlaps, type Rect } from './separateNodes'

type Size = { width: number; height: number }

export async function forceDirectedLayout(
  tables: Table[], sizes: Map<string, Size>, aspectRatio = 16 / 9,
): Promise<Layout['positions']> {
  if (tables.length <= 1) return Object.fromEntries(tables.map(t => [t.name, { x: 0, y: 0 }]))

  // Simulate in viewport-relative coordinates, then restore canvas coordinates.
  // Padded rectangles reserve room for the connection lines around each card.
  const aspect = Math.max(0.75, Math.min(2, aspectRatio))
  const children = tables.map((table, i) => {
    const size = sizes.get(table.name)!
    return { id: String(i), width: (size.width + SIDE_GAP_CLEARANCE) / aspect, height: size.height + SIDE_GAP_CLEARANCE }
  })
  const index = new Map(tables.map((table, i) => [table.name, i]))
  const edges: ElkExtendedEdge[] = []
  for (const [name, neighbors] of neighborsOf(tables)) {
    const source = index.get(name)!
    for (const neighbor of neighbors) {
      const target = index.get(neighbor)!
      if (source < target) edges.push({ id: `edge-${source}-${target}`, sources: [String(source)], targets: [String(target)] })
    }
  }

  const graph = await new ELK().layout({
    id: 'root', children, edges,
    layoutOptions: {
      'elk.algorithm': 'force',
      'elk.force.model': 'FRUCHTERMAN_REINGOLD',
      'elk.randomSeed': '1',
      'elk.force.iterations': '200',
      'elk.separateConnectedComponents': 'true',
      // ELK scales its spring length by sqrt(node count). Compensate on large schemas.
      'elk.spacing.nodeNode': String(Math.max(2, 16 / Math.sqrt(tables.length))),
    },
  })
  const rects = new Map<string, Rect>()
  for (const node of graph.children ?? []) {
    const name = tables[Number(node.id)].name
    const size = sizes.get(name)!
    rects.set(name, { x: node.x! * aspect, y: node.y!, w: size.width + SIDE_GAP_CLEARANCE, h: size.height + SIDE_GAP_CLEARANCE })
  }
  return Object.fromEntries(resolveOverlaps(rects, new Set(), 2, 80))
}
