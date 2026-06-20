// Renderer entry point: wires the ported simulator core to the DOM dashboard.
import { Computer, STATUS } from './core/computer.js';
import { Assembler } from './core/assembler.js';
import { EXAMPLES, EXAMPLE_LABELS } from './core/examples.js';

const hex2 = (v) => (v & 0xff).toString(16).toUpperCase().padStart(2, '0');
const hex4 = (v) => (v & 0xffff).toString(16).toUpperCase().padStart(4, '0');
const $ = (id) => document.getElementById(id);

const computer = new Computer();

// Run-loop pacing presets: batch = steps per tick, delay = ms between ticks.
const SPEEDS = {
  slow: { batch: 1, delay: 280 },
  medium: { batch: 1, delay: 60 },
  fast: { batch: 12, delay: 16 },
  max: { batch: 4000, delay: 0 },
};
const STEP_CAP = 500000; // guards against infinite loops (some branch opcodes are upstream stubs)

let runTimer = null;
let stepsThisRun = 0;
let runNote = '';

/* ---- Memory grid (built once, updated in place) ---- */
const memCells = [];
function buildMemoryGrid() {
  const mem = $('memory');
  mem.textContent = '';
  const cols = 16;
  const rows = computer.ram.mem.length / cols;
  for (let x = 0; x < rows; x++) {
    const row = document.createElement('div');
    row.className = 'mem-row';
    const addr = document.createElement('span');
    addr.className = 'mem-addr';
    addr.textContent = hex4(x * cols);
    row.appendChild(addr);
    for (let y = 0; y < cols; y++) {
      const cell = document.createElement('span');
      cell.className = 'mem-cell' + (y % 8 === 0 && y !== 0 ? ' gap' : '');
      cell.textContent = '00';
      row.appendChild(cell);
      memCells[x * cols + y] = cell;
    }
    mem.appendChild(row);
  }
}

/* ---- Rendering ---- */
function render() {
  const s = computer.getState();
  const r = s.registers;

  $('r-PC').textContent = '0x' + hex4(r.PC);
  $('r-SP').textContent = '0x' + hex4(r.SP);
  $('r-IR').textContent = '0x' + hex2(r.IR);
  $('r-FR').textContent = '0x' + hex2(r.FR);
  $('r-A').textContent = '0x' + hex2(r.A);
  $('r-B').textContent = '0x' + hex2(r.B);
  $('r-C').textContent = '0x' + hex2(r.C);
  $('r-D').textContent = '0x' + hex2(r.D);
  $('r-E').textContent = '0x' + hex2(r.E);
  $('r-H').textContent = '0x' + hex2(r.H);
  $('r-L').textContent = '0x' + hex2(r.L);
  $('r-TMP').textContent = '0x' + hex2(r.TMP);
  $('r-AD').textContent = '0x' + hex2(r.AD);
  $('r-AHI').textContent = '0x' + hex2(r.AHI);

  for (const el of document.querySelectorAll('.flag')) {
    el.classList.toggle('on', s.flags[el.dataset.flag] === 1);
  }

  $('bus-high').textContent = '0x' + hex2(s.bus.high);
  $('bus-low').textContent = '0x' + hex2(s.bus.low);

  // Memory cells + PC highlight
  const pc = r.PC;
  for (let i = 0; i < memCells.length; i++) {
    const cell = memCells[i];
    const val = s.memory[i];
    const txt = hex2(val);
    if (cell.textContent !== txt) cell.textContent = txt;
    cell.classList.toggle('nz', val !== 0);
    cell.classList.toggle('pc', i === pc && pc < s.memDim);
  }

  // Status badges
  const busBadge = $('bus-status');
  busBadge.textContent = s.busAttached ? 'Bus: connected' : 'Bus: not connected';
  busBadge.className = 'badge ' + (s.busAttached ? 'ok' : 'warn');
  const endBadge = $('end-status');
  endBadge.textContent = 'End Program: ' + (s.endProgram ? 'TRUE' : 'FALSE');
  endBadge.className = 'badge ' + (s.endProgram ? 'ok' : '');

  $('mem-meta').textContent = `${s.memDim} bytes · ${s.sectors} sectors`;

  renderStatus(s);
  updateControls(s);
}

function renderStatus(s) {
  const code = s.statusCode;
  $('status-code').textContent = (code >>> 0).toString(16).toUpperCase().padStart(8, '0');

  const msgEl = $('status-msg');
  let msg, cls;
  if ((code & 0x00000010) === 0x00000010) {
    msg = 'Memory Access Out of Bounds. [FATAL ERROR!]';
    cls = 'error';
  } else if (code === STATUS.TERMINATED) {
    msg = 'Program Terminated Successfully. [POSITIVE]';
    cls = 'ok';
  } else if (code === STATUS.RUNNING) {
    msg = 'Program running Successfully... [POSITIVE]';
    cls = 'ok';
  } else {
    msg = 'Program Operating Successfully. [POSITIVE]';
    cls = 'ok';
  }
  if (runNote) msg += '  ·  ' + runNote;
  msgEl.textContent = msg;
  msgEl.className = 'status-msg ' + cls;
}

function updateControls(s) {
  const running = s.running;
  const ended = s.endProgram;
  $('btn-run').hidden = running;
  $('btn-step').hidden = running;
  $('btn-stop').hidden = !running;
  $('btn-run').disabled = ended;
  $('btn-step').disabled = ended;
  $('btn-reset').disabled = running;

  const state = $('run-state');
  if (running) { state.textContent = 'running…'; state.className = 'run-state running'; }
  else if (ended) { state.textContent = 'halted'; state.className = 'run-state halted'; }
  else if ((s.statusCode & 0x10) === 0x10) { state.textContent = 'error'; state.className = 'run-state error'; }
  else { state.textContent = 'idle'; state.className = 'run-state'; }
}

