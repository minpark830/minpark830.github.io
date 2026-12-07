# Two-pole ADC input filter

Rev A is a 34 × 24 mm, two-layer passive low-pass board. It places two 1 kΩ series resistors and two 10 nF C0G/NP0 shunt capacitors between a low-impedance sensor driver and a high-impedance load. The board has input and output headers, midpoint/output/ground probe pads, and a bottom-layer ground plane.

| Connector | Pin 1 | Pin 2 |
| --- | --- | --- |
| J1 | VIN | GND |
| J2 | VOUT | GND |

TP1 exposes the RC midpoint, TP2 exposes VOUT, and TP3 is ground. The test points are copper pads and take no assembled parts.

For equal resistors and capacitors and an ideal low-impedance driver with an unloaded output, $H(s)=1/[1+3sRC+(sRC)^2]$. The sections load each other, giving a combined −3 dB frequency of 5.96 kHz. With 100 kS/s as an example sampling rate, the nominal attenuation at the 50 kHz Nyquist frequency is 22.24 dB. Select the filter against the actual signal bandwidth, interferer spectrum, and alias budget. The model omits source and ADC loading, tolerances, and the ADC sampling transient. The 2 kΩ DC output resistance may require an ADC input buffer or a longer acquisition window.

KiCad 10 ERC and DRC, including schematic-to-board parity, passed without violations. The board is a CAD prototype. Bench validation should sweep amplitude and phase with a low-impedance generator, then repeat with the intended ADC while checking full-scale step settling and acquisition error.

[Project page and 3D views](https://minpark830.github.io/hardware/circuit-lab/#adc-input-filter)
