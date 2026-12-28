# TraVis DB third-party notices

The [TraVis DB license](LICENSE) covers the original application. Each third-party component keeps its own terms. Open **File → Licenses** or visit `./licenses.html` in the running app to read the full terms and find the corresponding source links. License texts ship with the application. Source downloads require an internet connection.

## Distributed files

[The Vite plugin](scripts/licenses.mjs) collects package names, versions, copyright notices, license terms and warranty disclaimers. The build includes the following files in `dist/`.

| File | Contents |
| --- | --- |
| `licenses.html` | Readable terms and links to the local copies |
| `LICENSE.txt` | TraVis DB terms |
| `THIRD_PARTY_NOTICES.txt` | Third-party licenses, notices and instructions for getting sources |
| `assets/dagre.esm.js.LEGAL.txt` | Original notice referenced by Dagre's JS |
| `fonts/Inter-OFL.txt` | Font license, alongside the unmodified font |

Keep these files with the application, including when hosting under a subdirectory.

## Eclipse components

The TraVis DB distributor provides the [corresponding sources and build notes on GitHub](https://raw.githubusercontent.com/uplay1007/travis/a2dcb7e54a03f49d0ae6be7efaef9c92b6b723bc/public/licenses/elkjs-0.11.1-sources.zip). The link points to a fixed commit. TraVis DB bundles and minifies the published JavaScript without patching the library.

| License | Upstream source code |
| --- | --- |
| [EPL-2.0](https://www.eclipse.org/legal/epl-2.0/) | [elkjs 0.11.1](https://github.com/kieler/elkjs/tree/0.11.1), [Eclipse Layout Kernel c831ba4](https://github.com/eclipse-elk/elk/tree/c831ba4613dfd6b0055851193956560351d2f907) |
| EPL-2.0 | [Xtext Xbase 2.36.0](https://repo.maven.apache.org/maven2/org/eclipse/xtext/org.eclipse.xtext.xbase.lib/2.36.0/org.eclipse.xtext.xbase.lib-2.36.0-sources.jar), [Xtend 2.36.0](https://repo.maven.apache.org/maven2/org/eclipse/xtend/org.eclipse.xtend.lib/2.36.0/org.eclipse.xtend.lib-2.36.0-sources.jar) |
| [EPL-1.0](licenses/EPL-1.0.txt) | [EMF GWT Common 2.12.4](https://repo.maven.apache.org/maven2/com/genmymodel/emf/gwt/emf-common/2.12.4/emf-common-2.12.4-sources.jar), [EMF GWT Ecore 2.12.4](https://repo.maven.apache.org/maven2/com/genmymodel/emf/gwt/emf-ecore/2.12.4/emf-ecore-2.12.4-sources.jar) |

The [release notes](https://github.com/kieler/elkjs/releases/tag/0.11.1) display an older hash as the link label. The linked commit `c831ba4` contains the cycle breakers found in the shipped worker, including `BFSNodeOrderCycleBreaker` and `SCCModelOrderCycleBreaker`. The distributor copy contains the plugin sources selected by [build.gradle](https://github.com/kieler/elkjs/blob/0.11.1/build.gradle). The [upstream notice](licenses/elk-NOTICE.md) also describes other parts of the Eclipse project. Its libavoid plugin is outside this build.

The JS distribution includes code from [GWT 2.11.0](https://www.gwtproject.org/terms.html) and [Guava GWT 31.1-jre](https://repo.maven.apache.org/maven2/com/google/guava/guava-gwt/31.1-jre/) under [Apache-2.0](licenses/Apache-2.0.txt), [Unicode data](licenses/Unicode-3.0.txt) and the [Browserify loader](licenses/browser-pack.txt).

## Other components

* React, React DOM, React Flow, Dagre, Graphlib, CodeMirror and other MIT components retain their copyright and permission notices. The two UIW packages omit the license file from npm. Their [upstream MIT text](https://github.com/uiwjs/react-codemirror/blob/v4.25.10/LICENSE) is [included locally](licenses/uiw-4.25.10.txt).
* D3 modules use ISC and BSD-3-Clause. The full terms for each package are included in the generated notices. The build also accounts for the Vite loader, Rollup, [CommonJS helpers](licenses/rollup-plugins.txt), Tailwind CSS and [modern-normalize](licenses/modern-normalize.txt).
* [Theme switch](https://uiverse.io/Madflows/fresh-fireant-15) by Folarin Lawal (Madflows) · [MIT notice](licenses/Madflows.txt).
* [ERD Editor](https://github.com/dineug/erd-editor) · [MIT notice](licenses/erd-MIT.txt).
* [Inter 4.1](https://github.com/rsms/inter/releases/tag/v4.1) is served locally under the [SIL Open Font License 1.1](public/fonts/Inter-OFL.txt).

## Updating the distribution

Run `npm ci` and `npm run build` from the repository root. The generator checks the lockfile against installed packages and requires a review for unrecognized runtime licenses. Check any newly bundled source, CSS or assets for notices that npm metadata cannot identify.

When updating elkjs, verify the release revision, build inputs and bundle digest. Publish the matching distributor copy before updating the source links in this file and the plugin. Keep earlier copies publicly accessible. Check that the source links in both generated files work after deployment.
