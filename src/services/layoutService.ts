import ELK, { type ElkNode, type ElkExtendedEdge, type ElkPort } from 'elkjs/lib/elk.bundled.js'
import { TABLE_TYPES } from '../utils/tableTypes'
import type { Pt, Rect } from '../utils/orthoRoute'
import type { Schema, Table } from '../types/schema'

const NODE_WIDTH = 280
const COLUMN_HEIGHT = 32
const HEADER_HEIGHT = 44
const TAGS_HEIGHT = 32 
const ROW_WRAP = 3600 
const COMP_GAP_X = 200 
const COMP_GAP_Y = 240

function defaultNodeHeight(cols: number, hasTags: boolean) {
  return HEADER_HEIGHT + (cols * COLUMN_HEIGHT) + 24 + (hasTags ? TAGS_HEIGHT : 0)
}

function neighborsOf(tables: Table[]) {
  const adj = new Map<string, Set<string>>()
  tables.forEach(t => adj.set(t.name, new Set()))
  for (const t of tables) {
    for (const col of t.columns) {
      if (!col.foreignKey) continue
      const tgt = col.foreignKey.table
      if (tgt === t.name || !adj.has(tgt)) continue
      adj.get(t.name)!.add(tgt)
      adj.get(tgt)!.add(t.name)
    }
  }
  return adj
}

function getComponents(schema: Schema): string[][] {
  const adj = neighborsOf(schema.tables)
  const visited = new Set<string>()
  const components: string[][] = []
  for (const t of schema.tables) {
    if (visited.has(t.name)) continue
    const group: string[] = []
    const stack = [t.name]
    while (stack.length) {
      const node = stack.pop()!
      if (visited.has(node)) continue
      visited.add(node)
      group.push(node)
      adj.get(node)?.forEach(n => { if (!visited.has(n)) stack.push(n) })
    }
    components.push(group)
  }
  return components.sort((a, b) => b.length - a.length)
}

export interface RoutePoint { x: number; y: number }
export type NodePositions = Record<string, { x: number; y: number }>
export interface ElkRoutes {
  bounds: Map<string, Rect>
  paths: Map<string, Pt[]>
}

interface OrganizedLayout {
  positions: NodePositions
  elkRoutes?: ElkRoutes
}

// Same PK-first / FK-second / rest-last ordering TableNode renders columns
// in, so a port's position in the FIXED_ORDER list matches its visual row.
function visualColumnOrder(t: Table) {
  return [
    ...t.columns.filter(c => c.primaryKey),
    ...t.columns.filter(c => c.foreignKey && !c.primaryKey),
    ...t.columns.filter(c => !c.primaryKey && !c.foreignKey),
  ]
}

// One ELK port per FK column (EAST, outgoing) and per column some other
// table's FK targets (WEST, incoming), so edges attach — and ELK's crossing
// minimization reasons about attachment — at the specific row, not the node.
function buildPorts(tables: Table[]): Map<string, ElkPort[]> {
  const names = new Set(tables.map(t => t.name))
  const referenced = new Map<string, Set<string>>()
  for (const t of tables) {
    for (const col of t.columns) {
      if (!col.foreignKey || col.foreignKey.table === t.name) continue
      if (!names.has(col.foreignKey.table)) continue
      const set = referenced.get(col.foreignKey.table) ?? new Set<string>()
      set.add(col.foreignKey.column)
      referenced.set(col.foreignKey.table, set)
    }
  }

  const ports = new Map<string, ElkPort[]>()
  for (const t of tables) {
    const ref = referenced.get(t.name)
    const tablePorts: ElkPort[] = []
    for (const col of visualColumnOrder(t)) {
      if (ref?.has(col.name)) {
        tablePorts.push({ id: portId(t.name, col.name, 'west'), width: 1, height: 1, layoutOptions: { 'elk.port.side': 'WEST' } })
      }
      if (col.foreignKey && col.foreignKey.table !== t.name && names.has(col.foreignKey.table)) {
        tablePorts.push({ id: portId(t.name, col.name, 'east'), width: 1, height: 1, layoutOptions: { 'elk.port.side': 'EAST' } })
      }
    }
    if (tablePorts.length) ports.set(t.name, tablePorts)
  }
  return ports
}

function portId(table: string, column: string, side: 'east' | 'west') {
  return `${table}::${column}::${side}`
}

