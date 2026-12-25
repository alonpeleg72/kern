#import "utility.typ"
#import "decorations.typ": lstick, rstick, midstick, nwire, annotate, slice, setwire, gategroup, repeat-block, break-line
#import "gates.typ": gate, mqgate, ctrl, swap, targ, targ-y, meter, phantom, permute, phase, draw-functions
#import draw-functions: meter-symbol
#import "quantum-circuit.typ": quantum-circuit
#import "tequila.typ"


#let help(..args) = {
  import "/tidy-0.4.1/src/tidy.typ" as tidy

  let namespace = (
    ".": (
      read.with("/quill-0.8.0/src/quantum-circuit.typ"), 
      read.with("/quill-0.8.0/src/gates.typ"),
      read.with("/quill-0.8.0/src/decorations.typ"),
    ),
    "gates": read.with("/quill-0.8.0/src/gates.typ"),
  )
  tidy.generate-help(namespace: namespace, package-name: "quill")(..args)
}