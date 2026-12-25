import type { Op } from './cpu';

export interface Instruction {
  op: Op;
  /** Which operands it takes. */
  form: 'two' | 'one' | 'address';
  /** False if it only sets flags. */
  stores: boolean;
  /** Short HTML paragraphs. */
  about: string[];
  /** 8-bit values to try. */
  examples: { label: string; a: string; b?: string }[];
}

export const INSTRUCTION_GROUPS: { title: string; items: Instruction[] }[] = [
  {
    title: 'Arithmetic',
    items: [
      {
        op: 'add',
        form: 'two',
        stores: true,
        about: [
          'Adds the second operand to the first and stores the result in the first.',
          'The CPU doesn’t know if your numbers are signed or unsigned: the bits of the result are the same. It sets CF for the unsigned reading and OF for the signed one, and you check the one you need.',
        ],
        examples: [
          { label: '200 + 100', a: '200', b: '100' },
          { label: '127 + 1', a: '127', b: '1' },
          { label: '255 + 1', a: '255', b: '1' },
          { label: '−128 + −128', a: '-128', b: '-128' },
        ],
      },
      {
        op: 'sub',
        form: 'two',
        stores: true,
        about: [
          'Subtracts the second operand from the first and stores the result in the first.',
          'Here CF means “borrow”: it is 1 when the second number is larger than the first, both read as unsigned.',
        ],
        examples: [
          { label: '7 − 5', a: '7', b: '5' },
          { label: '5 − 5', a: '5', b: '5' },
          { label: '5 − 7', a: '5', b: '7' },
          { label: '−128 − 1', a: '-128', b: '1' },
        ],
      },
      {
        op: 'inc',
        form: 'one',
        stores: true,
        about: [
          'Adds 1. Unlike <code>add</code> with 1, it <b>doesn’t change CF</b>. This lets a loop count with <code>inc</code> without losing a carry it still needs.',
        ],
        examples: [
          { label: '255 + 1', a: '255' },
          { label: '127 + 1', a: '127' },
        ],
      },
      {
        op: 'dec',
        form: 'one',
        stores: true,
        about: [
          'Subtracts 1. Unlike <code>sub</code> with 1, it <b>doesn’t change CF</b>. ZF becomes 1 when the count reaches 0, so loops often end with <code>dec</code> and <code>jnz</code>.',
        ],
        examples: [
          { label: '1 − 1', a: '1' },
          { label: '0 − 1', a: '0' },
          { label: '−128 − 1', a: '-128' },
        ],
      },
      {
        op: 'neg',
        form: 'one',
        stores: true,
        about: ['Changes the sign: calculates 0 minus the operand. The lowest negative number has no positive partner, so it stays the same and OF becomes 1.'],
        examples: [
          { label: '−(5)', a: '5' },
          { label: '−(0)', a: '0' },
          { label: '−(−128)', a: '-128' },
        ],
      },
    ],
  },
  {
    title: 'Compare',
    items: [
      {
        op: 'cmp',
        form: 'two',
        stores: false,
        about: [
          'Does the same as <code>sub</code>, but throws the result away. Only the flags change.',
          'A conditional jump usually comes next: <code>je</code> jumps if ZF = 1 (equal), <code>jb</code> if CF = 1 (below, unsigned), <code>jl</code> if SF and OF differ (less, signed).',
        ],
        examples: [
          { label: '5 and 5', a: '5', b: '5' },
          { label: '5 and 7', a: '5', b: '7' },
          { label: '200 and 100', a: '200', b: '100' },
        ],
      },
      {
        op: 'test',
        form: 'two',
        stores: false,
        about: [
          'Does the same as <code>and</code>, but throws the result away. Only the flags change.',
          '<code>test al, al</code> is the usual way to check if a register is 0: ZF is 1 if it is.',
        ],
        examples: [
          { label: '5 and 1', a: '5', b: '1' },
          { label: '4 and 1', a: '4', b: '1' },
          { label: '0 and 0', a: '0', b: '0' },
        ],
      },
    ],
  },
  {
    title: 'Copy / address',
    items: [
      {
        op: 'mov',
        form: 'two',
        stores: true,
        about: [
          'Copies the second operand into the first. It calculates nothing and <b>changes no flags</b>.',
          'With square brackets, <code>mov</code> reads memory: <code>mov rax, [rbx]</code> loads the value stored at the address in RBX.',
        ],
        examples: [],
      },
      {
        op: 'lea',
        form: 'address',
        stores: true,
        about: [
          '“Load effective address”: calculates the address in the brackets and stores <b>the address itself</b>. It never reads memory. <code>mov</code> with the same brackets would load the value stored at that address.',
          'It <b>changes no flags</b> and can add three numbers at once, so compilers also use it for ordinary maths: <code>lea rax, [rbx + rbx*4]</code> multiplies by 5.',
          'It has no 8-bit form.',
        ],
        examples: [],
      },
    ],
  },
  {
    title: 'Logic',
    items: [
      {
        op: 'and',
        form: 'two',
        stores: true,
        about: ['Each bit of the result is 1 if <b>both</b> bits are 1. Used to keep some bits and clear the rest.'],
        examples: [
          { label: '0b1100, 0b1010', a: '12', b: '10' },
          { label: '0xF0, 0x0F', a: '0xF0', b: '0x0F' },
        ],
      },
      {
        op: 'or',
        form: 'two',
        stores: true,
        about: ['Each bit of the result is 1 if <b>at least one</b> of the bits is 1. Used to set bits.'],
        examples: [
          { label: '0b1100, 0b1010', a: '12', b: '10' },
          { label: '0xF0, 0x0F', a: '0xF0', b: '0x0F' },
        ],
      },
      {
        op: 'xor',
        form: 'two',
        stores: true,
        about: [
          'Each bit of the result is 1 if the two bits are <b>different</b>.',
          'A value XOR itself is always 0, so <code>xor eax, eax</code> is the usual short way to set a register to 0.',
        ],
        examples: [
          { label: '0b1100, 0b1010', a: '12', b: '10' },
          { label: '5, 5', a: '5', b: '5' },
        ],
      },
    ],
  },
];
