import type { Layout, Table } from '../../types/schema'
import { neighborsOf } from '../tableGraph'
import { COMPONENT_GAP_X } from '../spacing'

type CardSize = { width: number; height: number }
type NodePositions = Layout['positions']

function footprint(card: CardSize) {
  return Math.hypot(card.width, card.height) / 2 + 16
}

export function placeRadially(tables: Table[], sizes: Map<string, CardSize>, center: string): NodePositions {
  const neighbors = neighborsOf(tables)
  const positions: NodePositions = {}
  const visited = new Set<string>()
  const roots = [center, ...tables.map(t => t.name).sort((a, b) => neighbors.get(b)!.size - neighbors.get(a)!.size)]
  let nextComponentX = 0
  for (const root of roots) {
    if (visited.has(root)) continue
    visited.add(root)
    const members = [root]
    const rootSize = sizes.get(root)!
    positions[root] = { x: -rootSize.width / 2, y: -rootSize.height / 2 }
    let outerRadius = footprint(rootSize)
    const angles = new Map<string, number>()
    let level = [root]
    while (level.length) {
      const next: { name: string; half: number; parentAngle?: number }[] = []
      for (const name of level) {
        for (const neighbor of neighbors.get(name)!) {
          if (visited.has(neighbor)) continue
          visited.add(neighbor)
          next.push({ name: neighbor, half: footprint(sizes.get(neighbor)!), parentAngle: angles.get(name) })
        }
      }

      if (!next.length) break
      const fullTurn = 2 * Math.PI
      const innerRadius = outerRadius + Math.max(...next.map(node => node.half))
      const arcAt = (half: number, radius: number) => 2 * Math.asin(half / radius)
      // Allow a small expansion to keep a nearly full level on one ring.
      let used = 0
      let capacity = 0
      for (const node of next) {
        used += arcAt(node.half, innerRadius * 1.12)
        if (used > fullTurn) break
        capacity++
      }
      // A second ring one card diameter farther out fits about 2π more
      // equal-size cards. Balance dense levels across those two rings.
      const split = Math.max(capacity, Math.ceil((next.length - 2 * Math.PI) / 2), 1)
      const bands = split >= next.length ? [next] : [next.slice(0, split), next.slice(split)]
      for (const band of bands) {
        const bandHalf = Math.max(...band.map(node => node.half))
        const minRadius = outerRadius + bandHalf
        const occupied = (radius: number) => band.reduce((sum, node) => sum + arcAt(node.half, radius), 0)
        let r = minRadius
        if (occupied(r) > fullTurn) {
          // Equal sectors sized for the largest card give a safe upper bound.
          let low = minRadius
          r = bandHalf / Math.sin(Math.PI / band.length)
          while (r - low > 0.25) {
            const mid = (low + r) / 2
            if (occupied(mid) > fullTurn) low = mid
            else r = mid
          }
        }
        const arcs = band.map(node => Math.asin(node.half / r))
        const space = (2 * Math.PI - 2 * arcs.reduce((sum, arc) => sum + arc, 0)) / band.length
        let angle = -arcs[0]
        const bearings = arcs.map(arc => {
          const bearing = angle + arc
          angle += 2 * arc + space
          return bearing
        })
        let cos = 0, sin = 0
        band.forEach(({ parentAngle }, i) => {
          if (parentAngle === undefined) return
          cos += Math.cos(parentAngle - bearings[i])
          sin += Math.sin(parentAngle - bearings[i])
        })
        const rotation = Math.hypot(cos, sin) > 0.001 ? Math.atan2(sin, cos) : 0
        band.forEach(({ name }, i) => {
          const bearing = bearings[i] + rotation
          const card = sizes.get(name)!
          positions[name] = { x: r * Math.cos(bearing) - card.width / 2, y: r * Math.sin(bearing) - card.height / 2 }
          angles.set(name, bearing)
          members.push(name)
        })
        outerRadius = r + bandHalf
      }
      level = next.map(node => node.name)
    }
    const left = Math.min(...members.map(name => positions[name].x))
    const right = Math.max(...members.map(name => positions[name].x + sizes.get(name)!.width))
    for (const name of members) positions[name].x += nextComponentX - left
    nextComponentX += right - left + COMPONENT_GAP_X
  }
  return positions
}
