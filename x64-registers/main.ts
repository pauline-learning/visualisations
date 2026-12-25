import {
  PART_LAYOUT,
  PART_ORDER,
  REGISTERS,
  REGISTER_GROUPS,
  type PartId,
  type Register,
} from './registers';

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

/** A named part of the register, or a range of bits that has no name. */
type Selection = { type: 'part'; part: PartId } | { type: 'gap'; gap: GapId };
type GapId = 'upper32' | 'high8';

const GAP_LAYOUT: Record<GapId, { hi: number; lo: number; row: number }> = {
  upper32: { hi: 63, lo: 32, row: 1 },
  high8: { hi: 15, lo: 8, row: 3 },
};

const DEFAULT_VALUE = 0x0123456789abcdefn;
const MASK64 = (1n << 64n) - 1n;

const state = {
  register: REGISTERS[0],
  values: new Map<string, bigint>(REGISTERS.map((r) => [r.id, DEFAULT_VALUE])),
  selection: { type: 'part', part: 'r64' } as Selection,
  hover: null as { hi: number; lo: number } | null,
  /** Bits changed by the last write, to animate them. */
  changed: 0n,
  /** Result of the last "try a write", shown in the explanation panel. */
  writeResult: null as { before: bigint; after: bigint; instruction: string } | null,
};

const value = () => state.values.get(state.register.id)!;

// ---------------------------------------------------------------------------
// Bits and numbers
// ---------------------------------------------------------------------------

function bitsOf(v: bigint, hi: number, lo: number): bigint {
  const width = BigInt(hi - lo + 1);
  return (v >> BigInt(lo)) & ((1n << width) - 1n);
}

function rangeMask(hi: number, lo: number): bigint {
  return ((1n << BigInt(hi - lo + 1)) - 1n) << BigInt(lo);
}

function hex(v: bigint, bits: number): string {
  const digits = v.toString(16).toUpperCase().padStart(bits / 4, '0');
  const grouped = bits >= 32 ? digits.replace(/(.{4})(?=.)/g, '$1_') : digits;
  return `0x${grouped}`;
}

