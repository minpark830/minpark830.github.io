import { experiments, readTraces } from '../../../data/experiments';
import { chart } from '../../../lib/trace';

export function getStaticPaths(){
  return experiments.map(item=>({params:{id:item.id},props:{item}}));
}

export function GET({props:{item}}:ReturnType<typeof getStaticPaths>[number]){
  const run=readTraces(item.id)[0]!;
  const graph=chart(run,item.steps);
  const colors=['#65ebaa','#ffb668','#bca6ff'];
  const focus=graph.x(run.focus)*7.2;
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450">
    <defs>
      <pattern id="g" width="60" height="35" patternUnits="userSpaceOnUse">
        <path d="M60 0H0V35" fill="none" stroke="#2a4241" stroke-width="1.6"/>
      </pattern>
      <linearGradient id="a" x2="0" y2="1"><stop stop-color="#65ebaa" stop-opacity=".24"/><stop offset="1" stop-color="#65ebaa" stop-opacity="0"/></linearGradient>
    </defs>
    <rect width="800" height="450" fill="#0c191b"/>
    <g font-family="monospace" font-size="23">
      <circle cx="47" cy="46" r="7" fill="#65ebaa"/>
      <text x="68" y="54" fill="#d7e7e6">${item.y}</text>
      <text x="760" y="54" fill="#b9cecf" text-anchor="end">${run.name}</text>
      <text x="40" y="419" fill="#d7e7e6">${item.labels[0]}</text>
      <text x="760" y="419" fill="#b9cecf" text-anchor="end">${item.x} →</text>
    </g>
    <g transform="translate(40 88)">
      <rect width="720" height="280" fill="url(#g)"/>
      <g transform="scale(7.2 2.8)" stroke-linejoin="round">
        <path d="${graph.paths[0]}V100H0Z" fill="url(#a)"/>
        ${[2,1,0].map(i=>`<path d="${graph.paths[i]}" fill="none" stroke="${colors[i]}" stroke-width="${i?3:4}" vector-effect="non-scaling-stroke" />`).join('')}
      </g>
      <path d="M${focus} 0v280" stroke="#e0efeb" stroke-dasharray="5 6" stroke-width="2"/>
      ${run.y.map((row,i)=>`<circle cx="${focus}" cy="${2.8*graph.y(row[run.focus]!)}" r="7" fill="${colors[i]}" stroke="#0c191b" stroke-width="3"/>`).join('')}
    </g></svg>`;
  return new Response(svg,{headers:{'Content-Type':'image/svg+xml'}});
}
