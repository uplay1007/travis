import { inferEnds } from '../../utils/cardinality'
import type { Edge } from '@xyflow/react'
import type { Table } from '../../types/schema'
import { tableAccent } from '../../utils/colors'
import type { OrthoEdgeData } from './OrthoEdge'

export function foreignKeyId(source: string, target: string, column: string) {
  return [source, target, column].map(part => encodeURIComponent(part).replace(/-/g, '%2D')).join('-')
}

export function foreignKeyEdges(tables: Table[]): Edge[] {
  const tableMap = new Map(tables.map(t => [t.name, t]))
  const edges: Edge[] = []
  const seen = new Set<string>()
  for (const table of tables) {
    for (const col of table.columns) {
      if (!col.foreignKey) continue
      const target = col.foreignKey.table
      if (target === table.name) continue
      const targetTable = tableMap.get(target)
      if (!targetTable) continue
      const key = foreignKeyId(table.name, target, col.name)
      if (seen.has(key)) continue
      seen.add(key)
      edges.push({
        id: key, source: table.name, target,
        type: 'fk', selectable: false, deletable: false,
        // placeholder side — displayEdges overrides this per-edge once node
        // geometry is available, based on the two tables' actual positions
        // (see pickBestSides/fanOutSideAnchors).
        sourceHandle: 'right',
        targetHandle: 'left',
        data: {
          label: `${col.name} → ${col.foreignKey.column}`,
          color: '#959aa1',
          ends: { ...inferEnds(table, col), ...col.foreignKey.ends },
          sourceColor: tableAccent(table),
          targetColor: tableAccent(targetTable),
          sourceColumn: col.name,
          targetColumn: col.foreignKey.column,
        } satisfies OrthoEdgeData,
      })
    }
  }
  return edges
}
