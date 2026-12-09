import type { Layout, Table } from '../../types/schema'
import { getComponents, neighborsOf } from '../tableGraph'
import { COMPONENT_GAP_X } from '../spacing'
import { layoutBounds } from './layoutBounds'

type Positions = Layout['positions']
type Size = { width: number; height: number }
type Graph = Map<string, Map<string, number>>
const GAP = 72

function placeComponent(names: string[], seed: Positions, sizes: Map<string, Size>,
  neighbors: Graph, aspect: number): Positions {
  const count = names.length
  const mean = (axis: keyof Size) => names.reduce((sum, name) => sum + sizes.get(name)![axis], 0) / count
  const pitchX = mean('width') + GAP, pitchY = mean('height') + GAP
  const columns = Math.max(1, Math.min(count, Math.round(Math.sqrt(count * aspect * pitchY / pitchX))))

  // Start close to ELK's dependency order, then shorten the links incident to
  // each card. Swapping two slots leaves every other card in place.
  const cards = [...names].sort((a, b) => seed[a].y - seed[b].y || seed[a].x - seed[b].x)
  for (let i = 0; i < count; i += columns) {
    const row = cards.slice(i, i + columns).sort((a, b) => seed[a].x - seed[b].x)
    cards.splice(i, row.length, ...row)
  }
  const slots = new Map(cards.map((name, i) => [name, i]))
  const col = (i: number) => i % columns
  const row = (i: number) => Math.floor(i / columns)
  function linkCost(name: string, slot: number, other: string, otherSlot: number) {
    const dx = (col(otherSlot) - col(slot)) * pitchX
    const dy = (row(otherSlot) - row(slot)) * pitchY
    // Prefer ELK's left-to-right order when two placements are similarly close.
    const backwards = dx * Math.sign(seed[other].x - seed[name].x) < 0
    return Math.hypot(dx, dy) + (backwards ? 0.2 * Math.abs(dx) : 0)
  }
  function moveCost(name: string, from: number, to: number, swapping: string) {
    let delta = 0
    for (const [other, weight] of neighbors.get(name)!) {
      const current = slots.get(other)
      if (current === undefined) continue
      const next = other === swapping ? from : current
      const change = linkCost(name, to, other, next) - linkCost(name, from, other, current)
      delta += weight * (other === swapping ? change / 2 : change)
    }
    return delta
  }
  for (let pass = 0; pass < 12; pass++) {
    let changed = false
    for (let i = 0; i < count; i++) {
      let best = i, bestDelta = -0.01
      // On very large schemas search nearby rows to bound the number of trials.
      const end = count <= 128 ? count : Math.min(count, i + 3 * columns)
      for (let j = i + 1; j < end; j++) {
        const delta = moveCost(cards[i], i, j, cards[j]) + moveCost(cards[j], j, i, cards[i])
        if (delta < bestDelta) { best = j; bestDelta = delta }
      }
      if (best === i) continue
      slots.set(cards[i], best).set(cards[best], i)
      const current = cards[i]
      cards[i] = cards[best]
      cards[best] = current
      changed = true
    }
    if (!changed) break
  }

  const widths: number[] = [], heights: number[] = []
  cards.forEach((name, i) => {
    const size = sizes.get(name)!
    widths[col(i)] = Math.max(widths[col(i)] ?? 0, size.width)
    heights[row(i)] = Math.max(heights[row(i)] ?? 0, size.height)
  })
  function offsets(lengths: number[]) {
    let pos = 0
    return lengths.map(length => {
      const start = pos
      pos += length + GAP
      return start
    })
  }
  const xs = offsets(widths), ys = offsets(heights)
  return Object.fromEntries(cards.map((name, i) => [name, { x: xs[col(i)], y: ys[row(i)] }]))
}

// Greedy modularity merging: an FK to a widely used table is weaker evidence
// for grouping than the same FK between two otherwise close-knit groups.
function clusterComponent(names: string[], neighbors: Graph) {
  const members = new Map(names.map(name => [name, [name]]))
  const links: Graph = new Map(names.map(name => [name, new Map(neighbors.get(name))]))
  const degrees = new Map(names.map(name => [name, links.get(name)!.size]))
  const totalDegree = [...degrees.values()].reduce((a, b) => a + b, 0)
  while (true) {
    let bestGain = 0
    let pair: [string, string] | undefined
    for (const [a, others] of links) {
      for (const [b, weight] of others) {
        if (a >= b) continue
        const gain = weight - degrees.get(a)! * degrees.get(b)! / totalDegree
        if (gain > bestGain) { bestGain = gain; pair = [a, b] }
      }
    }
    if (!pair) break
    const [a, b] = pair
    const group = links.get(a)!
    for (const [other, weight] of links.get(b)!) {
      links.get(other)!.delete(b)
      if (other === a) continue
      const combined = (group.get(other) ?? 0) + weight
      group.set(other, combined)
      links.get(other)!.set(a, combined)
    }
    links.delete(b)
    members.get(a)!.push(...members.get(b)!)
    members.delete(b)
    degrees.set(a, degrees.get(a)! + degrees.get(b)!)
  }
  return { members, links }
}

function placeClusters(names: string[], seed: Positions, sizes: Map<string, Size>, neighbors: Graph, aspect: number) {
  if (names.length <= 8) return placeComponent(names, seed, sizes, neighbors, aspect)
  const { members, links } = clusterComponent(names, neighbors)
  const clusterSizes = new Map<string, Size>()
  const local = new Map<string, Positions>()
  const centers: Positions = {}
  for (const [id, group] of members) {
    const positions = placeComponent(group, seed, sizes, neighbors, aspect)
    local.set(id, positions)
    clusterSizes.set(id, layoutBounds(positions, sizes))
    centers[id] = {
      x: group.reduce((sum, n) => sum + seed[n].x, 0) / group.length,
      y: group.reduce((sum, n) => sum + seed[n].y, 0) / group.length,
    }
  }
  const offsets = placeComponent([...members.keys()], centers, clusterSizes, links, aspect)
  const result: Positions = {}
  for (const [id, group] of local) {
    for (const [name, p] of Object.entries(group)) {
      result[name] = { x: offsets[id].x + p.x, y: offsets[id].y + p.y }
    }
  }
  return result
}

export function compactDependencies(tables: Table[], seed: Positions, sizes: Map<string, Size>, aspectRatio: number): Positions {
  const neighbors: Graph = new Map([...neighborsOf(tables)].map(([name, adjacent]) =>
    [name, new Map([...adjacent].map(other => [other, 1]))]))
  const aspect = Math.max(16 / 9, Math.min(2, aspectRatio))
  const blocks = getComponents({ tables }).map(names => {
    const positions = placeClusters(names, seed, sizes, neighbors, aspect)
    return { positions, ...layoutBounds(positions, sizes) }
  })
  // Wrap whole connected components. Independent chains never share a block.
  const area = blocks.reduce((sum, b) => sum + (b.width + COMPONENT_GAP_X) * (b.height + GAP), 0)
  const limit = Math.max(Math.sqrt(area * aspect), ...blocks.map(b => b.width))
  const result: Positions = {}
  let x = 0, y = 0, rowHeight = 0
  for (const block of blocks) {
    if (x && x + block.width > limit) {
      y += rowHeight + COMPONENT_GAP_X
      x = 0
      rowHeight = 0
    }
    for (const [name, pos] of Object.entries(block.positions)) result[name] = { x: x + pos.x, y: y + pos.y }
    x += block.width + COMPONENT_GAP_X
    rowHeight = Math.max(rowHeight, block.height)
  }
  return result
}
