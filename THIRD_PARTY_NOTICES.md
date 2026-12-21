# TraVis DB third-party notices

The [TraVis DB license](LICENSE) covers the original application. Each third-party component keeps its own terms. Open **File → Licenses** or visit `./licenses.html` in the running app to view the notices and download the Eclipse sources. These files are served locally, including during development.

## Distributed files

[The Vite plugin](scripts/licenses.mjs) collects package names, versions, copyright notices, license terms and warranty disclaimers. The build includes the following files in `dist/`.

| File | Contents |
| --- | --- |
| `licenses.html` | Readable terms and links to the local copies |
| `LICENSE.txt` | TraVis DB terms |
| `THIRD_PARTY_NOTICES.txt` | Third-party licenses, notices and instructions for getting sources |
| `assets/dagre.esm.js.LEGAL.txt` | Original notice referenced by Dagre's JS |
| `licenses/elkjs-0.11.1-sources.zip` | Source archive for the Eclipse components |
| `fonts/Inter-OFL.txt` | Font license, alongside the unmodified font |

Keep these files with the application, including when hosting under a subdirectory. The source archive downloads only when requested.

## Eclipse components

The source code of [elkjs 0.11.1](https://github.com/kieler/elkjs/tree/0.11.1), [Eclipse Layout Kernel](https://github.com/eclipse-elk/elk/tree/c831ba4613dfd6b0055851193956560351d2f907), Xtext Xbase and Xtend 2.36.0 is available under [EPL-2.0](https://www.eclipse.org/legal/epl-2.0/). EMF GWT Common and Ecore 2.12.4 sources are available under [EPL-1.0](licenses/EPL-1.0.txt).

**[Download the corresponding source archive](public/licenses/elkjs-0.11.1-sources.zip)**. It includes upstream license texts, source locations, archive digests and build notes. The JS wrapper and bundled worker are taken from the published release. TraVis DB bundles and minifies the JS without patching the library.

The [release notes](https://github.com/kieler/elkjs/releases/tag/0.11.1) display an older hash as the link label. The linked commit `c831ba4` contains the cycle breakers found in the shipped worker, including `BFSNodeOrderCycleBreaker` and `SCCModelOrderCycleBreaker`. The archive contains the plugin sources selected by [build.gradle](https://github.com/kieler/elkjs/blob/0.11.1/build.gradle). The [upstream notice](licenses/elk-NOTICE.md) also describes other parts of the Eclipse project. Its libavoid plugin is outside this build.

The JS distribution includes code from [GWT 2.11.0](https://www.gwtproject.org/terms.html) and [Guava GWT 31.1-jre](https://repo.maven.apache.org/maven2/com/google/guava/guava-gwt/31.1-jre/) under [Apache-2.0](licenses/Apache-2.0.txt), [Unicode data](licenses/Unicode-3.0.txt) and the [Browserify loader](licenses/browser-pack.txt).

## Other components

* React, React DOM, React Flow, Dagre, Graphlib, CodeMirror and other MIT components retain their copyright and permission notices. The two UIW packages omit the license file from npm. Their [upstream MIT text](https://github.com/uiwjs/react-codemirror/blob/v4.25.10/LICENSE) is [included locally](licenses/uiw-4.25.10.txt).
* D3 modules use ISC and BSD-3-Clause. The full terms for each package are included in the generated notices. The build also accounts for the Vite loader, Rollup, [CommonJS helpers](licenses/rollup-plugins.txt), Tailwind CSS and [modern-normalize](licenses/modern-normalize.txt).
* The [theme switch](src/components/ui/ThemeSwitch.module.css) adapts [Madflows' switch](https://uiverse.io/Madflows/fresh-fireant-15) by Folarin Lawal under [MIT](licenses/Madflows.txt).
* [ERD Editor](https://github.com/dineug/erd-editor) informed the relationship anchor selection. Its [MIT notice](licenses/erd-MIT.txt) is included. [drawDB](https://github.com/drawdb-io/drawdb) inspired the schema editor.
* [Inter 4.1](https://github.com/rsms/inter/releases/tag/v4.1) is served locally under the [SIL Open Font License 1.1](public/fonts/Inter-OFL.txt).

## Updating the distribution

Run `npm ci` and `npm run build` from the repository root. The generator checks the lockfile against installed packages and requires a review for unrecognized runtime licenses. Check any newly bundled source, CSS or assets for notices that npm metadata cannot identify.

When updating elkjs, review the release notes and build inputs, refresh the source archive, versions and notices together, then update both digests in the plugin. Verify the archive contains the shipped bundle and the corresponding sources. Check `licenses.html` and its downloads after deploying.
