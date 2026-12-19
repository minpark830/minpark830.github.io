// Render the portfolio's tab icons and 1200×630 link preview from its MP mark
// and the same current-sense board still used by the homepage.
import { writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const dir = 'public/assets/';
const mark = '<path d="M3 26V4l10 12L23 4v22m8 0V5h5a6 6 0 0 1 0 12h-5" stroke="#fafaf7" stroke-width="4.4" stroke-linejoin="round" fill="none"/><circle cx="13" cy="24" r="2.4" fill="#f65a29"/>';
const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 56" width="180" height="180">
<rect width="56" height="56" rx="11" fill="#141816"/>
<g transform="translate(5 14)">${mark}</g>
</svg>`;
await writeFile(dir + 'favicon.svg', icon + '\n');
for (const [size, name] of [[180, 'apple-touch-icon'], [32, 'favicon-32']]) {
  await sharp(Buffer.from(icon)).resize(size).png().toFile(dir + name + '.png');
}
const cover = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
  <defs><pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="10" cy="10" r="1.1" fill="#c3ccc5"/></pattern></defs>
  <rect width="1200" height="630" fill="#fafaf7"/>
  <rect x="560" y="40" width="610" height="550" fill="url(#grid)"/>
  <rect x="60" y="55" width="65" height="65" rx="12" fill="#141816"/>
  <g transform="translate(70 73)">${mark}</g>
  <g fill="#141816" font-family="Helvetica Neue, Arial, sans-serif">
    <text x="147" y="96" font-size="24" font-weight="500">minpark830.github.io</text>
    <g font-weight="bold" font-size="130" letter-spacing="-6">
      <text x="52" y="277">Minwoo</text>
      <text x="52" y="391">Park<tspan fill="#f65a29">.</tspan></text>
    </g>
    <text x="60" y="476" font-size="34" font-weight="bold" letter-spacing="-1">Electrical &amp; software engineer</text>
    <text x="60" y="530" font-size="24" fill="#464d48">Robotics · Controls · Applied ML</text>
  </g>
</svg>`;
const board = await sharp(dir + 'showcase/spectra-assembled.webp').resize(704).png().toBuffer();
await sharp(Buffer.from(cover)).composite([{ input: board, left: 496, top: 46 }])
  .png({ compressionLevel: 9 }).toFile(dir + 'og-image.png');
