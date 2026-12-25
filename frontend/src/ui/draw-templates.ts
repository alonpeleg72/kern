/** Starting points for CeTZ code. */
export const TEMPLATES: Record<string, string> = {
  'Function graph': `// Change f, and the range below.
let f(x) = calc.sin(x)
let (from, to) = (-4, 4)
line((from, 0), (to, 0), mark: (end: ">"), name: "x")
line((0, -2), (0, 2), mark: (end: ">"), name: "y")
content("x.end", $x$, anchor: "west", padding: 0.1)
content("y.end", $y$, anchor: "south", padding: 0.1)
let steps = 100
line(..range(steps + 1).map(i => {
  let x = from + (to - from) * i / steps
  (x, f(x))
}), stroke: blue + 1.2pt)`,
  'Right triangle': `line((0, 0), (4, 0), (4, 3), close: true, fill: rgb("#e7f5ff"))
rect((3.7, 0), (4, 0.3))
content((2, -0.3), $a$)
content((4.3, 1.5), $b$)
content((1.8, 1.8), $c$)`,
  'Unit circle': `circle((0, 0), radius: 2)
line((-2.5, 0), (2.5, 0), mark: (end: ">"))
line((0, -2.5), (0, 2.5), mark: (end: ">"))
line((0, 0), (40deg, 2), stroke: red + 1.2pt)
arc((0.6, 0), start: 0deg, stop: 40deg, radius: 0.6)
content((20deg, 0.95), $theta$)
content((40deg, 2.8), $(cos theta, sin theta)$)`,
  'Number line': `line((-4.5, 0), (4.5, 0), mark: (start: ">", end: ">"))
for x in range(-4, 5) {
  line((x, -0.1), (x, 0.1))
  content((x, -0.4), $#x$)
}
line((-1, 0), (2, 0), stroke: blue + 2.5pt)
circle((-1, 0), radius: 0.1, fill: blue, stroke: blue)
circle((2, 0), radius: 0.1, fill: white, stroke: blue)`,
  Graph: `let nodes = (a: (0, 0), b: (2, 1.5), c: (4, 0), d: (2, -1.5))
for (from, to) in (("a", "b"), ("b", "c"), ("c", "d"), ("d", "a"), ("a", "c")) {
  line(nodes.at(from), nodes.at(to))
}
for (name, position) in nodes {
  circle(position, radius: 0.35, fill: rgb("#fff3bf"))
  content(position, raw(name))
}`,
  Automaton: `circle((0, 0), radius: 0.5, name: "p")
circle((3, 0), radius: 0.5, name: "q")
circle((3, 0), radius: 0.42)
content("p", $q_0$)
content("q", $q_1$)
line((-1.3, 0), "p.west", mark: (end: ">"))
line("p.east", "q.west", mark: (end: ">"))
content((1.5, 0.3), $a$)
bezier((2.7, 0.42), (3.3, 0.42), (2.4, 1.6), (3.6, 1.6), mark: (end: ">"))
content((3, 1.6), $b$)`,
  'Binary tree': `let node(position, label) = {
  circle(position, radius: 0.35, fill: rgb("#d3f9d8"))
  content(position, label)
}
line((0, 0), (-1.5, -1.2))
line((0, 0), (1.5, -1.2))
line((-1.5, -1.2), (-2.3, -2.4))
line((-1.5, -1.2), (-0.7, -2.4))
node((0, 0), [8])
node((-1.5, -1.2), [3])
node((1.5, -1.2), [10])
node((-2.3, -2.4), [1])
node((-0.7, -2.4), [6])`,
  'Venn diagram': `circle((0, 0), radius: 1.6, fill: rgb(28, 126, 214, 70))
circle((2, 0), radius: 1.6, fill: rgb(240, 140, 0, 70))
content((-0.7, 0), $A$)
content((2.7, 0), $B$)
content((1, 0), $A inter B$)`,
  'Bar chart': `let data = (("A", 3), ("B", 4.5), ("C", 2), ("D", 3.8))
line((0, 5), (0, 0), (data.len() * 1.2 + 0.2, 0))
for (i, (name, value)) in data.enumerate() {
  let x = 0.3 + i * 1.2
  rect((x, 0), (x + 0.8, value), fill: rgb("#74c0fc"))
  content((x + 0.4, -0.3), name)
  content((x + 0.4, value + 0.25), [#value])
}`,
};
