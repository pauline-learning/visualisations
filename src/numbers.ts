export function hex(v: bigint, bits: number): string {
  const digits = v.toString(16).toUpperCase().padStart(bits / 4, '0');
  const grouped = bits >= 32 ? digits.replace(/(.{4})(?=.)/g, '$1_') : digits;
  return `0x${grouped}`;
}

/** Parses decimal, hex (0x…, $… or …h) or octal (0o… or …o) input, also negative, and checks it fits in `bits`. */
export function parseNumber(text: string, bits: number): bigint | string {
  const clean = text.trim().replace(/[_\s]/g, '');
  const hexDigits = /^-?(?:(?:0x|\$)([0-9a-f]+)h?|([0-9a-f]+)h)$/i.exec(clean);
  const octalDigits = /^-?(?:0o([0-7]+)o?|([0-7]+)o)$/i.exec(clean);
  let n: bigint;
  if (/^-?\d+$/.test(clean)) n = BigInt(clean);
  else if (hexDigits) {
    n = BigInt(`0x${hexDigits[1] ?? hexDigits[2]}`);
    if (clean.startsWith('-')) n = -n;
  } else if (octalDigits) {
    n = BigInt(`0o${octalDigits[1] ?? octalDigits[2]}`);
    if (clean.startsWith('-')) n = -n;
  } else return 'Enter a decimal, hex (0x1F, $1F or 1Fh) or octal (0o17 or 17o) number.';

  const max = (1n << BigInt(bits)) - 1n;
  const min = -(1n << BigInt(bits - 1));
  if (n > max || n < min) return `That doesn’t fit in ${bits} bits.`;
  return BigInt.asUintN(bits, n);
}