/** Parses decimal, hex (0x…, $… or …h) or octal (0o… or …o) input, also negative, and checks it fits in `bits`. */
function parseNumber(text: string, bits: number): bigint | string {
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

/** What the CPU does when an instruction writes `newBits` into `part`. */
function writePart(old: bigint, part: PartId, newBits: bigint): bigint {
  const { hi, lo } = PART_LAYOUT[part];
  // Writing a 32-bit register zero-extends into the full 64 bits.
  if (part === 'r32' || part === 'r64') return newBits;
  // Writing 16- or 8-bit registers keeps every other bit.
  const mask = rangeMask(hi, lo);
  return ((old & ~mask) | (newBits << BigInt(lo))) & MASK64;
}

// ---------------------------------------------------------------------------
// DOM helpers
// ---------------------------------------------------------------------------

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { className?: string } = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const picker = document.querySelector<HTMLDivElement>('#picker')!;
const diagram = document.querySelector<HTMLDivElement>('#diagram')!;
const valueInput = document.querySelector<HTMLInputElement>('#value')!;
const valueName = document.querySelector<HTMLElement>('#value-name')!;
const explanation = document.querySelector<HTMLElement>('#explanation')!;

/** Grid column for a bit range: column 1 holds row labels, bit 63 is column 2, bit 0 is column 65. */
function gridColumn(hi: number, lo: number): string {
  return `${65 - hi} / ${66 - lo}`;
}

const upper = (s: string) => s.toUpperCase();

/** Register names as written in sentences: RAX, EAX, R8… */
const REGISTER_NAMES = new RegExp(
  `\\b(?:${REGISTERS.flatMap((r) => Object.values(r.names)).map(upper).join('|')})\\b`,
  'g',
);

/** Stops browser translation from changing code, register names and the letters they are made of. */
function keepNamesUntranslated(root: HTMLElement): void {
  for (const node of root.querySelectorAll<HTMLElement>('code, b')) {
    if (node.tagName === 'CODE' || /^[A-Z]{1,2}$/.test(node.textContent)) node.translate = false;
  }

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  while (walker.nextNode()) texts.push(walker.currentNode as Text);
  for (const text of texts) {
    if (text.parentElement?.closest('[translate="no"]')) continue;
    const parts: (Node | string)[] = [];
    let end = 0;
    for (const match of text.data.matchAll(REGISTER_NAMES)) {
      parts.push(text.data.slice(end, match.index), el('span', { textContent: match[0], translate: false }));
      end = match.index + match[0].length;
    }
    if (parts.length) text.replaceWith(...parts, text.data.slice(end));
  }
}

// ---------------------------------------------------------------------------
// Register picker
// ---------------------------------------------------------------------------

function renderPicker(): void {
  picker.replaceChildren(
    ...REGISTER_GROUPS.map(({ kind, title }) =>
      el(
        'div',
        { className: 'picker-group' },
        el('span', { className: 'picker-title' }, title),
        el(
          'div',
          { className: 'picker-buttons' },
          ...REGISTERS.filter((r) => r.kind === kind).map((reg) => {
            const button = el('button', {
              type: 'button',
              className: 'picker-button',
              textContent: reg.id,
              translate: false,
            });
            button.setAttribute('aria-pressed', String(reg === state.register));
            button.addEventListener('click', () => selectRegister(reg));
            return button;
          }),
        ),
      ),
    ),
  );
}

function selectRegister(reg: Register): void {
  state.register = reg;
  state.changed = 0n;
  state.writeResult = null;
  // Keep looking at the same part, if the new register has it.
  const sel = state.selection;
  if (sel.type === 'part' && !reg.names[sel.part]) state.selection = { type: 'gap', gap: 'high8' };
  if (sel.type === 'gap' && sel.gap === 'high8' && reg.names.r8h) state.selection = { type: 'part', part: 'r8h' };
  render();
}

// ---------------------------------------------------------------------------
// Scheme
// ---------------------------------------------------------------------------

const ROW_LABELS = ['64-bit', '32-bit', '16-bit', '8-bit'];

function isSelected(sel: Selection): boolean {
  const cur = state.selection;
  if (cur.type !== sel.type) return false;
  return cur.type === 'part' ? cur.part === (sel as { part: PartId }).part : cur.gap === (sel as { gap: GapId }).gap;
}

function selectionRange(sel: Selection): { hi: number; lo: number } {
  return sel.type === 'part' ? PART_LAYOUT[sel.part] : GAP_LAYOUT[sel.gap];
}

function select(sel: Selection): void {
  state.selection = sel;
  state.writeResult = null;
  state.changed = 0n;
  render();
}

function makeBlock(sel: Selection, hi: number, lo: number, row: number): HTMLButtonElement {
  const key = sel.type === 'part' ? sel.part : sel.gap;
  const button = el('button', {
    type: 'button',
    className: `seg seg--${key}${isSelected(sel) ? ' is-selected' : ''}`,
  });
  button.dataset.key = key;
  button.style.gridColumn = gridColumn(hi, lo);
  button.style.gridRow = String(row + 2);
  button.addEventListener('click', () => select(sel));
  button.addEventListener('mouseenter', () => setHover({ hi, lo }));
  button.addEventListener('mouseleave', () => setHover(null));
  button.addEventListener('focus', () => setHover({ hi, lo }));
  button.addEventListener('blur', () => setHover(null));
  return button;
}

function renderDiagram(): void {
  const focusedKey = (document.activeElement as HTMLElement | null)?.dataset?.key;
  const reg = state.register;
  const v = value();
  const nodes: HTMLElement[] = [];

  // Ruler: bit numbers at the top bit of each byte, plus bit 0.
  for (let bit = 63; bit >= 0; bit--) {
    if (bit % 8 !== 7 && bit !== 0) continue;
    const label = el('span', { className: `ruler-label${bit === 0 ? ' ruler-label--end' : ''}`, textContent: String(bit) });
    label.style.gridColumn = gridColumn(bit, bit);
    label.style.gridRow = '1';
    nodes.push(label);
  }

  // Row labels.
  ROW_LABELS.forEach((text, row) => {
    const label = el('span', { className: 'row-label', textContent: text });
    label.style.gridRow = String(row + 2);
    nodes.push(label);
  });

  // Faint outlines where a row has no register (left of the named part).
  for (const [row, hi, lo] of [
    [2, 63, 16],
    [3, 63, 16],
  ] as const) {
    const ghost = el('span', { className: 'ghost' });
    ghost.style.gridColumn = gridColumn(hi, lo);
    ghost.style.gridRow = String(row + 2);
    nodes.push(ghost);
  }

  // Bits that have no name and are worth explaining.
  const upper32 = makeBlock({ type: 'gap', gap: 'upper32' }, 63, 32, 1);
  upper32.classList.add('seg--gap');
  upper32.append(el('span', { className: 'seg-name', textContent: 'no name' }));
  nodes.push(upper32);

  if (!reg.names.r8h) {
    const high8 = makeBlock({ type: 'gap', gap: 'high8' }, 15, 8, 3);
    high8.classList.add('seg--gap');
    high8.append(el('span', { className: 'seg-name', textContent: '—' }));
    high8.title = 'No name';
    nodes.push(high8);
  }

  // The named parts.
  for (const part of PART_ORDER) {
    const name = reg.names[part];
    if (!name) continue;
    const { hi, lo, row } = PART_LAYOUT[part];
    const block = makeBlock({ type: 'part', part }, hi, lo, row);
    block.append(
      el('span', { className: 'seg-name', textContent: name, translate: false }),
      el('span', { className: 'seg-value', textContent: hex(bitsOf(v, hi, lo), hi - lo + 1), translate: false }),
    );
    block.setAttribute('aria-label', `${name}, bits ${hi} to ${lo}`);
    nodes.push(block);
  }

  // Bit strip: the actual bits of the value.
  const stripLabel = el('span', { className: 'row-label row-label--bits', textContent: 'bits' });
  stripLabel.style.gridRow = '6';
  nodes.push(stripLabel);
  // When there is little space, the strip wraps into 4 lines of 16 bits (see style.css), each with its own label.
  for (let line = 0; line < 4; line++) {
    const hi = 63 - line * 16;
    const label = el('span', { className: 'row-label row-label--line', textContent: `${hi}–${hi - 15}` });
    label.style.setProperty('--line', String(line));
    nodes.push(label);
  }
  for (let bit = 63; bit >= 0; bit--) {
    const on = (v >> BigInt(bit)) & 1n;
    const cell = el('span', { className: `bit${on ? ' bit--on' : ''}`, textContent: String(on), translate: false });
    if ((state.changed >> BigInt(bit)) & 1n) cell.classList.add('bit--changed');
    if (bit % 8 === 0 && bit !== 0) cell.classList.add('bit--byte-end');
    cell.dataset.bit = String(bit);
    cell.style.setProperty('--line', String(Math.floor((63 - bit) / 16)));
    cell.style.setProperty('--col', String((63 - bit) % 16));
    nodes.push(cell);
  }

  diagram.replaceChildren(...nodes);
  updateHighlights();

  if (focusedKey) diagram.querySelector<HTMLElement>(`[data-key="${focusedKey}"]`)?.focus();
}

function setHover(range: { hi: number; lo: number } | null): void {
  state.hover = range;
  updateHighlights();
}

/** Marks the bits of the selected and hovered parts in the bit strip. */
function updateHighlights(): void {
  const selected = selectionRange(state.selection);
  const hover = state.hover;
  diagram.querySelectorAll<HTMLElement>('.bit').forEach((cell) => {
    const bit = Number(cell.dataset.bit);
    cell.classList.toggle('bit--selected', bit <= selected.hi && bit >= selected.lo);
    cell.classList.toggle('bit--hover', !!hover && bit <= hover.hi && bit >= hover.lo);
  });
}

// ---------------------------------------------------------------------------
// Value input
// ---------------------------------------------------------------------------

function renderValueInput(): void {
  valueName.textContent = upper(state.register.id);
  valueInput.value = hex(value(), 64);
  valueInput.classList.remove('is-invalid');
}

function setValue(v: bigint): void {
  state.changed = value() ^ v;
  state.values.set(state.register.id, v);
  state.writeResult = null;
  render();
}

valueInput.addEventListener('change', () => {
  const parsed = parseNumber(valueInput.value, 64);
  if (typeof parsed === 'string') {
    valueInput.classList.add('is-invalid');
    valueInput.title = parsed;
    return;
  }
  valueInput.title = '';
  setValue(parsed);
});

document.querySelector('#random')!.addEventListener('click', () => {
  setValue(crypto.getRandomValues(new BigUint64Array(1))[0]);
});
document.querySelector('#zero')!.addEventListener('click', () => setValue(0n));

// ---------------------------------------------------------------------------
// Explanation panel
// ---------------------------------------------------------------------------

function partSummary(reg: Register, part: PartId): string {
  const R = upper(reg.names.r64);
  const n = (p: PartId) => upper(reg.names[p] ?? '');
  switch (part) {
    case 'r64':
      return `The whole 64-bit register.`;
    case 'r32':
      return `The lower <b>32</b> bits of ${R} (bits 31–0).`;
    case 'r16':
      return `The lower <b>16</b> bits of ${R} (bits 15–0). It is also the lower half of ${n('r32')}.`;
    case 'r8l':
      return `The lower <b>8</b> bits of ${R} (bits 7–0). It is also the low byte of ${n('r16')}.`;
    case 'r8h':
      return `Bits 15–8 of ${R}: the <b>high byte</b> of ${n('r16')}. It is the only part that doesn’t start at bit 0.`;
  }
}

function partNameHistory(reg: Register, part: PartId): string {
  if (reg.kind === 'numbered') return reg.origin;
  const general: Record<PartId, string> = {
    r64: '<b>R</b> stands for “register”. x86-64 (2003) widened the registers to 64 bits and added R8–R15.',
    r32: '<b>E</b> stands for “extended”. The 80386 (1985) widened the registers to 32 bits.',
    r16: 'The 16-bit name is the original one, from the 8086 (1978).',
    r8l: '<b>L</b> stands for “low byte”.',
    r8h: '<b>H</b> stands for “high byte”. On the 8086 you could use each of AX, BX, CX and DX as two 8-bit registers.',
  };
  let text = `${reg.origin} ${general[part]}`;
  if (part === 'r8l' && reg.kind === 'index') {
    text += ` ${upper(reg.names.r8l)} is new in x86-64: before that, this register had no 8-bit part.`;
  }
  return text;
}

function writeRules(reg: Register, part: PartId): string {
  const R = upper(reg.names.r64);
  const name = upper(reg.names[part]!);
  const { hi, lo } = PART_LAYOUT[part];
  switch (part) {
    case 'r64':
      return `<p>An instruction that writes ${name} replaces all 64 bits.</p>`;
    case 'r32':
      return `<p>Writing ${name} also <b>clears bits 63–32</b> of ${R} (zero-extension). <code>mov ${reg.names.r32}, 1</code> sets the whole ${R} to 1.</p>
        <p>As a result, no stale value is left in the upper half. 32-bit instructions are also often shorter to encode, so compilers prefer them when the values are small.</p>`;
    default: {
      const kept = part === 'r8h' ? `63–16 and 7–0` : `63–${hi + 1}`;
      let text = `<p>Writing ${name} changes only bits ${hi}–${lo}. <b>Bits ${kept} keep their old value.</b></p>
        <p>The CPU has to merge the new bits with the old ones, so the write can be slower than a 32-bit write.</p>`;
      if (part === 'r8h') {
        text += `<p>AH, BH, CH and DH can’t be used in an instruction that has a REX prefix. For example, <code>mov ah, sil</code> and <code>mov ah, r8b</code> can’t be encoded.</p>`;
      } else if (part === 'r8l' && reg.kind === 'index') {
        text += `<p>${name} needs a REX prefix, so it only exists in 64-bit mode and can’t appear in the same instruction as AH, BH, CH or DH.</p>`;
      }
      return text;
    }
  }
}

function abiTable(reg: Register): string {
  const row = (abi: string, { use, preserved }: Register['sysv']) =>
    `<tr><th scope="row">${abi}</th><td>${use}</td><td>${preserved ? 'yes' : 'no'}</td></tr>`;
  return `
    <table class="exp-abi">
      <thead><tr><th></th><th>Role in calls</th><th>Preserved across calls</th></tr></thead>
      <tbody>
        ${row('System V <span>(Linux, macOS)</span>', reg.sysv)}
        ${row('Windows x64', reg.windows)}
      </tbody>
    </table>`;
}

function writeForm(reg: Register, part: PartId): string {
  const name = reg.names[part]!;
  const bits = PART_LAYOUT[part].hi - PART_LAYOUT[part].lo + 1;
  let result = '';
  if (state.writeResult) {
    const { before, after, instruction } = state.writeResult;
    result = `<p class="exp-result"><code>${instruction}</code><br>
      ${upper(reg.id)}: <code>${hex(before, 64)}</code><br>
      → <code>${hex(after, 64)}</code></p>`;
  }
  return `
    <form class="exp-try" id="try-write">
      <label><code>mov ${name},</code>
        <input name="v" autocomplete="off" spellcheck="false" placeholder="${bits === 8 ? '0x42' : '-1'}" aria-label="Value to write" />
      </label>
      <button type="submit">Run</button>
    </form>
    <p class="exp-error" id="try-error" hidden></p>
    ${result}`;
}

function renderExplanation(): void {
  const sel = state.selection;
  const reg = state.register;
  const R = upper(reg.names.r64);
  const v = value();

  if (sel.type === 'gap') {
    explanation.innerHTML =
      sel.gap === 'upper32'
        ? `
      <div class="exp-head"><h2 class="exp-name">Bits 63–32</h2><span class="exp-badge">no name</span></div>
      <p class="exp-summary">The upper half of ${R} has no name, so no instruction can read or write it on its own.</p>
      <dl class="exp-value"><dt>Current value</dt><dd><code>${hex(bitsOf(v, 63, 32), 32)}</code></dd></dl>
      <h3>How to get at it</h3>
      <p>Shift it down: <code>shr ${reg.id}, 32</code> moves bits 63–32 into ${upper(reg.names.r32)}. That destroys the lower half, so copy the register first if you still need it.</p>
      <p>Any write to ${upper(reg.names.r32)} sets these bits to zero.</p>`
        : `
      <div class="exp-head"><h2 class="exp-name">Bits 15–8</h2><span class="exp-badge">no name</span></div>
      <p class="exp-summary">${R} has no register name for its second byte.</p>
      <dl class="exp-value"><dt>Current value</dt><dd><code>${hex(bitsOf(v, 15, 8), 8)}</code></dd></dl>
      <h3>Why</h3>
      <p>Only RAX, RBX, RCX and RDX have a high-byte register (AH, BH, CH, DH). It’s a leftover from the 8086.</p>
      <p>x86-64 had to fit the new byte registers into the existing instruction encoding. With a REX prefix, the encodings that mean AH, CH, DH and BH name SPL, BPL, SIL and DIL instead. The numbered registers R8–R15 only got a low byte.</p>`;
    return;
  }

  const part = sel.part;
  const name = reg.names[part]!;
  const { hi, lo } = PART_LAYOUT[part];
  const bits = hi - lo + 1;
  const partValue = bitsOf(v, hi, lo);
  const signed = BigInt.asIntN(bits, partValue);

  explanation.innerHTML = `
    <div class="exp-head">
      <h2 class="exp-name"><code>${name}</code></h2>
      <span class="exp-badge exp-badge--${part}">${bits}-bit · bits ${hi}–${lo}</span>
    </div>
    <p class="exp-summary">${partSummary(reg, part)}</p>
    <dl class="exp-value">
      <dt>Current value</dt>
      <dd><code>${hex(partValue, bits)}</code></dd>
      <dt>Unsigned</dt><dd>${partValue.toString()}</dd>
      <dt>Signed</dt><dd>${signed.toString()}</dd>
    </dl>

    <h3>Writing to it</h3>
    ${writeRules(reg, part)}
    <p class="exp-hint">Try it: write a value and see which bits of ${R} change.</p>
    ${writeForm(reg, part)}

    <h3>The name</h3>
    <p>${partNameHistory(reg, part)}</p>

    <h3>About ${R}</h3>
    <p>${reg.role}</p>
    ${abiTable(reg)}`;

  const form = explanation.querySelector<HTMLFormElement>('#try-write')!;
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const input = form.elements.namedItem('v') as HTMLInputElement;
    const error = explanation.querySelector<HTMLElement>('#try-error')!;
    const parsed = parseNumber(input.value, bits);
    if (typeof parsed === 'string') {
      error.textContent = parsed;
      error.hidden = false;
      return;
    }
    const before = value();
    const after = writePart(before, part, parsed);
    state.values.set(reg.id, after);
    state.changed = before ^ after;
    state.writeResult = { before, after, instruction: `mov ${name}, ${input.value.trim()}` };
    render();
    explanation.querySelector<HTMLInputElement>('#try-write input')?.focus();
  });
}

// ---------------------------------------------------------------------------

function render(): void {
  renderPicker();
  renderValueInput();
  renderDiagram();
  renderExplanation();
  keepNamesUntranslated(explanation);
}

render();
