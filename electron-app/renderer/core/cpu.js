// Port of Core/Intel8085Processor/intel8085.{hpp,cpp}
//
// Intel 8085 CPU model. Reproduces the original's register file, flag register,
// machine cycles (OFMC / MRMC / MWMC) and the 256-entry opcode lookup table.
//
// Fidelity note: the upstream C++ implements a subset of the 8085 ISA; many
// opcodes are stubs (`// Todo`). This port keeps the SAME behaviour so the
// bundled example programs assemble and run identically. Stubbed opcodes are
// no-ops here too, exactly as upstream.
//
// Flag register FR layout:  bit7 S, bit6 Z, bit4 AC, bit2 P, bit0 CY

const u8 = (v) => v & 0xff;
const u16 = (v) => v & 0xffff;

export class CPU {
  constructor() {
    this.bus = null;
    this.reset();
    this.buildLookup();
  }

  reset() {
    this.PC = 0x0000; // Program Counter
    this.SP = 0x0000; // Stack Pointer
    this.IR = 0x00; // Instruction Register
    this.FR = 0x00; // Flag Register
    this.temp = 0x00; // temp register

    this.regA = 0x00;
    this.regB = 0x00;
    this.regC = 0x00;
    this.regD = 0x00;
    this.regE = 0x00;
    this.regH = 0x00;
    this.regL = 0x00;

    this.addrDataBuffer = 0x00; // AD0-AD7 tri-state buffer
    this.highAddrBuffer = 0x00; // A8-A15 tri-state buffer

    this.endProgram = false; // HLT state

    // Control signals: IO/Mbar, S0, S1, ALE, RDbar, WRbar
    this.CTRL_SIG = { iom: 0, S0: 0, S1: 0, ALE: 0, RDbar: 1, WRbar: 1 };
  }

  attachBus(bus) {
    this.bus = bus;
  }

  getSystemBusStatus() {
    return this.bus !== null;
  }

  get_PC() {
    return this.PC;
  }

  /* ---- Execution entry points ---------------------------------------- */

  // Single fetch+execute step. Returns a status code (0 = ok).
  step() {
    if (this.PC > 512 /* MEM_DIM */) {
      return 0x00000010;
    }
    this.OFMC(); // fetch
    this.execute(); // execute
    if (this.endProgram) {
      return 0x00000001;
    }
    return 0x00000000;
  }

  /* ---- Machine cycles ------------------------------------------------- */

  // Opcode Fetch Machine Cycle
  OFMC() {
    this.MRMC(this.PC, true);
    this.IR = this.addrDataBuffer;
  }

  execute() {
    this.lookup[this.IR].operate.call(this);
  }

  // Memory Read Machine Cycle
  MRMC(ADDR, isFromPC) {
    this.CTRL_SIG.S0 = 0;
    this.CTRL_SIG.S1 = 1;
    this.bus.load(u16(ADDR));
    this.addrDataBuffer = this.bus.getData();
    if (isFromPC) this.PC = u16(this.PC + 1);
  }

  // Memory Write Machine Cycle
  MWMC(ADDR, DATA) {
    this.CTRL_SIG.S0 = 1;
    this.CTRL_SIG.S1 = 0;
    this.bus.load(u16(ADDR));
    this.CTRL_SIG.WRbar = 0;
    this.bus.load(u8(DATA));
    this.CTRL_SIG.WRbar = 1;
  }

  /* ---- Helpers -------------------------------------------------------- */

  static getMfromRegPair(reg1, reg2) {
    return u16((reg1 << 8) + reg2);
  }

  MOV_utility(setReg, offset) {
    switch (offset) {
      case 0x00: setReg(this.regB); break; // X, B
      case 0x01: setReg(this.regC); break; // X, C
      case 0x02: setReg(this.regD); break; // X, D
      case 0x03: setReg(this.regE); break; // X, E
      case 0x04: setReg(this.regH); break; // X, H
      case 0x05: setReg(this.regL); break; // X, L
      case 0x06: // X, m
        this.MRMC(CPU.getMfromRegPair(this.regH, this.regL), false);
        setReg(this.addrDataBuffer);
        break;
      case 0x07: setReg(this.regA); break; // X, A
      default: break;
    }
  }

