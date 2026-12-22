import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { createServer } from 'vite'

// Use the app's TypeScript loader without opening a network port.
const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => vite.close())
const { schemaToDSL, dslToSchema } = await vite.ssrLoadModule('/src/utils/schemaDSL.ts')
const { schemaToStructured, structuredToSchema } = await vite.ssrLoadModule('/src/utils/structuredJSON.ts')
const { parseSQL, exportSQL } = await vite.ssrLoadModule('/src/utils/parsers/sql.ts')
const { exportDrawio } = await vite.ssrLoadModule('/src/utils/drawioExport.ts')
const { tableAccent } = await vite.ssrLoadModule('/src/utils/colors.ts')
const { demoSchemas, openDemoSchema } = await vite.ssrLoadModule('/src/utils/demoSchemas.ts')

const example = `Table orders {
  customer_id integer
}
Table customers {
  id integer pk
}
Relations {
  orders.customer_id *--1 customers.id
}`
const fk = schema => schema.tables[0].columns[0].foreignKey
const valid = (text, previous) => {
  const result = dslToSchema(text, previous)
  assert.deepEqual(result.diagnostics, [])
  return result
}

test('all 16 operators keep the FK on the left through DSL and JSON', () => {
  const values = { 0: '0..1', 1: '1..1', '*': '0..N', '+': '1..N' }
  for (const [a, source] of Object.entries(values)) for (const [b, target] of Object.entries(values)) {
    const input = example.replace('*--1', a + '--' + b)
    const { schema } = valid(input)
    assert.deepEqual(fk(schema), { table: 'customers', column: 'id', ends: { source, target } })
    const restored = structuredToSchema(schemaToStructured(schema))
    assert.deepEqual(fk(restored), fk(schema))
    assert.ok(schemaToDSL(restored).includes('orders.customer_id ' + a + '--' + b + ' customers.id\n'))
  }
  for (const bad of ['*--2', '1--', '1--1 customers.id n:1 >']) {
    assert.ok(dslToSchema(example.replace('*--1', bad)).diagnostics.length)
  }
})

test('old arrows normalize to FK first, Auto follows constraints and manual ends persist', () => {
  const old = example.replace('orders.customer_id *--1 customers.id', 'customers.id < orders.customer_id auto:n')
  const { schema } = valid(old)
  assert.deepEqual(fk(schema).ends, { source: '0..N' })
  const canonical = schemaToDSL(schema)
  assert.match(canonical, /orders.customer_id \*--1 customers.id/)
  const edited = valid(canonical.replace('customer_id integer', 'customer_id integer unique null'), schema)
  assert.deepEqual(fk(edited.schema).ends, { source: '0..N' })
  assert.deepEqual([...edited.updatedRelations.values()], ['orders.customer_id *--0 customers.id'])
  const automatic = valid(example.replace('*--1', '>')).schema
  const next = valid(schemaToDSL(automatic).replace('customer_id integer', 'customer_id integer unique null'), automatic)
  assert.equal(fk(next.schema).ends, undefined)
  assert.match(schemaToDSL(next.schema), /orders.customer_id 0--0 customers.id/)
})

test('non-unique targets warn, survive JSON and are commented out in SQL', () => {
  for (const target of ['id integer', 'id integer pk\n  part integer pk']) {
    const { schema, warnings } = valid(example.replace('id integer pk', target))
    assert.equal(warnings.length, 1)
    assert.match(warnings[0].key, /^non-unique-target/)
    schema.ignoredWarnings = [warnings[0].key]
    const restored = structuredToSchema(schemaToStructured(schema))
    assert.deepEqual(restored.ignoredWarnings, schema.ignoredWarnings)
    assert.deepEqual(fk(restored), fk(schema))
    const sql = exportSQL(restored)
    assert.match(sql, /^-- .*ALTER TABLE "orders" ADD FOREIGN KEY .* REFERENCES "customers" \("id"\);$/m)
    assert.doesNotMatch(sql, /^ALTER TABLE/m)
    const fixed = valid(example, restored)
    assert.equal(fixed.schema.ignoredWarnings, undefined)
    assert.match(exportSQL(fixed.schema), /^ALTER TABLE/m)
  }
  assert.ok(dslToSchema(example.replace('customers.id', 'customers.missing')).diagnostics.length)
  assert.ok(dslToSchema(example.replace('\n  orders.', '\n  orders.customer_id > customers.id\n  orders.')).diagnostics.length)
})

