// Port of Core/Intel8085Processor/Assembler/Assembler.{hpp,cpp}
//
//   CPU  <-->  Assembler
//
// Turns the project's custom 8085 assembly dialect into a 256-byte program
// image. Faithfully reproduces the upstream three-pass pipeline, but works on
// in-memory line arrays instead of temp.txt / tmp.txt / out.txt:
//
//   source  --pass 1-->  routines + labelled listing
//           --pass 2-->  routine names replaced by resolved addresses
//           --pass 3-->  mnemonics replaced by opcodes
//           --layout-->  256-byte program image
//
// Grammar reminder:
//   * a program begins with "label 0x0000:"
//   * routines start with '_'   (e.g. _skip:)
//   * data sections declare a hardcoded base ("data 0x0070:")
//   * label / data / routine lines start at column 0
//   * every instruction / data line is indented with a single tab
import { PROGRAM_DIM } from './constants.js';

/* from a line to a list of tokens (split on a delimiter, empty tokens dropped) */
function splitString(str, delim) {
  const params = [];
  let s = str;
  let pos;
  while ((pos = s.indexOf(delim)) !== -1) {
    if (s.substring(0, pos).length > 0) {
      params.push(s.substring(0, pos));
      s = s.substring(pos + delim.length);
    } else {
      s = s.substring(pos + delim.length);
    }
  }
  if (s.length > 0) params.push(s);
  return params;
}

const capitalize = (s) => s.toUpperCase();

/* 16-bit number -> 4-char uppercase hex string */
function register16(reg) {
  return (reg & 0xffff).toString(16).toUpperCase().padStart(4, '0');
}

/* 2-char hex string -> 8-bit number */
function fromStringToHex8(str) {
  if (str.length !== 2) {
    return { value: 0x00, error: `ERROR - string Hex 8: "${str}"` };
  }
  const v = parseInt(str, 16);
  if (Number.isNaN(v)) return { value: 0x00, error: `ERROR - string Hex 8: "${str}"` };
  return { value: v & 0xff, error: null };
}

/* 4-char hex string -> 16-bit number */
function fromStringToHex16(str) {
  if (str.length !== 4) return 0x0000;
  const v = parseInt(str, 16);
  return Number.isNaN(v) ? 0x0000 : v & 0xffff;
}

export class Assembler {
  /** @param {{lookup: {name:string,bytes:number}[]}} cpu */
  constructor(cpu) {
    this.cpu = cpu;
    this.errors = [];
  }

  /** Assemble source text into a program image. */
  assemble(source) {
    this.errors = [];
    const lines = source.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');

    const { temp, routines } = this.pass1(lines);
    const tmp = this.pass2(temp, routines);
    const out = this.pass3(tmp);
    const program = this.layout(out);

    return { program, errors: this.errors, listing: out.join('\n'), routines };
  }

  /* Pass 1 — collect routines and emit a listing with routine defs turned
     into numeric labels. Computes each routine's base address by summing the
     byte-lengths of preceding instructions (from the CPU opcode table). */
  pass1(lines) {
    const temp = [];
    const routines = [];
    let firstLine = true;
    let dataSection = false;
    let bytesAllocated = 0;

    const findRoutine = (name) => routines.find((r) => r.name === name);

    for (let raw of lines) {
      const line = raw;
      const isLabel = line.indexOf('label') !== -1;
      const isData = line.indexOf('data') !== -1;
      const isRoutine = line[0] === '_';

      if (isLabel) {
        if (!firstLine) temp.push('');
        temp.push(line);
        firstLine = false;
        dataSection = false;
      } else if (isRoutine) {
        const offset = bytesAllocated & 0xffff;
        const head = splitString(line, ' ')[0]; // e.g. "_skip:"
        const name = head.substring(0, head.length - 1); // drop ':'
        const existing = findRoutine(name);
        if (existing) existing.baseAddr = offset;
        else routines.push({ name, baseAddr: offset });
        temp.push('label 0x' + register16(offset));
        dataSection = false;
      } else if (isData) {
        if (!firstLine) temp.push('');
        temp.push(line);
        firstLine = false;
        dataSection = true;
      } else if (line.length === 0) {
        // do nothing
      } else {
        const body = line.substring(1); // strip the leading tab
        const params = splitString(body, ' ');

        if (!dataSection) {
          const instr = capitalize(params[0] ?? '');
          const entry = this.cpu.lookup.find((e) => e.name === instr);
          if (entry) {
            bytesAllocated += entry.bytes;
          } else {
            this.errors.push(`__INVALID_INSTRUCTION__: "${params[0]}"`);
          }
        }

        for (const str of params) {
          if (str[0] === '_' && !findRoutine(str)) {
            routines.push({ name: str, baseAddr: 0 });
          }
        }
        temp.push(params.join(' ') + ' ');
      }
    }

    return { temp, routines };
  }

