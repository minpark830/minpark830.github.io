# Circuit design lab

[Open the board renders and interactive models](https://minpark830.github.io/hardware/circuit-lab/). The [current monitor](current-monitor), [RS-485 interface](rs485-interface), [ADC input filter](adc-input-filter), [I²C level shifter](i2c-level-shifter), and [4-bit R–2R DAC](r2r-dac) directories contain the native schematics and boards, bills of materials, and verification results. The portfolio download for each board adds the schematic PDF, Gerbers and drill files.

## Run the checks

Use KiCad 10 with its standard symbol and footprint libraries. From this directory, run:

```sh
for board in current-monitor rs485-interface adc-input-filter i2c-level-shifter r2r-dac; do
  kicad-cli sch erc --severity-all --exit-code-violations \
    -o "${board}-erc.rpt" "${board}/${board}.kicad_sch" || exit 1
  kicad-cli pcb drc --severity-all --refill-zones --schematic-parity --exit-code-violations \
    -o "${board}-drc.rpt" "${board}/${board}.kicad_pcb" || exit 1
done
```

The circuit models are in [circuit-lab.ts](../src/lib/circuit-lab.ts). The checks cover the CAD files, while the models cover idealized operating conditions. Physical validation is pending for these boards.
