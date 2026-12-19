/** Synthetic frame shared by the homepage viewer and logic inspector. */
export function spectrum(frame: number) {
  const t = frame * Math.PI / 32;
  return Array.from({length: 16}, (_, x) => Math.round(
    4.5 + 1.9 * Math.sin(x * .86 - t) + 1.2 * Math.sin(x * .49 + 2*t) + .9 * Math.cos(x * 1.76 - 3*t)
  ));
}

export function litCount(frame: number) {
  return spectrum(frame).reduce((sum, height) => sum + height, 0);
}
