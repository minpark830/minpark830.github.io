import type forecast from '../data/ml/demand.json';

const NS = 'http://www.w3.org/2000/svg';
type Coordinates = [number, number];

function draw<K extends keyof SVGElementTagNameMap>(
  parent: SVGElement | HTMLElement, tag: K, attributes: Record<string, string | number>, label?: string,
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  if (label) element.textContent = label;
  parent.append(element);
  return element;
}

function line(points: Coordinates[]): string {
  return points.map(([x,y],i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
}

export function mountForecast(): void {
  const selector = document.querySelector<HTMLSelectElement>('#forecast-week');
  const band = document.querySelector<HTMLSelectElement>('#forecast-band');
  const host = document.getElementById('forecast-chart');
  const cursor = document.querySelector<HTMLInputElement>('#forecast-hour');
  const readout = document.querySelector<HTMLOutputElement>('#forecast-value');
  const replay = document.getElementById('forecast-replay')?.textContent;
  if (!selector || !band || !host || !cursor || !readout || !replay) return;
  const data = JSON.parse(replay) as Pick<typeof forecast,'weeks'|'calibration'>;

  const svg = draw(host,'svg',{role:'img','aria-label':'Hourly rentals, actual and forecast. Use the slider to inspect values.'});
  const narrow = matchMedia('(max-width: 560px)');
  const series = [
    { i:0,color:'#9ecaff',dash:'',thick:2.1 },
    { i:1,color:'#87e8c5',dash:'',thick:1.8 },
    { i:2,color:'#ffb374',dash:'5 4',thick:1.25 },
  ];

  const render = () => {
    const week = data.weeks[Number(selector.value)];
    if (!week) return;
    const width = narrow.matches ? 430 : 820;
    const height = narrow.matches ? 236 : 310;
    const left = 38, right = width-10, top = 14, bottom = height-32;
    const spread = (row: number[]) => band.value === 'pooled' ? data.calibration.pooled : row[3]!;
    const max = Math.ceil(Math.max(...week.rows.map(row => row ? Math.max(row[0]!,row[2]!,row[1]!+spread(row)) : 0))/200)*200;
    const x = (index: number) => left + (right-left)*index/(week.rows.length-1);
    const y = (value: number) => bottom-(bottom-top)*value/max;
    svg.setAttribute('viewBox',`0 0 ${width} ${height}`);
    svg.replaceChildren();

    for (let level=0;level<=max;level+=200) {
      draw(svg,'line',{class:'plot-grid',x1:left,x2:right,y1:y(level),y2:y(level)});
      draw(svg,'text',{class:'plot-axis',x:left-6,y:y(level)+4,'text-anchor':'end'},String(level));
    }
    const dayNames = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
    dayNames.forEach((day,d) => {
      draw(svg,'line',{class:'plot-grid',x1:x(d*24),x2:x(d*24),y1:top,y2:bottom});
      draw(svg,'text',{class:'plot-axis',x:x(d*24+12),y:height-8,'text-anchor':'middle'},day);
    });

    // Draw each observed segment separately so no stroke bridges gaps.
    const segments: {i:number; row:number[]}[][] = [];
    let current: {i:number; row:number[]}[] = [];
    week.rows.forEach((row,i) => {
      if (row) current.push({i,row});
      else if (current.length) { segments.push(current); current = []; }
    });
    if (current.length) segments.push(current);

    if (band.value !== 'none') {
      for (const segment of segments) {
        const upper: Coordinates[] = segment.map(({i,row}) => [x(i),y(row[1]!+spread(row))]);
        const lower: Coordinates[] = [...segment].reverse().map(({i,row}) => [x(i),y(Math.max(0,row[1]!-spread(row)))]);
        draw(svg,'path',{d:line(upper.concat(lower))+'Z',fill:'#58b891','fill-opacity':.19});
      }
    }
    for (const s of series) {
      for (const segment of segments) {
        draw(svg,'path',{d:line(segment.map(({i,row}) => [x(i),y(row[s.i]!)])),
          fill:'none',stroke:s.color,'stroke-width':s.thick,'stroke-dasharray':s.dash});
      }
    }
    const index = Number(cursor.value);
    const row = week.rows[index];
    draw(svg,'line',{x1:x(index),x2:x(index),y1:top,y2:bottom,stroke:'#fff','stroke-width':1});
    const hour = String(index%24).padStart(2,'0');
    const timestamp = `${dayNames[Math.floor(index/24)]} ${hour}:00`;
    cursor.setAttribute('aria-valuetext',timestamp);
    const interval = row && band.value !== 'none'
      ? ` · interval ${Math.max(0,row[1]!-spread(row)).toFixed(0)}–${(row[1]!+spread(row)).toFixed(0)}` : '';
    readout.value = row
      ? `${timestamp} · actual ${row[0]} · model ${row[1]?.toFixed(1)} · baseline ${row[2]?.toFixed(1)}${interval}`
      : `${timestamp} · excluded hour`;
  };
  selector.addEventListener('change',render);
  band.addEventListener('change',render);
  cursor.addEventListener('input',render);
  narrow.addEventListener('change',render);
  render();
}
