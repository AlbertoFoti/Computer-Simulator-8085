// Mirrors the #defines in Core/Memory/Memory.hpp
//   MEM_DIM     : entire memory size (bytes)
//   PROGRAM_DIM : max program size that fits in one memory sector
export const MEM_DIM = 512;
export const PROGRAM_DIM = 256;

// Number of independent program sectors that fit in memory.
export const SECTORS = MEM_DIM / PROGRAM_DIM;