  MOVm_utility(offset) {
    let data = 0x00;
    switch (offset) {
      case 0x00: data = this.regB; break;
      case 0x01: data = this.regC; break;
      case 0x02: data = this.regD; break;
      case 0x03: data = this.regE; break;
      case 0x04: data = this.regH; break;
      case 0x05: data = this.regL; break;
      case 0x06: break; // mov m, m : does not exist, NO-OP
      case 0x07: data = this.regA; break;
      default: data = 0x00;
    }
    const addr = CPU.getMfromRegPair(this.regH, this.regL);
    this.MWMC(addr, data);
  }

  /* ---- Instruction implementations ----------------------------------- */
  /* Data Transfer Group */

  MOV() {
    const group = (this.IR & 0xf0) >> 4;
    const offset = (this.IR & 0x0f) % 0x08;
    switch (group) {
      case 0x04:
        if (this.IR < 0x48) this.MOV_utility((v) => (this.regB = u8(v)), offset);
        else this.MOV_utility((v) => (this.regC = u8(v)), offset);
        break;
      case 0x05:
        if (this.IR < 0x58) this.MOV_utility((v) => (this.regD = u8(v)), offset);
        else this.MOV_utility((v) => (this.regE = u8(v)), offset);
        break;
      case 0x06:
        if (this.IR < 0x68) this.MOV_utility((v) => (this.regH = u8(v)), offset);
        else this.MOV_utility((v) => (this.regL = u8(v)), offset);
        break;
      case 0x07:
        if (this.IR < 0x78) this.MOVm_utility(offset);
        else this.MOV_utility((v) => (this.regA = u8(v)), offset);
        break;
      default:
        break;
    }
  }

  MVI() {
    this.MRMC(this.PC, true);
    const data = this.addrDataBuffer;
    switch (this.IR) {
      case 0x3e: this.regA = data; break;
      case 0x06: this.regB = data; break;
      case 0x0e: this.regC = data; break;
      case 0x16: this.regD = data; break;
      case 0x1e: this.regE = data; break;
      case 0x26: this.regH = data; break;
      case 0x2e: this.regL = data; break;
      case 0x36: {
        const address = CPU.getMfromRegPair(this.regH, this.regL);
        this.MWMC(address, data);
        break;
      }
    }
  }

  LXI() {
    this.MRMC(this.PC, true);
    const dataL = this.addrDataBuffer;
    this.MRMC(this.PC, true);
    const dataH = this.addrDataBuffer;
    switch (this.IR) {
      case 0x01: this.regB = dataH; this.regC = dataL; break;
      case 0x11: this.regD = dataH; this.regE = dataL; break;
      case 0x21: this.regH = dataH; this.regL = dataL; break;
      case 0x31: this.SP = u16((dataH << 8) + dataL); break;
    }
  }

  LDA() {
    this.MRMC(this.PC, true);
    const addressL = this.addrDataBuffer;
    this.MRMC(this.PC, true);
    const addressH = this.addrDataBuffer;
    const ADDR = u16((addressH << 8) + addressL);
    this.MRMC(ADDR, false);
    this.regA = this.addrDataBuffer;
  }

  STA() {
    this.MRMC(this.PC, true);
    const addressL = this.addrDataBuffer;
    this.MRMC(this.PC, true);
    const addressH = this.addrDataBuffer;
    const ADDR = u16((addressH << 8) + addressL);
    this.MWMC(ADDR, this.regA);
  }

  LHLD() {
    this.MRMC(this.PC, true);
    const addressL = this.addrDataBuffer;
    this.MRMC(this.PC, true);
    const addressH = this.addrDataBuffer;
    let ADDR = u16((addressH << 8) + addressL);
    this.MRMC(ADDR, false);
    this.regL = this.addrDataBuffer;
    ADDR = u16(ADDR + 1);
    this.MRMC(ADDR, false);
    this.regH = this.addrDataBuffer;
  }

  SHLD() {
    this.MRMC(this.PC, true);
    const addressL = this.addrDataBuffer;
    this.MRMC(this.PC, true);
    const addressH = this.addrDataBuffer;
    let ADDR = u16((addressH << 8) + addressL);
    this.MWMC(ADDR, this.regL);
    ADDR = u16(ADDR + 1);
    this.MWMC(ADDR, this.regH);
  }

