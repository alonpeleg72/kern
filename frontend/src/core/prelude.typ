// ---- Kern prelude: the look of every environment. Edit prelude.typ to restyle. ----

#let _leading(factor) = 1.35em * factor - 0.7em

// For letters the chosen font lacks: what Windows, macOS and Linux have. The same character looks different in Chinese and Japanese.
#let _fonts(lang) = {
  let chinese = ("SimSun", "Songti SC", "Noto Serif CJK SC")
  let japanese = ("Yu Mincho", "MS Mincho", "Hiragino Mincho ProN", "Noto Serif CJK JP")
  let korean = ("Batang", "AppleMyungjo", "Malgun Gothic", "Noto Serif CJK KR")
  let arabic = ("Amiri", "Times New Roman", "Geeza Pro", "Noto Naskh Arabic", "DejaVu Sans")
  arabic + if lang == "ja" { japanese + chinese + korean } else if lang == "ko" { korean + chinese + japanese } else { chinese + japanese + korean }
}

#let kern(
  lang: "he", paper: "a4", margin: 2.5cm, columns: 1, page-fill: none,
  font: "New Computer Modern", hebrew-font: "David Libre", size: 12pt, justify: false,
  line-spacing: 1, paragraph-spacing: 1.2em, first-line-indent: 0em,
  heading-numbering: none, equation-numbering: none, page-numbering: none,
  body,
) = {
  let hebrew = regex("[\u{0590}-\u{05FF}\u{FB1D}-\u{FB4F}]")
  set page(paper: paper, margin: margin, columns: columns, fill: page-fill, numbering: page-numbering)
  set text(
    font: ((name: hebrew-font, covers: hebrew), font, .._fonts(lang), "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji"),
    size: size, lang: lang, dir: if lang in ("he", "ar", "fa") { rtl } else { ltr },
  )
  set par(
    justify: justify, leading: _leading(line-spacing), spacing: paragraph-spacing,
    first-line-indent: (amount: first-line-indent, all: true),
  )
  set block(spacing: calc.max(paragraph-spacing, 1em)) // closer lines of text do not bring boxes closer
  set heading(numbering: heading-numbering)
  // A heading in the other language keeps its place between the number and the dots (Unicode isolates).
  show outline.entry: it => link(it.element.location(), it.indented(it.prefix(),
    [\u{2068}#it.body()\u{2069} #box(width: 1fr, it.fill) #it.page()]))
  set math.equation(numbering: equation-numbering)
  show math.equation: set text(font: ("New Computer Modern Math", (name: hebrew-font, covers: hebrew)))
  show link: it => if type(it.dest) == location { it } else { text(fill: rgb("#1a5fb4"), it) } // not in the contents
  show raw: set text(font: ("Consolas", "DejaVu Sans Mono"), dir: ltr)
  // Environments and algorithms are figures only so that they can be numbered and referenced.
  show figure: it => if type(it.kind) == str and it.kind.starts-with("env") { it.body } else { it }
  body
}

#let title-block(title, author, date) = {
  set align(center)
  if title != [] { text(1.7em, strong(title)); parbreak() }
  if author != [] { text(1.1em, author); parbreak() }
  if date != [] { date; parbreak() }
  v(1em)
}

#let part-heading(number, title) = align(center, heading(level: 1, numbering: none, supplement: none, text(1.25em, number + h(0.7em) + title)))

// Wraps a paragraph, heading or list that differs from the document defaults.
#let para(dir: none, lang: auto, align: none, indent: 0, spacing: none, fill: none, body) = {
  set text(dir: dir, lang: if lang != auto { lang } else if dir == rtl { "he" } else { "en" }) if dir != none
  set par(leading: _leading(spacing)) if spacing != none
  set par(justify: true) if align == "justify"
  set std.align(if align in (none, "justify") { start } else { align })
  let inner = if fill == none { body } else { block(fill: fill, inset: 0.5em, radius: 2pt, width: 100%, body) }
  if indent > 0 { context if text.dir == rtl { pad(right: indent * 2em, inner) } else { pad(left: indent * 2em, inner) } } else { block(width: 100%, inner) }
}

#let _strip-color = luma(130)

#let code-block(title: none, numbers: true, start: 1, fill: luma(246), frame: true, keywords: (), keyword-color: rgb("#c01c28"), size: 0.9em, body) = {
  set text(dir: ltr, size: size)
  set align(left)
  show raw.line: it => if numbers {
    box(width: 2em, align(right, text(fill: _strip-color, str(it.number + start - 1)))) + h(0.8em) + it.body
  } else { it }
  let styled = if keywords.len() == 0 { body } else {
    show regex("\b(" + keywords.join("|") + ")\b"): set text(fill: keyword-color, weight: "bold")
    body
  }
  block(width: 100%, fill: fill, radius: 4pt, inset: 0.8em, stroke: if frame { 0.5pt + luma(200) }, {
    if title != none {
      block(sticky: true, below: 0.7em, width: 100%, stroke: (bottom: 0.5pt + luma(200)), inset: (bottom: 0.5em), strong(title))
    }
    styled
  })
}

