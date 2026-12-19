export interface Trace {
  name:string;
  x:(string|number)[];
  y:number[][];
  focus:number;
  stats:string[];
  detail?:string[];
  classes?:string[];
  size?:number[];
  classRecall?:number[][];
  evaluation?:{annual:{year:number,n:number,gap:number}[]};
}

export function chart(run:Trace, steps:number[], visible=[true,true,true]) {
  const values=run.y.filter((_,i)=>visible[i]).flat();
  const low=Math.min(0,...values), high=Math.max(1,...values);
  const interval=10**Math.floor(Math.log10((high-low)/4));
  const step=Math.ceil((high-low)/4/interval)*interval;
  const start=Math.floor(low/step)*step, end=Math.ceil(high/step)*step;
  const y=(v:number)=>Number((100*(end-v)/(end-start)).toFixed(3));
  const x=(i:number)=>Number((100*i/(run.x.length-1)).toFixed(3));
  const ticks=Array.from({length:Math.round((end-start)/step)+1},(_,i)=>Number((start+i*step).toFixed(4)));
  const paths=run.y.map((line,k)=>line.map((v,i)=>i===0?'M0 '+y(v):
    steps.includes(k)?'H'+x(i)+'V'+y(v):'L'+x(i)+' '+y(v)).join(''));
  return {x,y,paths,ticks};
}
