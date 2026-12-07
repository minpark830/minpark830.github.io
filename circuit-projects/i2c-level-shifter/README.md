# Bidirectional I²C level shifter

Rev A is a 40 × 28 mm, two-layer board for connecting a 3.3 V open-drain controller and a 5 V open-drain peripheral. Each SDA/SCL path uses a BSS138 with the gate tied to 3.3 V, the source toward the 3.3 V bus, and the drain toward the 5 V bus. Each side has a 4.7 kΩ pull-up on both lines and a 100 nF bypass capacitor across its rail and ground.

| Connector | Pin 1 | Pin 2 | Pin 3 | Pin 4 |
| --- | --- | --- | --- | --- |
| J1 | 3.3 V | SDA low-voltage side | SCL low-voltage side | GND |
| J2 | 5 V | SDA high-voltage side | SCL high-voltage side | GND |

Supply both rails and use a shared ground. Include any existing pull-ups on connected modules when calculating the effective resistance and total low-state current. The board is intended for open-drain use with both domains powered.

The first-order rise-time estimate for either isolated side is $t_r=0.8473 R_P C_B$, measured from 30% to 70% of its rail. With 4.7 kΩ and 100 pF per side the estimate is 398 ns, within the Standard-mode 1,000 ns rise-time limit. At 400 kHz the 300 ns Fast-mode limit gives roughly 75 pF per side, before component tolerances and translator dynamics. The estimate gives a pull-up sizing starting point. Cable, device, probe and MOSFET capacitance all need consideration, and the model covers rising edges only.

KiCad 10 ERC and DRC, including schematic-to-board parity, passed without violations. The board is a CAD prototype. Bench validation should capture SDA and SCL on both sides with the intended devices, then verify rise time, VOL, ACK, and clock stretching under representative loads.

- [Nexperia MOSFET level-shifting application note](https://assets.nexperia.com/documents/application-note/AN10441.pdf)
- [NXP I²C-bus specification](https://www.nxp.com/docs/en/user-guide/UM10204.pdf)
- [onsemi BSS138 datasheet](https://www.onsemi.com/pdf/datasheet/bss138-d.pdf)
- [Project page and 3D views](https://minpark830.github.io/hardware/circuit-lab/#i2c-level-shifter)
