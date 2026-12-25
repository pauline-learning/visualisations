import { el } from '../src/dom';
import { hex, parseNumber } from '../src/numbers';
import { address, run, type Flag, type Flags, type Op, type Outcome, type Size } from './cpu';
import { INSTRUCTION_GROUPS, type Instruction } from './instructions';

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const SIZES: Size[] = [8, 16, 32, 64];
const FLAGS: Flag[] = ['ZF', 'CF', 'SF', 'OF'];
const FLAG_TITLES: Record<Flag, string> = { ZF: 'zero', CF: 'carry', SF: 'sign', OF: 'overflow' };
const REGISTER_A: Record<Size, string> = { 8: 'al', 16: 'ax', 32: 'eax', 64: 'rax' };
const REGISTER_B: Record<Size, string> = { 8: 'bl', 16: 'bx', 32: 'ebx', 64: 'rbx' };

const instructions = INSTRUCTION_GROUPS.flatMap((group) => group.items);

/** A number the user typed: the text as typed and the last valid value. */
interface Field {
  text: string;
  value: bigint;
}
const field = (text: string): Field => ({ text, value: BigInt(text) });

const state = {
  instruction: instructions[0],
  size: 8 as Size,
  a: field('200'),
  b: field('100'),
  // For lea: [base + index*scale + disp]
  base: field('0x1000'),
  index: field('3'),
  scale: 4,
  disp: field('8'),
  before: { ZF: 0, CF: 0, SF: 0, OF: 0 } as Flags,
};

// ---------------------------------------------------------------------------
// Numbers as text
// ---------------------------------------------------------------------------

const signedOf = (v: bigint, size: Size) => BigInt.asIntN(size, v);
/** With a real minus sign. */
const show = (v: bigint) => (v < 0n ? `−${-v}` : `${v}`);
/** As the second number of a sum: negative numbers go in brackets. */
const showSecond = (v: bigint) => (v < 0n ? `(${show(v)})` : show(v));

function parseDisplacement(text: string): bigint | string {
  const parsed = parseNumber(text, 64);
  if (typeof parsed === 'string') return parsed;
  const n = BigInt.asIntN(64, parsed);
  return BigInt.asIntN(32, n) === n ? n : 'The number in the brackets must fit in 32 bits, signed.';
}

function instructionText(): string {
  const { op, form } = state.instruction;
  const a = REGISTER_A[state.size];
  if (form === 'one') return `${op} ${a}`;
  if (form === 'two') return `${op} ${a}, ${REGISTER_B[state.size]}`;
  const { value: disp } = state.disp;
  const end = disp === 0n ? '' : disp < 0n ? ` - ${-disp}` : ` + ${disp}`;
  return `${op} ${a}, [rbx + rcx*${state.scale}${end}]`;
}

// ---------------------------------------------------------------------------
// DOM helpers
// ---------------------------------------------------------------------------

const find = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
const picker = find('picker');
const operands = find('operands');
const examples = find('examples');
const instructionLine = find('instruction');
const work = find('work');
const flagsBox = find('flags');
const explanation = find('explanation');
const status = find('status');

/** Code, numbers and names that browser translation must leave alone. */
const code = (text: string) => el('code', { textContent: text, translate: false });

/** Only for our own fixed texts, never for anything the user typed. */
function paragraph(html: string): HTMLParagraphElement {
  const p = el('p', { innerHTML: html });
  p.querySelectorAll('code').forEach((node) => (node.translate = false));
  return p;
}

function option(text: string, onClick: () => void): HTMLButtonElement {
  const button = el('button', { type: 'button', className: 'picker-button', textContent: text, translate: false });
  button.addEventListener('click', onClick);
  return button;
}

function optionGroup(title: string, buttons: HTMLElement[]): HTMLElement {
  const group = el(
    'div',
    { className: 'picker-group' },
    el('span', { className: 'picker-title' }, title),
    el('div', { className: 'picker-buttons' }, ...buttons),
  );
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', title);
  return group;
}

// ---------------------------------------------------------------------------
// Pickers. Built once, so the clicked button keeps the focus.
// ---------------------------------------------------------------------------

const opButtons = new Map<Op, HTMLButtonElement>();
const sizeButtons = new Map<Size, HTMLButtonElement>();