  LDAX() {
    let ADDR = 0x0000;
    if (this.IR === 0x0a) ADDR = CPU.getMfromRegPair(this.regB, this.regC);
    if (this.IR === 0x1a) ADDR = CPU.getMfromRegPair(this.regD, this.regE);
    this.MRMC(ADDR, false);
    this.regA = this.addrDataBuffer;
  }

  STAX() {
    let ADDR = 0x0000;
    if (this.IR === 0x02) ADDR = CPU.getMfromRegPair(this.regB, this.regC);
    if (this.IR === 0x12) ADDR = CPU.getMfromRegPair(this.regD, this.regE);
    this.MWMC(ADDR, this.regA);
  }

  XCHG() {
    let tmp;
    tmp = this.regH; this.regH = this.regD; this.regD = tmp;
    tmp = this.regL; this.regL = this.regE; this.regE = tmp;
  }

  /* Data Manipulation Group - Arithmetic */

  ADD() {
    switch (this.IR) {
      case 0x80: this.temp = this.regB; break;
      case 0x81: this.temp = this.regC; break;
      case 0x82: this.temp = this.regD; break;
      case 0x83: this.temp = this.regE; break;
      case 0x84: this.temp = this.regH; break;
      case 0x85: this.temp = this.regL; break;
      case 0x86:
        this.MRMC(CPU.getMfromRegPair(this.regH, this.regL), false);
        this.temp = this.addrDataBuffer;
        break;
      case 0x87: this.temp = this.regA; break;
    }
    // Carry flag (bit 0)
    if (this.regA + this.temp > 255) this.FR = u8((this.FR & 0xfe) + 0x01);
    else this.FR = u8((this.FR & 0xfe) + 0x00);
    this.regA = u8(this.regA + this.temp);
  }

  ADI() {
    this.MRMC(this.PC, true);
    this.temp = this.addrDataBuffer;
    this.regA = u8(this.regA + this.temp);
  }

  ADC() {
    switch (this.IR) {
      case 0x88: this.temp = this.regB; break;
      case 0x89: this.temp = this.regC; break;
      case 0x8a: this.temp = this.regD; break;
      case 0x8b: this.temp = this.regE; break;
      case 0x8c: this.temp = this.regH; break;
      case 0x8d: this.temp = this.regL; break;
      case 0x8e:
        this.MRMC(CPU.getMfromRegPair(this.regH, this.regL), false);
        this.temp = this.addrDataBuffer;
        break;
      case 0x8f: this.temp = this.regA; break;
    }
    this.regA = u8(this.regA + this.temp + (this.FR & 0x01));
  }

  ACI() {
    this.MRMC(this.PC, true);
    this.temp = this.addrDataBuffer;
    this.regA = u8(this.regA + this.temp + (this.FR & 0x01));
  }

  SUB() {
    switch (this.IR) {
      case 0x90: this.temp = this.regB; break;
      case 0x91: this.temp = this.regC; break;
      case 0x92: this.temp = this.regD; break;
      case 0x93: this.temp = this.regE; break;
      case 0x94: this.temp = this.regH; break;
      case 0x95: this.temp = this.regL; break;
      case 0x96:
        this.MRMC(CPU.getMfromRegPair(this.regH, this.regL), false);
        this.temp = this.addrDataBuffer;
        break;
      case 0x97: this.temp = this.regA; break;
    }
    this.regA = u8(this.regA - this.temp);
  }

  SUI() {
    this.MRMC(this.PC, true);
    this.temp = this.addrDataBuffer;
    this.regA = u8(this.regA - this.temp);
  }

  SBB() {
    switch (this.IR) {
      case 0x98: this.temp = this.regB; break;
      case 0x99: this.temp = this.regC; break;
      case 0x9a: this.temp = this.regD; break;
      case 0x9b: this.temp = this.regE; break;
      case 0x9c: this.temp = this.regH; break;
      case 0x9d: this.temp = this.regL; break;
      case 0x9e:
        this.MRMC(CPU.getMfromRegPair(this.regH, this.regL), false);
        this.temp = this.addrDataBuffer;
        break;
      case 0x9f: this.temp = this.regA; break;
    }
    this.regA = u8(this.regA - this.temp - (this.FR & 0x01));
  }

