// Bundled example programs (copied verbatim from
// ComputerSimulator8085/assets/programs/*.asm). Indentation uses tabs, as the
// assembler grammar requires.
export const EXAMPLES = {
  simpleAdd: `label 0x0000:
\tlda 0x0040
\tmov B, A
\tlda 0x0041
\tadd B
\tsta 0x0042

data 0x0040:
\t05 07
`,
  add: `label 0x0000:
\tmvi C, 0x00
\tlxi H, 0x0070
\tmov A, m
\tinx H
\tadd m
\tinx H
\tmov m, A
\thlt

data 0x0070:
\t05 08
`,
  addCarry: `label 0x0000:
\tmvi C, 0x00
\tlxi H, 0x0070
\tmov A, m
\tinx H
\tadd m
\tjnc _skip
\tinr C

_skip:
\tinx H
\tmov m, A
\tinx H
\tmov m, C
\thlt

data 0x0070:
\tFE FF
`,
  simpleAddCarry: `label 0x0000:
\tmvi C, 0x00
\tlda 0x0070
\tmov B, A
\tlda 0x0071
\tadd B
\tjnc _skip
\tinr C

_skip:
\tsta 0x0072
\tmov A, C
\tsta 0x0073
\thlt

data 0x0070:
\tFF FF
`,
  blockTransfer: `label 0x0000:
\tlxi B, 0x0048
\tlxi D, 0x0068
\tmvi L, 0x0A

_back:
\tldax B
\tstax D
\tinx B
\tinx D
\tdcr L
\tjnz _back
\thlt

data 0x0048:
\t01 02 03 04 05 06 07 08 09 0A
`,
  exampleProgram: `label 0x0000:
\tmvi C, 0x00
\tlxi H, 0x0070
\tmov A, m
\tinx H
\tadd m
\tjnc _func
\tjnc _func2
\tinr C

_func:
\tinx H
\tmov m, A
\tinx H
\tmov m, C
\tjnc _func

_func2:
\tinx H
\tmov m, A
\tinx H
\tmov m, C\t

data 0x0070:
\t05 08
`,
};

export const EXAMPLE_LABELS = {
  simpleAdd: 'Simple Add',
  add: 'Add (with memory)',
  addCarry: 'Add with Carry',
  simpleAddCarry: 'Simple Add with Carry',
  blockTransfer: 'Block Transfer',
  exampleProgram: 'Example Program',
};
