# Rev A half-duplex RS-485 interface

Two-layer 46 × 27 mm KiCad board based on the THVD1450D. The driver enable and active-low receiver enable share DIR. A 10 kΩ pull-down keeps DIR low until the host actively enables transmit. Half-duplex firmware should release DIR after the last stop bit has left the UART. Fit JP1 to place 120 Ω across A and B when the board occupies an end of a 120 Ω cable. Leave it open at intermediate positions. Use the signal ground reference with compatible devices and keep common mode within the [TI datasheet](https://www.ti.com/lit/ds/symlink/thvd1450.pdf) limits.

| Connector | Pin order |
| --- | --- |
| J1 UART | 1 RXD, 2 DIR, 3 TXD, 4 3.3 V in, 5 GND |
| J2 bus | 1 B, 2 A, 3 GND |
| JP1 | Shunt across pins 1 and 2 enables termination |

The [interactive model](https://minpark830.github.io/hardware/circuit-lab/#rs485-interface) treats the bus as a lossless 120 Ω line, with a 2 V step, a 30 Ω Thevenin source, and 5 ns/m of propagation delay. It compares first arrival and subsequent load/source reflections. At 20 m the first arrival is 100 ns, with a modeled differential step of 1.60 V for a matched end and 3.20 V for an open end. These waveforms illustrate termination physics. Board impedance, transceiver behavior, rise time, node count and cable losses are outside their scope.

## Verification

KiCad 10.0.8 ran ERC, DRC, and schematic-to-layout parity with stock symbol and footprint libraries. The reports in this folder show the results. Physical fabrication and bench tests are pending. Measure both bus ends with the selected cable and speed, verify direction turnaround, and capture the difference between open and matched conditions with a differential probe.
