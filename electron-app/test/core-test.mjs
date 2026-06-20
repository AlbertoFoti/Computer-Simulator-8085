// Headless verification of the ported simulator core (no Electron/GUI needed).
// Assembles each bundled example, runs it, and checks the resulting memory.
import { Computer, STATUS } from '../renderer/core/computer.js';
import { Assembler } from '../renderer/core/assembler.js';
import { EXAMPLES } from '../renderer/core/examples.js';

let failures = 0;
const hex = (v) => '0x' + (v & 0xff).toString(16).toUpperCase().padStart(2, '0');

function run(source, { maxSteps = 100000 } = {}) {
  const computer = new Computer();
  const asm = new Assembler(computer.getCPU());
  const res = asm.assemble(source);
  computer.loadProgram(res.program, 0);
  computer.reset();
  let steps = 0;
  let code = STATUS.OK;
  while (steps < maxSteps) {
    code = computer.step();
    steps++;
    if (code !== STATUS.OK) break;
  }
  return { computer, code, steps, errors: res.errors, mem: computer.ram.mem };
}

function check(name, mem, expected) {
  const bad = [];
  for (const [addr, val] of Object.entries(expected)) {
    const a = Number(addr);
    if (mem[a] !== val) bad.push(`  mem[${hex(a)}] = ${hex(mem[a])} (expected ${hex(val)})`);
  }
  if (bad.length) {
    failures++;
    console.log(`✗ ${name}`);
    bad.forEach((b) => console.log(b));
  } else {
    console.log(`✓ ${name}`);
  }
}

// --- add.asm : mem[0x70]=05, mem[0x71]=08 -> A=0x0D stored at 0x72; HLT ---
{
  const { mem, code, errors } = run(EXAMPLES.add);
  check('add.asm', mem, { 0x72: 0x0d });
  if (code !== STATUS.TERMINATED) { failures++; console.log('  expected HLT termination, got', code); }
  if (errors.length) { failures++; console.log('  assembler errors:', errors); }
}

// --- addCarry.asm : FE+FF=0x1FD -> A=0xFD, carry set -> C=1 ; mem[0x72]=FD, mem[0x73]=01 ---
{
  const { mem, code } = run(EXAMPLES.addCarry);
  check('addCarry.asm', mem, { 0x72: 0xfd, 0x73: 0x01 });
  if (code !== STATUS.TERMINATED) { failures++; console.log('  expected HLT termination, got', code); }
}

// --- simpleAddCarry.asm : FF+FF=0x1FE -> A=0xFE, carry -> C=1 ; mem[0x72]=FE, mem[0x73]=01 ---
{
  const { mem, code } = run(EXAMPLES.simpleAddCarry);
  check('simpleAddCarry.asm', mem, { 0x72: 0xfe, 0x73: 0x01 });
  if (code !== STATUS.TERMINATED) { failures++; console.log('  expected HLT termination, got', code); }
}

// --- blockTransfer.asm : copy 10 bytes 0x48..0x51 -> 0x68..0x71 ---
{
  const { mem, code } = run(EXAMPLES.blockTransfer);
  const expected = {};
  for (let i = 0; i < 10; i++) expected[0x68 + i] = i + 1; // 01..0A
  check('blockTransfer.asm', mem, expected);
  if (code !== STATUS.TERMINATED) { failures++; console.log('  expected HLT termination, got', code); }
}

// --- simpleAdd.asm : 05+07=0x0C stored at 0x42 (no HLT -> runs to out-of-bounds) ---
{
  const { mem, code } = run(EXAMPLES.simpleAdd);
  check('simpleAdd.asm', mem, { 0x42: 0x0c });
  if (code !== STATUS.OUT_OF_BOUNDS) { failures++; console.log('  expected out-of-bounds (no HLT), got', code); }
}

console.log('');
if (failures === 0) {
  console.log('ALL CORE TESTS PASSED');
  process.exit(0);
} else {
  console.log(`${failures} CHECK(S) FAILED`);
  process.exit(1);
}
