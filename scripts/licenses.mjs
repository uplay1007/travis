import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'

function text(path) {
  const content = readFileSync(path, 'utf8').trim()
  if (!content) throw new Error(`Empty license input: ${path}`)
  return content
}

const distributorSource = 'https://raw.githubusercontent.com/uplay1007/travis/a2dcb7e54a03f49d0ae6be7efaef9c92b6b723bc/public/licenses/elkjs-0.11.1-sources.zip'
const maven = 'https://repo.maven.apache.org/maven2'
const eclipseSources = [
  ['elkjs 0.11.1', 'EPL-2.0', 'https://github.com/kieler/elkjs/tree/0.11.1'],
  ['Eclipse Layout Kernel c831ba4', 'EPL-2.0', 'https://github.com/eclipse-elk/elk/tree/c831ba4613dfd6b0055851193956560351d2f907'],
  ['Xtext Xbase 2.36.0', 'EPL-2.0', maven + '/org/eclipse/xtext/org.eclipse.xtext.xbase.lib/2.36.0/org.eclipse.xtext.xbase.lib-2.36.0-sources.jar'],
  ['Xtend 2.36.0', 'EPL-2.0', maven + '/org/eclipse/xtend/org.eclipse.xtend.lib/2.36.0/org.eclipse.xtend.lib-2.36.0-sources.jar'],
  ['EMF GWT Common 2.12.4', 'EPL-1.0', maven + '/com/genmymodel/emf/gwt/emf-common/2.12.4/emf-common-2.12.4-sources.jar'],
  ['EMF GWT Ecore 2.12.4', 'EPL-1.0', maven + '/com/genmymodel/emf/gwt/emf-ecore/2.12.4/emf-ecore-2.12.4-sources.jar'],
]

const dagreFile = 'dagre.esm.js.LEGAL.txt'
const buildTools = new Set(['node_modules/vite', 'node_modules/rollup', 'node_modules/tailwindcss'])
const escape = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

function checkFile(path, sha256) {
  if (createHash('sha256').update(readFileSync(path)).digest('hex') !== sha256) {
    throw new Error(`Check ${path} and update the ELK sources and notices together.`)
  }
}

// Include the whole runtime dependency tree, including packages like graphlib
// that are already embedded in other npm distributions. Some build tools also
// contribute code or CSS directly to the page.
function packageLicenses(add) {
  const { packages } = JSON.parse(text('package-lock.json'))
  for (const [dir, entry] of Object.entries(packages)) {
    if (!dir || (entry.dev && !buildTools.has(dir))) continue
    const { name, version, license } = JSON.parse(text(`${dir}/package.json`))
    if (version !== entry.version || license !== entry.license) {
      throw new Error(`${dir} does not match package-lock.json. Run npm ci.`)
    }
    const label = `${name} ${version} · ${license}`
    const reviewedELK = name === 'elkjs' && license === 'EPL-2.0' && version === '0.11.1'
    if (!['MIT', 'BSD-3-Clause', 'ISC'].includes(license) && !reviewedELK) {
      throw new Error(`Review distribution terms for ${label}`)
    }

    let body
    if (['@uiw/react-codemirror', '@uiw/codemirror-extensions-basic-setup'].includes(name)) {
      // The npm tarballs omit the monorepo's MIT license.
      body = text(`licenses/uiw-${version}.txt`)
    } else {
      const file = ['LICENSE', 'LICENSE.md', 'LICENSE.txt'].find(x => existsSync(`${dir}/${x}`))
      if (!file) throw new Error(`Missing license for ${label}`)
      body = text(`${dir}/${file}`)
      if (name === 'rollup' || name === 'vite') {
        body = body.split('# Licenses of bundled dependencies')[0].trim()
      }
    }
    add(label, body)
  }
}

