/** What the CPU does: results and flags, with no page code. */

export type Op = 'mov' | 'lea' | 'add' | 'sub' | 'cmp' | 'inc' | 'dec' | 'neg' | 'and' | 'or' | 'xor' | 'test';
export type Size = 8 | 16 | 32 | 64;
export type Flag = 'ZF' | 'CF' | 'SF' | 'OF';
export type Flags = Record<Flag, 0 | 1>;

export interface Outcome {
  /** The result, cut to the operand size. cmp and test calculate it but don’t store it. */
  result: bigint;
  flags: Flags;
  /**
   * Bit i is the carry (or borrow) into bit i. The bit after the top one is the carry out.
   * null if the instruction doesn’t add or subtract.
   */
  carries: bigint | null;
}

const flag = (condition: boolean): 0 | 1 => (condition ? 1 : 0);

/** Runs `op a, b`. For inc and dec, b is ignored. For neg, mov and lea see below. */
export function run(op: Op, size: Size, a: bigint, b: bigint, before: Flags): Outcome {
  const bits = BigInt(size);
  const cut = (v: bigint) => BigInt.asUintN(size, v);
  const fits = (v: bigint) => BigInt.asIntN(size, v) === v;
  const signed = (v: bigint) => BigInt.asIntN(size, v);

  const zeroAndSign = (result: bigint) => ({
    ZF: flag(result === 0n),
    SF: flag(result >> (bits - 1n) === 1n),
  });

  const addOrSubtract = (x: bigint, y: bigint, sign: 1n | -1n): Outcome => {
    const full = x + sign * y;
    const result = cut(full);
    return {
      result,
      flags: {
        ...zeroAndSign(result),
        // Unsigned: the exact answer is above the maximum or below 0.
        CF: flag(full !== result),
        // Signed: the exact answer is outside the signed range.
        OF: flag(!fits(signed(x) + sign * signed(y))),
      },
      // A bit of the answer differs from x XOR y exactly where a carry came in.
      carries: BigInt.asUintN(size + 1, full) ^ x ^ y,
    };
  };

  const logic = (result: bigint): Outcome => ({
    result,
    flags: { ...zeroAndSign(result), CF: 0, OF: 0 },
    carries: null,
  });

  const keepCarryFlag = (outcome: Outcome): Outcome => ({
    ...outcome,
    flags: { ...outcome.flags, CF: before.CF },
  });

  switch (op) {
    // b is the value to copy (mov) or the calculated address (lea).
    case 'mov':
    case 'lea':
      return { result: cut(b), flags: { ...before }, carries: null };
    case 'add':
      return addOrSubtract(a, b, 1n);
    case 'sub':
    case 'cmp':
      return addOrSubtract(a, b, -1n);
    case 'inc':
      return keepCarryFlag(addOrSubtract(a, 1n, 1n));
    case 'dec':
      return keepCarryFlag(addOrSubtract(a, 1n, -1n));
    case 'neg':
      return addOrSubtract(0n, a, -1n);
    case 'and':
    case 'test':
      return logic(a & b);
    case 'or':
      return logic(a | b);
    case 'xor':
      return logic(a ^ b);
  }
}

/** The address in [base + index*scale + disp], as a 64-bit number. */
export function address(base: bigint, index: bigint, scale: bigint, disp: bigint): bigint {
  return BigInt.asUintN(64, base + index * scale + disp);
}
