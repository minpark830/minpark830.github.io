import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { spectrum, litCount, modes, pixels, palette, maxSpeed, period } from '../../src/lib/spectra';

const board = readFileSync('circuit-projects/spectra/spectra.kicad_pcb', 'utf8');
const pads = new Map<string,string[]>();
for (const fp of board.split('(footprint "').slice(1)) {
  const ref = fp.match(/\(property "Reference" "([^"]+)"/)![1]!;
  pads.set(ref, [...fp.split(/\n\s*\(segment/)[0]!.matchAll(/\(pad "[0-9]+" [\s\S]*?\(net "([^"]+)"\)/g)].map(match => match[1]!));
}

describe('Spectra-128', () => {
  it('ships the current board and a large connected pour in each plane Gerber', () => {
    const zip = 'public/assets/hardware/spectra-4layer.zip';
    const entry = (path:string) => execFileSync('unzip', ['-p',zip,'spectra/'+path], {encoding:'utf8',maxBuffer:4_000_000});
    expect(readFileSync(zip).equals(readFileSync('public/assets/hardware/spectra.zip'))).toBe(true);
    expect(entry('spectra.kicad_pcb') === board).toBe(true);
    for (const file of ['firmware/dial.h','firmware/main.c','firmware/frame.h','firmware/animations.h','firmware/check.c','Spectra.pretty/Encoder.kicad_mod','spectra.kicad_sch','BOM.csv']) {
      expect(entry(file) === readFileSync('circuit-projects/spectra/'+file,'utf8')).toBe(true);
    }
    expect(entry('fab/spectra.drl').match(/G85/g)).toHaveLength(2);
    expect(entry('fab/spectra-F_Cu.gtl')).toContain('FileFunction,Copper,L1,Top');
    for (const [name,layer,net] of [
      ['In1_Cu.g1','L2,Inr','GND'], ['In2_Cu.g2','L3,Inr','LED_5V'], ['B_Cu.gbl','L4,Bot','GND'],
    ] as const) {
      const file=entry('fab/spectra-'+name);
      expect(file).toContain('FileFunction,Copper,'+layer);
      expect(file).toContain('%FSLAX46Y46*%');
      expect(file).toContain('%MOMM*%');
      const region=file.split('%TO.N,/'+net+'*%\nG36*')[1]?.split('G37*')[0] ?? '';
      // Shoelace area of the KiCad contour including its clearances, in mm².
      let twiceArea=0, x=0, y=0;
      for (const point of region.matchAll(/X(-?\d+)Y(-?\d+)D0([12])\*/g)) {
        const u=Number(point[1])/1e6, v=Number(point[2])/1e6;
        if(point[3]==='1') twiceArea+=x*v-y*u;
        x=u; y=v;
      }
      expect(Math.abs(twiceArea/2)).toBeGreaterThan(18_500);
    }
  });

  it('routes encoder A/B and push to GP1/GP0/GP2 with grounded common and tabs', () => {
    expect(pads.get('SW1')).toEqual(['/ENC_A','/GND','/ENC_B','/ENC_SW','/GND','/GND','/GND']);
    expect(pads.get('U1')!.slice(0,4)).toEqual(['/ENC_B','/ENC_A','/GND','/ENC_SW']);
    expect(board).toContain('(at 39.5 71.5)');
  });

  it('sends the eight lanes through the correct buffer pins and all 128 pixels', () => {
    for (let row=0;row<8;row++) {
      const gp = '/GP'+(15-row);
      expect(pads.get('U1')![[20,19,17,16,15,14,12,11][row]!-1]).toBe(gp);
      expect(pads.get('U2')![1+row]).toBe(gp);
      expect(pads.get('U2')![17-row]).toBe('/BUF'+row);
      expect(pads.get('R'+(9+row))).toEqual(['/BUF'+row, '/L'+row+'_0']);
      for (let col=0;col<16;col++) {
        const id = row*16+col+1;
        expect(pads.get('D'+id)).toEqual(['/LED_5V', '/L'+row+'_'+(col+1), '/GND', '/L'+row+'_'+col]);
        expect(pads.get('C'+id)).toEqual(['/GND', '/LED_5V']);
      }
      expect(pads.get('TP'+(row+1))![0]).toBe('/L'+row+'_16');
    }
  });

  it('ships identical browser and RP2040 pixels, color bytes and speed steps', () => {
    const header=readFileSync('circuit-projects/spectra/firmware/animations.h','utf8');
    const rows=[...header.matchAll(/^ +\{([0-9,]+)\},$/gm)].map(m=>m[1]!);
    expect(rows.splice(0,palette.length)).toEqual(palette.map(c=>c.join(',')));
    expect(palette.flat().every(c=>c>=0 && c<=24)).toBe(true);
    const delays=Array.from({length:maxSpeed+1},(_,s)=>s ? period(s)*1000 : 0);
    expect(header).toContain('= {'+delays.join(',')+'};');
    expect(rows).toHaveLength(64*modes.length);
    const signatures=new Set<string>();
    for (let m=0; m<modes.length; m++) {
      const frames=new Set<string>();
      for(let f=0;f<64;f++) {
        const leds=pixels(m,f);
        expect(leds).toHaveLength(128);
        expect(leds.every(n=>n<palette.length)).toBe(true);
        expect(leds.some(Boolean)).toBe(true);
        expect(leds.join(',')).toBe(rows[m*64+f]);
        frames.add(leds.join(','));
      }
      expect(frames.size).toBeGreaterThanOrEqual(32);
      expect(pixels(m,64)).toEqual(pixels(m,0));
      signatures.add(pixels(m,0).join(','));
    }
    expect(signatures.size).toBe(6);
  });

  it('keeps the displayed count in sync with all 64 frames and the default render', () => {
    expect(spectrum(26).join('')).toBe('3324886542356434');
    for (let f=0;f<64;f++) {
      const frame = spectrum(f);
      expect(frame).toHaveLength(16);
      expect(frame.every(h => Number.isInteger(h) && h>=0 && h<=8)).toBe(true);
      expect(litCount(f)).toBe(frame.reduce((sum,h)=>sum+h,0));
    }
    expect(spectrum(0)).toEqual(spectrum(64));
  });
});
