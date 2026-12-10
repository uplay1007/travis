import type { Table } from '../../types/schema'
import { neighborsOf } from '../tableGraph'

export type Graph = Map<string, Map<string, number>>

export function tableLinks(tables: Table[]): Graph {
  return new Map([...neighborsOf(tables)].map(([name, adjacent]) =>
    [name, new Map([...adjacent].map(other => [other, 1]))]))
}

// Greedy modularity merging: an FK to a widely used table is weaker evidence
// for grouping than the same FK between two otherwise close-knit groups.
export function clusterComponent(names: string[], neighbors: Graph) {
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
