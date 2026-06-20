// Port of Core/Bus/Bus.{hpp,cpp}
//
//   CPU  <-->  Bus  <-->  Memory
//
// 16-bit multiplexed system bus:
//   [ A8-A15 (addressBusHigh) | AD0-AD7 (multiplexedWord) ]
//
// The control signals on the attached CPU decide whether a load() latches an
// address, writes data, or performs a read (which puts the fetched byte back
// onto AD0-AD7 for the CPU to pick up via getData()).
export class Bus {
  constructor() {
    this.multiplexedWord = 0x00; // AD0 - AD7
    this.addressBusHigh = 0x00; // A8  - A15
    this.cpu = null;
    this.ram = null;
  }

  /* Attach Modules to bus */
  attach(cpu, ram) {
    cpu.attachBus(this);
    this.cpu = cpu;
    this.ram = ram;
  }

  /* Put address/data on the bus */
  load(CONTENT) {
    CONTENT &= 0xffff;
    // 16-bit split into 2x8-bit words
    this.multiplexedWord = CONTENT & 0xff;
    this.addressBusHigh = (CONTENT >> 8) & 0xff;

    const sig = this.cpu.CTRL_SIG;
    if (sig.S0 === 1 && sig.S1 === 0) {
      // MWMC — write
      if (sig.WRbar === 1) {
        this.ram.latchAddress(CONTENT); // latch address into memory buffer
      } else if (sig.WRbar === 0) {
        this.ram.set(CONTENT & 0xff); // write data to latched address
      }
    } else if (sig.S0 === 0 && sig.S1 === 1) {
      // MRMC — read
      this.ram.latchAddress(CONTENT);
      const resByte = this.ram.get(CONTENT);
      this.addressBusHigh = 0x00;
      this.multiplexedWord = resByte;
    }
  }

  /* Retrieve data from the data bus (AD0-AD7) */
  getData() {
    return this.multiplexedWord;
  }
}