  SBI() {
    this.MRMC(this.PC, true);
    this.temp = this.addrDataBuffer;
    this.regA = u8(this.regA - this.temp - (this.FR & 0x01));
  }

  INR() {
    switch (this.IR) {
      case 0x3c: this.regA = u8(this.regA + 1); break;
      case 0x04: this.regB = u8(this.regB + 1); break;
      case 0x0c: this.regC = u8(this.regC + 1); break;
      case 0x14: this.regD = u8(this.regD + 1); break;
      case 0x1c: this.regE = u8(this.regE + 1); break;
      case 0x24: this.regH = u8(this.regH + 1); break;
      case 0x2c: this.regL = u8(this.regL + 1); break;
      case 0x34:
        this.MRMC(CPU.getMfromRegPair(this.regH, this.regL), false);
        this.temp = this.addrDataBuffer;
        this.MWMC(CPU.getMfromRegPair(this.regH, this.regL), u8(this.temp + 1));
        break;
    }
  }

  DCR() {
    let buf = 0x00;
    switch (this.IR) {
      case 0x3d: this.regA = u8(this.regA - 1); buf = this.regA; break;
      case 0x05: this.regB = u8(this.regB - 1); buf = this.regB; break;
      case 0x0d: this.regC = u8(this.regC - 1); buf = this.regC; break;
      case 0x15: this.regD = u8(this.regD - 1); buf = this.regD; break;
      case 0x1d: this.regE = u8(this.regE - 1); buf = this.regE; break;
      case 0x25: this.regH = u8(this.regH - 1); buf = this.regH; break;
      case 0x2d: this.regL = u8(this.regL - 1); buf = this.regL; break;
      case 0x35:
        this.MRMC(CPU.getMfromRegPair(this.regH, this.regL), false);
        this.temp = this.addrDataBuffer;
        buf = u8(this.temp - 1);
        this.MWMC(CPU.getMfromRegPair(this.regH, this.regL), u8(this.temp - 1));
        break;
    }
    // Clear all flags except CY, set Z if result is zero
    this.FR = this.FR & 0x01;
    if (buf === 0x00) this.FR = u8(this.FR + 0x40);
  }

  DAD() {} // Todo (upstream)

  INX() {
    switch (this.IR) {
      case 0x03:
        this.regC = u8(this.regC + 1);
        if (this.regC === 0x00) this.regB = u8(this.regB + 1);
        break;
      case 0x13:
        this.regE = u8(this.regE + 1);
        if (this.regE === 0x00) this.regD = u8(this.regD + 1);
        break;
      case 0x23:
        this.regL = u8(this.regL + 1);
        if (this.regL === 0x00) this.regH = u8(this.regH + 1);
        break;
      case 0x33:
        this.SP = u16(this.SP + 1);
        break;
    }
  }

  DCX() {} // Todo
  DAA() {} // Todo
  CMA() {} // Todo
  CMC() {} // Todo
  STC() {} // Todo

  /* Data Manipulation Group - Logical */

  ANA() {
    switch (this.IR) {
      case 0xa7: this.regA = u8(this.regA & this.regA); break;
      case 0xa0: this.regA = u8(this.regB & this.regA); break;
      case 0xa1: this.regA = u8(this.regC & this.regA); break;
      case 0xa2: this.regA = u8(this.regD & this.regA); break;
      case 0xa3: this.regA = u8(this.regE & this.regA); break;
      case 0xa4: this.regA = u8(this.regH & this.regA); break;
      case 0xa5: this.regA = u8(this.regL & this.regA); break;
      case 0xa6:
        this.MRMC(CPU.getMfromRegPair(this.regH, this.regL), false);
        this.temp = this.addrDataBuffer;
        this.regA = u8(this.temp & this.regA);
        break;
      default: break;
    }
  }

  ORA() {
    switch (this.IR) {
      case 0xb7: this.regA = u8(this.regA | this.regA); break;
      case 0xb0: this.regA = u8(this.regB | this.regA); break;
      case 0xb1: this.regA = u8(this.regC | this.regA); break;
      case 0xb2: this.regA = u8(this.regD | this.regA); break;
      case 0xb3: this.regA = u8(this.regE | this.regA); break;
      case 0xb4: this.regA = u8(this.regH | this.regA); break;
      case 0xb5: this.regA = u8(this.regL | this.regA); break;
      case 0xb6:
        this.MRMC(CPU.getMfromRegPair(this.regH, this.regL), false);
        this.temp = this.addrDataBuffer;
        this.regA = u8(this.temp | this.regA);
        break;
    }
  }

