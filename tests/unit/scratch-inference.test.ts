import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeCheckpoint, digitLogits, nextLogits } from '../../src/lib/scratch-inference';
import type { Checkpoint } from '../../src/lib/scratch-inference';
import lm from '../../src/data/ml/scratch-transformer.json';
import digits from '../../src/data/ml/scratch-digits.json';

function checkpoint(manifest: Checkpoint) {
  const raw = readFileSync('public/assets/ml/from-scratch/' + manifest.file);
  const data = new Uint8Array(raw).buffer;
  return decodeCheckpoint(data, manifest);
}

it('reproduces NumPy next-token logits from the published Transformer checkpoint', () => {
  const weights = checkpoint(lm.checkpoint);
  for (const example of lm.parity) {
    const ids = [...example.prompt].map(token => lm.alphabet.indexOf(token));
    const logits = Array.from(nextLogits(ids,weights,lm.config,lm.alphabet.length));
    expect(logits.indexOf(Math.max(...logits))).toBe(example.top);
    for (const [index, score] of logits.entries()) {
      expect(Math.abs(score - example.logits[index]!)).toBeLessThan(0.0002);
    }
  }
});

it('reproduces both NumPy predictions on the MNIST replay examples', () => {
  const deep = checkpoint(digits.models.deep.checkpoint);
  const linear = checkpoint(digits.models.linear.checkpoint);
  for (const example of digits.examples) {
    const pixels = Float32Array.from(Buffer.from(example.pixels,'base64'), value => value / 255);
    const scores = Array.from(digitLogits(pixels,deep,digits.models.deep.widths));
    const baseline = Array.from(digitLogits(pixels,linear,digits.models.linear.widths));
    expect(scores.indexOf(Math.max(...scores))).toBe(example.deep);
    expect(baseline.indexOf(Math.max(...baseline))).toBe(example.linear);
  }
});
