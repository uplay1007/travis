import type { Edge } from '@xyflow/react'
import type { Column, Table } from '../../types/schema'
import { tableAccent } from '../../utils/colors'
import type { OrthoEdgeData } from './OrthoEdge'

function getRelType(table: Table, col: Column): '1:1' | '1:N' | 'N:M' {
  // A single-column primary key is unique. In a junction table, each
  // member of a composite primary key can repeat independently.
  if (col.unique) return '1:1'
  if (col.primaryKey) {
    return table.columns.some(column => column !== col && column.primaryKey) ? '1:N' : '1:1'
  }
  const fkCols = table.columns.filter(c => c.foreignKey)
  if (fkCols.length >= 2 && fkCols.length >= table.columns.length - 1) return 'N:M'
  return '1:N'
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
      const key = `${table.name}-${target}-${col.name}`
      if (seen.has(key)) continue
      seen.add(key)
      edges.push({
        id: key, source: table.name, target,
        type: 'fk',
        // placeholder side — displayEdges overrides this per-edge once node
        // geometry is available, based on the two tables' actual positions
        // (see pickBestSides/fanOutSideAnchors).
        sourceHandle: 'right',
        targetHandle: 'left',
        data: {
          label: `${col.name} → ${col.foreignKey.column}`,
          color: '#4b5563',
          relType: getRelType(table, col),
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
