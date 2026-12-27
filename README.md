# Kern

A visual text editor in the spirit of Word and LyX that typesets with [Typst](https://typst.app). You write on the
left; the real typeset pages appear on the right as you type. English and Hebrew work side by side with nothing to
switch, LaTeX works even where Typst has no counterpart, and all of it works without an internet connection.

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
npm run test:app    # drives the built app, offline, and crashes it (after npm run build)
npm run typecheck
npm run dist        # make the installer
```

| Folder | Contents |
| --- | --- |
| `backend/` | The desktop side: window and dialogs (`main.ts`), file I/O (`files.ts`, `typst-files.ts`), recovery files (`recovery.ts`), compilation (`compiler.ts`) and TeX (`latex/`), run in their own process |
| `frontend/src/features/` | **One file per feature**: its editor node, how it is written in Typst, its options, its buttons |
| `frontend/src/core/` | Generating Typst (`generate.ts`), math (`math.ts`, `latex.ts`, `latex-more.ts`, `chemistry.ts`), opening Typst (`import-typst.ts`), document settings, and the feature contract (`feature.ts`) |
| `frontend/src/math/` | The formula editor: the formula as a tree, to and from LaTeX (`model.ts`), its drawing (`render.ts`), the cursor, typing and the mouse (`field.ts`) |
| `frontend/src/lyx/` | Opening LyX documents: reading the file (`read.ts`), making Kern's of it (`import.ts`), the LaTeX inside (`tex.ts`). The files they use are collected by `backend/lyx-documents.ts` |
| `frontend/src/core/prelude.typ` | How boxes, theorems, code and algorithms look, written in Typst |
| `frontend/src/ui/` | Toolbar, menus, options bar, dialogs, preview |
| `shared/app.ts` | The app's name, file extension, and `Desktop`: everything the two sides say to each other |
| `assets/` | Shipped with the app: Hebrew fonts, Typst packages, the TeX engine, the tour |
| `tools/` | Scripts that made `assets/fonts`, `assets/typst`, `assets/latex`, the editor's fonts and names of emoji, and the icons from `build/logo.svg` |

- **Add a theorem kind:** one line in `ENVIRONMENTS`, in `features/environments.ts`.
- **Add an option to a box, table, code block…:** one entry in that feature's `FIELDS`. The options bar, saving and
  copy/paste follow from it; then use it in the feature's Typst rule.
- **Add a LaTeX math command:** if other LaTeX says the same, one line in `REWRITTEN`, in `core/latex-more.ts`; otherwise a case in
  its `convert`. Add it to `tests/latex-commands.json` too.
- **Add a feature:** write a file like `features/boxes.ts` and list it in `features/index.ts`. The menu, toolbar,
  shortcuts and options bar pick it up. A test fails if a node has no Typst rule or two shortcuts collide.
- **Change how something looks in print:** `core/prelude.typ`.
- **Add or update a Typst package:** change `PACKAGES` in `tools/vendor-typst-packages.ts` and run it. It must support the
  bundled Typst (0.14.2). Drawings use the CeTZ version in `CETZ_IMPORT` (`features/drawing.ts`).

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
| 0.6 | English without switching; all of LaTeX; opening `.typ`; more Typst packages; recovery files; views; dark theme | `core/`, `backend/latex/`, `assets/` |
| 1.0 | 30 languages, detected; LyX shortcut and macro files; commands without a backslash, accepted with Tab | `core/languages.ts`, `core/lyx-files.ts`, `core/words.ts`, `ui/` |
| 1.1 | Three ways to show the name of a theorem or proof | `environments.ts` |
| 1.2 | Commands go around the selection; Ctrl+A selects zone by zone | `ui/math-keys.ts`, `ui/select-zone.ts` |
| 1.3 | Zoom | `ui/zoom.ts` |
| 2.0 | The math feel: Kern's own formula editor | `math/` |
| 2.0.1 | Find and replace, also in formulas, algorithms and code; Go to; every command by its name; moving, doubling and deleting paragraphs | `core/find.ts`, `features/editing.ts`, `ui/find-bar.ts`, `ui/commands.ts`, `ui/go-to.ts` |
| | Opening LyX documents; notes that do not print; long documents stay quick | `lyx/`, `notes.ts`, `backend/pages.ts`, `backend/picture-cache.ts` |

## Naming a theorem or proof

With the cursor in the box, type its **Name** in the bar above. **Show name as** decides how it looks: *Proof (Name)*,
*Proof – Name*, or only the name, which then has no number and is what references to it say. The usual look for a document
is in **Document > Numbering**.

## Unsaved work is safe

While `Lecture.krnm` has changes that are not saved, a copy with them is kept in the same folder as
`Lecture.recovery.krnm`, written two seconds after you stop typing and at least every ten seconds while you go on. It is an
ordinary Kern document. Saving removes it.

After a crash or a power cut, Kern offers it when it starts or when you open the document; **File > Recover unsaved work**
lists all there is, and **File > Show the recovery file** opens its folder. A document that was never saved has no folder
yet: its copy is in `Documents/Kern recovery`. So is the copy of a document in a folder that cannot be written to. Work you
choose not to keep goes to the recycle bin.

## What is on screen

**Editor** (F7), **Side by side** (F8) or **Pages** (F9), at the top right. **Typst source** shows the code Kern generates in
place of the pages.

**Zoom** with Ctrl and + or −, Ctrl and the wheel, or the buttons at the top right; Ctrl+0 goes back to 100%. It makes the
text and the pages larger, from 50% to 400%, and is remembered. The text is broken to fit, and the document does not change.
LyX's `buffer-zoom-in` and `buffer-zoom-out` work too, and if your LyX file uses Ctrl+= for something else, that comes first.

## Dark, from the start

Kern opens dark: bars, menus, dialogs, the paper you write on and the typeset pages. **☀ / ☾** at the top right switches to
light and back, and **Dark pages** shows only the typeset pages white, as they will print. Both are remembered. This is only
how the screen looks: documents, PDFs and prints are not affected. On dark paper colours keep their hue with the brightness
turned around, photos keep their colours, and SVG images, being mostly plots and diagrams, are recoloured with the page.

## Formulas

The formula editor is Kern's own, and sets formulas in the font of the typeset pages.

- **The arrow keys** go from the text into a formula, through its parts, and out on the other side; up and down go to what is
  above and below. The mouse selects within a formula.
- **Backspace** takes a structure away step by step: at the start of a root the root goes and what was in it stays. Behind
  a fraction or a root it selects it first, and behind a whole formula too.
- **Undo** has one history for text and formulas, and brings the cursor back to where the change was.
- **Enter** in a matrix adds a row. `(` closes itself; `[0,1)` works as well. `/` makes a fraction of what is before it.
- LaTeX can be typed as it is written: `\frac{a}{b}`. While you type `\`, the commands that begin so are shown, and Tab takes the first.
- Your own commands with parts, such as `\norm{x}`, can be edited in place.

They are typed as in LyX, but the `\` can be left out: type a name and press **Tab**. `sqrt` and Tab makes a root and goes
into it; Space leaves it. The part you are in is framed and the parts around it have corner marks; empty parts are boxes.
Tab goes to the next part, Enter leaves the formula. **Alt+M** and a letter inserts a structure (F fraction, S root, R n-th
root, U sum, I integral, G and a letter for Greek); **Shortcuts** lists them all.

- LaTeX's names work (`alpha`, `subseteq`, `leq`), Typst's (`subset.eq`, `arrow.r`, `RR`), and your own macros. A small
  preview shows what the word will be.
- Only Tab converts. Whatever else you press, `pi` stays *p* times *i*. In a fraction, where Tab would also go to the next
  part, the arrow keys go there without converting.
- Backspace or Ctrl+Z right after a conversion brings the letters back.
- `\sqrt` and Space still works.
- With something selected, a command goes around it: select `a+b`, type `\overbrace` and Space, or `overbrace` and Tab. Escape
  brings back what was selected.
- **Ctrl+A** selects the part you are in, such as what is under a root. Again, the part around that; then the formula, the
  theorem or cell it is in, and in the end the whole document.

## Your preamble and defaults, everywhere

**Document** has two preamble boxes. One belongs to the document. The other, **Mine, in every document**, is used in all of
them, old and new; if both define the same command, the document's definition counts. Each saved document carries a copy of
your preamble, so it also works for whoever you send it to (and they can read it). A preamble that arrives with someone
else's document becomes part of that document only.

**Make these my defaults** starts every new document with the settings shown. Existing documents keep their look until you
press **Use my defaults** in them.

## Finding, and commands by name

- **Ctrl+F** finds, **Ctrl+H** replaces; F3 and Shift+F3 go on. Footnotes, captions, names of theorems and code are searched
  too, and formulas as LaTeX: `\alpha`, `x^2`. Hebrew is found with or without its vowels. Esc leaves the cursor at what was
  found, also inside a formula. Replacing never breaks a formula: what would is left as it is, and counted.
- **Ctrl+G** lists the headings, theorems, figures and labelled equations, to go to one.
- **Ctrl+Shift+P** finds every command by its name, in any order of words: `para up`, `matrix`, `new page`. What can be done
  with the table or box the cursor is in comes first.
- **Alt+↑ and ↓** move a paragraph or an item of a list, Shift+Alt+↓ doubles it, Ctrl+Shift+K deletes it; Ctrl+\ clears the
  formatting, Ctrl+Shift+U changes capitals, Ctrl+Shift+G counts words. F6 goes to the next formula, Ctrl+Alt+↓ to the next
  heading. They are all in the **Edit** menu.

## LaTeX in Kern

LaTeX works in Kern whether or not Typst has a counterpart, without a connection. The best way is chosen for each
formula:

1. **Typst's own math**, for practically all of LaTeX's, AMS's and mathtools' commands, and also `\boxed`,
   `\ce{2H2 + O2 -> 2H2O}`, `\cancelto`, commutative diagrams, proof trees… A test goes over a thousand of them.
2. **TeX itself** does the rest. A real TeX engine is inside Kern.

- **Insert > LaTeX** (Ctrl+Shift+T) takes any LaTeX: TikZ, `tikzcd`, plots, circuits, `\chemfig`, tables, a whole document.
- **Document settings > LaTeX** holds your own `\newcommand`s and `\usepackage`s, for formulas and LaTeX blocks alike.
- The engine inside has the common packages. If a document needs another one and MiKTeX or TeX Live is installed, Kern
  asks whether this document may use it, each time one that needs it is opened. Allow it only for documents you trust:
  LaTeX code is a program. Without it, the missing package is named below the preview.
- Pictures made by TeX are kept on your computer (at most 100 MB), so that a document opens quickly the next time.
- Pieces drawn by TeX are vector pictures: sharp at any size, but their text cannot be selected in the PDF.

## Languages

There is no language to switch. Kern knows 30: Arabic, Bulgarian, Chinese, Croatian, Czech, Danish, Dutch, English,
Finnish, French, German, Greek, Hebrew, Hungarian, Indonesian, Italian, Japanese, Korean, Norwegian, Persian, Polish,
Portuguese, Romanian, Russian, Slovak, Spanish, Swedish, Turkish, Ukrainian and Vietnamese. A document is in the one
it is written in; that decides its direction and what theorems, the contents and figures are called. A paragraph,
theorem, table, box or algorithm in another alphabet has its own: an English theorem in a Hebrew document says
"Theorem" and runs from left to right. Languages with the same letters are told apart by their short words, which takes a
sentence or so; **Document** can fix the language instead.

Fonts for Hebrew come with Kern. Arabic, Persian, Chinese, Japanese and Korean use those of the computer.

## LyX documents

**File > Open** opens `.lyx` files of LyX 1.5 to 2.5, compressed ones too, as a new document. The LyX file itself is never
changed.

- **Everything stays.** Text, formulas, theorems, tables, floats, code, footnotes, references, sources and boxes become
  ordinary, editable ones. LaTeX in the document (TeX code) does too where Kern has the same, and TikZ is drawn. What has no
  counterpart, such as LyX notes, comments, branches that are off and settings that only LaTeX knows, is kept in yellow notes, which do
  not print. If anything looks different, a list says what.
- **Pictures and included files** are taken in. From outside the document's folder only pictures, sources and LyX
  documents are read, and never anything from the network. Nothing in the document is run, apart from its LaTeX pictures in TeX.
- To see how your own documents do: `KERN_LYX="a.lyx;b.lyx" node tests/lyx.e2e.ts` opens copies of them in the built app.

## LyX shortcuts and macros

Drop your LyX files on the window, or use **File › LyX shortcuts and macros…**:

- `user.bind`, your shortcuts (in LyX's own folder, under `bind`; on Windows `%APPDATA%\LyX2.x\bind`),
- any `.lyx` document with macros in it, or a `.module`, `.sty` or `.tex` file with `\newcommand`s.

They work at once, in every document. The same dialog lists every shortcut, and those Kern cannot do with the reason.

## Typst files

- **File > Open** also opens `.typ` files, as a new document. Text, headings, lists, formulas, code, links, notes and
  pictures become ordinary, editable ones; everything else is kept as it is in Raw Typst blocks, so nothing is lost.
- **File > Export Typst** writes the file and, next to it, a folder with its pictures and fonts. The first line says how
  to compile it.
- These packages work offline in Raw Typst blocks, in the versions listed in `assets/typst/packages.json`: cetz,
  cetz-plot, lilaq, fletcher, finite, physica, unify, zero, zap, quill, chemformula, alchemist, curryst, showybox, codly.
  Any other one is downloaded the first time it is used.

## macOS and Linux

`.github/workflows/build.yml` tests Kern and makes installers for Windows, macOS and Linux (Actions > Build > Run
workflow). All pass the same tests, also as packaged apps. For macOS 13 and later there are two: `arm64` for Apple
processors (M1 and later) and `x64` for Intel. They have no Apple certificate, so macOS asks for confirmation in System
Settings > Privacy & Security.

## Bundled work of others

- **Hebrew fonts:** David Libre, Frank Ruhl Libre, Miriam Libre and Heebo (SIL Open Font License); the italics are
  slanted from them by `tools/make-hebrew-fonts.py`.
- **New Computer Modern** (GUST Font License), the fonts of Typst's formulas and text, taken out of its compiler by
  `tools/extract-typst-fonts.py`.
- **Typst packages:** each with its own licence next to it, and only its import paths changed.
- **TeX engine, LaTeX packages and fonts** (`assets/latex`): LaTeX Project Public License and the licences of the packages;
  the engine is the one of node-tikzjax. The Computer Modern outlines are the BaKoMa fonts.
- **opentype.js** (MIT), built into the app. The formula editor's table of signs (`frontend/src/math/symbols.json`) was made
  from those of **MathJax** (Apache 2.0).

## how it was built
 Kern was thought of as a group project that was eventually disbanded by myself and a group of friends in Bar Ilan university, some settled on the typst app
 some just couldn't find the time to work and at the end we just didn't move forward with it so I did after some time has passed with the help of opus 5.6 in Claude Code
 (I believe it's important to say that there is use of AI in the development)
