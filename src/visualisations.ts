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
];
