import type { Schema, Table } from '../types/schema'

export function neighborsOf(tables: Table[]) {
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

export function getComponents(schema: Schema): string[][] {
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

// Exclusive neighbors have just one partner among the tables visible in this view.
export function exclusiveNeighbors(tables: Table[], focus: string): string[] {
  const neighbors = neighborsOf(tables)
  return tables.filter(table => {
    const partners = neighbors.get(table.name)!
    return partners.size === 1 && partners.has(focus)
  }).map(table => table.name)
}

// The set lit by a plain click: the focused table plus every table joined to it
// by a foreign key in either direction.
export function fkNeighborhood(tables: Table[], focus: string): Set<string> {
  const set = new Set<string>([focus])
  for (const t of tables) {
    for (const col of t.columns) {
      if (!col.foreignKey) continue
      if (t.name === focus) set.add(col.foreignKey.table)
      if (col.foreignKey.table === focus) set.add(t.name)
    }
  }
  return set
}
