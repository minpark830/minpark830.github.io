# Rev A high-side current monitor

Two-layer 36 × 25 mm KiCad board for a nominal 5 V load rail and a separate 3.3 V supply shared with a high-impedance ADC. The 0.100 Ω shunt carries the load current. Separate Kelvin-sense branches leave its pads for the INA180A2. The nominal gain from load current to ADC input is 5 V/A. At 500 mA, the ideal values are 2.50 V at the ADC, 50 mV across the shunt and 25 mW in the shunt. The nominal 100 Ω / 10 nF RC pole is 159 kHz.

| Connector | Pin 1 | Pin 2 | Pin 3 |
| --- | --- | --- | --- |
| J1 supply | 5 V load rail in | GND | — |
| J2 load | Load rail out | GND | — |
| J3 ADC and supply | ADC output | 3.3 V input | GND |

The [interactive model](https://minpark830.github.io/hardware/circuit-lab/#current-monitor) uses the ideal transfer plus shunt, gain and offset corners. The chosen output limits illustrate the low-current dead zone. Component corners are engineering assumptions for this sweep. Check the [INA180 datasheet](https://www.ti.com/lit/ds/symlink/ina180.pdf) for guaranteed limits under specific operating conditions. Host ADC quantization, the sampling input, ground offsets, thermal drift and settling require separate validation.

## Verification

KiCad 10.0.8 ran ERC, DRC, and schematic-to-layout parity with stock symbol and footprint libraries. The reports in this folder show the results. Physical fabrication and bench tests are pending. A bring-up would first check rail continuity and gain at a safe known load, then compare four-wire shunt measurements and ADC readings across the 0–500 mA design sweep. Verify output floor and ADC acquisition time with the actual host.
