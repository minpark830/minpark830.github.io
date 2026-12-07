import type { benchmark } from '../../robotics/benchmark';

type Data = ReturnType<typeof benchmark>;
type Point = readonly [number, number, ...number[]];
const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null;
const write = (id: string, value: string) => {
  const node = element(id);
  if (node) node.textContent = value;
};

const source = element('warehouse-replay-data')?.textContent;
const data = source ? JSON.parse(source) as Data : null;
const blue = '#9ecaff', amber = '#ffb374', green = '#87e8c5';

function drawing(canvas: HTMLCanvasElement) {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  const ctx = canvas.getContext('2d');
  if (!width || !height || !ctx) return null;
  const ratio = Math.min(devicePixelRatio, 2);
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  ctx.scale(ratio, ratio);
  return { ctx, width, height };
}

function stroke(ctx: CanvasRenderingContext2D, points: Point[], project: (p: Point) => [number, number], color: string, dashed = false) {
  ctx.beginPath();
  for (const [i, point] of points.entries()) {
    const [x, y] = project(point);
    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
  ctx.lineWidth = 2;
  ctx.strokeStyle = color;
  ctx.setLineDash(dashed ? [5, 4] : []);
  ctx.stroke();
  ctx.setLineDash([]);
}

function circle(ctx: CanvasRenderingContext2D, [x, y]: [number, number], color: string) {
  ctx.beginPath();
  ctx.arc(x, y, 4, 0, 2 * Math.PI);
  ctx.fillStyle = color;
  ctx.fill();
}

const mapCanvas = element<HTMLCanvasElement>('warehouse-map');
const mapCase = element<HTMLSelectElement>('warehouse-case');
const search = element<HTMLSelectElement>('warehouse-search');
if (data && mapCanvas && mapCase && search) {
  const render = () => {
    const selected = data.planning.find(item => item.id === mapCase.value);
    if (!selected) return;
    write('warehouse-distance', selected.metres === null ? 'No route • hold' : selected.metres.toFixed(1) + ' m');
    write('warehouse-a-count', String(selected.astar.expanded.length));
    write('warehouse-d-count', String(selected.dijkstra.expanded.length));
    const context = drawing(mapCanvas);
    if (!context) return;
    const { ctx, width, height } = context;
    const cell = Math.min(width / 32, height / 20);
    const dx = (width - 32 * cell) / 2, dy = (height - 20 * cell) / 2;
    const project = ([x, y]: Point): [number, number] => [dx + (x + .5) * cell, dy + (y + .5) * cell];
    const fill = (x: number, y: number, color: string) => {
      ctx.fillStyle = color;
      ctx.fillRect(dx + x * cell, dy + y * cell, cell, cell);
    };
    selected.blocked.forEach((bit, i) => {
      if (bit) fill(i % 32, Math.floor(i / 32), selected.occupied[i] ? '#657785' : '#334b5b');
    });
    const algorithm = search.value === 'dijkstra' ? selected.dijkstra : selected.astar;
    for (const [x, y] of algorithm.expanded) fill(x, y, '#205e62');
    const open = data.planning[0]!;
    if (selected.id !== 'open') stroke(ctx, open.astar.path, project, amber, true);
    stroke(ctx, algorithm.path, project, green);
    for (const [point, name] of [[selected.start,'A'],[selected.goal,'B']] as const) {
      const [x, y] = project(point);
      circle(ctx, [x,y], blue);
      ctx.fillStyle = '#eff7fb';
      ctx.font = 'bold 13px system-ui';
      ctx.fillText(name, x - 4, y - 9);
    }
  };
  mapCase.addEventListener('change', render);
  search.addEventListener('change', render);
  new ResizeObserver(render).observe(mapCanvas);
  render();
}

const locCanvas = element<HTMLCanvasElement>('localization-map');
const locCase = element<HTMLSelectElement>('localization-case');
const baseline = element<HTMLSelectElement>('localization-baseline');
const time = element<HTMLInputElement>('localization-time');
if (data && locCanvas && locCase && baseline && time) {
  const render = () => {
    const selected = data.localization.find(item => item.id === locCase.value);
    if (!selected) return;
    const method = baseline.value === 'wheel' ? 'wheel' : baseline.value === 'gated' ? 'gated' : 'ungated';
    const index = Math.min(selected.frames.length - 1, Math.round(Number(time.value) * 5));
    const current = selected.frames[index];
    if (!current) return;
    const frames = selected.frames.slice(0, index + 1);
    const error = (point: Point) => Math.hypot(point[0] - current.truth[0], point[1] - current.truth[1]).toFixed(2) + ' m';
    write('localization-clock', current.time.toFixed(1) + ' s');
    write('localization-baseline-error', error(current[method]));
    write('localization-adaptive-error', error(current.adaptive));
    const fix = selected.fixes.findLast(item => item.time <= current.time);
    write('localization-fix', current.time >= 12 && current.time < 22 ? 'Pose-fix outage'
      : fix ? `${fix.time} s · ${fix.adaptiveRejected ? 'rejected' : 'accepted'}` : 'Awaiting first fix');

    const context = drawing(locCanvas);
    if (!context) return;
    const { ctx, width, height } = context;
    const points = selected.frames.flatMap(row => [row.truth, row[method], row.adaptive]).concat(selected.fixes.map(fix => fix.pose));
    const left = Math.floor(Math.min(...points.map(point => point[0])));
    const right = Math.ceil(Math.max(...points.map(point => point[0])));
    const bottom = Math.floor(Math.min(...points.map(point => point[1])));
    const top = Math.ceil(Math.max(...points.map(point => point[1])));
    const scale = Math.min((width - 36) / (right - left), (height - 31) / (top - bottom));
    const xOffset = (width - (right - left) * scale) / 2;
    const yOffset = (height - (top - bottom) * scale) / 2;
    const project = ([x, y]: Point): [number, number] => [xOffset + (x - left) * scale, yOffset + (top - y) * scale];

    for (let x = left; x <= right; x += 2) stroke(ctx, [[x,bottom],[x,top]], project, '#334b5b');
    for (let y = bottom; y <= top; y += 2) stroke(ctx, [[left,y],[right,y]], project, '#334b5b');
    ctx.fillStyle = '#c3dce6';
    ctx.font = '11px system-ui';
    ctx.fillText('2 m grid', 6, 14);
    for (const [key, color] of [['truth',blue],[method,amber],['adaptive',green]] as const) {
      stroke(ctx, frames.map(row => row[key]), project, color);
      circle(ctx, project(current[key]), color);
    }
    for (const fault of selected.fixes) {
      if (!fault.corrupted || fault.time > current.time) continue;
      const [x, y] = project(fault.pose);
      ctx.strokeStyle = '#ff8a8a';
      ctx.beginPath();
      ctx.moveTo(x-4,y-4); ctx.lineTo(x+4,y+4);
      ctx.moveTo(x-4,y+4); ctx.lineTo(x+4,y-4);
      ctx.stroke();
    }
  };
  locCase.addEventListener('change', render);
  baseline.addEventListener('change', render);
  time.addEventListener('input', render);
  new ResizeObserver(render).observe(locCanvas);
  render();
}
