import type { Table, Column } from '../types/schema'
import { tableAccent } from './colors'

// Serializes tables + positions into a draw.io (mxGraph) document using the
// native "table" shape: each table is a container whose rows are two-cell
// tableRows (a key-marker column + the column name/type). Foreign keys become
// entity-relation edges anchored at the FK row.

const HEADER_H = 30
const ROW_H = 30
const MARKER_W = 46
const NAME_W = 210
const TABLE_W = MARKER_W + NAME_W

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

// key/constraint marker shown in the left column (draw.io tables have no native FK)
function keyBadge(c: Column): string {
  const parts: string[] = []
  if (c.primaryKey) parts.push('PK')
  if (c.foreignKey) parts.push('FK')
  if (c.unique && !c.primaryKey) parts.push('UQ')
  return parts.join(' ')
}

const TABLE_STYLE =
  'shape=table;startSize=30;container=1;collapsible=1;childLayout=tableLayout;' +
  'fixedRows=1;rowLines=0;fontStyle=1;align=center;resizeLast=1;html=1;'

function tableStyle(table: Table) {
  const accent = tableAccent(table)
  if (!/^#[a-f\d]{6}$/i.test(accent)) return TABLE_STYLE
  const [r, g, b] = [1, 3, 5].map(i => {
    const channel = parseInt(accent.slice(i, i + 2), 16) / 255
    return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4
  })
  const text = .2126 * r + .7152 * g + .0722 * b > .179 ? '#000000' : '#ffffff'
  return TABLE_STYLE + 'fillColor=' + accent + ';fontColor=' + text + ';swimlaneFillColor=#ffffff;'
}

const ROW_STYLE =
  'shape=tableRow;horizontal=0;startSize=0;swimlaneHead=0;swimlaneBody=0;strokeColor=inherit;' +
  'top=0;left=0;bottom=0;right=0;collapsible=0;dropTarget=0;fillColor=none;' +
  'points=[[0,0.5],[1,0.5]];portConstraint=eastwest;fontSize=12;html=1;'
const CELL_STYLE =
  'shape=partialRectangle;html=1;whiteSpace=wrap;connectable=0;strokeColor=inherit;overflow=hidden;' +
  'fillColor=none;fontColor=#1d2938;top=0;left=0;bottom=0;right=0;pointerEvents=1;'
// orthogonalEdgeStyle = right-angle (Manhattan) routing, the DB-diagram
// standard. The FK row's portConstraint=eastwest keeps edges leaving/entering
// horizontally while letting draw.io choose the correct side (east/west).
const EDGE_STYLE =
  'edgeStyle=orthogonalEdgeStyle;fontSize=12;html=1;rounded=0;' +
  'startArrow=ERmany;startFill=0;endArrow=ERone;endFill=0;'

export interface DrawioPage {
  name: string
  tables: Table[]
  positions: Record<string, { x: number; y: number }>
}

const tableHeight = (table: Table) => HEADER_H + Math.max(table.columns.length, 1) * ROW_H

// Organize can use folded cards. draw.io always opens all rows, so correct
// collisions on the page copy, keeping X and the original top-to-bottom order.
function pagePositions(tables: Table[], positions: DrawioPage['positions']) {
  const boxes = tables.map((table, i) => {
    const pos = positions[table.name] ?? { x: i * (TABLE_W + 80), y: 0 }
    return { name: table.name, x: Math.round(pos.x), y: Math.round(pos.y), height: tableHeight(table) }
  }).sort((a, b) => a.y - b.y)

  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i]
    for (let j = 0; j < i; j++) {
      const above = boxes[j]
      if (Math.abs(box.x - above.x) >= TABLE_W) continue
      const bottom = above.y + above.height
      if (box.y < bottom) box.y = bottom + 24
    }
  }
  return new Map(boxes.map(box => [box.name, box]))
}

