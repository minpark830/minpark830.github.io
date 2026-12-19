/**
 * Spectra-128 industrial design study, in the KiCad viewer's mm frame.
 * The two shells share the PCB origin. The dial is a visual frame indicator,
 * not a component of the electrical design. All color numbers here are local
 * to the upper material bank in board-mesh.mjs.
 */
export function enclosure({ W, H, T, bores, usb, power, V, tri, quad, flat, band, prism, circle, roundRect, stroke, text, verts }) {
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
  band(shell(3),window(1),12,alloy,lid);
  band(shell(2.12),window(),15,silver,lid);
  profile(window,[[0,15],[.51,14.5,edge],[1,14.48,recess],[1,12,recess]],lid);
  flat(window(1),12,recess,lid);
  profile(window,[[.75,14.48],[.92,14.7,ink],[1.24,14.83,graphite]],lid);
  flat(window(1.24),14.83,glass,lid);

  // Faceplate graphics. Use the same stroke font as the carrier.
  const cx=-72.2,cy=-14;
  for (const [i,h] of [3,6,10,5,8,4,2.6].entries()) {
    const x=cx+(i-3)*2.55;
    stroke([x,30-h/2],[x,30+h/2],1.54,15.04,i===2?orange:ink,lid,6);
  }
  text('SPECTRA',[cx,17.8],5.2,1,0,lid,15.04,ink);
  text('MATRIX  /  128',[cx,10.9],2.07,.36,0,lid,15.04,ink);
  const radial=(r,angle)=>[cx+r*Math.cos(angle),cy+r*Math.sin(angle)];
  for(let i=0;i<=30;i++) {
    const a=(225-9*i)*Math.PI/180;
    stroke(radial(15.4,a),radial(i%5?16.6:18,a),i%5?.3:.65,15.05,ink,lid);
  }
  text('FRAME',[cx,-32],2.3,.44,0,lid,15.04,ink);
  // Recessed collar and a knurled, chamfered orange cap.
  const disc=r=>circle(cx,cy,r,144);
  profile(disc,[[14.4,15.04],[13.8,15.24,edge],[12.4,15.28,graphite],[11.6,15.56,recess]],lid);
  const flutes=r=>disc(r).map((p,i)=>i%2?radial(r-.37,i*Math.PI/72):p);
  join(at(disc(11.6),15.56),at(flutes(11.98),16.2),orange,lid);
  join(at(flutes(11.98),16.2),at(flutes(11.98),20.2),orange,lid,false,.56);
  join(at(flutes(11.98),20.2),at(disc(11.46),20.81),hot,lid);
  // Subtle radial highlights on the anodized face of the knob.
  const center=V(cx,cy,20.81,orange,lid,.87);
  const face=disc(11.46).map(([x,y],i)=>
    V(x,y,20.81,orange,lid,.72+.28*Math.pow(Math.cos(i*Math.PI/72+.65),10)));
  face.forEach((u,i)=>tri(center,u,face[(i+1)%face.length]));
  // Only this mark rotates with the simulated frame in the vertex shader.
  stroke([cx,cy+6.2],[cx,cy+10.3],1.15,20.88,white,lid,8);
}