export async function computeELKLayout(
  schema: Schema,
  measuredHeights?: Record<string, number>,
  filterTableNames?: Set<string>,
  measuredWidths?: Record<string, number>,
): Promise<OrganizedLayout> {
  const elk = new ELK()
  const filteredSchema = filterTableNames
    ? { ...schema, tables: schema.tables.filter(t => filterTableNames.has(t.name)) }
    : schema
  const components = getComponents(filteredSchema)
  const allPositions: NodePositions = {}
  const elkRoutes: ElkRoutes = { bounds: new Map(), paths: new Map() }

  let curX = 0, curY = 0, rowH = 0

  for (const group of components) {
    const tables = filteredSchema.tables.filter(t => group.includes(t.name))
    const portsByTable = buildPorts(tables)

    const children: ElkNode[] = tables.map(t => {
      const hasTags = !!(t.tags && t.tags.length > 0)
      const h = measuredHeights?.[t.name] ?? defaultNodeHeight(t.columns.length, hasTags)
      const ports = portsByTable.get(t.name)
      return {
        id: t.name,
        width: measuredWidths?.[t.name] ?? NODE_WIDTH,
        height: h,
        ...(ports ? { ports, layoutOptions: { 'elk.portConstraints': 'FIXED_ORDER' } } : {}),
      }
    })

    const seen = new Set<string>()
    const edges: ElkExtendedEdge[] = []
    for (const t of tables) {
      for (const col of t.columns) {
        if (!col.foreignKey) continue
        const tgt = col.foreignKey.table
        if (tgt === t.name) continue
        if (!tables.find(x => x.name === tgt)) continue
        const key = `${t.name}-${tgt}-${col.name}`
        if (seen.has(key)) continue
        seen.add(key)
        edges.push({
          id: key,
          sources: [portId(t.name, col.name, 'east')],
          targets: [portId(tgt, col.foreignKey.column, 'west')],
        })
      }
    }

    const result = await elk.layout({
      id: 'root',
      layoutOptions: {
        'algorithm': 'layered',
        'elk.direction': 'RIGHT',
        'elk.edgeRouting': 'ORTHOGONAL',
        'elk.layered.spacing.nodeNodeBetweenLayers': '200',
        'elk.spacing.nodeNode': '60',
        'elk.layered.spacing.edgeNodeBetweenLayers': '40',
        'elk.spacing.edgeEdge': '20',
        'elk.layered.spacing.edgeEdgeBetweenLayers': '20',
        'elk.padding': '[top=60,left=60,bottom=60,right=60]',
        'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
        'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
        'elk.layered.thoroughness': '50',
        'elk.layered.cycleBreaking.strategy': 'DEPTH_FIRST',
      },
      children,
      edges,
    })

    const nodes = result.children ?? []
    if (nodes.length === 0) continue

    const nodeRects = nodes.map(n => ({
      x: n.x ?? 0,
      y: n.y ?? 0,
      w: n.width ?? NODE_WIDTH,
      h: n.height ?? 100
    }))

    const minX = Math.min(...nodeRects.map(r => r.x))
    const minY = Math.min(...nodeRects.map(r => r.y))
    const maxX = Math.max(...nodeRects.map(r => r.x + r.w))
    const maxY = Math.max(...nodeRects.map(r => r.y + r.h))
    
    const w = maxX - minX
    const h = maxY - minY

    if (curX > 0 && curX + w > ROW_WRAP) {
      curX = 0
      curY += rowH + COMP_GAP_Y
      rowH = 0
    }

    const offsetX = curX - minX
    const offsetY = curY - minY

    nodes.forEach((node, i) => {
      const { x, y, w, h } = nodeRects[i]
      const position = { x: x + offsetX, y: y + offsetY }
      allPositions[node.id] = position
      elkRoutes.bounds.set(node.id, { ...position, width: w, height: h })
    })
    for (const edge of result.edges ?? []) {
      const [section, extraSection] = edge.sections ?? []
      if (!section || extraSection) continue
      const points = [section.startPoint, ...(section.bendPoints ?? []), section.endPoint]
      elkRoutes.paths.set(edge.id, points.map(({ x, y }) => ({ x: x + offsetX, y: y + offsetY })))
    }
    curX += w + COMP_GAP_X
    rowH = Math.max(rowH, h)
  }

  return { positions: allPositions, elkRoutes }
}

export type OrganizeMode = 'dependencies' | 'radial' | 'types'
type CardSize = { width: number; height: number }
const CARD_GAP = 64

