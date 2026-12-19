import {chart, type Trace} from '../lib/trace';

const get=<E extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as E;
const {runs,steps,notes}:{runs:Trace[];steps:number[];notes:string[]} =
  JSON.parse(get('runs').textContent!);
const radio=[...document.querySelectorAll<HTMLInputElement>('[name="run"]')];
const slider=get<HTMLInputElement>('scrub');
const plot=get('plot');
const play=get<HTMLButtonElement>('replay');
const buttons=[...document.querySelectorAll<HTMLButtonElement>('.series button')];
const visible=[true,true,true];
let current=runs[0]!, graph=chart(current,steps), timer=0;

function read(i:number) {
  slider.value=String(i);
  const stamp=String(current.x[i]);
  get('sample').textContent=stamp;
  slider.setAttribute('aria-valuetext',stamp);
  get('cursor').style.left=graph.x(i)+'%';
  current.y.forEach((series,k)=>{
    get('value'+k).textContent=String(+series[i]!.toFixed(2));
    get('dot'+k).style.top=graph.y(series[i]!)+'%';
  });
  if(current.detail) get('detail').textContent=current.detail[i]!;
  if(current.classRecall) {
    get('detail').textContent='Batch '+stamp+' · '+current.size![i]+' examples · Recall per class';
    current.classRecall[i]!.forEach((score,k)=>get('recall'+k).textContent=score+'%');
  }
}

function stop() {
  clearInterval(timer);
  timer=0;
  play.textContent='Play trace';
}

function render(i:number) {
  graph=chart(current,steps,visible);
  const grid=get('grid');
  grid.replaceChildren(...graph.ticks.map(t=>{
    const tick=document.createElement('span');
    tick.style.top=graph.y(t)+'%';
    tick.textContent=String(t);
    return tick;
  }));
  graph.paths.forEach((path,k)=>{
    const line=plot.querySelector<SVGPathElement>('#line'+k)!;
    line.setAttribute('d',path);
    line.style.display=visible[k]?'':'none';
    get('dot'+k).hidden=!visible[k];
    buttons[k]!.setAttribute('aria-pressed',String(visible[k]));
  });
  read(i);
}

function select(k:number) {
  stop();
  current=runs[k]!;
  slider.max=String(current.x.length-1);
  radio[k]!.checked=true;
  get('note').textContent=notes[k]!;
  get('first').textContent=String(current.x[0]);
  get('last').textContent=String(current.x.at(-1));
  current.stats.forEach((v,j)=>get('metric'+j).textContent=v);
  render(current.focus);
}

radio.forEach((control,k)=>control.addEventListener('change',()=>select(k)));
buttons.forEach((button,k)=>button.addEventListener('click',()=>{
  visible[k]=!visible[k];
  if(!visible.some(Boolean)) visible.fill(true);
  render(slider.valueAsNumber);
}));
play.addEventListener('click',()=>{
  if(timer) return stop();
  read(0);
  play.textContent='Pause';
  timer=window.setInterval(()=>{
    const i=slider.valueAsNumber+1;
    read(i);
    if(i>=current.x.length-1) stop();
  },Math.max(35,Math.min(1000,6000/current.x.length)));
});
slider.addEventListener('input',()=>{stop(); read(slider.valueAsNumber);});
plot.addEventListener('pointerdown',e=>{
  if(!e.isPrimary || e.button!==0) return;
  plot.setPointerCapture(e.pointerId);
  stop();
  const rect=plot.getBoundingClientRect();
  const scrub=(p:PointerEvent)=>{
    if(p.pointerId!==e.pointerId) return;
    const u=Math.min(1,Math.max(0,(p.clientX-rect.left)/rect.width));
    read(Math.round(u*(current.x.length-1)));
  };
  scrub(e);
  plot.addEventListener('pointermove',scrub);
  plot.addEventListener('lostpointercapture',()=>plot.removeEventListener('pointermove',scrub),{once:true});
});
document.addEventListener('visibilitychange',()=>{if(document.hidden) stop();});
get('reset-trace').addEventListener('click',()=>{visible.fill(true); select(0);});
select(0);
get<HTMLFieldSetElement>('options').disabled=slider.disabled=play.disabled=false;
buttons.forEach(b=>b.disabled=false);
get<HTMLButtonElement>('reset-trace').disabled=false;
