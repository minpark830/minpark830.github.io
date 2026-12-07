const SHUNT_OHMS = 0.1;
const GAIN = 50;
const SHUNT_TOLERANCE = 0.005;
const GAIN_TOLERANCE = 0.01;
const OFFSET_VOLTS = 0.0005;
const OUTPUT_FLOOR = 0.03;
const OUTPUT_CEILING = 3.3 - 0.05;

const clampOutput = (volts: number) => Math.max(OUTPUT_FLOOR, Math.min(OUTPUT_CEILING, volts));

export function estimateCurrent(milliamps: number) {
  const amps = milliamps / 1000;
  const shuntVolts = amps * SHUNT_OHMS;
  return {
    ideal: shuntVolts * GAIN,
    low: clampOutput((shuntVolts * (1 - SHUNT_TOLERANCE) - OFFSET_VOLTS) * GAIN * (1 - GAIN_TOLERANCE)),
    high: clampOutput((shuntVolts * (1 + SHUNT_TOLERANCE) + OFFSET_VOLTS) * GAIN * (1 + GAIN_TOLERANCE)),
    dropMillivolts: shuntVolts * 1000,
    lossMilliwatts: amps * shuntVolts * 1000,
  };
}

export const loadChoices = [
  { value: 'matched', label: '120 Ω termination', resistance: 120 },
  { value: 'open', label: 'Open end', resistance: Infinity },
  { value: 'double', label: '60 Ω effective load', resistance: 60 },
] as const;
export type LoadOption = (typeof loadChoices)[number];

const CABLE_OHMS = 120;
const SOURCE_OHMS = 30;
const SOURCE_STEP = 2;
const SOURCE_REFLECTION = (SOURCE_OHMS - CABLE_OHMS) / (SOURCE_OHMS + CABLE_OHMS);

export function lineResponse(metres: number, load: LoadOption) {
  if (!Number.isFinite(metres) || metres < 1) throw new RangeError('Cable length must be at least one metre');
  const windowNs = 1000;
  const oneWayDelay = 5 * metres;
  const gamma = Number.isFinite(load.resistance) ? (load.resistance - CABLE_OHMS) / (load.resistance + CABLE_OHMS) : 1;
  const launch = SOURCE_STEP * CABLE_OHMS / (CABLE_OHMS + SOURCE_OHMS);
  const firstArrival = launch * (1 + gamma);
  const points: [number, number][] = [[0, 0]];
  let volts = 0;
  let increment = firstArrival;
  for (let t = oneWayDelay; t <= windowNs; t += 2 * oneWayDelay) {
    points.push([t, volts]);
    volts += increment;
    points.push([t, volts]);
    increment *= gamma * SOURCE_REFLECTION;
  }
  points.push([windowNs, volts]);
  return { oneWayDelay, gamma, firstArrival, points };
}
