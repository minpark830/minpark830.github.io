# minpark830.github.io

Minwoo Park's portfolio, live at **https://minpark830.github.io**.

A static site built with [Astro](https://astro.build) and TypeScript. The home
page opens on a live 3D render of one of the boards, drawn from its KiCad file,
with six animations and a knob for mode and speed. The gallery starts with six selected projects. Search matches titles, descriptions and skills, and role filters can be shared by URL.
Four robotics write-ups run browser simulations checked against C++ implementations of a quadrotor
flight controller, robot arm inverse kinematics, a self-balancing robot with LQR,
and an EKF-SLAM rover. A motion planner
plans jerk-limited moves and shows the vibration they leave in a payload, and
project write-ups go deeper than the cards. Every change is type-checked, unit-tested, checked in a
real browser for accessibility and behavior, and held to Lighthouse budgets
before GitHub Actions deploys it.

## Engineering lab

[Open the six experiments](https://minpark830.github.io/lab/) or [rebuild them](lab/README.md).
The collection includes analog filtering, SystemVerilog verification, delayed robot localization,
sensor drift, retry-safe inference and FX volatility forecasting. Read the [role research](lab/ROLES.md)
and [workbook](lab/WORKBOOK.md) for the sources, exercises and remaining limitations.

## What is tested

| Check | Tool | What it catches |
| --- | --- | --- |
| Engineering lab | Vitest, C++17, Python, Playwright | Live loopback HTTP retries, a filter sweep, latency simulation, saved metrics, trace controls and lab discovery |
| Types | `astro check` | Type errors in pages, components, and scripts |
| Robotics models | Vitest | Quadrotor: mixer limits, attitude error to 180°, every flight passes, upsets and wind fail as described. Arm: Jacobian against finite differences, damped least squares against the closed form over 1,000 targets, joint limits. Balancing robot: discretization, the Riccati equation and SciPy's gains, the push test. EKF-SLAM: 100-run Monte Carlo for accuracy and NEES consistency, loop closure, gating |
| Robotics C++ | Vitest + g++ | Compiles `se3_control.hpp`, `arm_ik.hpp`, `lqr.hpp`, and `ekf_slam.hpp` with strict warnings and checks each against its browser model: motor thrusts on 400 states, joints on 300 targets, gains to nine digits, every SLAM association on replayed runs |
| Board mesh | Vitest | The 3D board's mesh is well formed, every index is in range, and it matches the KiCad outline and footprint count |
| Servo model | Vitest | The published numbers, the 2% steady error without integral action, no derivative kick, actuator limits, RK4 against the exact solution, and the tuning hints converging from 300 random starts |
| Motion planner | Vitest | 500 random moves end exactly at the target, at rest, inside every limit; the duration formula; matched jerk ramps cancel an undamped mode; the tuning hints converge from 300 random starts |
| C++ parity | Vitest + g++ | Compiles `firmware/pid.hpp` and `firmware/scurve.hpp` with strict warnings (`-Wconversion -Wdouble-promotion` for the planner), runs both on the same inputs as the browser models, and requires agreement to 1e-6; also compiles `firmware/control_loop.cpp` |
| The build | Vitest | Every internal link, anchor, and asset resolves; every page has its title, description, canonical address, and Open Graph tags; the sitemap is complete; JS, CSS, and HTML stay inside gzip budgets |
| The browser | Playwright | Both instruments respond to sliders, keyboard, and reset; the role filter and `?for=` links; videos load only when played; sheets link in a loop; no page scrolls sideways on a phone; the 404 page |
| Accessibility | axe-core | WCAG 2.2 AA on every page, in light and dark themes, on desktop and phone |
| Performance | Lighthouse CI | Scores, layout shift, and page weight budgets |

## Layout

```
src/
  pages/               index.astro (sheet 1), projects/[slug].astro (write-ups), 404.astro
  layouts/             Base.astro (head, nav, title block), WriteUp.astro
  components/          Hero, Bench (the servo), Planner (the motion planner), Projects (with the role filter), …
  components/figures/  each diagram as a component
  content/projects/    one MDX file per project: frontmatter for the card, body for the write-up
  content/excerpts/    verbatim code quoted on the write-ups
  content.config.ts    the schema every project file must satisfy
  data/                experience, skills, education, results, and site-wide facts
  lib/servo.ts         the servo model, shared by its instrument and the tests
  lib/motion.ts        the motion planner and payload model, shared the same way
  lib/robotics/        quadrotor, arm, balancing robot, and EKF-SLAM models, shared by their instruments and tests
  scripts/             browser code for the instruments, the 3D board, and the role filter
  styles/              global tokens, and the shared instrument styles
firmware/              the C++ shown beside the instruments: pid.hpp, gains.hpp, control_loop.cpp, scurve.hpp,
                       se3_control.hpp (quadrotor), arm_ik.hpp, lqr.hpp, ekf_slam.hpp
tests/
  unit/                servo and planner models, and C++ parity
  dist/                checks on the built site
  e2e/                 browser and accessibility tests
  cpp/                 the C++ test harnesses and a stand-in STM32 header
public/assets/         resume PDF, fonts, the board mesh and stills, video posters, icons
.github/workflows/     deploy.yml: check, test, build, deploy
lighthouserc.json      Lighthouse assertions and budgets
```

## Run it

Needs Node 22.23.4 or newer. Unit tests use a C++17 compiler and Python 3.10 or newer with SQLite.

```sh
npm ci
npm run dev                         # http://localhost:4321
```

## Test it

```sh
npm run check                       # types
npm run test:unit                   # models and C++ parity
npm run build
npm run test:dist                   # links, metadata, sizes
npx playwright install chromium     # once
npm run test:e2e                    # browser and accessibility
npm run lhci                        # Lighthouse budgets
```

`npm test` runs everything except Lighthouse.

## Edit the content

- **Experience, skills, education, and the results table:** `src/data/`.
- **A project:** add `src/content/projects/<slug>.mdx`. The frontmatter fills
  the card; the schema in `src/content.config.ts` lists the fields, and the
  build fails if one is wrong. Add a `writeup` block and a body to publish a
  sheet at `/projects/<slug>/`. Sheet numbers run 2, 3, 4, and so on.
- **The resume:** replace `public/assets/Minwoo_Park_Resume.pdf`. The address
  stays the same, so links already sent out keep working.
- **A shareable filtered view:** `https://minpark830.github.io/?for=controls`
  (or `embedded`, `electrical`, `hardware`, `software`, `ml`, `ml-engineering`,
  `ml-research`, `ai-systems`, `robotics`, `fpga` or `quant`) filters the projects by role.

## Deploy

Pushes to `main` deploy through GitHub Actions once every check passes. Pull
requests run the same checks without deploying. Pages must be set to deploy from
Actions: **Settings → Pages → Build and deployment → Source: GitHub Actions**.

The Ohm practice app at `/ohm/` lives in its own repository and deploys
separately.

## Design notes

- The home page opens on Spectra-128, a four-layer RGB display design drawn
  live with WebGL 2 from its KiCad file. In **Case**, press the orange dial to change animations and turn it to change the playback rate in 0.25× steps from 0× to 3×. Use the slider to inspect a single frame. The arrow keys also turn the focused dial. **Open** separates the lid, populated PCB and tray. **PCB** shows the bare assembly. Choose **Explode** to separate the four copper layers and three groups of parts. Drag to rotate, adjust the two sliders independently or select any group to see it on its own. [Open the stack directly](https://minpark830.github.io/hardware/spectra/#stack).
  A still image photographed from the same renderer shows first, and it
  keeps a working 2D dial and LED panel in Case view if WebGL is unavailable. The live board starts on hover, keyboard focus, touch or display input. See [the board notes](circuit-projects/spectra/README.md) for verification and limitations.
- One typeface, Archivo, with weight and width axes. The name and section
  headings are set wide; text stays at normal width.
- The interface uses paper, ink and solder mask green with an orange accent.
  Instruments use green for passing measurements, magenta for targets and amber for failures.
- Run `node design-assets/identity.mjs` to regenerate the icons and social preview.
- The six featured entries are listed in `src/components/Projects.astro`.
  `/?for=all#projects` shows the full collection. Add `&q=NumPy` before
  the hash to share a search within any role.
- Write-up pages still form a numbered drawing set, with a title block on
  every page giving the sheet number and the commit it was built from.
- There is no tracking, and the page makes no third-party requests until a
  visitor plays a video, which then loads from youtube-nocookie.com.

## Rebuild the robotics card images

```sh
npm run build && npm run preview -- --port 4321 &
node design-assets/robot-previews.mjs          # photographs each robotics instrument for its card
```

## Rebuild the 3D board

The mesh and its stills are committed, so the site build does not need these
steps. Run them after changing the Spectra-128 layout:

```sh
node design-assets/board-mesh.mjs              # KiCad, case and material palette -> spectra.mesh
npm run build && npm run preview -- --port 4321 &
node design-assets/board-stills.mjs            # photographs the live board for the still images
```

`board-mesh.mjs` reads the `.kicad_pcb` file directly (no KiCad install
needed). It uses saved copper fills from both ground planes and the 5 V plane. Refill and save after routing edits before rebuilding the mesh or exporting Gerbers. Silkscreen text uses the
stroke font KiCad itself draws with (`design-assets/newstroke-ascii.json`,
from KiCad's NewStroke font, SIL Open Font License).

### Spectra-128 animations

The display, pixel inspector and Pico share the same palette and 384 frames.
After editing `src/lib/spectra.ts` run `node design-assets/spectra-frames.mjs`
to regenerate `firmware/animations.h`. Run the firmware tests in the board
notes and update both downloadable design archives.

### Spectra-128 enclosure

The web model in `design-assets/enclosure.mjs` and the mechanical study in
`design-assets/enclosure-step.py` use the center of top copper as their origin.
Both follow the board's mounting pattern. The outer case measures 217 × 104 mm.
The CAD model omits printed graphics and fine knurling. The lid bore and
keyed dial follow SW1 on the Rev B board. The Pico reads the two encoder
channels and push switch on GP1, GP0 and GP2 respectively.

Run `python3 design-assets/enclosure-step.py` with CadQuery 2.6.1 to rebuild
`public/assets/hardware/spectra-enclosure.step`. The script checks the bodies
against each other, a carrier envelope, SW1 at both ends of travel and two connector approach gauges,
then reopens the STEP file and checks the solid count and dimensions.
The STEP file is an enclosure concept. Validate retention, electrical
insulation, cable and fastener clearance, cooling and optics on a prototype
before manufacturing.
