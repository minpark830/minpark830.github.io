export interface Checkpoint {
  file: string;
  bytes: number;
  tensors: Record<string, { offset: number; scale: number; shape: number[] }>;
}
export type Weights = Record<string, Float32Array>;
export interface TransformerShape {
  width: number;
  heads: number;
  inner: number;
  layers: number;
  context: number;
}

export async function loadCheckpoint(manifest: Checkpoint): Promise<Weights> {
  const response = await fetch('/assets/ml/from-scratch/' + manifest.file);
  if (!response.ok) throw new Error('Weights unavailable');
  return decodeCheckpoint(await response.arrayBuffer(), manifest);
}

export function decodeCheckpoint(data: ArrayBuffer, manifest: Checkpoint): Weights {
  if (data.byteLength !== manifest.bytes) throw new Error('Invalid checkpoint');
  return Object.fromEntries(Object.entries(manifest.tensors).map(([name, { offset, scale, shape }]) => {
    const size = shape.reduce((product, dimension) => product * dimension, 1);
    return [name, Float32Array.from(new Int8Array(data, offset, size), value => value * scale)];
  }));
}

function project(input: Float32Array, weight: Float32Array, from: number, to: number, bias?: Float32Array) {
  const output = new Float32Array(input.length / from * to);
  for (let row = 0; row < input.length / from; row++) {
    const at = row * to;
    if (bias) output.set(bias, at);
    for (let k = 0; k < from; k++) {
      const x = input[row * from + k]!;
      if (x === 0) continue;
      const w = k * to;
      for (let j = 0; j < to; j++) output[at + j] = output[at + j]! + x * weight[w + j]!;
    }
  }
  return output;
}

export function digitLogits(pixels: Float32Array, weights: Weights, widths: number[]) {
  let x = pixels;
  for (let i = 0; i < widths.length - 1; i++) {
    x = project(x, weights['w'+i]!, widths[i]!, widths[i+1]!, weights['b'+i]!);
    if (i < widths.length - 2) {
      for (let j = 0; j < x.length; j++) x[j] = Math.max(0, x[j]!);
    }
  }
  return x;
}

function normalize(x: Float32Array, size: number, gain: Float32Array, bias: Float32Array) {
  const output = new Float32Array(x.length);
  for (let i = 0; i < x.length; i += size) {
    let mean = 0, variance = 0;
    for (let j = 0; j < size; j++) mean += x[i+j]! / size;
    for (let j = 0; j < size; j++) variance += (x[i+j]! - mean) ** 2 / size;
    const inv = 1 / Math.sqrt(variance + 1e-5);
    for (let j = 0; j < size; j++) output[i+j] = (x[i+j]! - mean) * inv * gain[j]! + bias[j]!;
  }
  return output;
}

function residual(x: Float32Array, update: Float32Array) {
  for (let i = 0; i < x.length; i++) x[i] = x[i]! + update[i]!;
}

function causalMix(qkv: Float32Array, width: number, heads: number, length: number) {
  const stride = 3 * width, depth = width / heads;
  const output = new Float32Array(length * width);
  const scores = new Float64Array(length);
  const scale = 1 / Math.sqrt(depth);
  for (let t = 0; t < length; t++) {
    for (let head = 0; head < heads; head++) {
      const at = head * depth;
      let peak = -Infinity;
      for (let s = 0; s <= t; s++) {
        let dot = 0;
        for (let j = 0; j < depth; j++) dot += qkv[t*stride + at+j]! * qkv[s*stride + width+at+j]!;
        scores[s] = dot * scale;
        peak = Math.max(peak, scores[s]!);
      }
      let total = 0;
      for (let s = 0; s <= t; s++) {
        scores[s] = Math.exp(scores[s]! - peak);
        total += scores[s]!;
      }
      for (let j = 0; j < depth; j++) {
        let sum = 0;
        for (let s = 0; s <= t; s++) sum += scores[s]! * qkv[s*stride + 2*width+at+j]!;
        output[t*width + at+j] = sum / total;
      }
    }
  }
  return output;
}

export function nextLogits(ids: number[], weights: Weights, config: TransformerShape, alphabetSize: number) {
  const { width, heads, inner, layers, context } = config;
  const tokens = ids.slice(-context);
  const length = tokens.length;
  const x = new Float32Array(length * width);
  for (const [i, token] of tokens.entries()) {
    for (let j = 0; j < width; j++) x[i*width+j] = weights.token![token*width+j]! + weights.position![i*width+j]!;
  }
  for (let i = 0; i < layers; i++) {
    const name = 'b' + i + '.';
    const a = normalize(x, width, weights[name+'ag']!, weights[name+'ab']!);
    const qkv = project(a, weights[name+'qkv']!, width, 3 * width);
    residual(x, project(causalMix(qkv,width,heads,length), weights[name+'proj']!, width, width));
    const m = normalize(x, width, weights[name+'mg']!, weights[name+'mb']!);
    const hidden = project(m, weights[name+'in_']!, width, inner);
    for (let j = 0; j < hidden.length; j++) hidden[j] = Math.max(0, hidden[j]!);
    residual(x, project(hidden, weights[name+'out']!, inner, width));
  }
  const last = normalize(x.subarray((length - 1) * width), width, weights.gamma!, weights.beta!);
  return project(last, weights.head!, width, alphabetSize);
}

export function probabilities(logits: Float32Array, temperature = 1) {
  const maximum = Math.max(...logits);
  const weights = Float64Array.from(logits, value => Math.exp((value - maximum) / temperature));
  const total = weights.reduce((a, b) => a + b, 0);
  return weights.map(value => value / total);
}

export function pickToken(weights: Float64Array, random: number) {
  for (const [i, probability] of weights.entries()) {
    random -= probability;
    if (random <= 0) return i;
  }
  return weights.length - 1;
}