function placeTypeLanes(tables: Table[], sizes: Map<string, CardSize>): NodePositions {
  const neighbors = neighborsOf(tables)
  const lanes = [...TABLE_TYPES.map(type => type.value), undefined]
    .map(type => tables.filter(table => table.type === type).map(table => table.name))
    .filter(lane => lane.length)
  const rank = new Map<string, number>()
  const updateRanks = (lane: string[]) => lane.forEach((name, i) => rank.set(name, (i + 0.5) / lane.length))
  lanes.forEach(updateRanks)
  // Barycentric sweeps bring related cards in different lanes to similar heights.
  for (const sweep of [lanes, [...lanes].reverse()]) {
    for (const lane of sweep) {
      const weights = new Map(lane.map(name => {
        const adjacent = [...neighbors.get(name)!]
        const mean = adjacent.reduce((sum, n) => sum + rank.get(n)!, 0) / adjacent.length
        return [name, adjacent.length ? mean : rank.get(name)!]
      }))
      lane.sort((a, b) => weights.get(a)! - weights.get(b)!)
      updateRanks(lane)
    }
  }
  const positions: NodePositions = {}
  let x = 0
  for (const lane of lanes) {
    const totalHeight = lane.reduce((sum, name) => sum + sizes.get(name)!.height + CARD_GAP, -CARD_GAP)
    let y = -totalHeight / 2
    let width = 0
    for (const name of lane) {
      positions[name] = { x, y }
      const card = sizes.get(name)!
      y += card.height + CARD_GAP
      width = Math.max(width, card.width)
    }
    x += width + 2 * CARD_GAP
  }
  return positions
}

function placeRadially(tables: Table[], sizes: Map<string, CardSize>, center: string): NodePositions {
  const neighbors = neighborsOf(tables)
  const positions: NodePositions = {}
  const visited = new Set<string>()
  const roots = [center, ...tables.map(t => t.name).sort((a, b) => neighbors.get(b)!.size - neighbors.get(a)!.size)]
  let nextComponentX = 0
  for (const root of roots) {
    if (visited.has(root)) continue
    let ring = [root]
    visited.add(root)
    const members: string[] = []
    let radius = 0
    let previousHalf = 0
    const angles = new Map<string, number>()
    const parent = new Map<string, string>()
    while (ring.length) {
      // Bounding circles account for wide and tall cards in every view mode.
      const half = Math.max(...ring.map(name => {
        const card = sizes.get(name)!
        return Math.hypot(card.width, card.height) / 2
      }))
      const step = 2 * Math.PI / ring.length
      if (members.length) {
        const chordRadius = ring.length > 1 ? (half + CARD_GAP / 2) / Math.sin(step / 2) : 0
        radius = Math.max(radius + previousHalf + half + CARD_GAP, chordRadius)
      }

      // Rotate the ring toward its parents while keeping siblings together.
      let cos = 0, sin = 0
      ring.forEach((name, i) => {
        const p = parent.get(name)
        if (!p || p === root) return
        const delta = angles.get(p)! - i * step
        cos += Math.cos(delta)
        sin += Math.sin(delta)
      })
      const rotation = Math.hypot(cos, sin) > 0.001 ? Math.atan2(sin, cos) : 0
      const next: string[] = []
      ring.forEach((name, i) => {
        const angle = rotation + i * step
        angles.set(name, angle)
        const card = sizes.get(name)!
        positions[name] = { x: radius * Math.cos(angle) - card.width / 2, y: radius * Math.sin(angle) - card.height / 2 }
        members.push(name)
        for (const n of neighbors.get(name)!) {
          if (visited.has(n)) continue
          visited.add(n)
          parent.set(n, name)
          next.push(n)
        }
      })
      previousHalf = half
      ring = next
    }
    const left = Math.min(...members.map(name => positions[name].x))
    const right = Math.max(...members.map(name => positions[name].x + sizes.get(name)!.width))
    for (const name of members) positions[name].x += nextComponentX - left
    nextComponentX += right - left + COMP_GAP_X
  }
  return positions
}

export async function organizeTables(tables: Table[], sizes: Map<string, CardSize>, mode: OrganizeMode, center?: string): Promise<OrganizedLayout> {
  if (mode === 'types') return { positions: placeTypeLanes(tables, sizes) }
  if (mode === 'radial' && center && sizes.has(center)) return { positions: placeRadially(tables, sizes, center) }
  const heights = Object.fromEntries([...sizes].map(([name, size]) => [name, size.height]))
  const widths = Object.fromEntries([...sizes].map(([name, size]) => [name, size.width]))
  return computeELKLayout({ tables }, heights, undefined, widths)
}
