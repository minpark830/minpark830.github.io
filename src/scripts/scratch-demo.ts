import { digitLogits, loadCheckpoint, nextLogits, pickToken, probabilities } from '../lib/scratch-inference';
import type { Checkpoint, Weights } from '../lib/scratch-inference';
import type lmData from '../data/ml/scratch-transformer.json';
import type digitData from '../data/ml/scratch-digits.json';

const get = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null;
const node = get('scratch-demo-data');
const config = node?.textContent ? JSON.parse(node.textContent) as { lm: typeof lmData; digits: typeof digitData } : null;
const setText = (id: string, text: string) => {
  const target = get(id);
  if (target) target.textContent = text;
};
const nextFrame = () => new Promise<void>(resolve => setTimeout(resolve, 0));
const checkpointCache = new Map<string, Weights>();

async function weights(manifest: Checkpoint) {
  const cached = checkpointCache.get(manifest.file);
  if (cached) return cached;
  const loaded = await loadCheckpoint(manifest);
  checkpointCache.set(manifest.file, loaded);
  return loaded;
}

const form = get<HTMLFormElement>('language-form');
const prompt = get<HTMLTextAreaElement>('language-prompt');
const temperature = get<HTMLSelectElement>('language-temp');
const generate = get<HTMLButtonElement>('language-generate');
const stop = get<HTMLButtonElement>('language-stop');
if (config && form && prompt && temperature && generate && stop) {
  const lm = config.lm;
  const alphabet = new Map(lm.alphabet.map((character, index) => [character,index]));
  let stopped = false;
  stop.addEventListener('click', () => { stopped = true; });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (generate.disabled) return;
    stopped = false;
    generate.disabled = true;
    stop.disabled = false;
    try {
      const text = prompt.value || '\n';
      const heat = Number(temperature.value);
      setText('language-status','Loading weights…');
      const model = await weights(lm.checkpoint);
      const ids = Array.from(text, character => alphabet.get(character) ?? alphabet.get('?')!);
      let output = ids.map(id => lm.alphabet[id]).join('');
      let random = 2026;
      setText('language-output', output);
      setText('language-status','Generating…');
      for (let t = 0; t < 72 && !stopped; t++) {
        random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
        const logits = nextLogits(ids, model, lm.config, lm.alphabet.length);
        const selected = pickToken(probabilities(logits,heat), random / 4294967296);
        ids.push(selected);
        output += lm.alphabet[selected];
        setText('language-output', output);
        await nextFrame();
      }
      setText('language-status', stopped ? 'Generation stopped' : 'Generated 72 characters');
    } catch {
      setText('language-status', 'Generation failed. Try again.');
    } finally {
      generate.disabled = false;
      stop.disabled = true;
    }
  });
}

const canvas = get<HTMLCanvasElement>('digit-pad');
const caseSelect = get<HTMLSelectElement>('digit-example');
const classify = get<HTMLButtonElement>('digit-classify');
const clear = get<HTMLButtonElement>('digit-clear');
const chart = get('digit-confidence');
const ctx = canvas?.getContext('2d', { willReadFrequently: true });
if (config && canvas && ctx && caseSelect && classify && clear && chart) {
  const digits = config.digits;
  const side = 28;
  let drawn = false;
  let revision = 0;
  let previous: [number, number] | null = null;

  function reset() {
    revision++;
    ctx!.fillStyle = '#000';
    ctx!.fillRect(0, 0, side, side);
    setText('digit-prediction','');
    chart!.replaceChildren();
  }

  function showExample() {
    reset();
    drawn = false;
    const example = digits.examples[Number(caseSelect!.value)];
    if (!example) return;
    const pixels = atob(example.pixels);
    const image = ctx!.createImageData(side, side);
    for (let i = 0; i < pixels.length; i++) {
      const shade = pixels.charCodeAt(i);
      image.data.set([shade,shade,shade,255], i*4);
    }
    ctx!.putImageData(image,0,0);
    setText('digit-reference','MNIST test item ' + example.index + ' · label ' + example.truth);
    setText('digit-status','');
  }

  const draw = (event: PointerEvent) => {
    const bounds = canvas.getBoundingClientRect();
    const point: [number, number] = [(event.clientX-bounds.left)*side/bounds.width,(event.clientY-bounds.top)*side/bounds.height];
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2.15;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(...(previous ?? point));
    ctx.lineTo(point[0] + .01,point[1]);
    ctx.stroke();
    previous = point;
  };

  function inputPixels() {
    const rgba = ctx!.getImageData(0,0,side,side).data;
    if (!drawn) return Float32Array.from({ length: side*side }, (_, i) => rgba[i*4]! / 255);
    let x0 = side, y0 = side, x1 = 0, y1 = 0;
    for (let i = 0; i < side*side; i++) {
      if (rgba[i*4]! < 24) continue;
      x0 = Math.min(x0, i % side); x1 = Math.max(x1, i % side);
      y0 = Math.min(y0, Math.floor(i / side)); y1 = Math.max(y1, Math.floor(i / side));
    }
    if (x0 === side) return null;
    const target = document.createElement('canvas');
    target.width = side; target.height = side;
    const c = target.getContext('2d')!;
    const w = x1-x0+1, h = y1-y0+1;
    const scale = 20 / Math.max(w,h);
    c.drawImage(canvas!,x0,y0,w,h,(side-w*scale)/2,(side-h*scale)/2,w*scale,h*scale);
    const centered = c.getImageData(0,0,side,side).data;
    return Float32Array.from({ length: side*side }, (_, i) => centered[i*4]! / 255 * centered[i*4+3]! / 255);
  }

  canvas.addEventListener('pointerdown', event => {
    if (!drawn) { reset(); drawn = true; }
    revision++;
    setText('digit-prediction','');
    chart.replaceChildren();
    setText('digit-reference','');
    canvas.setPointerCapture(event.pointerId);
    previous = null;
    draw(event);
    setText('digit-status','');
  });
  canvas.addEventListener('pointermove', event => {
    if (canvas.hasPointerCapture(event.pointerId)) draw(event);
  });
  canvas.addEventListener('lostpointercapture', () => { previous = null; });
  caseSelect.addEventListener('change', showExample);
  clear.addEventListener('click', () => {
    drawn = true; reset(); setText('digit-reference',''); setText('digit-status','');
  });

  classify.addEventListener('click', async () => {
    const pixels = inputPixels();
    if (!pixels) { setText('digit-status','The pad is empty'); return; }
    const requested = revision;
    classify.disabled = true;
    try {
      setText('digit-status','Loading weights…');
      const [deep, linear] = await Promise.all([weights(digits.models.deep.checkpoint), weights(digits.models.linear.checkpoint)]);
      if (requested !== revision) return;
      const predictions = (model: Weights, widths: number[]) => Array.from(probabilities(digitLogits(pixels,model,widths)))
        .map((probability,digit) => ({ probability, digit })).sort((a,b) => b.probability-a.probability);
      const deepRank = predictions(deep,digits.models.deep.widths);
      const linearRank = predictions(linear,digits.models.linear.widths);
      setText('digit-prediction', 'Deep network ' + deepRank[0]!.digit + ' · Linear baseline ' + linearRank[0]!.digit);
      chart.replaceChildren(...deepRank.slice(0,3).map(({ digit, probability }) => {
        const li = document.createElement('li');
        li.textContent = digit + ' · ' + (100*probability).toFixed(1) + '%';
        return li;
      }));
      setText('digit-status','');
    } catch {
      setText('digit-status', 'Classification failed. Try again.');
    } finally {
      classify.disabled = false;
    }
  });
  showExample();
}