  /* Pass 2 — replace routine references with their resolved base addresses. */
  pass2(temp, routines) {
    const tmp = [];
    const findRoutine = (name) => routines.find((r) => r.name === name);

    for (const line of temp) {
      const isLabel = line.indexOf('label') !== -1;
      const isData = line.indexOf('data') !== -1;
      const isRoutine = line[0] === '_';

      if (isLabel || isRoutine || isData || line.length === 0) {
        tmp.push(line);
      } else {
        const params = splitString(line, ' ');
        let outTokens = '';
        for (const str of params) {
          if (str[0] === '_') {
            const r = findRoutine(str);
            if (r) outTokens += '0x' + register16(r.baseAddr) + ' ';
            else this.errors.push('ROUTINE_FORMATTING_ERROR: ' + str);
          } else {
            outTokens += str + ' ';
          }
        }
        tmp.push(outTokens);
      }
    }
    return tmp;
  }

  /* Pass 3 — translate mnemonics into opcodes (data sections pass through). */
  pass3(tmp) {
    const out = [];
    let firstLine = true;
    let dataSection = false;

    for (const line of tmp) {
      const isLabel = line.indexOf('label') !== -1;
      const isData = line.indexOf('data') !== -1;
      const isRoutine = line[0] === '_';

      if (isLabel) {
        if (!firstLine) out.push('');
        out.push(line);
        firstLine = false;
        dataSection = false;
      } else if (isRoutine) {
        out.push(line);
        dataSection = false;
      } else if (isData) {
        if (!firstLine) out.push('');
        out.push(line);
        firstLine = false;
        dataSection = true;
      } else if (line.length === 0) {
        // do nothing
      } else {
        const params = splitString(line, ' ');
        if (dataSection) {
          out.push(line);
        } else {
          out.push(this.encodeInstruction(params));
        }
      }
    }
    return out;
  }

