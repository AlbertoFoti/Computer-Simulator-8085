// Port of Core/Memory/Memory.{hpp,cpp}
//
//   Bus  <-->  Memory
//
// RAM unit with an address latch. The CPU latches an address through the bus,
// then reads (get) or writes (set) the byte at that latched location.
import { MEM_DIM, PROGRAM_DIM, SECTORS } from './constants.js';

export class Memory {
  constructor() {
    /** @type {Uint8Array} backing store */
    this.mem = new Uint8Array(MEM_DIM);
    /** latched address buffer */
    this.ADDR_LATCH = 0x0000;
  }

  /* load an entire memory layout */
  load(memLayout) {
    this.mem.set(memLayout.subarray(0, MEM_DIM));
  }

  /* load a program into a precise memory sector */
  loadProgram(program, sector) {
    if (sector >= SECTORS) {
      console.warn('--- Error --- __PROGRAM_INVALID_LOADING_SECTOR_LIMIT_EXCEEDED__');
      return;
    }
    for (let i = 0; i < PROGRAM_DIM; i++) {
      this.mem[i + sector * PROGRAM_DIM] = program[i];
    }
  }

  /* latch address into address buffer */
  latchAddress(ADDR) {
    this.ADDR_LATCH = ADDR & 0xffff;
  }

  /* data <- get(addr)
     Reads past the end of RAM return 0 (the upstream C++ relies on std::array
     out-of-bounds reads; here we make that explicit so the fetch at PC == MEM_DIM
     decodes as NOP before step() reports the out-of-bounds status). */
  get(ADDR) {
    const idx = ADDR & 0xffff;
    return idx < this.mem.length ? this.mem[idx] : 0;
  }

  /* set(data) -> mem[latched address] */
  set(DATA) {
    this.mem[this.ADDR_LATCH] = DATA & 0xff;
  }
}
