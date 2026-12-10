import type { Layout, Table } from '../../types/schema'
import { TABLE_TYPES } from '../../utils/tableTypes'
import { neighborsOf } from '../tableGraph'
import { COMPONENT_GAP_X } from '../spacing'
import { compactDependencies } from './compactDependencies'
import { forceDirectedLayout } from './forceDirectedLayout'
import { computeELKLayout } from './elkLayout'

type NodePositions = Layout['positions']
export type OrganizeMode = 'dependencies' | 'radial' | 'types' | 'force'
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
    nextComponentX += right - left + COMPONENT_GAP_X
  }
  return positions
}

export async function organizeTables(tables: Table[], sizes: Map<string, CardSize>, mode: OrganizeMode, center?: string, aspectRatio?: number) {
  if (mode === 'force') return forceDirectedLayout(tables, sizes, aspectRatio)
  if (mode === 'types') return placeTypeLanes(tables, sizes)
  if (mode === 'radial' && center && sizes.has(center)) return placeRadially(tables, sizes, center)
  const heights = Object.fromEntries([...sizes].map(([name, size]) => [name, size.height]))
  const widths = Object.fromEntries([...sizes].map(([name, size]) => [name, size.width]))
  const { positions } = await computeELKLayout({ tables }, heights, undefined, widths)
  return aspectRatio ? compactDependencies(tables, positions, sizes, aspectRatio) : positions
}