// Renders one page's worth of mxCells (tables + their internal FK edges).
// Each <diagram> in the returned file owns a fully independent mxGraphModel
// / id namespace, so per-page ids (tbl0, tbl0r0, ...) never collide across
// pages — no prefixing needed.
function buildPageCells(
  tables: Table[],
  positions: Record<string, { x: number; y: number }>,
): string {
  const cells: string[] = []
  const placed = pagePositions(tables, positions)
  const tableId = new Map<string, string>()
  const rowId = new Map<string, string>() // key: `${table}\0${column}`

  tables.forEach((t, ti) => {
    const id = `tbl${ti}`
    tableId.set(t.name, id)
    const { x, y, height } = placed.get(t.name)!
    cells.push(
      `<mxCell id="${id}" value="${esc(esc(t.name))}" style="${tableStyle(t)}" vertex="1" parent="1">` +
        `<mxGeometry x="${x}" y="${y}" width="${TABLE_W}" height="${height}" as="geometry"/></mxCell>`,
    )

    t.columns.forEach((c, ci) => {
      const rid = `${id}r${ci}`
      rowId.set(`${t.name}\0${c.name}`, rid)
      cells.push(
        `<mxCell id="${rid}" value="" style="${ROW_STYLE}" vertex="1" parent="${id}">` +
          `<mxGeometry y="${HEADER_H + ci * ROW_H}" width="${TABLE_W}" height="${ROW_H}" as="geometry"/></mxCell>`,
      )
      // left marker column (PK / FK / UQ)
      cells.push(
        `<mxCell id="${rid}c0" value="${esc(keyBadge(c))}" style="${CELL_STYLE}align=center;fontStyle=1;fontSize=11;" vertex="1" parent="${rid}">` +
          `<mxGeometry width="${MARKER_W}" height="${ROW_H}" as="geometry"/></mxCell>`,
      )
      // column name (bold+underline for PK) + dimmed type. The label is HTML
      // (html=1); draw.io stores it XML-escaped, so build the raw markup then
      // escape the whole thing.   = non-breaking space between name & type.
      const nameFont = c.primaryKey ? 5 : 0
      const label = c.type ? `${esc(c.name)}  <font color="#737373">${esc(c.type)}</font>` : esc(c.name)
      cells.push(
        `<mxCell id="${rid}c1" value="${esc(label)}" style="${CELL_STYLE}align=left;spacingLeft=6;fontStyle=${nameFont};fontSize=12;" vertex="1" parent="${rid}">` +
          `<mxGeometry x="${MARKER_W}" width="${NAME_W}" height="${ROW_H}" as="geometry"/></mxCell>`,
      )
    })
  })

  let ei = 0
  for (const t of tables) {
    for (const c of t.columns) {
      if (!c.foreignKey) continue
      const parentId = tableId.get(c.foreignKey.table)
      if (!parentId) continue // FK points outside the exported set — skip
      const srcId = rowId.get(`${t.name}\0${c.name}`) ?? tableId.get(t.name)!
      cells.push(
        `<mxCell id="edge${ei++}" style="${EDGE_STYLE}" edge="1" parent="1" source="${srcId}" target="${parentId}">` +
          `<mxGeometry relative="1" as="geometry"/></mxCell>`,
      )
    }
  }

  return cells.join('\n        ')
}

// A drawio file can hold multiple independent <diagram> elements; the editor
// shows them as switchable tabs along the bottom, like sheets in a
// spreadsheet. One page per requested view (e.g. "All tables" + one per
// TraVis DB layout), each keeping that view's own table set and positions.
export function exportDrawio(pages: DrawioPage[]): string {
  const diagrams = pages.map((page, pi) => {
    const cells = buildPageCells(page.tables, page.positions)
    return `  <diagram id="page-${pi}" name="${esc(page.name)}">
    <mxGraphModel dx="1200" dy="800" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1169" pageHeight="826" math="0" shadow="0">
      <root>
        <mxCell id="0"/>
        <mxCell id="1" parent="0"/>
        ${cells}
      </root>
    </mxGraphModel>
  </diagram>`
  })

  return `<mxfile host="TraVis DB">
${diagrams.join('\n')}
</mxfile>
`
}
