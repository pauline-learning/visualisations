/** Parts of a register you can address by name. */
export type PartId = 'r64' | 'r32' | 'r16' | 'r8h' | 'r8l';

export interface PartLayout {
  /** Highest bit (inclusive). */
  hi: number;
  /** Lowest bit (inclusive). */
  lo: number;
  /** Row in the scheme, 0 = the whole 64-bit register. */
  row: number;
}

export const PART_LAYOUT: Record<PartId, PartLayout> = {
  r64: { hi: 63, lo: 0, row: 0 },
  r32: { hi: 31, lo: 0, row: 1 },
  r16: { hi: 15, lo: 0, row: 2 },
  r8h: { hi: 15, lo: 8, row: 3 },
  r8l: { hi: 7, lo: 0, row: 3 },
};

export const PART_ORDER: PartId[] = ['r64', 'r32', 'r16', 'r8h', 'r8l'];

export type RegisterKind = 'legacy' | 'index' | 'numbered';

export interface Register {
  id: string;
  kind: RegisterKind;
  /** Names of the addressable parts. `r8h` exists only for RAX, RBX, RCX, RDX. */
  names: Partial<Record<PartId, string>> & Record<'r64' | 'r32' | 'r16' | 'r8l', string>;
  /** What the letters in the name stand for. */
  origin: string;
  /** What the register is used for. HTML allowed. */
  role: string;
  sysv: { use: string; preserved: boolean };
  windows: { use: string; preserved: boolean };
}

function legacy(
  letter: string,
  origin: string,
  role: string,
  sysv: Register['sysv'],
  windows: Register['windows'],
): Register {
  return {
    id: `r${letter}x`,
    kind: 'legacy',
    names: { r64: `r${letter}x`, r32: `e${letter}x`, r16: `${letter}x`, r8h: `${letter}h`, r8l: `${letter}l` },
    origin,
    role,
    sysv,
    windows,
  };
}

function index(
  base: string,
  origin: string,
  role: string,
  sysv: Register['sysv'],
  windows: Register['windows'],
): Register {
  return {
    id: `r${base}`,
    kind: 'index',
    names: { r64: `r${base}`, r32: `e${base}`, r16: base, r8l: `${base}l` },
    origin,
    role,
    sysv,
    windows,
  };
}

function numbered(n: number, role: string, sysv: Register['sysv'], windows: Register['windows']): Register {
  return {
    id: `r${n}`,
    kind: 'numbered',
    names: { r64: `r${n}`, r32: `r${n}d`, r16: `r${n}w`, r8l: `r${n}b` },
    origin: `Register number ${n}. Added by x86-64 (AMD64), so it has no historical name. The suffixes say the size: <b>d</b>oubleword (32 bits), <b>w</b>ord (16 bits), <b>b</b>yte (8 bits). AMD's manuals call the byte register <code>r${n}l</code>.`,
    role,
    sysv,
    windows,
  };
}

const scratch = { use: 'Scratch', preserved: false };
const saved = { use: 'Callee-saved', preserved: true };

export const REGISTERS: Register[] = [
  legacy(
    'a',
    '<b>A</b> = accumulator.',
    'The accumulator. It holds a function’s return value, and many instructions use it implicitly: <code>mul</code>, <code>div</code>, <code>cpuid</code>. On Linux it holds the system call number for <code>syscall</code>.',
    { use: 'Return value', preserved: false },
    { use: 'Return value', preserved: false },
  ),
  legacy(
    'b',
    '<b>B</b> = base (it was used as a base address for memory access).',
    'A general-purpose register that both calling conventions treat as callee-saved: a function that uses it must restore its value before returning. <code>cpuid</code> writes into it.',
    saved,
    saved,
  ),
  legacy(
    'c',
    '<b>C</b> = counter.',
    'The counter. <code>loop</code> and the <code>rep</code> prefix count down in it, and shift or rotate instructions take a variable count from <code>cl</code>. <code>syscall</code> overwrites it with the return address.',
    { use: '4th argument', preserved: false },
    { use: '1st argument', preserved: false },
  ),
  legacy(
    'd',
    '<b>D</b> = data.',
    'The data register. <code>mul</code> and <code>div</code> use <code>rdx:rax</code> as one 128-bit value, with the high half in RDX. It also holds the second return value when a function returns two.',
    { use: '3rd argument', preserved: false },
    { use: '2nd argument', preserved: false },
  ),
  index(
    'si',
    '<b>SI</b> = source index.',
    'The source pointer for string instructions such as <code>movs</code>, <code>lods</code> and <code>cmps</code>.',
    { use: '2nd argument', preserved: false },
    saved,
  ),
  index(
    'di',
    '<b>DI</b> = destination index.',
    'The destination pointer for string instructions such as <code>movs</code>, <code>stos</code> and <code>scas</code>.',
    { use: '1st argument', preserved: false },
    saved,
  ),
  index(
    'bp',
    '<b>BP</b> = base pointer.',
    'The frame pointer. It traditionally points to the current function’s stack frame. Optimised code often doesn’t keep a frame pointer and uses RBP as an ordinary register.',
    saved,
    saved,
  ),
  index(
    'sp',
    '<b>SP</b> = stack pointer.',
    'The stack pointer, which points to the top of the stack. <code>push</code>, <code>pop</code>, <code>call</code> and <code>ret</code> change it implicitly. Both calling conventions require it to be 16-byte aligned at a <code>call</code>.',
    { use: 'Stack pointer', preserved: true },
    { use: 'Stack pointer', preserved: true },
  ),
  numbered(8, 'A general-purpose register used to pass arguments. It is the 5th argument of a Linux system call.', { use: '5th argument', preserved: false }, { use: '3rd argument', preserved: false }),
  numbered(9, 'A general-purpose register used to pass arguments. It is the 6th argument of a Linux system call.', { use: '6th argument', preserved: false }, { use: '4th argument', preserved: false }),
  numbered(10, 'A scratch register. Linux system calls take their 4th argument here instead of in RCX, because <code>syscall</code> overwrites RCX.', scratch, scratch),
  numbered(11, 'A scratch register. <code>syscall</code> overwrites it with a copy of RFLAGS.', scratch, scratch),
  numbered(12, 'A callee-saved general-purpose register. Its encoding resembles RSP’s, so using it as a base address costs one extra byte (a SIB byte).', saved, saved),
  numbered(13, 'A callee-saved general-purpose register. Its encoding resembles RBP’s, so using it as a base address always needs a displacement byte.', saved, saved),
  numbered(14, 'A callee-saved general-purpose register.', saved, saved),
  numbered(15, 'A callee-saved general-purpose register.', saved, saved),
];

export const REGISTER_GROUPS: { kind: RegisterKind; title: string }[] = [
  { kind: 'legacy', title: 'With a high byte' },
  { kind: 'index', title: 'Pointer / index' },
  { kind: 'numbered', title: 'Added in x86-64' },
];