  XRA() {
    switch (this.IR) {
      case 0xaf: this.regA = u8(this.regA ^ this.regA); break;
      case 0xa8: this.regA = u8(this.regB ^ this.regA); break;
      case 0xa9: this.regA = u8(this.regC ^ this.regA); break;
      case 0xaa: this.regA = u8(this.regD ^ this.regA); break;
      case 0xab: this.regA = u8(this.regE ^ this.regA); break;
      case 0xac: this.regA = u8(this.regH ^ this.regA); break;
      case 0xad: this.regA = u8(this.regL ^ this.regA); break;
      case 0xae:
        this.MRMC(CPU.getMfromRegPair(this.regH, this.regL), false);
        this.temp = this.addrDataBuffer;
        this.regA = u8(this.temp ^ this.regA);
        break;
    }
  }

  CMP() {
    switch (this.IR) {
      case 0xbf: this.temp = this.regA; break;
      case 0xb8: this.temp = this.regB; break;
      case 0xb9: this.temp = this.regC; break;
      case 0xba: this.temp = this.regD; break;
      case 0xbb: this.temp = this.regE; break;
      case 0xbc: this.temp = this.regH; break;
      case 0xbd: this.temp = this.regL; break;
      case 0xbe:
        this.MRMC(CPU.getMfromRegPair(this.regH, this.regL), false);
        this.temp = this.addrDataBuffer;
        break;
    }
    const x = u8(this.regA - this.temp);
    if (x > 0) this.FR = this.FR & 0xfe;
    if (x === 0) this.FR = u8(this.FR + 0x40);
    // (x < 0 branch is unreachable on an unsigned result — kept faithful)
  }

  RLC() {} RRC() {} RAL() {} RAR() {}
  ANI() {} XRI() {} ORI() {} CPI() {}

  /* Transfer Control / Branch Group */

  JMP() {} // Todo (upstream)

  JNZ() {
    this.MRMC(this.PC, true);
    const addressL = this.addrDataBuffer;
    this.MRMC(this.PC, true);
    const addressH = this.addrDataBuffer;
    const ADDR = u16((addressH << 8) + addressL);
    if ((this.FR & 0x40) === 0x00) this.PC = ADDR; // jump if Z == 0
  }

  JZ() {} // Todo

  JNC() {
    this.MRMC(this.PC, true);
    const addressL = this.addrDataBuffer;
    this.MRMC(this.PC, true);
    const addressH = this.addrDataBuffer;
    const ADDR = u16((addressH << 8) + addressL);
    if ((this.FR & 0x01) === 0x00) this.PC = ADDR; // jump if CY == 0
  }

  JC() {} JPO() {} JPE() {} JP() {} JM() {}
  CALL() {} CNZ() {} CZ() {} CNC() {} CC() {} CPO() {} CPE() {} CP() {} CM() {}
  RET() {} RNZ() {} RZ() {} RNC() {} RC() {} RPO() {} RPE() {} RP() {} RM() {}
  PCHL() {}

  /* Stack and Machine Control Group */
  NOP() {}
  HLT() { this.endProgram = true; }
  RST() {}
  XXX() {} // placeholder, does nothing

