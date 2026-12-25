# Kern

A visual text editor in the spirit of Word and LyX that typesets with [Typst](https://typst.app). You write on the
left; the real typeset pages appear on the right as you type. Hebrew and right-to-left text work throughout, and
everything works without an internet connection.

## Installing

`npm run dist` makes `release/Kern-Setup-<version>.exe`. It installs Kern for the current user, with a Start menu entry,
and opens `.krnm` documents on double-click. The installer is not signed, so Windows may ask for confirmation
("More info", then "Run anyway"). **File > Tour of the features** shows everything in one document.

## Working on it

Needs [Node.js](https://nodejs.org) 22.18 or newer.

```
npm install
npm start           # build and run
npm run dev         # run with hot reload of the editor
npm test            # compiles every feature with the real Typst compiler
npm run test:app    # drives the built app, offline (after npm run build)
npm run typecheck
npm run dist        # make the installer
```

| Folder | Contents |
| --- | --- |
| `backend/` | The desktop side: window and dialogs (`main.ts`), file I/O (`files.ts`), compilation (`compiler.ts`, run in its own process) |
| `frontend/src/features/` | **One file per feature**: its editor node, how it is written in Typst, its options, its buttons |
| `frontend/src/core/` | Generating Typst (`generate.ts`), LaTeX to Typst math (`latex.ts`), document settings, and the feature contract (`feature.ts`) |
| `frontend/src/core/prelude.typ` | How boxes, theorems, code and algorithms look, written in Typst |
| `frontend/src/ui/` | Toolbar, menus, options bar, dialogs, preview |
| `shared/app.ts` | The app's name, file extension, and `Desktop`: everything the two sides say to each other |
| `assets/` | Shipped with the app: Hebrew fonts, the CeTZ drawing package, the tour |
| `tools/` | Scripts that made `assets/fonts` and `assets/typst` |

- **Add a theorem kind:** one line in `ENVIRONMENTS`, in `features/environments.ts`.
- **Add an option to a box, table, code block…:** one entry in that feature's `FIELDS`. The options bar, saving and
  copy/paste follow from it; then use it in the feature's Typst rule.
- **Add a feature:** write a file like `features/boxes.ts` and list it in `features/index.ts`. The menu, toolbar,
  shortcuts and options bar pick it up. A test fails if a node has no Typst rule or two shortcuts collide.
- **Change how something looks in print:** `core/prelude.typ`.
- **Update CeTZ:** change the version in `BUNDLED_PACKAGES` (`backend/compiler.ts`) and `CETZ_IMPORT`
  (`features/drawing.ts`), then `node tools/vendor-typst-packages.ts`. It must support the bundled Typst (0.14.2).

## The plan and its status

| Version | Items | Where |
| --- | --- | --- |
| 0.1 | Text, shortcuts, fonts, styles, colour, background, highlight, indentation, alignment, RTL; lists | `text.ts`, `lists.ts` |
| 0.2 | Interactive math, matrices with a live size grid, `\text`, Hebrew in math | `math.ts`, `ui/math-bar.ts` |
| | Code: line numbers, keyword styling, automatic indentation; numbering, spacing | `code.ts`, `layout.ts`, `core/settings.ts` |
| 0.3 | Math and text boxes with options; theorem, proof and the like | `boxes.ts`, `environments.ts` |
| | Hyperlinks, logos, special characters | `references.ts`, `symbols.ts` |
| 0.4 | CeTZ: drawing by hand, templates, or code | `drawing.ts`, `ui/draw-dialog.ts` |
| | Photos, floats with captions; tables; algorithms; emojis | `figures.ts`, `tables.ts`, `code.ts`, `symbols.ts` |
| | Quotes, footnotes, bibliography, cross-references | `layout.ts`, `references.ts` |
| 0.5 | Desktop app, offline drawing, Hebrew italics | `backend/`, `assets/` |

## Known limits

- A few LaTeX math commands have no Typst counterpart (such as `\boxed`; use a Math box). They are reported below the
  preview and the rest of the document still compiles.
- Other Typst packages used in a Raw Typst block are downloaded the first time, unlike CeTZ.
- An exported `.typ` file needs the fonts in `assets/fonts` installed to look the same elsewhere. PDFs carry their fonts.
- The editor writes `.typ` files but does not open them.
- Only the Windows version has been built and tried. The settings for macOS and Linux in `electron-builder.yml` are untested.

## Bundled work of others

Fonts: David Libre, Frank Ruhl Libre, Miriam Libre and Heebo (SIL Open Font License); the italics are slanted from them
by `tools/make-hebrew-fonts.py`. CeTZ (LGPL 3.0) and oxifmt (MIT or Apache 2.0), with only their import paths changed.
Licences are next to each.
