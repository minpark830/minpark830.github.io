import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect,it } from 'vitest';
import { experiments,readTraces } from '../../src/data/experiments';
import { chart } from '../../src/lib/trace';
import { existsSync } from 'node:fs';

for(const item of experiments){
  it(item.title+' has consistent traces, captions and reproducible sources',()=>{
    const runs=readTraces(item.id);
    expect(item.notes).toHaveLength(runs.length);
    expect(existsSync('lab/'+item.source)).toBe(true);
    if(item.second) expect(existsSync('lab/'+item.second)).toBe(true);
    for (const run of runs){
      expect(run.x.length).toBeGreaterThan(run.focus);
      expect(run.stats).toHaveLength(item.metrics.length);
      expect(run.y).toHaveLength(item.labels.length);
      for(const line of run.y){
        expect(line.every(Number.isFinite)).toBe(true);
        expect(line.length).toBe(run.x.length);
      }
      const g=chart(run,item.steps);
      expect(g.x(run.x.length-1)).toBe(100);
      expect(g.x(0)).toBe(0);
      expect(g.paths.join('')).not.toMatch(/NaN|undefined|Infinity/);
      expect(g.ticks.length).toBeGreaterThanOrEqual(2);
    }
  });
}
it('the main results match the data that visitors inspect',()=>{
  const [delayed,zero]=readTraces('tracking');
  expect(zero!.y[0]).toEqual(zero!.y[1]);
  expect(delayed!.stats.slice(0,2)).toEqual(['2.55 cm','33.32 cm']);
  const risk=readTraces('risk')[0]!.evaluation!.annual;
  expect(risk.reduce((sum,d)=>sum+d.n,0)).toBe(4505);
  expect(risk.filter(d=>d.gap>0).map(d=>d.year)).toEqual([2020,2022]);
  for(const run of readTraces('service')){
    expect(run.x.every((x,i)=>x===run.y.reduce((n,v)=>n+v[i]!,0))).toBe(true);
  }
  for (const run of readTraces('drift')){
    expect(run.size!.reduce((n,s)=>n+s,0)).toBe(7977);
    run.classRecall!.forEach((vals,i)=>{
      const average=vals.reduce((n,s)=>n+s,0)/6;
      expect(Math.abs(average-run.y[0]![i]!)).toBeLessThan(.011);
    });
  }
  const lost=readTraces('decode')[1]!;
  expect(lost.y[2]![44]).toBe(1);
  expect(lost.y[0]![44]).toBe(lost.y[0]![43]);
});

it('replays the passive filter, HTTP race and C++ estimator in an isolated directory',()=>{
  const dir=mkdtempSync(join(tmpdir(),'experiments-'));
  try {
    const assets=join(dir,'public/assets/lab');
    mkdirSync(assets,{recursive:true});
    const run=(file:string,args:string[])=>execFileSync(file,args,{cwd:dir,timeout:30000});
    run('python3',['-B',resolve('lab/encoder/front_end.py')]);
    run('python3',['-B',resolve('lab/service/replay.py')]);
    const exe=join(dir,'track');
    run(process.env['CXX'] ?? 'g++',['-std=c++17','-O2','-Wall','-Wextra','-Werror',
      resolve('lab/tracking/replay.cpp'),'-o',exe]);
    run(exe,[]);
    for(const id of ['line','service','tracking']){
      const actual=JSON.parse(readFileSync(join(assets,id+'.json'),'utf8')) as ReturnType<typeof readTraces>;
      const expected=readTraces(id);
      expect(actual.length).toBe(expected.length);
      actual.forEach((value,k)=>{
        const ref=expected[k]!;
        expect(value.stats).toEqual(ref.stats);
        expect(value.detail).toEqual(ref.detail);
        expect(value.x).toEqual(ref.x);
        value.y.forEach((row,i)=>{
          expect(row).toHaveLength(ref.y[i]!.length);
          expect(Math.max(...row.map((n,j)=>Math.abs(n-ref.y[i]![j]!)))).toBeLessThan(.0011);
        });
      });
    }
  } finally {
    rmSync(dir,{recursive:true,force:true});
  }
},60000);
