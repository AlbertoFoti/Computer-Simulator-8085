// Port of Core/Computer.{hpp,cpp}
//
// Wires the CPU, RAM and Bus together and exposes the same entry points the
// ImGui front-end used (run / step / reset / loadProgram / status), plus a
// getState() snapshot for the renderer to draw.
import { CPU } from './cpu.js';
import { Memory } from './memory.js';
import { Bus } from './bus.js';
import { MEM_DIM, SECTORS } from './constants.js';

// Status codes (mirrors GuiManager error-log mapping)
export const STATUS = {
  OK: 0x00000000, // operating successfully
  TERMINATED: 0x00000001, // HLT reached
  RUNNING: 0x00000002, // running
  OUT_OF_BOUNDS: 0x00000010, // memory access out of bounds
};

export class Computer {
  constructor() {
    this.cpu = new CPU();
    this.ram = new Memory();
    this.bus = new Bus();
    this.bus.attach(this.cpu, this.ram);

    this.running = false;
    this.statusCode = STATUS.OK;
  }

  /* Single fetch+execute step. */
  step() {
    this.statusCode = this.cpu.step();
    return this.statusCode;
  }

  /* Reset the CPU (memory is left intact, exactly like upstream). */
  reset() {
    this.cpu.reset();
    this.running = false;
    this.statusCode = STATUS.OK;
  }

  getSystemBusStatus() {
    return this.cpu.getSystemBusStatus();
  }

  endProgram() {
    return this.cpu.endProgram;
  }

  checkErrors() {
    return this.statusCode;
  }

  getCPU() {
    return this.cpu;
  }

  /* Load a 256-byte program image into a memory sector. */
  loadProgram(program, sector) {
    this.ram.loadProgram(program, sector);
  }

  /* Snapshot of the whole machine for rendering. */
  getState() {
    const c = this.cpu;
    return {
      registers: {
        PC: c.PC, SP: c.SP, IR: c.IR, FR: c.FR,
        A: c.regA, B: c.regB, C: c.regC, D: c.regD,
        E: c.regE, H: c.regH, L: c.regL, TMP: c.temp,
        AD: c.addrDataBuffer, AHI: c.highAddrBuffer,
      },
      flags: {
        S: (c.FR >> 7) & 1, Z: (c.FR >> 6) & 1, AC: (c.FR >> 4) & 1,
        P: (c.FR >> 2) & 1, CY: c.FR & 1,
      },
      bus: { high: this.bus.addressBusHigh, low: this.bus.multiplexedWord },
      memory: this.ram.mem,
      endProgram: c.endProgram,
      busAttached: this.getSystemBusStatus(),
      running: this.running,
      statusCode: this.statusCode,
      memDim: MEM_DIM,
      sectors: SECTORS,
    };
  }
}
