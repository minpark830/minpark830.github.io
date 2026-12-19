/** Facts used across the site. Change them here and every page follows. */
export const site = {
  name: 'Minwoo Park',
  givenName: 'Minwoo',
  familyName: 'Park',
  role: 'Robotics, electrical, and software engineer',
  url: 'https://minpark830.github.io/',
  email: 'mwpark@engineering.upenn.edu',
  resume: '/assets/Minwoo_Park_Resume.pdf',
  github: 'https://github.com/minpark830',
  linkedin: 'https://www.linkedin.com/in/minwoo-park1/',
  repo: 'https://github.com/minpark830/minpark830.github.io',
  ohm: 'https://minpark830.github.io/ohm/',
  description:
    "Minwoo Park's engineering portfolio covers robotics, embedded C/C++, controls, electronics, PCB and FPGA/ASIC design, and applied machine learning. Includes live demos and results from Varian, Stryker, and Penn.",
  ogTitle: 'Minwoo Park | Robotics, Electrical, and Software Engineering',
  ogDescription:
    'Explore robot control and estimation, embedded firmware, routed boards and RTL, and machine learning evaluation with live demos and engineering results.',
  ogImageAlt:
    'Minwoo Park, electrical and software engineer, beside a 3D view of his high-side current monitor PCB.',
} as const;


/** Project filters and the skills that each role's work demonstrates. */
export const roleIds = ['electrical', 'hardware', 'embedded', 'software', 'ml', 'ai-systems', 'controls', 'robotics'] as const;
type Role = (typeof roleIds)[number];

interface RoleProfile {
  label: string;
  skills: string;
  evidence: { label: string; href: string };
}

export const roles: Record<Role, RoleProfile> = {
  electrical: {
    label: 'Electrical',
    skills: 'Analog circuits, signal conditioning, power and EMC testing, LabVIEW test automation',
    evidence: { label: 'Stryker test board', href: '#stryker-spine' },
  },
  hardware: {
    label: 'Hardware',
    skills: 'Altium and KiCad, schematic capture, PCB layout, BOMs, SystemVerilog RTL, CDC, static timing analysis',
    evidence: { label: 'FPGA and ASIC design lab', href: '/?for=hardware#project-digital-design-lab' },
  },
  embedded: {
    label: 'Embedded',
    skills: 'C and C++, FreeRTOS, STM32, interrupts, I²C, SPI, UART, hardware and software testing',
    evidence: { label: 'Crazyflie firmware and flight tests', href: '/projects/swarm/' },
  },
  software: {
    label: 'Software',
    skills: 'C++, Python, TypeScript, REST APIs, WebSockets, automated tests, GitHub Actions',
    evidence: { label: 'C++ and TypeScript motion planner', href: '/projects/motion/' },
  },
  ml: {
    label: 'Machine learning',
    skills: 'Python, PyTorch, scikit-learn, time-series forecasting, sentence embeddings, retrieval evaluation, uncertainty calibration',
    evidence: { label: 'Demand forecasting backtest', href: '/ml/demand-forecast/' },
  },
  'ai-systems': {
    label: 'AI systems',
    skills: 'Transformer inference, KV caching, activation patching, model evaluation, ONNX Runtime',
    evidence: { label: 'Exact decoding benchmark', href: '/ml/exact-decoding/' },
  },
  robotics: {
    label: 'Robotics',
    skills: 'Quadrotor control on SE(3), inverse kinematics, LQR, EKF-SLAM, differential-drive kinematics, occupancy-grid planning, sensor fusion',
    evidence: { label: 'Crazyflie swarm controller', href: '/projects/swarm/' },
  },
  controls: {
    label: 'Controls',
    skills: 'PID and feedforward, LQR, geometric control, trajectory planning, state estimation, convex optimization, MATLAB and Simulink',
    evidence: { label: 'Servo algorithms at Varian', href: '#varian' },
  },
};
