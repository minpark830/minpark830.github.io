import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { spectrum, litCount } from '../../src/lib/spectra';

const board = readFileSync('circuit-projects/spectra/spectra.kicad_pcb', 'utf8');
const pads = new Map<string,string[]>();
for (const fp of board.split('(footprint "').slice(1)) {
  const ref = fp.match(/\(property "Reference" "([^"]+)"/)![1]!;
  pads.set(ref, [...fp.split('\n(segment')[0]!.matchAll(/\(pad "[0-9]+" .*?\(net "([^"]+)"\)/g)].map(match => match[1]!));
}

describe('Spectra-128', () => {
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