/* ---- Run loop ---- */
function startRun() {
  if (computer.endProgram() || computer.running) return;
  computer.running = true;
  computer.statusCode = STATUS.RUNNING;
  stepsThisRun = 0;
  runNote = '';
  tick();
}

function tick() {
  const { batch, delay } = SPEEDS[$('speed').value];
  let stop = false;
  for (let i = 0; i < batch; i++) {
    const code = computer.step();
    stepsThisRun++;
    if (code !== STATUS.OK) { stop = true; break; } // HLT or out-of-bounds
    if (stepsThisRun >= STEP_CAP) {
      stop = true;
      runNote = 'Stopped: step limit reached (possible infinite loop — some 8085 branch/return opcodes are unimplemented upstream).';
      break;
    }
  }
  if (stop) {
    computer.running = false;
    if (computer.endProgram()) computer.statusCode = STATUS.TERMINATED;
    render();
    return;
  }
  render();
  runTimer = setTimeout(tick, delay);
}

function stopRun() {
  if (runTimer) { clearTimeout(runTimer); runTimer = null; }
  computer.running = false;
  if (!computer.endProgram() && (computer.statusCode & 0x10) !== 0x10) {
    computer.statusCode = STATUS.OK;
  }
  render();
}

function doStep() {
  if (computer.endProgram()) return;
  computer.step();
  render();
}

function doReset() {
  stopRun();
  computer.reset();
  runNote = '';
  render();
}

/* ---- Program loading ---- */
function currentSector() {
  return parseInt($('sector').value, 10) || 0;
}

function loadImage(program) {
  computer.loadProgram(program, currentSector());
  computer.reset(); // clear CPU so the freshly loaded program can run from 0x0000
  runNote = '';
}

function assembleAndLoad() {
  const src = $('source').value;
  const asm = new Assembler(computer.getCPU());
  const res = asm.assemble(src);
  loadImage(res.program);

  const log = $('asm-log');
  if (res.errors.length) {
    log.className = 'asm-log has-error';
    log.textContent = 'Assembled with ' + res.errors.length + ' issue(s):\n' + res.errors.join('\n') + '\n\n' + res.listing;
  } else {
    log.className = 'asm-log success';
    const used = res.program.reduce((n, b) => n + (b !== 0 ? 1 : 0), 0);
    log.textContent = `Assembled OK → loaded into sector ${currentSector()} (${used} non-zero bytes).\n\n${res.listing}`;
  }
  render();
}

function manualLoad() {
  const raw = $('manual-hex').value.replace(/[^0-9a-fA-F]/g, '');
  const program = new Uint8Array(256);
  for (let i = 0; i + 1 < raw.length; i += 2) {
    program[i / 2] = parseInt(raw.substr(i, 2), 16) & 0xff;
  }
  loadImage(program);
  const log = $('asm-log');
  log.className = 'asm-log success';
  log.textContent = `Manually loaded ${Math.floor(raw.length / 2)} byte(s) into sector ${currentSector()}.`;
  render();
}

/* ---- Examples ---- */
function populateExamples() {
  const sel = $('example-select');
  for (const [key, label] of Object.entries(EXAMPLE_LABELS)) {
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = label;
    sel.appendChild(opt);
  }
  sel.value = 'add';
}

/* ---- File open/save (via preload bridge, optional) ---- */
async function openAsm() {
  if (!window.api?.openAsm) return;
  const res = await window.api.openAsm();
  if (res && !res.canceled && typeof res.content === 'string') {
    $('source').value = res.content;
    assembleAndLoad();
  }
}

async function saveAsm() {
  if (!window.api?.saveAsm) return;
  await window.api.saveAsm($('source').value);
}

/* ---- Event wiring ---- */
function wire() {
  $('btn-run').addEventListener('click', startRun);
  $('btn-stop').addEventListener('click', stopRun);
  $('btn-step').addEventListener('click', doStep);
  $('btn-reset').addEventListener('click', doReset);
  $('btn-assemble').addEventListener('click', assembleAndLoad);
  $('btn-manual').addEventListener('click', manualLoad);
  $('btn-open').addEventListener('click', openAsm);
  $('btn-save').addEventListener('click', saveAsm);

  $('example-select').addEventListener('change', (e) => {
    $('source').value = EXAMPLES[e.target.value] ?? '';
    assembleAndLoad();
  });

  const sector = $('sector');
  sector.max = String(computer.getState().sectors - 1);
  sector.addEventListener('input', () => { $('sector-val').textContent = sector.value; });

  // Tab inserts a real tab (the assembler grammar requires tab indentation).
  $('source').addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const ta = e.target;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      ta.value = ta.value.slice(0, start) + '\t' + ta.value.slice(end);
      ta.selectionStart = ta.selectionEnd = start + 1;
    }
  });

  // Menu actions + accelerators forwarded from the main process. This is the
  // single source of truth for keyboard shortcuts (F5/F10/Ctrl+R/Ctrl+B), so
  // the renderer does not also bind them (which would double-fire).
  window.api?.onMenuAction?.((action) => {
    if (action === 'run') computer.running ? stopRun() : startRun();
    else if (action === 'step') doStep();
    else if (action === 'reset') doReset();
    else if (action === 'assemble') assembleAndLoad();
    else if (action === 'open') openAsm();
    else if (action === 'save') saveAsm();
  });
}

/* ---- Boot ---- */
function boot() {
  buildMemoryGrid();
  populateExamples();
  wire();
  $('source').value = EXAMPLES.add;
  assembleAndLoad(); // load the default program so the dashboard is populated
}

boot();
