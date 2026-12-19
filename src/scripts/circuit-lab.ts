import { estimateCurrent, lineResponse, loadChoices } from '../lib/circuit-lab';

type Point = [number, number];
type Line = { points: Point[]; color: string; close?: boolean };
const blue = '#9ecaff';
const mint = '#87e8c5';
const orange = '#ffb374';

function plot(canvas: HTMLCanvasElement, xMax: number, yMax: number, xUnit: string, lines: Line[]) {
  const ctx = canvas.getContext('2d');
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!ctx || !width || !height) return;
  const scale = Math.min(devicePixelRatio || 1, 2);
  canvas.width = width * scale;
  canvas.height = height * scale;
  ctx.scale(scale, scale);
  const left = 35, right = 20, top = 13, bottom = 33;
  const x = (value: number) => left + value * (width - left - right) / xMax;
  const y = (value: number) => height - bottom - value * (height - top - bottom) / yMax;
  ctx.font = '12px system-ui';
  ctx.fillStyle = '#d9e8ef';
  ctx.strokeStyle = '#3d5766';
  ctx.lineWidth = 1;

  for (let i = 0; i <= 4; i++) {
    const volts = i * yMax / 4;
    const time = i * xMax / 4;
    ctx.beginPath();
    ctx.moveTo(x(0), y(volts));
    ctx.lineTo(x(xMax), y(volts));
    ctx.moveTo(x(time), y(0));
    ctx.lineTo(x(time), top);
    ctx.stroke();
    ctx.textAlign = 'right';
    ctx.fillText(volts.toFixed(1), left - 6, y(volts) + 4);
    ctx.textAlign = i === 4 ? 'right' : 'center';
    ctx.fillText(String(time) + (i === 4 ? ' ' + xUnit : ''), i === 4 ? width - 5 : x(time), height - 12);
  }

  for (const line of lines) {
    ctx.beginPath();
    line.points.forEach(([a, b], i) => {
      if (i === 0) ctx.moveTo(x(a), y(b));
      else ctx.lineTo(x(a), y(b));
    });
    if (line.close) {
      ctx.closePath();
      ctx.fillStyle = line.color;
      ctx.fill();
    } else {
      ctx.strokeStyle = line.color;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
}

function updateOutput(id: string, text: string) {
  const output = document.getElementById(id);
  if (output) output.textContent = text;
}

const current = document.querySelector<HTMLInputElement>('#monitor-current');
const currentPlot = document.querySelector<HTMLCanvasElement>('#monitor-plot');

if (current && currentPlot) {
  const load = new URLSearchParams(location.search).get('ma');
  if (load && /^\d{1,3}$/.test(load) && Number(load) <= 500) current.value = load;
  const render = () => {
    const milliamps = Number(current.value);
    const point = estimateCurrent(milliamps);
    updateOutput('monitor-reading', `${milliamps} mA`);
    updateOutput('monitor-output', `${point.ideal.toFixed(3)} V`);
    updateOutput('monitor-range', `${point.low.toFixed(3)}–${point.high.toFixed(3)} V`);
    updateOutput('monitor-shunt', `${point.dropMillivolts.toFixed(1)} mV · ${point.lossMilliwatts.toFixed(1)} mW`);
    const upper: Point[] = [], lower: Point[] = [];
    for (let i = 0; i <= 500; i += 5) {
      const value = estimateCurrent(i);
      upper.push([i, value.high]);
      lower.push([i, value.low]);
    }
    plot(currentPlot, 500, 3.2, 'mA', [
      { points: [...upper, ...lower.reverse()], color: '#87e8c577', close: true },
      { points: [[0, 0], [500, estimateCurrent(500).ideal]], color: mint },
      { points: [[milliamps, 0], [milliamps, 3.2]], color: orange },
    ]);
  };
  current.addEventListener('input', render);
  new ResizeObserver(render).observe(currentPlot);
  render();
}

const length = document.querySelector<HTMLInputElement>('#line-length');
const termination = document.querySelector<HTMLSelectElement>('#line-load');
const linePlot = document.querySelector<HTMLCanvasElement>('#line-plot');

if (length && termination && linePlot) {
  const render = () => {
    const metres = Number(length.value);
    const load = loadChoices.find((choice) => choice.value === termination.value) ?? loadChoices[0];
    const result = lineResponse(metres, load);
    updateOutput('line-reading', `${metres} m`);
    updateOutput('line-delay', `${result.oneWayDelay} ns`);
    updateOutput('line-gamma', result.gamma.toFixed(2));
    updateOutput('line-first', `${result.firstArrival.toFixed(2)} V`);
    const matched = lineResponse(metres, loadChoices[0]);
    plot(linePlot, 1000, 4, 'ns', [
      ...(load.value === 'matched' ? [] : [{ points: matched.points, color: blue }]),
      { points: result.points, color: mint },
    ]);
  };
  length.addEventListener('input', render);
  termination.addEventListener('change', render);
  new ResizeObserver(render).observe(linePlot);
  render();
}
