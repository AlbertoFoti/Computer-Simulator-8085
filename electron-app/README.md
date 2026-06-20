# Intel 8085 Simulator — Desktop (Electron) Edition

A cross-platform desktop build of the **Computer Architecture Simulator**, with
the Intel 8085 CPU, RAM, system bus and the custom assembler ported from the
original C++/ImGui project to JavaScript and wrapped in an Electron shell.

```
┌────────────────────────────────────────────────────────────────────────┐
│ 8085   Run ▸  Step ▸  Stop ▪  Reset ↺   Speed [Medium]        running… │
├─────────────┬──────────────────────────────────┬───────────────────────┤
│ CPU         │ Main Memory (RAM)                │ System Bus            │
│ PC SP IR FR │ 0000  0E 00 21 70 00 7E 23 86 …  ├───────────────────────┤
│ A B C D …   │ 0010  …                          │ Error Logs            │
│ Flags SZ…   │ …  (PC cell highlighted)         │ STATUS / Assembler    │
├─────────────┴──────────────────────────────────┴───────────────────────┤
│ Program Load   [example ▾] [sector] [Open] [Save]                       │
│ <source editor>                          ⚙ Assemble & Load              │
└────────────────────────────────────────────────────────────────────────┘
```

## Running

```bash
cd electron-app
npm install        # downloads Electron (~one-time, large)
npm start
```

`npm run dev` opens with DevTools attached. `npm test` runs the headless core
test suite (assembles + executes every bundled example and checks the results —
no GUI required).

## What it does

The window is a live dashboard of the machine:

| Panel | Shows |
| --- | --- |
| **Intel 8085 — CPU** | PC, SP, IR, FR, registers A–L, TMP, the AD0-AD7 / A8-A15 buffers, decoded flags (S Z AC P CY), bus-attach and HLT status |
| **Main Memory (RAM)** | the full 512-byte memory as a 32×16 hex grid; the cell at the current **PC** is highlighted |
| **System Bus** | the 16-bit multiplexed bus (A8-A15 \| AD0-AD7) |
| **Error Logs** | the computer status code + message, and the assembler output/diagnostics |
| **Program Load** | example picker, sector selector, source editor, *Assemble & Load*, *Open/Save .asm*, and a *Manual Load* machine-code field |

**Simulation controls** (toolbar): Run ▸ / Step ▸ / Stop ▪ / Reset ↺ with a speed
selector. `F5` = run/stop, `F10` = step, `Ctrl/Cmd+B` = assemble, `Ctrl/Cmd+R` =
reset, `Ctrl/Cmd+O` / `Ctrl/Cmd+S` = open/save `.asm`.

## Assembly dialect

Same grammar as the original project:

```asm
label 0x0000:
	mvi C, 0x00
	lxi H, 0x0070
	mov A, m
	inx H
	add m
	jnc _skip
	inr C

_skip:
	inx H
	mov m, A
	hlt

data 0x0070:
	FE FF
```

- every program begins with `label 0x0000:`
- routines start with `_` (e.g. `_skip:`); the assembler assigns their addresses
- data sections declare a hardcoded base address (`data 0x0070:`)
- `label` / `data` / routine lines start at column 0; instruction and data lines
  are indented with a **single tab** (the editor inserts real tabs on `Tab`)

## Architecture

```
renderer/
  index.html, styles.css        UI shell + dashboard layout
  app.js                        wires the core to the DOM, run loop, file I/O
  core/                         the simulator (pure JS, no DOM) — also unit-tested
    constants.js                MEM_DIM (512), PROGRAM_DIM (256)
    memory.js     ← Core/Memory/Memory.cpp
    bus.js        ← Core/Bus/Bus.cpp
    cpu.js        ← Core/Intel8085Processor/intel8085.cpp  (+ 256-entry opcode table)
    assembler.js  ← Core/Intel8085Processor/Assembler/Assembler.cpp (3-pass pipeline)
    computer.js   ← Core/Computer.cpp
    examples.js   ← assets/programs/*.asm
main.js                         Electron main process: window, menu, file dialogs
preload.js                      secure contextBridge (window.api.openAsm/saveAsm)
```

The core (`renderer/core/*`) is plain ES modules with no DOM dependency, so it
runs both in the renderer and under Node for testing.

### Security

`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and a
restrictive CSP. The renderer reaches the filesystem only through the small,
explicit `window.api` surface exposed by `preload.js`.

## Fidelity notes

This is a faithful port of the upstream simulator, **including its limitations**.
The original C++ implements a subset of the 8085 ISA; many opcodes are stubs
(`// Todo`) in both the CPU and the assembler. Those remain no-ops here so the
bundled example programs assemble and execute identically. Implemented and
verified: `MOV, MVI, LXI, LDA, STA, LDAX, STAX, ADD, INR, DCR, INX, JNZ, JNC,
NOP, HLT` (plus `ADC/SUB/SBB/…` execution semantics where upstream defined them).

Because some branch/return opcodes are unimplemented upstream, a runaway program
can loop; the run loop has a step cap (and the `PC > MEM_DIM` out-of-bounds guard
from the original) to stop safely. Programs without a final `hlt` (e.g.
`simpleAdd`) run into memory and stop with the out-of-bounds status — exactly as
upstream's `run()` does.

© 2022 Alberto Foti. All Rights Reserved.