#let text-box(title: none, fill: none, stroke-color: luma(100), thickness: 1pt, radius: 4pt, inset: 0.8em, width: 100%, align: start, breakable: true, body) = {
  let border = if thickness > 0pt and stroke-color != none { thickness + stroke-color }
  std.align(center, block(width: width, fill: fill, stroke: border, radius: radius, clip: title != none, breakable: breakable, {
    set std.align(start)
    set block(spacing: 0pt)
    if title != none {
      block(sticky: true, width: 100%, fill: if stroke-color == none { luma(100) } else { stroke-color }, inset: (x: inset, y: 0.5em), text(fill: white, strong(title)))
    }
    block(inset: inset, width: if width == auto { auto } else { 100% }, { set block(spacing: 1.2em); set std.align(align); body })
  }))
}

#let environment(kind, name, title: none, dash: false, numbered: true, accent: none, italic: false, qed: false, body) = {
  let content = context {
    set align(start)
    let head = {
      name
      if numbered [ #counter(figure.where(kind: kind)).display()]
    }
    let inner = {
      if title == none { strong(head + ".") } else if dash { strong[#head – #title.] } else [#strong(head) (#title)#strong[.]]
      [ ]
      if italic { emph(body) } else { body }
      if qed { h(1fr); sym.wj; $square.stroked$ }
    }
    let side = if text.dir == rtl { "right" } else { "left" }
    if accent == none { block(width: 100%, inner) } else {
      block(width: 100%, fill: accent.lighten(90%), stroke: ((side): 2.5pt + accent), inset: 0.8em, inner)
    }
  }
  figure(kind: kind, supplement: name, numbering: if numbered { "1" }, content)
}

#let algorithm(title: none, name: [Algorithm], numbered: true, numbers: true, lines) = {
  let rule = line(length: 100%, stroke: 0.8pt)
  let content = context {
    set align(start)
    let head = strong(name + if numbered [ #counter(figure.where(kind: "env-algorithm")).display()] + if title != none { ":" })
    block(width: 100%, breakable: true, {
      set block(spacing: 0.5em)
      block(sticky: true, width: 100%, {
        rule
        { head; if title != none [ #title] }
        line(length: 100%, stroke: 0.4pt)
      })
      grid(
        columns: if numbers { (1.6em, 1fr) } else { (1fr,) }, row-gutter: 0.6em, column-gutter: 0.6em,
        ..for (i, (depth, body)) in lines.enumerate() {
          let start = if text.dir == rtl { "right" } else { "left" }
          let cell = pad(..((start): depth * 1.4em), body)
          if numbers { (align(end, text(0.85em, fill: _strip-color, str(i + 1))), cell) } else { (cell,) }
        }
      )
      rule
    })
  }
  figure(kind: "env-algorithm", supplement: name, numbering: if numbered { "1" }, content)
}

// Logos are Latin words, also inside Hebrew text.
#let _logo(body) = box({ set text(dir: ltr); body })
#let logo-tex = _logo({ [T]; h(-0.14em); box(move(dy: 0.22em)[E]); h(-0.12em); [X] })
#let logo-latex = _logo({ [L]; h(-0.32em); box(move(dy: -0.2em, text(0.7em)[A])); h(-0.13em); logo-tex })
#let logo-lyx = _logo({ [L]; h(-0.12em); box(move(dy: 0.22em)[Y]); h(-0.12em); [X] })
#let logo-typst = box(text(font: "Libertinus Serif", weight: "bold", fill: rgb("#239dad"))[typst])
#let logo-kern = box(text(font: "Libertinus Serif", weight: "bold")[K#h(-0.06em)#text(fill: rgb("#1c66dc"))[ern]])

// ---- Formulas ----
#let _equation(body) = math.equation(block: true, numbering: none, body)
/// How far a formula goes below its line: what a bar that hangs from the line adds to its height.
#let _depth(body) = {
  let bar = 200pt
  measure(_equation(body)).height + bar - measure(_equation({ body; box(width: 0pt, height: bar, baseline: bar) })).height
}
#let _framed(body, stroke: .5pt, fill: none, width: auto) = context box(
  stroke: stroke, fill: fill, inset: 3pt, width: width, baseline: _depth(math.display(body)) + 3pt, align(center, _equation(math.display(body))),
)
#let _under(arrow, body) = context math.attach(math.limits(body), b: math.stretch(arrow, size: measure(body).width))
#let _lap(width, side, body) = context {
  let own = measure(body).width
  let before = if side == right { width - own } else if side == center { (width - own) / 2 } else { 0pt }
  h(before); body; h(width - own - before)
}
#let _ghost(kind, body) = context {
  let (width, height) = measure(_equation(body))
  let depth = _depth(body)
  if kind == "hphantom" { box(width: width, height: 0pt) }
  else if kind == "vphantom" { box(width: 0pt, height: height, baseline: depth) }
  else { box(width: width, height: 0pt, place(left + bottom, dy: depth, box(width: width, _equation(body)))) }
}
#let _array(columns, flush: false, ..cells) = context {
  set text(dir: ltr)
  let table = pad(x: if flush { -.5em } else { 0em },  grid(columns: columns.len(), align: columns.map(side => side + horizon), inset: (x: .5em, y: .3em), ..cells))
  box(baseline: measure(table).height / 2 - .25em, table)
}
/// Lines that belong together, in the middle of a formula.
#let _lines(body) = context box(baseline: measure(_equation(body)).height / 2 - .25em, _equation(body))
/// A step of a proof: what it follows from, above a line.
#let _rule(..parts, left: none, right: none, line: "single") = context {
  let all = parts.pos()
  let above = grid(columns: all.len() - 1, column-gutter: 1.5em, align: bottom, ..all.slice(0, -1))
  let width = calc.max(measure(above).width, measure(all.last()).width) + .4em
  let bar = if line == "no" { none } else { (thickness: .5pt, dash: if line in ("dotted", "dashed") { line }) }
  let one = std.line(length: width, stroke: bar)
  let tree = grid(columns: 1, align: center, row-gutter: .35em, above, if line == "double" { one; v(-1em); one } else { one }, all.last())
  if left == none and right == none { box(baseline: measure(tree).height / 2 - .25em, tree) } else {
    let below = measure(all.last()).height
    let side(label) = if label != none { box(inset: (bottom: below), text(.8em, label)) }
    box(baseline: measure(tree).height / 2 - .25em, grid(columns: 3, column-gutter: .3em, align: bottom, side(left), tree, side(right)))
  }
}
