import type { Layout, Table } from '../../types/schema'
import { TABLE_TYPES } from '../../utils/tableTypes'
import { neighborsOf } from '../tableGraph'
import { placeRadially } from './radialLayout'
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

export async function organizeTables(tables: Table[], sizes: Map<string, CardSize>, mode: OrganizeMode, center?: string, aspectRatio?: number) {
  if (mode === 'force') return forceDirectedLayout(tables, sizes, aspectRatio)
  if (mode === 'types') return placeTypeLanes(tables, sizes)
  if (mode === 'radial' && center && sizes.has(center)) return placeRadially(tables, sizes, center)
  const heights = Object.fromEntries([...sizes].map(([name, size]) => [name, size.height]))
  const widths = Object.fromEntries([...sizes].map(([name, size]) => [name, size.width]))
  const { positions } = await computeELKLayout({ tables }, heights, undefined, widths)
  return aspectRatio ? compactDependencies(tables, positions, sizes, aspectRatio) : positions
}