  /* ---- 256-entry opcode lookup table --------------------------------- */
  // Each entry: { name, operate, bytes }. `bytes` is the instruction length
  // used by the Assembler to lay out routine base addresses, so the values
  // here must match the upstream table exactly.
  buildLookup() {
    const M = (name, bytes) => ({ name, operate: this[name === '???' ? 'XXX' : name], bytes });
    this.lookup = [
      // 0x00
      M('NOP', 6), M('LXI', 3), M('STAX', 1), M('INX', 1), M('INR', 1), M('DCR', 1), M('MVI', 2), M('RLC', 6), M('???', 6), M('DAD', 6), M('LDAX', 1), M('DCX', 6), M('INR', 1), M('DCR', 1), M('MVI', 2), M('RRC', 6),
      // 0x10
      M('???', 6), M('LXI', 3), M('STAX', 1), M('INX', 1), M('INR', 1), M('DCR', 1), M('MVI', 2), M('RAL', 6), M('???', 6), M('DAD', 6), M('LDAX', 1), M('DCX', 6), M('INR', 1), M('DCR', 1), M('MVI', 2), M('RAR', 6),
      // 0x20
      M('???', 6), M('LXI', 3), M('SHLD', 6), M('INX', 1), M('INR', 1), M('DCR', 1), M('MVI', 2), M('DAA', 6), M('???', 6), M('DAD', 6), M('LHLD', 6), M('DCX', 6), M('INR', 1), M('DCR', 1), M('MVI', 2), M('CMA', 6),
      // 0x30
      M('???', 6), M('LXI', 3), M('STA', 3), M('INX', 1), M('INR', 1), M('DCR', 1), M('MVI', 2), M('STC', 6), M('???', 6), M('DAD', 6), M('LDA', 3), M('DCX', 6), M('INR', 1), M('DCR', 1), M('MVI', 2), M('CMC', 6),
      // 0x40
      M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1),
      // 0x50
      M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1),
      // 0x60
      M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1),
      // 0x70
      M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('HLT', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1), M('MOV', 1),
      // 0x80
      M('ADD', 1), M('ADD', 1), M('ADD', 1), M('ADD', 1), M('ADD', 1), M('ADD', 1), M('ADD', 1), M('ADD', 1), M('ADC', 1), M('ADC', 1), M('ADC', 1), M('ADC', 1), M('ADC', 1), M('ADC', 1), M('ADC', 1), M('ADC', 1),
      // 0x90
      M('SUB', 6), M('SUB', 6), M('SUB', 6), M('SUB', 6), M('SUB', 6), M('SUB', 6), M('SUB', 6), M('SUB', 6), M('SBB', 6), M('SBB', 6), M('SBB', 6), M('SBB', 6), M('SBB', 6), M('SBB', 6), M('SBB', 6), M('SBB', 6),
      // 0xA0
      M('ANA', 6), M('ANA', 6), M('ANA', 6), M('ANA', 6), M('ANA', 6), M('ANA', 6), M('ANA', 6), M('ANA', 6), M('XRA', 6), M('XRA', 6), M('XRA', 6), M('XRA', 6), M('XRA', 6), M('XRA', 6), M('XRA', 6), M('XRA', 6),
      // 0xB0
      M('ORA', 6), M('ORA', 6), M('ORA', 6), M('ORA', 6), M('ORA', 6), M('ORA', 6), M('ORA', 6), M('ORA', 6), M('CMP', 6), M('CMP', 6), M('CMP', 6), M('CMP', 6), M('CMP', 6), M('CMP', 6), M('CMP', 6), M('CMP', 6),
      // 0xC0
      M('RNZ', 6), M('???', 6), M('JNZ', 3), M('JMP', 6), M('CNZ', 6), M('???', 6), M('ADI', 6), M('RST', 6), M('RZ', 6), M('RET', 6), M('JZ', 6), M('???', 6), M('CZ', 6), M('CALL', 6), M('ACI', 6), M('RST', 6),
      // 0xD0
      M('RNC', 6), M('???', 6), M('JNC', 3), M('???', 6), M('CNC', 6), M('???', 6), M('SUI', 6), M('RST', 6), M('RC', 6), M('???', 6), M('JC', 6), M('???', 6), M('CC', 6), M('???', 6), M('SBI', 6), M('RST', 6),
      // 0xE0
      M('RPO', 6), M('???', 6), M('JPO', 6), M('???', 6), M('CPO', 6), M('???', 6), M('ANI', 6), M('RST', 6), M('RPE', 6), M('PCHL', 6), M('JPO', 6), M('XCHG', 6), M('CPE', 6), M('???', 6), M('XRI', 6), M('RST', 6),
      // 0xF0
      M('RM', 6), M('???', 6), M('JP', 6), M('???', 6), M('CP', 6), M('???', 6), M('ORI', 6), M('RST', 6), M('RM', 6), M('???', 6), M('JM', 6), M('???', 6), M('CM', 6), M('???', 6), M('CPI', 6), M('RST', 6),
    ];
  }
}
