import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

let server, browser, url
before(async () => {
  server = await preview({
    configFile: false,
    preview: { host: '127.0.0.1', port: 0, open: false },
  })
  url = server.resolvedUrls.local[0]
  browser = await chromium.launch({ channel: 'chrome' })
})
after(async () => {
  await browser?.close()
  await server?.close()
})

async function openSQL(t) {
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1460, height: 840 } })
  t.after(() => page.close())
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  t.after(() => assert.deepEqual(errors, []))
  // Model the native picker in memory. An accidental write to the input
  // is observable without granting the tests access to a user's files.
  await page.addInitScript(() => {
    window.writes = []
    const input = new File(['CREATE TABLE users (id integer primary key);'], 'script.sql')
    const sink = name => async () => ({
      write: async data => window.writes.push([name, data]),
      close: async () => {},
    })
    window.showOpenFilePicker = async () => [{
      name: input.name, getFile: async () => input, createWritable: sink('original'),
    }]
    window.showSaveFilePicker = async () => ({
      name: 'out.sql', isSameEntry: async () => !!window.same, createWritable: sink('export'),
    })
  })
  await page.goto(url)
  await page.getByText('Open a schema', { exact: true }).click()
  await page.locator('.react-flow__node').first().waitFor()
  return page
}

async function menu(page, name) {
  await page.getByRole('button', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name, exact: true }).click()
}

test('Save downloads JSON instead of overwriting imported SQL', async t => {
  const page = await openSQL(t)
  const download = page.waitForEvent('download')
  await menu(page, 'Save')
  assert.match((await download).suggestedFilename(), /\.json$/)
  await page.getByText('OK', { exact: true }).click()
  assert.deepEqual(await page.evaluate(() => window.writes), [])
})

test('SQL preview supports cancellation, refuses the input file and exports exactly the preview', async t => {
  const page = await openSQL(t)
  const modal = page.locator('dialog[open]')
  await menu(page, 'Export SQL')
  const preview = await modal.locator('pre').textContent()
  assert.match(preview, /CREATE TABLE "users"/)
  await modal.getByText('Cancel').click()
  assert.deepEqual(await page.evaluate(() => window.writes), [])
  for (const same of [true, false]) {
    await page.evaluate(value => { window.same = value }, same)
    await menu(page, 'Export SQL')
    await modal.getByText('Export SQL').click()
    await page.getByText('OK', { exact: true }).click()
    assert.deepEqual(await page.evaluate(() => window.writes), same ? [] : [['export', preview]])
  }
})

test('bad and cancelled imports keep the current project and the next valid file opens', async t => {
  const page = await openSQL(t)
  const input = page.locator('input[type=file]')
  await input.setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"Tables":[{}]}') })
  await page.getByText(/Table missing name/).first().waitFor()
  const original = page.locator('.react-flow__node[data-id="users"]')
  assert.equal(await original.count(), 1)
  // Hold just this worker until the user cancels, independent of CPU speed.
  const worker = '**/import.worker*.js*'
  let release
  const pause = new Promise(resolve => { release = resolve })
  await page.route(worker, async route => {
    await pause
    await route.abort().catch(() => {})
  })
  try {
    await input.setInputFiles('examples/order-tracking.json')
    await page.locator('dialog[open]').getByText('Cancel').click()
  } finally {
    release()
    await page.unroute(worker)
  }
  assert.equal(await original.count(), 1)
  await input.setInputFiles('examples/order-tracking.json')
  await page.waitForFunction(() => document.querySelectorAll('.react-flow__node').length === 6 ||
    document.body.innerText.includes('Unsaved changes'))
  const confirm = page.getByText('Confirm', { exact: true })
  if (await confirm.isVisible()) await confirm.click()
  await page.waitForFunction(() => document.querySelectorAll('.react-flow__node').length === 6)
})
