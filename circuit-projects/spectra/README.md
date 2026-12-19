# Spectra-128 • Rev B

A 207 × 94 mm four-layer display carrier for a header-mounted Raspberry Pi Pico. This is an unbuilt design study. The web viewer shows synthetic frames with boosted brightness and illustrative package bodies. The viewer samples the saved KiCad copper fills. Layer colors, vertical spacing and the relative heights of the component groups are for inspection.

## Design files

Open `spectra.kicad_pro` in KiCad 10 with the local library tables, Spectra.pretty folder and Spectra.kicad_sym in the same directory. The Rev B layout includes saved fills for both ground planes and the 5 V plane. Refill and save the zones again after edits before plotting. BOM.csv records component centers in board millimeters, with the origin at the upper left. The 289 footprints include eight bare test pads. Allow for two 20-pin, 2.54 mm pitch header strips for U1. The download includes the KiCad PDF, netlist, Gerbers and drill export for review.

The checked four-layer export replaces the initial plots that omitted zone fills. The electrical and layout reports cover the shipped KiCad sources with the standard rules. Check the ignored-rule lists in the reports. The custom footprints and simplified functional symbols are project-specific. Check pin numbering, footprints, thermal limits and actual parts against vendor drawings before ordering. No physical build or scope results are claimed.

## Architecture

- Supply the original non-wireless Pico by USB. GP0–GP2 read SW1 and GP8–GP15 drive the display. The display uses a separate regulated 5 V input on J1, pin 1 positive. Do not connect LED power to Pico VBUS. The two supplies share ground.
- U2 is an SN74AHCT245DW in SOIC-20 wide. DIR is high and OE is low. Each input has a 10 kΩ pull-down. Each output has a 68 Ω series resistor. L1 carries local signals over L2 ground. L3 supplies LED_5V. L4 is additional ground.
- D1 is at top left. Each WS2812B-V5 row proceeds from left to right. The dot marks the VSS corner. Pixel k in row r (both zero based) is D(16r+k+1). GP(15-r) drives it. C1–128 are local 100 nF ceramic capacitors. C129 bypasses U2. C130–133 are 470 µF, 10 V radial capacitors with an 8 mm body and 3.5 mm lead spacing.
- Each frame is 384 parallel masks. One bit per pin is sent in green, red, blue order with the most significant bit first. At 16 MHz a 20-cycle PIO period is 1.25 µs. The two high times are 312.5 ns and 625 ns. Eight lanes carry 16 pixels each in 480 µs of wire time. At 1×, playback advances every 90 ms. The encoder is sampled between transfers.
- The demonstration caps every channel at 24/255. This is a software choice, not electrical protection. Check worst-case current and inrush, terminal and trace ratings, supply sequencing and voltage drop independently. Use external current limiting. Review reverse polarity and overcurrent protection before using this outside the lab. Test a dark frame first, then one pixel, then one lane. Check supply sag at the far edge. Send a 17th diagnostic pixel to observe forwarded data at TP1–TP8.

## Mode and speed dial

SW1 is a Bourns PEC11R-4215F-S0024 at (39.5, 71.5) mm. The keyed cap sits over its 6 mm D shaft. The housing model uses a clearance bore and relies on the PCB mounting tabs. Prototype the fit, cap retention and push travel before ordering a housing.

| SW1 pad | Contact | Pico connection |
| --- | --- | --- |
| 1 | A | GP1, pin 2 |
| 2 | Common | Ground |
| 3 | B | GP0, pin 1 |
| 4 | Push | GP2, pin 4 |
| 5 | Push return | Ground |
| 6, 7 | Mounting tabs | Ground |

All three inputs use the Pico’s internal pull-ups. The signal pins are separate from the LED supply. The footprint uses five 1 mm holes and two 1.8 × 2.6 mm plated slots. Check the tab fit and finished hole dimensions against the parts in hand.

The Pico starts on Wave at 1×. Press SW1 to cycle through Wave, Ripple, Comets, Rain, Aurora and Marquee. The marquee scrolls “MINWOO PARK”. Pressing starts the next pattern at frame zero and retains the selected rate. Turn clockwise for faster playback or counterclockwise for slower playback. One detent changes the speed by 0.25×. The range is 0× (hold) to 3×. Each animation loops over 64 frames. The web preview waits for the first press, turn or play command before animating.

The decoder counts four valid quadrature transitions per detent and requires a stable push state for 15 ms. Verify the direction, bounce, fastest reliable turn rate and immunity to LED switching noise on a prototype.

## Firmware

The complete frame data is included in `animations.h`. Each entry indexes the GRB palette, so all 384 frames occupy 49,152 bytes of flash plus the palette and delay table. Only the current DMA buffer needs to be assembled in RAM. The [pattern source](https://github.com/minpark830/minpark830.github.io/blob/main/src/lib/spectra.ts) also drives the website. Regenerate the header from the portfolio repository root with `node design-assets/spectra-frames.mjs`.

Run the host test inside the firmware directory. It checks the dial, push switch, playback timing and every row of all 384 frames with simulated inputs.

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

- [Bourns PEC11R drawing and output table](https://www.bourns.com/data/global/pdfs/PEC11R.pdf)
- [Pico mechanical drawing and pinout](https://datasheets.raspberrypi.com/pico/pico-datasheet.pdf)
- [Texas Instruments SN74AHCT245](https://www.ti.com/lit/ds/symlink/sn74ahct245.pdf)
- [Worldsemi WS2812B-V5/W](https://www.world-semi.com/web/userfiles/productfile/WS2812B_V5WDatasheet_V6.1_EN.pdf)
