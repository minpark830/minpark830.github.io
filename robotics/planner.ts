export type Cell = [column: number, row: number];

export const width = 32;
export const height = 20;
export const cellMetres = .4;
const size = width * height;
const goal: Cell = [29, 9];
const dock: Cell = [2, 9];
const checkpoint: Cell = [11, 9];
const indexOf = ([x, y]: Cell) => y * width + x;
const cellOf = (index: number): Cell => [index % width, Math.floor(index / width)];

const headings: Cell[] = [[1,0],[0,1],[0,-1],[-1,0]];

export const warehouseCases = [
  { id: 'open', label: 'Initial route', closure: false, sealed: false, start: dock },
  { id: 'closure', label: 'Aisle blocked at checkpoint', closure: true, sealed: false, start: checkpoint },
  { id: 'sealed', label: 'All routes blocked', closure: false, sealed: true, start: checkpoint },
] as const;

type Scenario = (typeof warehouseCases)[number];

export function warehouseMap(scenario: Scenario) {
  const occupied = new Uint8Array(size);
  function rectangle(x0: number, x1: number, y0: number, y1: number) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) occupied[indexOf([x,y])] = 1;
  }
  for (const x of [7, 14, 21]) {
    rectangle(x, x+2, 4, 7);
    rectangle(x, x+2, 12, 15);
  }
  if (scenario.closure) rectangle(14, 16, 8, 11);
  if (scenario.sealed) rectangle(17, 17, 0, height-1);

  const blocked = Uint8Array.from(occupied);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const px = x + dx, py = y + dy;
      if (px < 0 || px >= width || py < 0 || py >= height || occupied[indexOf([px,py])]) {
        blocked[indexOf([x,y])] = 1;
      }
    }
  }
  return { occupied, blocked, start: scenario.start, goal };
}

export function plan(blocked: Uint8Array, start: Cell, target: Cell, informed: boolean) {
  const head = indexOf(start), end = indexOf(target);
  if (blocked[head] || blocked[end]) return { path: [], expanded: [] };
  const distances = new Float64Array(size).fill(Infinity);
  const parent = new Int16Array(size).fill(-1);
  const closed = new Uint8Array(size);
  const open = [head];
  const frontier = new Uint8Array(size);
  const expanded: Cell[] = [];
  frontier[head] = 1;
  distances[head] = 0;
  const estimate = (index: number) => {
    const [x,y] = cellOf(index);
    return informed ? Math.abs(x-target[0]) + Math.abs(y-target[1]) : 0;
  };

  while (open.length) {
    // The map has just 640 cells. Count node expansions, independent of queue implementation.
    let best = 0;
    for (let i = 1; i < open.length; i++) {
      const a = open[i]!, b = open[best]!;
      const order = distances[a]! + estimate(a) - distances[b]! - estimate(b);
      if (order < 0 || (order === 0 && estimate(a) < estimate(b))) best = i;
    }
    const current = open.splice(best, 1)[0]!;
    frontier[current] = 0;
    closed[current] = 1;
    const [x,y] = cellOf(current);
    expanded.push([x,y]);
    if (current === end) {
      const path: Cell[] = [];
      for (let node = end; node !== -1; node = parent[node]!) path.push(cellOf(node));
      return { path: path.reverse(), expanded };
    }

    for (const [dx,dy] of headings) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      const next = indexOf([nx,ny]);
      const candidate = distances[current]! + 1;
      if (blocked[next] || closed[next] || candidate >= distances[next]!) continue;
      distances[next] = candidate;
      parent[next] = current;
      if (!frontier[next]) {
        open.push(next);
        frontier[next] = 1;
      }
    }
  }
  return { path: [], expanded };
}
