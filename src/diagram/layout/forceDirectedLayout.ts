import Elk, { type ELK, type ElkExtendedEdge } from 'elkjs/lib/elk.bundled.js'
import type { Layout, Table } from '../../types/schema'
import { COMPONENT_GAP_X, SIDE_GAP_CLEARANCE } from '../spacing'
import { getComponents } from '../tableGraph'
import { layoutBounds } from './layoutBounds'
import { resolveOverlaps, type Rect } from './separateNodes'
import { clusterComponent, tableLinks, type Graph } from './tableCommunities'

type Size = { width: number; height: number }
type Positions = Layout['positions']

async function simulate(
  elk: ELK, names: string[], sizes: Map<string, Size>, links: Graph, aspect: number, gap: number,
): Promise<Positions> {
  if (names.length <= 1) return Object.fromEntries(names.map(name => [name, { x: 0, y: 0 }]))

  const index = new Map(names.map((name, i) => [name, i]))
  const children = names.map((name, i) => {
    const { width, height } = sizes.get(name)!
    // ELK repels bounding circles. Use smaller cores for the simulation,
    // then separate the actual rectangles to keep elongated cards or groups compact.
    return { id: String(i), width: (width + gap) / (2 * aspect), height: (height + gap) / 2 }
  })
  const edges: ElkExtendedEdge[] = []
  for (const [source, name] of names.entries()) {
    for (const [neighbor, weight] of links.get(name)!) {
      const target = index.get(neighbor)
      if (target === undefined || source >= target) continue
      // Multiple bridges pull two communities closer, with diminishing returns.
      for (let i = 0; i < Math.round(Math.sqrt(weight)); i++) {
        edges.push({ id: `edge-${edges.length}`, sources: [String(source)], targets: [String(target)] })
      }
    }
  }

  const graph = await elk.layout({
    id: 'root', children, edges,
    layoutOptions: {
      'elk.algorithm': 'force',
      'elk.force.model': 'FRUCHTERMAN_REINGOLD',
      'elk.randomSeed': '1',
      'elk.force.iterations': '200',
      'elk.separateConnectedComponents': 'true',
      'elk.spacing.nodeNode': String(Math.max(2, 16 / Math.sqrt(names.length))),
    },
  })
  const rects = new Map<string, Rect>()
  for (const node of graph.children ?? []) {
    const name = names[Number(node.id)]
    const { width, height } = sizes.get(name)!
    const x = (node.x! + node.width! / 2) * aspect - width / 2
    const y = node.y! + node.height! / 2 - height / 2
    rects.set(name, { x, y, w: width + gap, h: height + gap })
  }
  return Object.fromEntries(resolveOverlaps(rects, new Set(), 2, 80))
}

export async function forceDirectedLayout(
  tables: Table[], sizes: Map<string, Size>, aspectRatio = 16 / 9,
): Promise<Positions> {
  const elk = new Elk()
  const aspect = Math.max(0.75, Math.min(2, aspectRatio))
  const links = tableLinks(tables)
  const groupLinks: Graph = new Map()
  const groupSizes = new Map<string, Size>()
  const groups = new Map<string, Positions>()

  for (const component of getComponents({ tables })) {
    const communities = clusterComponent(component, links)
    for (const [id, names] of communities.members) {
      const positions = await simulate(elk, names, sizes, links, aspect, SIDE_GAP_CLEARANCE)
      const bounds = layoutBounds(positions, sizes)
      for (const p of Object.values(positions)) {
        p.x -= bounds.x
        p.y -= bounds.y
      }
      groups.set(id, positions)
      groupSizes.set(id, bounds)
      groupLinks.set(id, communities.links.get(id)!)
    }
  }

  // Each community now repels its neighbors as a whole. Reserve a wider
  // corridor between their bounding boxes than between individual cards.
  const offsets = await simulate(elk, [...groups.keys()], groupSizes, groupLinks, aspect, COMPONENT_GAP_X)
  return Object.fromEntries([...groups].flatMap(([id, positions]) =>
    Object.entries(positions).map(([name, p]) => [name, { x: offsets[id].x + p.x, y: offsets[id].y + p.y }]),
  ))
}
