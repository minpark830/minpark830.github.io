/** Every diagram a project card or sheet can show. index.ts maps each to its component. */
export const figureIds = [
  'ohm-path',
  'pump-pressure',
  'model-atlas',
  'fotomagic-arch',
  'fotomagic-pipeline',
  'riscv-pipeline',
  'underwater-chain',
  'servo-loop',
  'swarm-system',
  'motion-profile',
] as const;

export type FigureId = (typeof figureIds)[number];

/** Initially hidden diagrams can load as standalone images on the homepage. */
export const previewIds: FigureId[] = [
  'underwater-chain', 'riscv-pipeline', 'ohm-path', 'motion-profile', 'fotomagic-arch',
];
