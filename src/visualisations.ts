/**
 * The list shown on the index page.
 * To add a visualisation: create <slug>/index.html and add an entry here.
 */
export interface Visualisation {
  slug: string;
  title: string;
  description: string;
}

export const visualisations: Visualisation[] = [
  {
    slug: 'x64-registers',
    title: 'x64 registers',
    description:
      'The 16 general-purpose registers and their sub-registers (EAX, AX, AH, AL…). Click any part to see what it is.',
  },
  {
    slug: 'x64-flags',
    title: 'x64 calculations and flags',
    description:
      'Run ADD, SUB, CMP, MOV, LEA and more on your own numbers. See the result bit by bit and why ZF, CF, SF and OF are 0 or 1.',
  },
];