function buildPickers(): void {
  for (const { title, items } of INSTRUCTION_GROUPS) {
    const buttons = items.map((item) => {
      const button = option(item.op, () => selectInstruction(item));
      opButtons.set(item.op, button);
      return button;
    });
    picker.append(optionGroup(title, buttons));
  }
  const sizes = SIZES.map((size) => {
    const button = option(`${size}-bit`, () => selectSize(size));
    sizeButtons.set(size, button);
    return button;
  });
  picker.append(optionGroup('Size', sizes));
}

function selectInstruction(instruction: Instruction): void {
  state.instruction = instruction;
  if (instruction.op === 'lea' && state.size === 8) setSize(64);
  render();
}

function selectSize(size: Size): void {
  setSize(size);
  render();
}

function setSize(size: Size): void {
  state.size = size;
  for (const operand of [state.a, state.b]) {
    const parsed = parseNumber(operand.text, size);
    if (typeof parsed === 'string') {
      // It doesn’t fit any more: keep the low bits, as the smaller register does.
      operand.value = BigInt.asUintN(size, operand.value);
      operand.text = hex(operand.value, size);
    } else operand.value = parsed;
  }
}

// ---------------------------------------------------------------------------
// Operands
// ---------------------------------------------------------------------------

function numberInput(
  name: string,
  target: Field,
  parse: (text: string) => bigint | string,
  describe?: (v: bigint) => string,
): HTMLElement {
  const id = `input-${name}`;
  const input = el('input', { id, className: 'value-input', value: target.text, autocomplete: 'off', spellcheck: false });
  const note = el('p', { id: `${id}-note`, className: 'operand-note' });
  input.setAttribute('aria-describedby', note.id);

  const showNote = () => {
    input.classList.remove('is-invalid');
    input.removeAttribute('aria-invalid');
    note.classList.remove('is-error');
    note.textContent = describe?.(target.value) ?? '';
  };

  input.addEventListener('input', () => {
    const parsed = parse(input.value);
    // Half-typed numbers such as "-" or "0x" are not errors yet.
    if (typeof parsed === 'string') return;
    target.text = input.value;
    target.value = parsed;
    showNote();
    renderOutcome();
  });
  input.addEventListener('change', () => {
    const parsed = parse(input.value);
    if (typeof parsed !== 'string') return;
    input.classList.add('is-invalid');
    input.setAttribute('aria-invalid', 'true');
    note.classList.add('is-error');
    note.textContent = `${parsed} Still using ${target.text}.`;
  });

  showNote();
  const label = el('label', { htmlFor: id, textContent: name, translate: false });
  return el('div', { className: 'operand' }, label, input, note);
}

function renderOperands(): void {
  const { form, op } = state.instruction;
  const { size } = state;
  const parse = (text: string) => parseNumber(text, size);
  const describe = (v: bigint) => {
    const signed = signedOf(v, size);
    return `${hex(v, size)} · ${signed < 0n ? `unsigned ${v}, signed ${show(signed)}` : v}`;
  };
  const a = () => numberInput(REGISTER_A[size], state.a, parse, describe);
  const b = () => numberInput(REGISTER_B[size], state.b, parse, describe);

  if (form === 'address') {
    const parse64 = (text: string) => parseNumber(text, 64);
    const hex64 = (v: bigint) => `0x${v.toString(16).toUpperCase()}`;
    const scale = el('select', { id: 'input-scale', className: 'value-input' });
    for (const n of [1, 2, 4, 8]) scale.append(el('option', { value: String(n), textContent: `*${n}` }));
    scale.value = String(state.scale);
    scale.addEventListener('change', () => {
      state.scale = Number(scale.value);
      renderOutcome();
    });
    operands.replaceChildren(
      numberInput('rbx', state.base, parse64, hex64),
      numberInput('rcx', state.index, parse64, hex64),
      el('div', { className: 'operand' }, el('label', { htmlFor: scale.id, textContent: 'Multiply rcx by' }), scale),
      numberInput('+', state.disp, parseDisplacement),
    );
    operands.querySelector('label[for="input-+"]')!.textContent = 'Plus a fixed number';
  } else if (op === 'mov') operands.replaceChildren(b());
  else if (form === 'one') operands.replaceChildren(a());
  else operands.replaceChildren(a(), b());
}