  /* Translate a single instruction's tokens into space-separated hex bytes.
     Mirrors the upstream opcode if/else ladder (implemented subset only). */
  encodeInstruction(params) {
    const instr = params[0];
    const op = (i) => (params[i] ? params[i][0] : '');
    const imm = (i) => (params[i] ? params[i].substring(2, 4) : '');
    const addrLo = (i) => (params[i] ? params[i].substring(4, 6) : '');
    const addrHi = (i) => (params[i] ? params[i].substring(2, 4) : '');
    const bytes = [];

    const MOV = {
      AA: '7F', AB: '78', AC: '79', AD: '7A', AE: '7B', AH: '7C', AL: '7D', Am: '7E',
      BA: '47', BB: '40', BC: '41', BD: '42', BE: '43', BH: '44', BL: '45', Bm: '46',
      CA: '4F', CB: '48', CC: '49', CD: '4A', CE: '4B', CH: '4C', CL: '4D', Cm: '4E',
      DA: '57', DB: '50', DC: '51', DD: '52', DE: '53', DH: '54', DL: '55', Dm: '56',
      EA: '5F', EB: '58', EC: '59', ED: '5A', EE: '5B', EH: '5C', EL: '5D', Em: '5E',
      HA: '67', HB: '60', HC: '61', HD: '62', HE: '63', HH: '64', HL: '65', Hm: '66',
      LA: '6F', LB: '68', LC: '69', LD: '6A', LE: '6B', LH: '6C', LL: '6D', Lm: '6E',
      mA: '77', mB: '70', mC: '71', mD: '72', mE: '73', mH: '74', mL: '75', mm: '76',
    };
    const MVI = { A: '3E', B: '06', C: '0E', D: '16', E: '1E', H: '26', L: '2E', m: '36' };
    const LXI = { B: '01', D: '11', H: '21', S: '31' };
    const ADD = { A: '87', B: '80', C: '81', D: '82', E: '83', H: '84', L: '85', m: '86' };
    const INR = { A: '3C', B: '04', C: '0C', D: '14', E: '1C', H: '24', L: '2C', m: '34' };
    const DCR = { A: '3D', B: '05', C: '0D', D: '15', E: '1D', H: '25', L: '2D', m: '35' };
    const INX = { B: '03', D: '13', H: '23', S: '33' };

    switch (instr) {
      case 'mov': bytes.push(MOV[op(1) + op(2)]); break;
      case 'mvi': bytes.push(MVI[op(1)], imm(2)); break;
      case 'lxi': bytes.push(LXI[op(1)], addrLo(2), addrHi(2)); break;
      case 'lda': bytes.push('3A', addrLo(1), addrHi(1)); break;
      case 'sta': bytes.push('32', addrLo(1), addrHi(1)); break;
      case 'ldax':
        if (op(1) === 'B') bytes.push('0A');
        else if (op(1) === 'D') bytes.push('1A');
        else this.errors.push('__INVALID_INSTR_PARAMS__: ' + params.join(' '));
        break;
      case 'stax':
        if (op(1) === 'B') bytes.push('02');
        else if (op(1) === 'D') bytes.push('12');
        else this.errors.push('__INVALID_INSTR_PARAMS__: ' + params.join(' '));
        break;
      case 'add': bytes.push(ADD[op(1)]); break;
      case 'inr': bytes.push(INR[op(1)]); break;
      case 'dcr': bytes.push(DCR[op(1)]); break;
      case 'inx': bytes.push(INX[op(1)]); break;
      case 'jnz': bytes.push('C2', addrLo(1), addrHi(1)); break;
      case 'jnc': bytes.push('D2', addrLo(1), addrHi(1)); break;
      case 'nop': bytes.push('00'); break;
      case 'hlt': bytes.push('76'); break;
      // The instructions below are stubs in upstream's assembler (`// Todo`):
      case 'lhld': case 'shld': case 'xchg':
      case 'adi': case 'adc': case 'aci': case 'sub': case 'sui': case 'sbb': case 'sbi':
      case 'dad': case 'dcx': case 'rlc': case 'rrc': case 'ral': case 'rar':
      case 'ani': case 'xri': case 'ori': case 'cpi':
      case 'jmp': case 'jz': case 'jc': case 'jpo': case 'jpe': case 'jp': case 'jm':
      case 'call': case 'cnz': case 'cz': case 'cnc': case 'cc': case 'cpo': case 'cpe': case 'cp': case 'cm':
      case 'ret': case 'rnz': case 'rz': case 'rnc': case 'rc': case 'rpo': case 'rpe': case 'rp': case 'rm':
      case 'pchl': case 'rst':
        this.errors.push(`__UNIMPLEMENTED_INSTRUCTION__ (assembler stub upstream): "${instr}"`);
        break;
      default:
        this.errors.push(`__INVALID__INSTRUCTION__: "${instr}"`);
        break;
    }

    if (bytes.some((b) => b === undefined)) {
      this.errors.push('__INVALID_INSTR_PARAMS__: ' + params.join(' '));
      return bytes.filter((b) => b !== undefined).join(' ');
    }
    return bytes.join(' ');
  }

  /* Lay opcodes / data out into a 256-byte program image. label/data lines
     set the current base address; other lines are byte streams. */
  layout(out) {
    const program = new Uint8Array(PROGRAM_DIM);
    let base = 0x0000;

    for (const line of out) {
      const isLabel = line.indexOf('label') !== -1;
      const isData = line.indexOf('data') !== -1;
      if (isLabel) {
        base = fromStringToHex16(splitString(line, ' ')[1].substring(2, 6));
      } else if (isData) {
        base = fromStringToHex16(splitString(line, ' ')[1].substring(2, 6));
      } else {
        const tokens = splitString(line, ' ');
        for (const str of tokens) {
          const { value, error } = fromStringToHex8(str);
          if (error) this.errors.push(error);
          if (base < PROGRAM_DIM) program[base] = value;
          else this.errors.push('__PROGRAM_OVERFLOW__ at 0x' + register16(base));
          base++;
        }
      }
    }
    return program;
  }
}