test('quoted names in SQL, DSL, JSON, comments, positions and navigation', () => {
  const input = `Table "Заказы A" {
  "supplier_id k" integer comment "Unicode и пробел"
}
Table "A ""quoted"" name" {
  "ID -- (A),B" integer pk
}
Relations {
  "Заказы A"."supplier_id k" *--1 "A ""quoted"" name"."ID -- (A),B"
}
Layout "All tables" {
  "Заказы A" 1 2
}`
  const result = valid(input)
  assert.deepEqual(result.navigation.get(8), { table: 'Заказы A', relation: { column: 'supplier_id k', target: 'A "quoted" name' } })
  assert.deepEqual(result.masterPositions['Заказы A'], { x: 1, y: 2 })
  const restored = structuredToSchema(schemaToStructured(result.schema, result.masterPositions))
  const sql = exportSQL(restored)
  const parsed = parseSQL(sql)
  assert.equal(fk(parsed).column, 'ID -- (A),B')
  assert.equal(fk(parsed).table, 'A "quoted" name')
  assert.equal(parsed.tables[0].columns[0].comment, 'Unicode и пробел')
  assert.equal(schemaToDSL(parsed, result.masterPositions).trim(), schemaToDSL(result.schema, result.masterPositions).trim())
  const inline = parseSQL('CREATE TABLE a ("my key" integer REFERENCES "my table" ("my id"));')
  assert.deepEqual(fk(inline), { table: 'my table', column: 'my id' })
})

test('each draw.io page uses the manual, tag or default header colour and a neutral body', () => {
  const tables = [{ color: '#123456' }, { tags: ['sales'] }, {}].map((props, i) => ({ ...props, name: 't' + i, columns: [] }))
  const xml = exportDrawio(['Main', 'Other'].map(name => ({ name, tables, positions: {} })))
  for (const table of tables) assert.equal(xml.split('fillColor=' + tableAccent(table) + ';').length - 1, 2)
  assert.equal(xml.split('swimlaneFillColor=#ffffff;').length - 1, 6)
})

test('all built-in examples round-trip through the editor with Auto preserved', () => {
  for (const demo of demoSchemas) {
    const { schema, positions } = openDemoSchema(demo, 'en')
    const text = schemaToDSL(schema, positions)
    const next = valid(text, schema)
    assert.equal(next.updatedRelations.size, 0)
    assert.deepEqual(schemaToStructured(next.schema).Relations, schemaToStructured(schema).Relations)
  }
})

test('README snippets work as pasted and local links resolve', () => {
  const markdown = readFileSync('README.md', 'utf8')
  const examples = [...markdown.matchAll(/```text\n([\s\S]*?)\n```/g)]
  assert.ok(examples.length >= 2)
  for (const [, text] of examples) assert.deepEqual(valid(text).warnings, [])
  for (const [, link] of markdown.matchAll(/\]\((?!https?:|#)([^)]+)\)/g)) {
    assert.ok(existsSync(link), link)
  }
})

test('the example project round-trips through JSON and matches its draw.io export', () => {
  const json = JSON.parse(readFileSync('examples/order-tracking.json', 'utf8'))
  const { tables, layouts: [overview, ...layouts] } = structuredToSchema(json)
  assert.deepEqual(schemaToStructured({ tables, layouts }, overview.positions), json)
  const pages = [overview, ...layouts].map(layout => ({
    name: layout.name,
    positions: layout.positions,
    tables: tables.filter(table => layout.tables.includes(table.name)),
  }))
  const diagram = readFileSync('examples/order-tracking.drawio', 'utf8')
  assert.ok(exportDrawio(pages) === diagram, 'Regenerate the draw.io example from order-tracking.json')
})