function renderExamples(): void {
  const items = state.instruction.examples.map(({ label, a, b }) =>
    option(label, () => {
      state.a.text = a;
      if (b !== undefined) state.b.text = b;
      setSize(8);
      render();
      // The buttons were rebuilt: give the focus back.
      [...examples.querySelectorAll('button')].find((button) => button.textContent === label)?.focus();
    }),
  );
  examples.replaceChildren(...(items.length ? [optionGroup('Examples (8-bit)', items)] : []));
}

// ---------------------------------------------------------------------------
// The calculation, bit by bit
// ---------------------------------------------------------------------------

interface BitRow {
  label: string;
  value: bigint;
  kind?: 'carry' | 'result';
}

const LINE = 16;

/** Rows of bits under each other. Long numbers wrap into lines of 16 bits. */
function bitTable(rows: BitRow[], carryName: 'carry' | 'borrow' | null): HTMLElement {
  const { size } = state;
  const box = el('div', { className: 'bits', translate: false });
  box.setAttribute('role', 'img');
  const spoken = rows.filter((r) => r.kind !== 'carry').map((r) => `${r.label} ${r.value.toString(2).padStart(size, '0')}`);
  box.setAttribute('aria-label', `In binary: ${spoken.join(', ')}`);

  for (let hi = size - 1; hi >= 0; hi -= LINE) {
    const width = Math.min(LINE, size);
    const line = el('div', { className: 'bits-line' });
    line.style.setProperty('--bits', String(width));
    if (size > LINE) line.append(el('span', { className: 'bits-range' }, `bits ${hi}–${hi - width + 1}`));

    for (const { label, value, kind } of rows) {
      const rowClass = kind ? ` bits-cell--${kind}` : '';
      line.append(el('span', { className: `bits-label${kind ? ` bits-label--${kind}` : ''}` }, label));
      // One extra place on the left, for the carry out of the top bit.
      const isTopLine = hi === size - 1;
      const carryOut = kind === 'carry' && isTopLine;
      line.append(
        el(
          'span',
          { className: `bits-cell${rowClass}${carryOut && carryName ? ' bits-cell--cf' : ''}` },
          carryOut ? String((value >> BigInt(size)) & 1n) : '',
        ),
      );
      for (let bit = hi; bit > hi - width; bit--) {
        const on = (value >> BigInt(bit)) & 1n;
        const sign = kind === 'result' && bit === size - 1 && setsFlags() ? ' bits-cell--sf' : '';
        line.append(el('span', { className: `bits-cell${rowClass}${on ? ' is-on' : ''}${sign}` }, String(on)));
      }
    }
    box.append(line);
  }
  return box;
}

const setsFlags = () => state.instruction.op !== 'mov' && state.instruction.op !== 'lea';

