/**
 * Spectra-128 industrial design study, in the KiCad viewer's mm frame.
 * The dial and panel bore share the encoder footprint origin.
 * All color numbers here are local
 * to the upper material bank in board-mesh.mjs.
 */
export function enclosure({ W, H, T, bores, usb, power, dial, V, tri, quad, flat, band, prism, circle, roundRect, stroke, text, verts }) {
  const tray=7, lid=8;
  const graphite=0, recess=1, rubber=2, silver=3, edge=4, ink=5,
    glass=6, orange=7, hot=8, white=9, insert=10, alloy=11;
  const shell=(inset=0) => roundRect(0,0,W+10-2*inset,H+10-2*inset,9-inset,0,16);
  const window=(inset=0) => roundRect(32.5,1,138-2*inset,87-2*inset,6-inset,0,16);

  // Stitch corresponding rings, including profiles in the three side planes.
  function join(a,b,material,group,skipStraight=false,shade=1) {
    const loop = (points,k)=>points.map(([x,y,z])=>V(x,y,z,material,group,k));
    const u=loop(a,shade), v=loop(b,1);
    for(let i=0;i<a.length;i++) {
      if (skipStraight && (i+1)%17===0) continue;
      const j=(i+1)%a.length;
      quad(u[i],u[j],v[j],v[i]);
    }
  }
  const at = (points,z)=>points.map(([x,y])=>[x,y,z]);
  function profile(shape,sections,group) {
    for(let i=1;i<sections.length;i++) {
      const [a,z]=sections[i-1], [b,h,m,shade]=sections[i];
      join(at(shape(a),z),at(shape(b),h),m,group,false,shade);
    }
  }

  // The tray has a recessed floor, four soft feet and four bosses placed
  // from the non-plated bores, including the asymmetric one by the Pico.
  flat(shell(2),-7.4,rubber,tray);
  profile(shell,[[2,-7.4],[1,-7,graphite],[.35,-6.2,graphite],[0,-5,graphite]],tray);
  flat(shell(3),-4.8,graphite,tray,.65);
  for(const x of [-94,94]) for(const y of [-39,39]) {
    prism(circle(x,y,5.6,40),-8.8,-7.38,rubber,rubber,tray);
  }
  for(const [x,y] of bores) {
    const post=r=>circle(x,y,r,32);
    profile(post,[[3.4,-4.8],[2.8,-4.1,graphite],[2.8,-T,graphite],[1.95,-T,graphite],
      [1.1,-T,insert],[1.1,-4.6,recess]],tray);
    flat(post(1.1),-4.6,recess,tray);
  }
  const bottom=-5, top=9.7, depth=3;
  for(const inset of [0,depth]) {
    join(at(shell(inset),bottom),at(shell(inset),top),inset?recess:graphite,tray,true,.62);
  }

  // Cut through both faces of the straight walls. Each span is a rectangular
  // patch with an optional rounded aperture, a bevel and a dark return.
  function wall(axis,sign,holes) {
    const extent=(axis ? H : W)/2+5;
    const half=(axis ? W : H)/2-4;
    const map=(points,d)=>points.map(([u,z])=>axis?[u,sign*(extent-d),z]:[sign*(extent-d),u,z]);
    for(const [i,[center,zc,w,h,r]] of holes.entries()) {
      const from=i ? (center+holes[i-1][0])/2 : -half;
      const to=holes[i+1] ? (center+holes[i+1][0])/2 : half;
      const patch=roundRect((from+to)/2,(top+bottom)/2,to-from,top-bottom,0,0,5);
      const cut=roundRect(center,zc,w,h,r,0,5);
      const rim=roundRect(center,zc,w+.64,h+.64,r+.32,0,5);
      join(map(patch,0),map(rim,0),graphite,tray);
      join(map(rim,0),map(cut,.32),alloy,tray);
      join(map(cut,.32),map(cut,depth),recess,tray,false,.48);
      join(map(cut,depth),map(patch,depth),recess,tray);
    }
  }
  wall(1,-1,[[usb[0],4.7,14,7.7,2.1]]);
  wall(1,1,[[power[0],4.1,14,8,1.6]]);
  const slots=Array.from({length:14},(_,i)=>[(i-6.5)*4.4,2,1.85,8.9,.92]);
  for (const sign of [-1,1]) wall(0,sign,slots);
  const label=(word,x,z,side)=>{
    const start=verts.length;
    text(word,[0,0],2.1,.32,0,tray,0,white);
    for(let k=start;k<verts.length;k++) {
      const [u,v]=verts[k];
      verts[k][0]=x-side*u;
      verts[k][1]=side*(H/2+5.04);
      verts[k][2]=z+v;
    }
  };
  label('USB',usb[0]+14,4.5,-1);
  label('5V IN',power[0]+16,4.1,1);
  band(shell(),shell(depth),top,graphite,tray);
  profile(shell,[[.65,top],[.65,10.42,recess],[2.45,10.42,rubber],[2.45,top,recess]],tray);

  // A folded silver rim stands clear of the 10.61 mm capacitor cans.
  // The insert is seated inside a narrow polished chamfer and black gasket.
  profile(shell,[[3,12],[3,10.42,alloy],[.6,10.42,alloy],[0,10.98,edge],
    [0,13.25,silver],[.15,13.85,silver],[.52,14.4,silver],
    [1.06,14.78,edge],[1.68,14.95,silver],[2.12,15,silver]],lid);
  // Split the left face at the encoder bore. Point 33 is the end of
  // the upper-left corner, 34 the start of the lower-left corner.
  const [cx,cy]=dial;
  const radial=(r,angle)=>[cx+r*Math.cos(angle),cy+r*Math.sin(angle)];
  const bore=circle(cx,cy,4.2,48);
  function panel(outer,inner,z,mat) {
    const corners=[inner[33],outer[33],outer[34],inner[34]];
    const o=outer.map(([x,y])=>V(x,y,z,mat,lid)), n=inner.map(([x,y])=>V(x,y,z,mat,lid));
    for(let i=0;i<o.length;i++) {
      const j=(i+1)%o.length;
      if(i!==33) quad(o[i],o[j],n[j],n[i]);
    }
    const patch=bore.map((_,i)=>corners[Math.floor(((i+42)%48)/12)]);
    band(patch,bore,z,mat,lid);
  }
  panel(shell(3),window(1),12,alloy);
  panel(shell(2.12),window(),15,silver);
  join(at(bore,12),at(bore,15.56),recess,lid);
  profile(window,[[0,15],[.51,14.5,edge],[1,14.48,recess],[1,12,recess]],lid);
  flat(window(1),12,recess,lid);
  profile(window,[[.75,14.48],[.92,14.7,ink],[1.24,14.83,graphite]],lid);
  flat(window(1.24),14.83,glass,lid);

  // Faceplate graphics. Use the same stroke font as the carrier.
  const logo=-69.5;
  for (const [i,h] of [3,6,10,5,8,4,2.6].entries()) {
    const x=logo+(i-3)*2.55;
    stroke([x,30-h/2],[x,30+h/2],1.54,15.04,i===2?orange:ink,lid,6);
  }
  text('SPECTRA',[logo,17.8],5.2,1,0,lid,15.04,ink);
  text('MATRIX  /  128',[logo,10.9],2.07,.36,0,lid,15.04,ink);
  for(let i=0;i<24;i++) {
    const a=i*Math.PI/12;
    stroke(radial(15.4,a),radial(i%3?16.6:18,a),i%3?.34:.65,15.05,ink,lid);
  }
  text('SPEED',[cx,cy-21.3],2.3,.44,0,lid,15.04,ink);
  const disc=r=>circle(cx,cy,r,144);
  profile(disc,[[14.3,15.02],[13.88,15.38,edge],[12.4,15.42,graphite],[11.6,15.56,recess],
    [4.2,15.56,recess]],lid);
  const flutes=r=>disc(r).map((p,i)=>i%2?radial(r-.37,i*Math.PI/72):p);
  const socket=disc(3.12).map(([x,y])=>{
    const d=Math.max(0,.8660254*(y-cy)-.5*(x-cx)-1.62);
    return [x+.5*d,y-.8660254*d];
  });
  band(disc(11.53),socket,16.8,orange,lid);
  join(at(socket,16.8),at(socket,21.85),orange,lid);
  flat(socket,21.85,orange,lid);
  join(at(disc(11.53),16.8),at(flutes(11.98),17.25),orange,lid);
  join(at(flutes(11.98),17.25),at(flutes(11.98),22.9),orange,lid,false,.56);
  join(at(flutes(11.98),22.9),at(disc(11.38),23.5),hot,lid);
  const center=V(cx,cy,23.5,orange,lid,.87);
  const face=disc(11.38).map(([x,y],i)=>
    V(x,y,23.5,orange,lid,.72+.28*Math.pow(Math.cos(i*Math.PI/72+.65),10)));
  face.forEach((u,i)=>tri(center,u,face[(i+1)%face.length]));
  stroke(radial(5.95,2*Math.PI/3),radial(10.55,2*Math.PI/3),1.15,23.57,white,lid,8);
}
