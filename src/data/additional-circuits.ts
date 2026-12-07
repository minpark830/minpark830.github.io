const timeConstant = 1_000 * 10e-9;
const response = (frequencyHz: number) => {
  const x = 2 * Math.PI * frequencyHz * timeConstant;
  return -10 * Math.log10((1 - x * x) ** 2 + (3 * x) ** 2);
};
const cutoffHz = Math.sqrt((Math.sqrt(53) - 7) / 2) / (2 * Math.PI * timeConstant);
const pullupOhms = 4700;
const riseNs = (capacitancePf: number) => 0.8473 * pullupOhms * capacitancePf / 1000;

export const additionalCircuits = [
  {
    id: 'adc-input-filter',
    title: 'Two-pole ADC input filter',
    subtitle: 'A passive anti-aliasing stage with a ground plane and dedicated midpoint, output, and ground probe pads.',
    size: '34 × 24 mm',
    alt: 'Jade two-layer ADC filter PCB with input and output headers, two resistor-capacitor sections, and three round probe pads.',
    exploded: 'Exploded ADC filter PCB showing the two headers and RC components above the signal traces and probe pads.',
    caption: 'Studio render from the KiCad layout. The three round pads take oscilloscope probes directly.',
    facts: [
      [`${(cutoffHz / 1000).toFixed(2)} kHz`, 'nominal −3 dB frequency'],
      [`${Math.abs(response(50_000)).toFixed(1)} dB`, 'nominal attenuation at 50 kHz'],
      ['3', 'on-board probe pads'],
    ],
    methodTitle: 'Account for loading between the stages',
    method: 'Each section uses 1 kΩ and 10 nF. The second section loads the first, so the full ladder sets the cutoff. The signal traces stay on the front layer, with short return connections to the back-layer ground plane.',
    bench: 'Sweep amplitude and phase with a low-impedance generator. Then check step settling with the intended ADC and its configured acquisition time.',
    analysis: {
      title: 'Calculated frequency response',
      intro: 'The nominal transfer function includes loading between both RC sections.',
      headers: ['Input frequency', 'Gain'],
      rows: [
        ['1 kHz', `${response(1_000).toFixed(2)} dB`],
        ['5.96 kHz', `${response(cutoffHz).toFixed(2)} dB`],
        ['50 kHz', `${response(50_000).toFixed(2)} dB`],
        ['100 kHz', `${response(100_000).toFixed(2)} dB`],
      ],
      limit: 'Assumes an ideal voltage source and a high-impedance load. At 100 kS/s, 50 kHz is the Nyquist frequency. The ADC input buffer and acquisition time depend on the actual converter.',
    },
  },
  {
    id: 'i2c-level-shifter',
    title: 'Bidirectional I²C level shifter',
    subtitle: 'A 3.3 V to 5 V interface with separate SDA and SCL translators and pull-ups to each voltage domain.',
    size: '40 × 28 mm',
    alt: 'Indigo I²C level shifter PCB with two four-pin domain headers, two MOSFETs, separate pull-up networks, and bypass capacitors.',
    exploded: 'Exploded I²C level shifter PCB showing the two header assemblies, MOSFETs, pull-ups, and bypass capacitors above the routed board.',
    caption: 'Studio render from the KiCad layout. SDA and SCL each have their own MOSFET and pull-up pair.',
    facts: [
      ['3.3 V ↔ 5 V', 'open-drain voltage domains'],
      ['4.7 kΩ', 'pull-up on each line and side'],
      [`${Math.round(riseNs(100))} ns`, 'estimated rise at 100 pF'],
    ],
    methodTitle: 'Translate in both directions without a direction pin',
    method: 'Each BSS138 gate connects to the 3.3 V rail. A low on either bus turns on the corresponding MOSFET to pull down the other side. On release, each pull-up sets its own voltage. Both domains share a ground and have local bypass capacitors.',
    bench: 'Measure both sides with the intended devices and cable. Verify 30–70% rise time, output-low voltage, ACKs, and clock stretching with all external pull-ups accounted for.',
    datasheet: ['Nexperia I²C level-shifting application note', 'https://assets.nexperia.com/documents/application-note/AN10441.pdf'],
    analysis: {
      title: 'Pull-up rise-time estimate',
      intro: 'The single-RC estimate uses a 4.7 kΩ pull-up and the capacitance on each side.',
      headers: ['Bus capacitance', '30–70% rise', 'Rise-time budget'],
      rows: [50, 100, 200].map((capacitance) => {
        const rise = riseNs(capacitance);
        return [`${capacitance} pF`, `${Math.round(rise)} ns`, rise <= 300 ? 'Fast-mode' : 'Standard-mode'];
      }),
      limit: 'Checks only estimated rise time against the I²C limits of 300 ns for Fast-mode and 1,000 ns for Standard-mode. MOSFET dynamics and additional pull-ups affect real results.',
    },
  },
] as const;
