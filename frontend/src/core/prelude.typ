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
  set block(spacing: paragraph-spacing)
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
      block(width: 100%, fill: if stroke-color == none { luma(100) } else { stroke-color }, inset: (x: inset, y: 0.5em), text(fill: white, strong(title)))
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
      rule
      { head; if title != none [ #title] }
      line(length: 100%, stroke: 0.4pt)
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
