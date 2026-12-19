interface Job {
  /** anchor id, so results and other pages can link to the entry */
  id: string;
  org: string;
  role: string;
  place: string;
  when: string;
  bullets: string[];
  techniques?: string;
  /** a write-up about this work */
  writeup?: { href: string; label: string };
}

interface SmallRole {
  title: string;
  when: string;
  desc: string;
}

export const jobs: Job[] = [
  {
    id: 'varian',
    org: 'Varian (Siemens Healthineers)',
    role: 'Embedded Software Engineer / Control Systems Intern',
    place: 'Palo Alto, CA',
    when: 'May 2026 – present',
    bullets: [
      'Optimized motion planning for radiotherapy machines, making trajectory generation 30% faster on average.',
      'Develop and unit-test servo control and treatment planning algorithms in C++ and Python.',
    ],
    techniques:
      'two-degree-of-freedom PID with feedforward, disturbance observers, jerk-limited trajectory generation.',
  },
  {
    id: 'kumar-lab',
    org: 'Kumar Lab, University of Pennsylvania',
    role: 'Research Assistant',
    place: 'Philadelphia, PA',
    when: 'Aug 2025 – present',
    bullets: [
      'Developed a ROS 2 and Docker test framework to repeat trajectory and controller experiments on Crazyflie drones.',
      'Writing a paper on how teams of drones control a shared payload, with a focus on trajectory generation and controller performance.',
    ],
  },
  {
    id: 'cpsquare',
    org: 'CPSquare, Cal Poly Cyber-Physical Systems Lab',
    role: 'Research Assistant',
    place: 'San Luis Obispo, CA',
    when: 'Sep 2024 – Jun 2025',
    bullets: [
      'Co-developed and flight-tested a controller that kept three Crazyflie drones in line and triangle formations.',
      "Wrote the leader’s C firmware, a peer-to-peer radio link, and a Python ground server with WebSocket connections to each drone.",
    ],
    writeup: { href: '/projects/swarm/', label: 'See the flight tests and firmware' },
  },
  {
    id: 'stryker-endoscopy',
    org: 'Stryker, Endoscopy',
    role: 'Advanced Operations Electrical Engineering Intern',
    place: 'San Jose, CA',
    when: 'Jun – Sep 2024',
    bullets: [
      'Introduced LabVIEW automation software on the 1788 camera head manufacturing line, cutting manufacturing time by up to 20%.',
      'Reworked Precision Light Source calibration software to support the L11 light source line, saving 5% of production floor space.',
      'Revised the 1788 camera head quality-check software, improving reliability and cutting debugging time by more than two weeks.',
    ],
  },
  {
    id: 'stryker-spine',
    org: 'Stryker, Interventional Spine',
    role: 'R&D Electrical Engineering Intern',
    place: 'Portage, MI',
    when: 'Jun – Sep 2023',
    bullets: [
      'Designed the schematic and PCB layout of an Arduino-integrated test board in Altium Designer, cutting MultiGen 2 splitter box test time by 75%.',
      "Created schematic symbols and footprints, selected parts to meet power and cost limits, and documented the board for R&D and purchasing.",
      'Tested and verified EMC and power compliance of RF ablation console PCBAs to IEC 60601.',
    ],
  },
];

export const earlierRoles: SmallRole[] = [
  {
    title: 'Instructional Teaching Assistant, Cal Poly EE',
    when: '2023 – 2025',
    desc: 'Graded and gave feedback for EE 302 and EE 342 (classical controls and its lab). Taught soldering, PCB design, and microcontroller basics in EE 143, and graded EE 113 and EE 228.',
  },
  {
    title: 'Student Assistant, Cal Poly Corporation',
    when: 'Aug 2022 – Jul 2023',
    desc: 'Automated grant and contract data collection with Power Automate workflows and Python scripts, and built a CRM app in JavaScript and Firebase.',
  },
  {
    title: 'Code Sensei, Code Ninjas Cupertino',
    when: 'Sep 2019 – Aug 2021',
    desc: 'Taught programming fundamentals through JavaScript and guided students through debugging and building games.',
  },
];