function renderWork(outcome: Outcome): void {
  const { op, form, stores } = state.instruction;
  const a = REGISTER_A[state.size];
  const b = REGISTER_B[state.size];

  if (form === 'address') {
    const { base, index, scale, disp } = state;
    const full = address(base.value, index.value, BigInt(scale), disp.value);
    const row = (label: string, text: string) => [
      el('dt', { translate: false }, label),
      el('dd', { translate: false }, text),
    ];
    const list = el(
      'dl',
      { className: 'steps' },
      ...row('rbx', show(base.value)),
      ...row(`+ rcx*${scale}`, `${show(index.value)} * ${scale} = ${show(index.value * BigInt(scale))}`),
      ...row(disp.value < 0n ? '−' : '+', String(disp.value < 0n ? -disp.value : disp.value)),
      ...row('= address', `${full} (0x${full.toString(16).toUpperCase()})`),
    );
    const notes: string[] = [];
    if (base.value + index.value * BigInt(scale) + disp.value !== full) notes.push('The sum doesn’t fit in 64 bits, so only the low 64 bits stay.');
    if (outcome.result !== full) notes.push(`Only the low ${state.size} bits fit in the register.`);
    work.replaceChildren(list, ...notes.map((note) => el('p', { className: 'legend' }, note)));
    return;
  }

  const result: BitRow = { label: stores ? `= ${a}` : '=', value: outcome.result, kind: 'result' };
  if (op === 'mov') {
    work.replaceChildren(bitTable([{ label: b, value: state.b.value }, result], null));
    return;
  }

  const adds = op === 'add' || op === 'inc';
  const sign = adds ? '+' : outcome.carries === null ? (op === 'test' ? 'and' : op) : '−';
  const rows: BitRow[] =
    op === 'neg'
      ? [{ label: '0', value: 0n }, { label: `− ${a}`, value: state.a.value }]
      : [
          { label: a, value: state.a.value },
          form === 'one' ? { label: `${sign} 1`, value: 1n } : { label: `${sign} ${b}`, value: state.b.value },
        ];
  const carryName = adds ? 'carry' : 'borrow';
  if (outcome.carries !== null) rows.unshift({ label: carryName, value: outcome.carries, kind: 'carry' });

  // inc and dec have a carry too, but it doesn’t go to CF.
  const carryGoesToFlag = outcome.carries !== null && form !== 'one' ? true : op === 'neg';
  const legend = el('p', { className: 'legend' });
  if (carryGoesToFlag) legend.append(el('span', { className: 'key key--cf' }), ` ${carryName} out of the top bit → CF `);
  legend.append(el('span', { className: 'key key--sf' }), ' top bit of the result → SF');
  work.replaceChildren(bitTable([...rows, result], carryGoesToFlag ? carryName : null), legend);
}

// ---------------------------------------------------------------------------
// Flags
// ---------------------------------------------------------------------------

const flagTiles = new Map<Flag, { before: HTMLButtonElement; after: HTMLElement }>();

function buildFlags(): void {
  for (const name of FLAGS) {
    const before = el('button', { type: 'button', className: 'flag-before', translate: false });
    before.addEventListener('click', () => {
      state.before[name] = state.before[name] ? 0 : 1;
      renderOutcome();
    });
    const after = el('span', { className: 'flag-after', translate: false });
    flagTiles.set(name, { before, after });
    flagsBox.append(
      el(
        'div',
        { className: `flag flag--${name.toLowerCase()}` },
        el('span', { className: 'flag-name' }, el('b', { translate: false }, name), ` ${FLAG_TITLES[name]}`),
        el('span', { className: 'flag-values' }, before, ' → ', after),
      ),
    );
  }
}

function renderFlags(flags: Flags): void {
  for (const [name, { before, after }] of flagTiles) {
    before.textContent = String(state.before[name]);
    before.setAttribute('aria-label', `${state.before[name]}, ${name} before. Click to change`);
    after.textContent = String(flags[name]);
    after.classList.toggle('is-on', flags[name] === 1);
  }
}

/** Why each flag has its value, in words. */
function reasons({ result, flags }: Outcome): Record<Flag, string> {
  const { op, form } = state.instruction;
  const { size } = state;
  const top = size - 1;
  const base = {
    ZF: flags.ZF ? 'The result is 0.' : 'The result is not 0.',
    SF: flags.SF
      ? `The top bit of the result (bit ${top}) is 1: read as signed, it is negative.`
      : `The top bit of the result (bit ${top}) is 0: read as signed, it is not negative.`,
  };
  if (op === 'and' || op === 'or' || op === 'xor' || op === 'test') {
    const cleared = `${op} works on each bit separately, so nothing can carry or overflow. It always sets this flag to 0.`;
    return { ...base, CF: cleared, OF: cleared };
  }

  const plus = op === 'add' || op === 'inc';
  const x = op === 'neg' ? 0n : state.a.value;
  const y = op === 'neg' ? state.a.value : form === 'one' ? 1n : state.b.value;
  const calculate = (p: bigint, q: bigint) => {
    const exact = plus ? p + q : p - q;
    return { exact, text: `${show(p)} ${plus ? '+' : '−'} ${showSecond(q)} = ${show(exact)}` };
  };

  const unsigned = calculate(x, y);
  const max = (1n << BigInt(size)) - 1n;
  const unsignedReason =
    `Unsigned: ${unsigned.text}. ` +
    (unsigned.exact > max
      ? `The maximum is ${max}, so it doesn’t fit.`
      : unsigned.exact < 0n
        ? 'That is below 0, so it had to borrow.'
        : 'It fits.');

  const signed = calculate(signedOf(x, size), signedOf(y, size));
  const half = 1n << BigInt(top);
  const range = `${show(-half)} to ${half - 1n}`;
  const signedReason =
    `Signed: ${signed.text}. ` +
    (flags.OF
      ? `The range is ${range}, so it doesn’t fit and the result reads as ${show(signedOf(result, size))}.`
      : 'It fits.');

  return {
    ...base,
    CF:
      op === 'inc' || op === 'dec'
        ? `${op} never changes CF, so it keeps its old value.` +
          (unsigned.exact !== result ? ` ${plus ? 'add' : 'sub'} ${REGISTER_A[size]}, 1 would set it to 1.` : '')
        : unsignedReason,
    OF: signedReason,
  };
}

