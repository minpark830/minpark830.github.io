# 4-bit R–2R DAC · Rev A

A 43 × 27 mm two-layer companion design for the 4-bit DAC PCBA portfolio entry. It uses an eight-resistor voltage-mode ladder with 10 kΩ and 20 kΩ, 0.1% thin-film resistors. The PCB accepts 0–3.3 V push-pull inputs from an external controller, with a shared ground. The analog output is passive.

| Header | Pin order |
|---|---|
| J1 · Logic | B0 (LSB), B1, B2, B3 (MSB), GND |
| J2 · Output | AOUT, GND |

## Transfer function and loading

The nominal unloaded output is `3.3 × code / 16` V. One LSB is 206.25 mV and code 15 produces 3.09375 V. The nominal Thévenin resistance is 10 kΩ, so a 100 kΩ load produces 90.91% of the unloaded voltage. A speaker needs a separate buffer and amplifier.

`python3 analyze.py` solves the four nodal equations for all 16 codes and 256 resistor tolerance corners with NumPy. `transfer.csv` records the nominal transfer, the transfer into 100 kΩ, and the sampled corner limits. The model assumes ideal GPIO voltage levels and settled DC readings. GPIO impedance, reference variation, temperature and switching transients affect the hardware.

## Bench plan

Shared ground first. Configure every GPIO bit as an actively driven output, then sweep 0000 through 1111 with a high-impedance DMM. Record each output and adjacent step. Compare the 100 kΩ load case with the open-circuit estimate. Scope the 0111 to 1000 transition to inspect the effect of unequal switching times. Physical validation is pending.

Background on the [voltage-mode R–2R ladder](https://www.analog.com/media/en/training-seminars/tutorials/MT-015.pdf).

## CAD verification

KiCad 10.0.8 reported zero ERC warnings or errors, zero DRC violations, zero unconnected pads, and zero schematic-to-board differences. The downloadable package includes the editable schematic and PCB, schematic PDF, Gerbers, drill file, BOM, and analysis results.
