/** The browser and the Pico flash table share exactly the same 16 × 8 frames. */
export const modes = ['Wave', 'Ripple', 'Comets', 'Rain', 'Aurora', 'Marquee'];
export const maxSpeed = 12; // quarter-speed increments
export const period = (speed:number) => Math.round(360 / speed); // ms, 4 = 1×

// GRB in wire order. Palette zero is dark. Each hue has eight brightness
// steps and the first eight full-strength entries match the original wave.
export const palette = [[0,0,0], ...[
  [1,24,0], [4,24,0], [13,24,0], [24,3,5], [24,0,17], [18,0,24],
  [7,0,24], [1,2,24], [0,12,24], [0,24,14], [23,24,21], [24,0,3],
].flatMap(hue => [1,2,4,7,10,14,19,24].map(level =>
  hue.map(value => Math.round(value*level/24))))];

export function spectrum(frame:number) {
  const t = frame * Math.PI / 32;
  return Array.from({length:16}, (_, x) => Math.round(
    4.5 + 1.9*Math.sin(x*.86-t) + 1.2*Math.sin(x*.49+2*t) + .9*Math.cos(x*1.76-3*t)
  ));
}

// One column per byte, low bit at the top. MINWOO PARK wraps in 64 columns.
const O=[62,65,65,65,62,0];
const message=[
  127,2,12,2,127,0, 65,127,65,0, 127,4,8,16,127,0, 63,64,56,64,63,0,
  ...O,...O, 0,0,0,0, 127,9,9,9,6,0, 126,9,9,9,126,0,
  127,9,25,41,70,0, 127,8,20,34,65,0, 0,0,
];

const frames: Uint8Array[] = [];
export function pixels(mode:number, frame:number):Uint8Array {
  frame &= 63;
  const id=mode*64+frame;
  if (frames[id]) return frames[id];
  const leds = new Uint8Array(128);
  const t=frame*Math.PI/32, {sin,cos,hypot}=Math;
  const bars=mode===0 ? spectrum(frame) : [];
  for (let i=0;i<128;i++) {
    const x=i%16, y=i>>4;
    const light = (hue:number, intensity=1) => {
      const level=Math.round(8*intensity);
      if (level>0) leds[i]=8*hue+Math.min(8,level);
    };
    switch (mode) {
      case 0:
        if (y+bars[x]!>=8) light(y);
        break;
      case 1: {
        // Expanding rings, with a moving origin and a dark trough.
        const r=hypot(x-7.5-2*cos(t),(y-3.5)*1.2-sin(t));
        light(4+Math.floor((r+1)/2)%5, cos(r*1.45-3*t));
        break;
      }
      case 2: {
        // Two complementary trails on opposite sides of a tilted ellipse.
        let best=0;
        for (let j=0;j<2;j++) for (let k=0;k<10;k++) {
          const a=2*t+j*Math.PI-k*.13;
          const d=hypot(x-7.5-6*cos(a), y-3.5-2.5*sin(a)-cos(a));
          const power=(1-k*.095)*(1.4-d);
          if (power>best) {
            light(k===0 && d<.65 ? 10 : j ? 1+Number(k<3) : 6-Number(k<3),power);
            best=power;
          }
        }
        break;
      }
      case 3: {
        // Stagger the columns and wrap each drop beyond the bottom edge.
        const age=((frame*(1+x%3)/4+x*x*7+x*3.5-y+16)%16);
        light(age<1 ? 10 : x%4===0 ? 5 : 11, (1-Math.min(1,age/6))**2);
        break;
      }
      case 4: {
        const v=y-3.5-1.7*sin(x*.46+t)-1.1*cos(x*.83-2*t);
        light(3+Math.floor(3+2.9*sin(x*.3+t+v*.5)), 1-Math.abs(v)*.29);
        break;
      }
      case 5: {
        const column=(x+frame)%64;
        if (message[column]! & (1<<y)) light(column<34 ? 5 : 2);
      }
    }
  }
  frames[id]=leds;
  return leds;
}

export function litCount(frame:number,mode=0) {
  return pixels(mode,frame).filter(Boolean).length;
}