// ---------------------------------------------------------------------------
// Explanation panel
// ---------------------------------------------------------------------------

function renderExplanation(outcome: Outcome): void {
  const { op, stores, about } = state.instruction;
  const { size } = state;
  const { result, flags } = outcome;
  const a = REGISTER_A[size];
  const signed = signedOf(result, size);

  const nodes: HTMLElement[] = [
    el('div', { className: 'exp-head' }, el('h2', { className: 'exp-name' }, 'Result')),
    el(
      'dl',
      { className: 'exp-value' },
      el('dt', {}, stores ? code(a) : 'Not stored'),
      el('dd', {}, code(hex(result, size))),
      el('dt', {}, 'Unsigned'),
      el('dd', { translate: false }, show(result)),
      el('dt', {}, 'Signed'),
      el('dd', { translate: false }, show(signed)),
    ),
  ];
  if (!stores) nodes.push(el('p', {}, code(a), ' keeps its old value.'));
  else if (size === 32) nodes.push(el('p', {}, 'Writing ', code(a), ' also sets bits 63–32 of ', code('rax'), ' to 0.'));
  else if (size < 32) nodes.push(el('p', {}, 'The other bits of ', code('rax'), ' keep their old value.'));

  nodes.push(el('h3', {}, 'Why these flags'));
  if (setsFlags()) {
    const why = reasons(outcome);
    nodes.push(
      el(
        'dl',
        { className: 'reasons' },
        ...FLAGS.flatMap((name) => [
          el('dt', { className: `reason reason--${name.toLowerCase()}`, translate: false }, `${name} = ${flags[name]}`),
          el('dd', {}, why[name]),
        ]),
      ),
    );
  } else nodes.push(el('p', {}, code(op), ' doesn’t change any flags. All four keep the value they had before.'));

  nodes.push(el('h3', {}, 'About ', code(op)), ...about.map(paragraph));
  nodes.push(
    el('p', { className: 'exp-more' }, 'See also: ', el('a', { href: `${import.meta.env.BASE_URL}x64-registers/` }, 'x64 registers')),
  );
  explanation.replaceChildren(...nodes);

  status.textContent = `${stores ? `${a} = ` : 'Result '}${hex(result, size)}. ${FLAGS.map((name) => `${name} ${flags[name]}`).join(', ')}`;
}

// ---------------------------------------------------------------------------

/** Everything that depends on the numbers. Leaves the inputs alone, so typing is not interrupted. */
function renderOutcome(): void {
  const { op, form } = state.instruction;
  const source =
    form === 'address'
      ? address(state.base.value, state.index.value, BigInt(state.scale), state.disp.value)
      : state.b.value;
  const outcome = run(op, state.size, state.a.value, source, state.before);
  instructionLine.textContent = instructionText();
  renderWork(outcome);
  renderFlags(outcome.flags);
  renderExplanation(outcome);
}

function render(): void {
  for (const [op, button] of opButtons) button.setAttribute('aria-pressed', String(op === state.instruction.op));
  for (const [size, button] of sizeButtons) {
    button.setAttribute('aria-pressed', String(size === state.size));
    button.disabled = size === 8 && state.instruction.op === 'lea';
  }
  renderOperands();
  renderExamples();
  renderOutcome();
}

buildPickers();
buildFlags();
render();