function licenseAssets(headers) {
  const groups = new Map()
  function add(name, body) {
    if (!groups.has(body)) groups.set(body, [])
    groups.get(body).push(name)
  }
  packageLicenses(add)
  add('Eclipse Layout Kernel · upstream notice', headers + '\n\n' + text('licenses/elk-NOTICE.md'))
  add('EMF GWT Common and Ecore 2.12.4 · EPL-1.0', text('licenses/EPL-1.0.txt'))
  add('Guava GWT 31.1-jre and GWT 2.11.0 · Apache-2.0', text('licenses/Apache-2.0.txt'))
  add('Unicode data used by GWT · Unicode-3.0', text('licenses/Unicode-3.0.txt'))
  add('Browserify browser-pack · MIT', text('licenses/browser-pack.txt'))
  add('Rollup CommonJS helpers · MIT', text('licenses/rollup-plugins.txt'))
  add('modern-normalize · MIT', text('licenses/modern-normalize.txt'))
  add('Madflows · Uiverse theme switch · MIT', text('licenses/Madflows.txt'))
  add('ERD Editor · MIT', text('licenses/erd-MIT.txt'))
  add('Inter 4.1 · SIL OFL 1.1', text('public/fonts/Inter-OFL.txt'))

  const own = text('LICENSE')
  const availability = 'The TraVis DB distributor provides the corresponding Eclipse sources under the licenses listed below.'
  const sources = [
    availability,
    'Distributor copy with build notes (ZIP): ' + distributorSource,
    ...eclipseSources.map(([name, license, url]) => name + ' · ' + license + '\n' + url),
  ].join('\n\n')
  const sections = [...groups].map(([body, names]) => ({
    title: names.join('\n'), body,
  }))
  const notices = [sources, ...sections.map(({ title, body }) => title + '\n\n' + body)].join('\n\n--------------------\n\n')
  const page = text('licenses/page.html')
    .replace('{{availability}}', availability)
    .replace('{{distributorSource}}', distributorSource)
    .replace('{{sourceLinks}}', () => eclipseSources.map(([name, license, url]) =>
      `<li><a href="${url}">${escape(name)}${url.endsWith('.jar') ? ' (JAR)' : ''}</a> <span>${license}</span></li>`
    ).join('\n'))
    .replace('{{terms}}', () => escape(own))
    .replace('{{notices}}', () => sections.map(({ title, body }) =>
      `<details><summary>${escape(title)}</summary><pre>${escape(body)}</pre></details>`
    ).join('\n'))

  return {
    'LICENSE.txt': own + '\n',
    'THIRD_PARTY_NOTICES.txt': notices + '\n',
    'licenses.html': page,
    [`assets/${dagreFile}`]: text(`node_modules/@dagrejs/dagre/dist/${dagreFile}`) + '\n',
  }
}

export function licenses() {
  const elk = 'node_modules/elkjs/lib/elk.bundled.js'
  checkFile(elk, '20dd2114d683ce758b3ce19bcc56e28a504a617b0d280f760407c37314631d0e')
  const headers = text(elk).match(/\/\*+\n \* Copyright \(c\) \d+ Kiel University.*?\*\//gs)
  if (headers?.length !== 2) throw new Error('Review the upstream elkjs headers')
  const assets = licenseAssets(headers.join('\n'))
  // Mark the original copyright blocks as legal comments so minification keeps them.
  const banner = headers.map(h => h.replace('/*', '/*!')).join('\n')
  return {
    name: 'travis-db-licenses',
    config: () => ({ build: { rollupOptions: { output: { banner } } } }),
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url.split('?')[0]
        if (!url.startsWith(server.config.base)) return next()
        const path = url.slice(server.config.base.length)
        if (!Object.hasOwn(assets, path)) return next()
        const type = path.endsWith('.html') ? 'text/html' : 'text/plain'
        res.setHeader('Content-Type', type + '; charset=utf-8')
        res.end(assets[path])
      })
    },
    generateBundle(_, bundle) {
      const chunks = Object.values(bundle).filter(file => file.type === 'chunk')
      if (!chunks.some(file => file.code.includes('2017 Kiel University') && file.code.includes('2021 Kiel University'))) {
        this.error('The output lost the elkjs copyright notices')
      }
      for (const [fileName, source] of Object.entries(assets)) {
        this.emitFile({ type: 'asset', fileName, source })
      }
    },
  }
}
