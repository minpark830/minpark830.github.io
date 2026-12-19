# Spectra-128 • Rev A

A 207 × 94 mm four-layer display carrier for a header-mounted Raspberry Pi Pico. This is an unbuilt design study. The web viewer shows synthetic frames with boosted brightness and illustrative package bodies. The viewer samples the saved KiCad copper fills. Layer colors, vertical spacing and the relative heights of the component groups are for inspection.

## Design files

Open `spectra.kicad_pro` in KiCad 10 with the local library tables, Spectra.pretty folder and Spectra.kicad_sym in the same directory. The Rev A layout includes saved fills for both ground planes and the 5 V plane. Refill and save the zones again after edits before plotting. BOM.csv records component centers in board millimeters, with the origin at the upper left. The 288 footprints include eight bare test pads. Allow for two 20-pin, 2.54 mm pitch header strips for U1. The download includes the KiCad PDF, netlist, Gerbers and drill export for review.

The checked four-layer export replaces the initial plots that omitted zone fills. The electrical and layout reports cover the shipped KiCad sources with the standard rules. Check the ignored-rule lists in the reports. The custom footprints and simplified functional symbols are project-specific. Check pin numbering, footprints, thermal limits and actual parts against vendor drawings before ordering. No physical build or scope results are claimed.

## Architecture

- Supply the original non-wireless Pico by USB. Only its ground pins and GP8 through GP15 connect to the carrier. The display uses a separate regulated 5 V input on J1, pin 1 positive. Do not connect LED power to Pico VBUS. The two supplies share ground.
- U2 is an SN74AHCT245DW in SOIC-20 wide. DIR is high and OE is low. Each input has a 10 kΩ pull-down. Each output has a 68 Ω series resistor. L1 carries local signals over L2 ground. L3 supplies LED_5V. L4 is additional ground.
- D1 is at top left. Each WS2812B-V5 row proceeds from left to right. The dot marks the VSS corner. Pixel k in row r (both zero based) is D(16r+k+1). GP(15-r) drives it. C1–128 are local 100 nF ceramic capacitors. C129 bypasses U2. C130–133 are 470 µF, 10 V radial capacitors with an 8 mm body and 3.5 mm lead spacing.
- Each frame is 384 parallel masks. One bit per pin is sent in green, red, blue order with the most significant bit first. At 16 MHz a 20-cycle PIO period is 1.25 µs. The two high times are 312.5 ns and 625 ns. Eight lanes carry 16 pixels each in 480 µs of wire time. The 90 ms wait between transfers is intentional.
- The demonstration caps every channel at 24/255. This is a software choice, not electrical protection. Check worst-case current and inrush, terminal and trace ratings, supply sequencing and voltage drop independently. Use external current limiting. Review reverse polarity and overcurrent protection before using this outside the lab. Test a dark frame first, then one pixel, then one lane. Check supply sag at the far edge. Send a 17th diagnostic pixel to observe forwarded data at TP1–TP8.

## Firmware

Run the host test inside the firmware directory. It decodes every row of every frame without hardware.

```sh
cc -std=c11 -Wall -Wextra -Werror check.c -lm -o /tmp/spectra-test
/tmp/spectra-test
```

With the Raspberry Pi Pico C/C++ SDK 2.2.0 and an Arm embedded GCC toolchain, set PICO_SDK_PATH to the SDK root and run these commands inside firmware.

```sh
cmake -S . -B build -DPICO_BOARD=pico -DPICO_NO_PICOTOOL=1
cmake --build build
```

## Reference documents

- [Pico mechanical drawing and pinout](https://datasheets.raspberrypi.com/pico/pico-datasheet.pdf)
- [Texas Instruments SN74AHCT245](https://www.ti.com/lit/ds/symlink/sn74ahct245.pdf)
- [Worldsemi WS2812B-V5/W](https://www.world-semi.com/web/userfiles/productfile/WS2812B_V5WDatasheet_V6.1_EN.pdf)
