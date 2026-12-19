import { palette, pixels } from '../lib/spectra';

// The 1200 × 840 Case still uses the renderer's home camera. Paint only the
// display and the top of the knob if WebGL or the mesh is unavailable.
export function mountFace(root:HTMLElement) {
  const dial=root.querySelector<HTMLButtonElement>('.dial')!;
  const phase=document.querySelector<HTMLInputElement>('#phase')!;
  const mode=document.querySelector<HTMLSelectElement>('#mode')!;
  const face=document.createElement('canvas');
  face.className='still case';
  face.setAttribute('aria-hidden','true');
  face.width=1200;
  face.height=840;
  face.style.cssText='visibility:visible;pointer-events:none';
  const ctx=face.getContext('2d');
  if (!ctx) return;
  dial.removeAttribute('style');
  dial.before(face);
  const colors=palette.map(([g,r,b])=>'rgb('+[r,g,b].map(c=>Math.round(255*Math.sqrt(c!/24))).join(',')+')');

  // Lens plane (z = 14.83 mm) projected onto the still. Each local basis
  // follows perspective so distant LEDs are slightly smaller.
  const draw=()=>{
    ctx.resetTransform();
    ctx.clearRect(0,0,1200,840);
    const leds=pixels(mode.selectedIndex,phase.valueAsNumber);
    ctx.setTransform(4.44,-1.81,-2,-3.24,390,489.6);
    ctx.fillStyle='#ff602b';
    ctx.beginPath();
    ctx.arc(0,0,11.35,0,Math.PI*2);
    ctx.fill();
    ctx.rotate((2-Number(dial.value))*Math.PI/12);
    ctx.fillStyle='#fff';
    ctx.fillRect(-.58,5.6,1.16,5.4);
    for (let i=0;i<128;i++) {
      const x=(i%16)*8-27.5, y=36-(i>>4)*10;
      const d=424.727+.33678*x+.60756*y;
      const u=(1639.29*x-908.67*y)/d, v=(-653.64*x-1179.21*y-9543.58)/d;
      ctx.setTransform((1639-.337*u)/d,(-654-.337*v)/d,(-909-.608*u)/d,(-1179-.608*v)/d,606.37+u,358.97+v);
      ctx.fillStyle='#131b27';
      ctx.fillRect(-4.1,-5.1,8.2,10.2);
      ctx.fillStyle=leds[i] ? colors[leds[i]!]! : '#242e3d';
      ctx.beginPath();
      ctx.roundRect(-2.68,-2.92,5.36,5.84,1.15);
      ctx.fill();
    }
  };
  phase.addEventListener('input',draw);
  draw();
}
