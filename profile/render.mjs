import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildCardSvg,
  createFontLoader,
  escXml,
  fmtDateShort,
  fmtDateWithYear,
  mixHex,
  renderSampleBadge,
  seededRand,
  shortHash,
  truncateText,
  wrapText,
} from './lib/svg.mjs';
import { renderIcon } from './lib/icons.mjs';
import { textToPixelMatrix } from './lib/pixelfont.mjs';
import { buildPortraitShades, generatePortraitGrid } from './lib/portrait.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(ROOT, 'profile', 'config.json');
const DATA_PATH = path.join(ROOT, 'profile', 'data', 'github.json');
const CARDS_DIR = path.join(ROOT, 'profile', 'cards');
const FONTS_DIR = path.join(ROOT, 'profile', 'fonts');
const README_PATH = path.join(ROOT, 'README.md');

function buildSampleData(username) {
  const rand = seededRand(`sample-${username}`);
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const totalDays = 365;
  const calendar = [];

  // Embed a clear 14-day longest streak and a 5-day current streak for visual preview
  const longestEndOffset = 75;
  const longestLen = 14;
  const currentLen = 5;

  let totalContributions = 0;
  for (let i = totalDays - 1; i >= 0; i--) {
    const d = new Date(today.getTime() - i * 86400000);
    const iso = d.toISOString().slice(0, 10);
    const inLongest = i <= longestEndOffset && i > longestEndOffset - longestLen;
    const inCurrent = i < currentLen;
    let count = 0;
    if (inLongest || inCurrent) {
      count = 2 + Math.floor(rand() * 7);
    } else if (rand() > 0.56) {
      const r = rand();
      count = r > 0.85 ? 8 + Math.floor(rand() * 6) : r > 0.5 ? 3 + Math.floor(rand() * 4) : 1 + Math.floor(rand() * 2);
    }
    totalContributions += count;
    calendar.push({ date: iso, count, weekday: d.getUTCDay() });
  }

  const longestSlice = calendar.slice(totalDays - 1 - longestEndOffset, totalDays - 1 - longestEndOffset + longestLen);
  const currentSlice = calendar.slice(totalDays - currentLen);

  return {
    isSampleData: true,
    username,
    stats: {
      commits: 412,
      prs: 18,
      issues: 9,
      stars: 27,
      repos: 12,
      followers: 15,
    },
    totalContributions,
    currentStreak: {
      count: currentSlice.length,
      start: currentSlice[0].date,
      end: currentSlice[currentSlice.length - 1].date,
    },
    longestStreak: {
      count: longestSlice.length,
      start: longestSlice[0].date,
      end: longestSlice[longestSlice.length - 1].date,
    },
    languages: [
      { name: 'TypeScript', bytes: 42000, percent: 42, color: '#3178c6' },
      { name: 'C++', bytes: 28000, percent: 28, color: '#f34b7d' },
      { name: 'JavaScript', bytes: 16000, percent: 16, color: '#f1e05a' },
      { name: 'C', bytes: 9000, percent: 9, color: '#555555' },
      { name: 'CSS', bytes: 5000, percent: 5, color: '#563d7c' },
    ],
    calendar,
  };
}

async function loadGithubData(username) {
  try {
    const raw = await fs.readFile(DATA_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return { ...parsed, isSampleData: false };
  } catch (err) {
    if (err.code === 'ENOENT') {
      return buildSampleData(username);
    }
    throw err;
  }
}

function getLangPalette(theme, mode) {
  if (mode === 'light') {
    return [
      theme.squares[4], // #9A0B10
      theme.squares[3], // #E1141A
      theme.squares[2], // #F08A80
      theme.squares[1], // #F7C6BF
      mixHex(theme.squares[4], '#2C1112', 0.45),
      mixHex(theme.squares[2], '#B05C4F', 0.35),
      mixHex(theme.squares[1], '#D9A79E', 0.5),
    ];
  }
  return [
    theme.squares[4], // #FF5A5E
    theme.squares[3], // #E1141A
    theme.squares[2], // #9A1218
    mixHex(theme.squares[4], '#FFB4B0', 0.35),
    theme.squares[1], // #5A0D12
    mixHex(theme.squares[2], '#C86464', 0.4),
    mixHex(theme.squares[3], '#FF9A98', 0.3),
  ];
}

function distributeHundred(languages) {
  if (!languages || languages.length === 0) return [];
  const top = languages.slice(0, 6);
  const otherBytes = languages.slice(6).reduce((s, l) => s + (l.bytes || 0), 0);
  const items = otherBytes > 0
    ? [...top, { name: 'Other', bytes: otherBytes, color: '#9A8F8B' }]
    : top;

  const totalBytes = items.reduce((s, l) => s + (l.bytes || 0), 0);
  if (totalBytes <= 0) return [];

  const exact = items.map((l) => (l.bytes / totalBytes) * 100);
  const floored = exact.map((v) => Math.floor(v));
  let remainder = 100 - floored.reduce((s, v) => s + v, 0);
  const order = exact
    .map((v, i) => ({ i, frac: v - floored[i] }))
    .sort((a, b) => b.frac - a.frac);

  for (let k = 0; k < order.length && remainder > 0; k++) {
    floored[order[k].i] += 1;
    remainder -= 1;
  }

  return items.map((l, i) => ({
    name: l.name,
    bytes: l.bytes,
    count: floored[i],
    percent: Number(((l.bytes / totalBytes) * 100).toFixed(1)),
  })).filter((l) => l.count > 0 || l.percent > 0);
}

function contributionLevel(count, maxCount) {
  if (count <= 0) return 0;
  if (maxCount <= 1) return 2;
  const ratio = count / maxCount;
  if (ratio > 0.72) return 4;
  if (ratio > 0.45) return 3;
  if (ratio > 0.2) return 2;
  return 1;
}

// 1. HEADER CARD (1280 x 420)
async function renderHeader({ config, theme, mode, portrait, portraitShades, fontLoader }) {
  const width = 1280;
  const height = 420;
  const name = config.name || config.username;
  const role = config.role || '';
  const location = config.location || '';
  const handle = `@${config.username}`;

  const regularChars = `${role}${location}${handle}`;
  const boldChars = `${name}${handle}GITHUB PROFILE`;
  const fontCss = await fontLoader.buildFontFaceCss({ regularChars, boldChars });

  // Left: 40x40 rounded-square face portrait
  const pCell = 7.5;
  const pGap = 1.1;
  const pStep = pCell + pGap;
  const pGridSize = portrait.size * pStep - pGap; // ~342.9
  const pOriginX = 44;
  const pOriginY = (height - pGridSize) / 2;
  const emptyColor = mode === 'light' ? portraitShades.lightEmpty : portraitShades.darkEmpty;
  const shades = mode === 'light' ? portraitShades.light : portraitShades.dark;

  const portraitRects = [];
  for (let r = 0; r < portrait.size; r++) {
    for (let c = 0; c < portrait.size; c++) {
      const level = portrait.grid[r][c];
      let fill = emptyColor;
      if (level > 0) {
        // Flip shade mapping between light and dark mode so the face always reads naturally
        fill = mode === 'light' ? shades[7 - level] : shades[level - 1];
      }
      const x = (pOriginX + c * pStep).toFixed(2);
      const y = (pOriginY + r * pStep).toFixed(2);
      const band = Math.min(7, Math.floor((r + c) / 10));
      const cls = level > 0 ? `sq pf pf-${band}` : 'sq';
      const opacity = level > 0 ? '1' : mode === 'light' ? '0.62' : '0.52';
      portraitRects.push(
        `<rect class="${cls}" x="${x}" y="${y}" width="${pCell}" height="${pCell}" rx="1.9" fill="${fill}" opacity="${opacity}" />`,
      );
    }
  }

  // Right: 5x7 pixel font name on contribution square grid
  const pixel = textToPixelMatrix(name, { padX: 2, padY: 2, letterGap: 1 });
  const nameZoneX = 436;
  const nameZoneW = width - nameZoneX - 46; // 798
  const nGap = 3.2;
  const nCell = Math.min(18, (nameZoneW - (pixel.cols - 1) * nGap) / pixel.cols);
  const nStep = nCell + nGap;
  const gridW = pixel.cols * nStep - nGap;
  const gridH = pixel.rows * nStep - nGap;
  const nOriginX = nameZoneX + (nameZoneW - gridW) / 2;
  const nOriginY = 78;

  const rand = seededRand(`header-name-${name}-${mode}`);
  const litColor = mode === 'light' ? theme.squares[4] : theme.squares[4];
  const sweepColor = mode === 'light' ? '#FFB5B0' : '#FFFFFF';
  const unlitFinal = theme.squares[0];

  const nameRects = [];
  const colBuckets = 10;
  for (let r = 0; r < pixel.rows; r++) {
    for (let c = 0; c < pixel.cols; c++) {
      const isLit = pixel.matrix[r][c];
      const x = (nOriginX + c * nStep).toFixed(2);
      const y = (nOriginY + r * nStep).toFixed(2);
      const bucket = Math.min(colBuckets - 1, Math.floor((c / pixel.cols) * colBuckets));
      const randLvl = Math.floor(rand() * 3) + 1;
      const startColor = theme.squares[randLvl];
      if (isLit) {
        const inner = rand() > 0.72 ? theme.squares[3] : litColor;
        nameRects.push(
          `<rect class="sq np np-on np-c${bucket}" x="${x}" y="${y}" width="${nCell.toFixed(2)}" height="${nCell.toFixed(2)}" rx="3" fill="${inner}" style="--rcolor:${startColor}" />`,
        );
      } else {
        const dimNoise = rand() > 0.58 ? theme.squares[1] : theme.squares[0];
        nameRects.push(
          `<rect class="sq np np-off np-c${bucket}" x="${x}" y="${y}" width="${nCell.toFixed(2)}" height="${nCell.toFixed(2)}" rx="3" fill="${unlitFinal}" style="--rcolor:${dimNoise}" />`,
        );
      }
    }
  }

  // Soft sweeping shimmer overlay clipped to the pixel grid
  const sweepClipId = `hdr-sweep-${mode}`;
  const sweepRect = `<rect x="${nOriginX.toFixed(1)}" y="${nOriginY.toFixed(1)}" width="${gridW.toFixed(1)}" height="${gridH.toFixed(1)}" rx="6" />`;
  const sweepBar = `<g clip-path="url(#${sweepClipId})">
    <rect class="hdr-shimmer" x="${(nOriginX - 180).toFixed(1)}" y="${(nOriginY - 20).toFixed(1)}" width="130" height="${(gridH + 40).toFixed(1)}" fill="url(#hdr-grad-${mode})" opacity="0" />
  </g>`;

  // Metadata + Role + Location below pixel grid
  const metaY = 54;
  const roleY = nOriginY + gridH + 42;
  const roleLines = wrapText(role, 64).slice(0, 2);
  const roleSvg = roleLines
    .map(
      (line, i) =>
        `<text class="card-text hdr-meta" x="${nameZoneX}" y="${(roleY + i * 24).toFixed(1)}" font-size="16" fill="${theme.text}">${escXml(line)}</text>`,
    )
    .join('\n  ');
  const locY = roleY + roleLines.length * 24 + 12;

  const extraCss = `
${Array.from({ length: 8 }, (_, b) => `.pf-${b} { animation: pfPop 12s ease-in-out infinite; animation-delay: ${(b * 0.08).toFixed(2)}s; }`).join('\n')}
@keyframes pfPop {
  0% { opacity: 0.12; transform: scale(0.45); }
  9% { opacity: 1; transform: scale(1.04); }
  12%, 86% { opacity: 1; transform: scale(1); }
  94%, 100% { opacity: 0.12; transform: scale(0.5); }
}

${Array.from({ length: colBuckets }, (_, c) => `.np-c${c} { animation-delay: ${(c * 0.14).toFixed(2)}s; }`).join('\n')}
.np-on {
  animation: nameLit 12s ease-in-out infinite;
}
.np-off {
  animation: nameBg 12s ease-in-out infinite;
}
@keyframes nameLit {
  0%, 4% { fill: var(--rcolor); opacity: 0.85; transform: scale(0.92); }
  10% { fill: ${theme.squares[3]}; opacity: 1; transform: scale(1.08); }
  16%, 84% { fill: ${litColor}; opacity: 1; transform: scale(1); }
  91% { fill: var(--rcolor); opacity: 0.7; transform: scale(0.92); }
  100% { fill: var(--rcolor); opacity: 0.85; transform: scale(0.92); }
}
@keyframes nameBg {
  0%, 6% { fill: var(--rcolor); opacity: 0.9; }
  14%, 84% { fill: ${unlitFinal}; opacity: ${mode === 'light' ? '0.58' : '0.45'}; }
  93%, 100% { fill: var(--rcolor); opacity: 0.9; }
}
.hdr-shimmer {
  animation: sweepLight 12s ease-in-out infinite;
}
@keyframes sweepLight {
  0%, 34% { opacity: 0; transform: translateX(0px) skewX(-18deg); }
  39% { opacity: ${mode === 'light' ? '0.32' : '0.26'}; }
  54% { opacity: 0; transform: translateX(${(gridW + 280).toFixed(0)}px) skewX(-18deg); }
  100% { opacity: 0; transform: translateX(${(gridW + 280).toFixed(0)}px) skewX(-18deg); }
}
.hdr-meta {
  animation: metaFade 12s ease-in-out infinite;
}
@keyframes metaFade {
  0%, 10% { opacity: 0.15; transform: translateY(6px); }
  18%, 86% { opacity: 1; transform: translateY(0px); }
  94%, 100% { opacity: 0.15; transform: translateY(4px); }
}
`.trim();

  const defs = `
    <clipPath id="${sweepClipId}">
      ${sweepRect}
    </clipPath>
    <linearGradient id="hdr-grad-${mode}" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${sweepColor}" stop-opacity="0" />
      <stop offset="50%" stop-color="${sweepColor}" stop-opacity="1" />
      <stop offset="100%" stop-color="${sweepColor}" stop-opacity="0" />
    </linearGradient>
  `.trim();

  const body = `
  <rect x="30" y="${(pOriginY - 14).toFixed(1)}" width="${(pGridSize + 28).toFixed(1)}" height="${(pGridSize + 28).toFixed(1)}" rx="14" fill="${mode === 'light' ? '#F6EAE2' : '#1B0E0F'}" stroke="${theme.border}" stroke-width="1" />
  <g>
    ${portraitRects.join('\n    ')}
  </g>
  <line x1="406" y1="36" x2="406" y2="${height - 36}" stroke="${theme.border}" stroke-width="1" stroke-dasharray="4 5" />
  <text class="card-text hdr-meta" x="${nameZoneX}" y="${metaY}" font-size="12.5" font-weight="700" letter-spacing="1.6" fill="${theme.squares[mode === 'light' ? 3 : 4]}">GITHUB PROFILE</text>
  <text class="card-text hdr-meta" x="${width - 46}" y="${metaY}" text-anchor="end" font-size="13" fill="${theme.secondary}">${escXml(handle)}</text>
  <g>
    ${nameRects.join('\n    ')}
  </g>
  ${sweepBar}
  ${roleSvg}
  <g class="hdr-meta">
    ${renderIcon('pin', { x: nameZoneX, y: locY - 15, size: 18, color: theme.squares[mode === 'light' ? 3 : 4] })}
    <text class="card-text" x="${nameZoneX + 26}" y="${locY}" font-size="15.5" fill="${theme.secondary}">${escXml(location)}</text>
  </g>
`.trimEnd();

  return buildCardSvg({
    width,
    height,
    title: `${name} — ${role}`,
    theme,
    fontCss,
    extraCss,
    defs,
    body,
  });
}

// 2. ABOUT CARD (1280 x 310) — git log --graph
async function renderAbout({ config, theme, mode, fontLoader }) {
  const width = 1280;
  const height = 310;
  const items = config.about || [];
  const rows = items.map((item, i) => ({
    hash: shortHash(item.message),
    message: item.message,
    date: item.date || '',
    isHead: i === 0,
  }));

  const headerCmd = '$ git log --graph --oneline --decorate';
  const headTag = '(HEAD -> main)';
  const regularChars = [headerCmd, ...rows.flatMap((r) => [r.hash, r.message, r.date])].join('');
  const boldChars = [headTag, 'About', ...rows.map((r) => r.hash)].join('');
  const fontCss = await fontLoader.buildFontFaceCss({ regularChars, boldChars });

  const startY = 104;
  const rowGap = Math.min(54, (height - startY - 26) / Math.max(1, rows.length));
  const lineX = 56;
  const lineEndY = startY + (rows.length - 1) * rowGap;
  const lineLen = Math.max(1, lineEndY - startY);

  const commitEls = rows
    .map((r, i) => {
      const y = startY + i * rowGap;
      const delay = (0.35 + i * 0.45).toFixed(2);
      const nodeFill = r.isHead ? theme.squares[4] : theme.squares[3];
      const msgX = r.isHead ? 326 : 196;
      const maxMsgChars = r.isHead ? 72 : 84;
      const displayMsg = truncateText(r.message, maxMsgChars);
      return `
  <g class="gl-row" style="animation-delay:${delay}s">
    <rect class="sq" x="${lineX - 7}" y="${y - 11}" width="14" height="14" rx="3.5" fill="${nodeFill}" stroke="${theme.card}" stroke-width="2" />
    <text class="card-text" x="88" y="${y}" font-size="14.5" font-weight="700" fill="${theme.squares[mode === 'light' ? 3 : 4]}">${escXml(r.hash)}</text>
    ${r.isHead ? `<rect x="166" y="${y - 16}" width="144" height="22" rx="5" fill="${theme.squares[0]}" stroke="${theme.squares[2]}" stroke-width="1" />
    <text class="card-text" x="238" y="${y - 1}" text-anchor="middle" font-size="12" font-weight="700" fill="${theme.text}">${escXml(headTag)}</text>` : ''}
    <text class="card-text" x="${msgX}" y="${y}" font-size="14.5" fill="${theme.text}">${escXml(displayMsg)}</text>
    <rect x="${width - 108}" y="${y - 15}" width="64" height="21" rx="5" fill="${theme.squares[0]}" />
    <text class="card-text" x="${width - 76}" y="${y - 0.5}" text-anchor="middle" font-size="12" fill="${theme.secondary}">${escXml(r.date)}</text>
  </g>`.trimEnd();
    })
    .join('\n');

  const extraCss = `
.gl-line {
  stroke-dasharray: ${lineLen.toFixed(1)};
  stroke-dashoffset: 0;
  animation: drawBranch 12s ease-in-out infinite;
}
@keyframes drawBranch {
  0% { stroke-dashoffset: ${lineLen.toFixed(1)}; }
  22%, 86% { stroke-dashoffset: 0; }
  94%, 100% { stroke-dashoffset: ${lineLen.toFixed(1)}; }
}
.gl-row {
  animation: rowPop 12s ease-in-out infinite;
}
@keyframes rowPop {
  0%, 3% { opacity: 0; transform: translateX(-10px); }
  11%, 86% { opacity: 1; transform: translateX(0px); }
  94%, 100% { opacity: 0; transform: translateX(-8px); }
}
`.trim();

  const body = `
  <rect x="0" y="0" width="${width}" height="46" rx="16" fill="${mode === 'light' ? '#F6EAE2' : '#1B0E0F'}" />
  <rect x="0" y="28" width="${width}" height="18" fill="${mode === 'light' ? '#F6EAE2' : '#1B0E0F'}" />
  <line x1="0" y1="46" x2="${width}" y2="46" stroke="${theme.border}" stroke-width="1" />
  <rect x="24" y="17" width="11" height="11" rx="2.5" fill="${theme.squares[3]}" />
  <rect x="41" y="17" width="11" height="11" rx="2.5" fill="${theme.squares[2]}" />
  <rect x="58" y="17" width="11" height="11" rx="2.5" fill="${theme.squares[1]}" />
  <text class="card-text" x="84" y="27.5" font-size="13" fill="${theme.secondary}">${escXml(headerCmd)}</text>
  <text class="card-text" x="${width - 34}" y="27.5" text-anchor="end" font-size="12.5" font-weight="700" fill="${theme.text}">About</text>
  <line class="gl-line" x1="${lineX}" y1="${startY - 4}" x2="${lineX}" y2="${lineEndY - 4}" stroke="${theme.squares[2]}" stroke-width="3" stroke-linecap="round" />
${commitEls}
`.trimEnd();

  return buildCardSvg({
    width,
    height,
    title: `About ${config.name} — git log`,
    theme,
    fontCss,
    extraCss,
    body,
  });
}

// 3. STACK CARD (1280 x 260) — 8 square tiles per row
async function renderStack({ config, theme, mode, fontLoader }) {
  const width = 1280;
  const cols = 8;
  const stack = config.stack || [];
  const rowsCount = Math.max(1, Math.ceil(stack.length / cols));
  const padX = 44;
  const gap = 16;
  const tileW = (width - padX * 2 - gap * (cols - 1)) / cols; // ~135
  const tileH = 128;
  const gridTop = 82;
  const height = gridTop + rowsCount * tileH + (rowsCount - 1) * gap + 42;

  const title = 'Stack';
  const subtitle = `${stack.length} tools & platforms`;
  const boldChars = `${title}${stack.map((s) => s.name).join('')}`;
  const regularChars = `${subtitle}`;
  const fontCss = await fontLoader.buildFontFaceCss({ regularChars, boldChars });

  const totalSlots = rowsCount * cols;
  const tiles = [];
  for (let i = 0; i < totalSlots; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const x = padX + c * (tileW + gap);
    const y = gridTop + r * (tileH + gap);
    const delay = (i * 0.14).toFixed(2);
    const item = stack[i];

    if (item) {
      tiles.push(`
  <g class="sq stk-tile" style="animation-delay:${delay}s">
    <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${tileW.toFixed(1)}" height="${tileH}" rx="12" fill="${mode === 'light' ? '#FFFFFF' : '#1D0F10'}" stroke="${theme.border}" stroke-width="1.5" />
    <rect x="${(x + 10).toFixed(1)}" y="${(y + 10).toFixed(1)}" width="8" height="8" rx="2" fill="${theme.squares[(i % 3) + 2]}" />
    ${renderIcon(item.icon, { x: Number((x + tileW / 2 - 20).toFixed(1)), y: y + 28, size: 40, color: theme.text })}
    <text class="card-text" x="${(x + tileW / 2).toFixed(1)}" y="${y + 98}" text-anchor="middle" font-size="13" font-weight="700" fill="${theme.text}">${escXml(item.name)}</text>
  </g>`.trimEnd());
    } else {
      tiles.push(`
  <g class="sq stk-empty" style="animation-delay:${delay}s">
    <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${tileW.toFixed(1)}" height="${tileH}" rx="12" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1.2" stroke-dasharray="4 4" opacity="0.65" />
    <rect x="${(x + tileW / 2 - 6).toFixed(1)}" y="${(y + tileH / 2 - 6).toFixed(1)}" width="12" height="12" rx="3" fill="${theme.squares[1]}" opacity="0.45" />
  </g>`.trimEnd());
    }
  }

  const extraCss = `
.stk-tile {
  animation: tileFlip 11s ease-in-out infinite;
}
@keyframes tileFlip {
  0%, 3% { opacity: 0; transform: scaleX(0.08); }
  11%, 86% { opacity: 1; transform: scaleX(1); }
  94%, 100% { opacity: 0; transform: scaleX(0.08); }
}
.stk-empty {
  animation: emptyPop 11s ease-in-out infinite;
}
@keyframes emptyPop {
  0%, 4% { opacity: 0; transform: scale(0.88); }
  14%, 86% { opacity: 1; transform: scale(1); }
  94%, 100% { opacity: 0; transform: scale(0.9); }
}
`.trim();

  const body = `
  <rect x="44" y="32" width="12" height="12" rx="3" fill="${theme.squares[3]}" />
  <text class="card-text" x="66" y="43" font-size="18" font-weight="700" fill="${theme.text}">${title}</text>
  <text class="card-text" x="${width - 44}" y="43" text-anchor="end" font-size="13" fill="${theme.secondary}">${escXml(subtitle)}</text>
${tiles.join('\n')}
`.trimEnd();

  return buildCardSvg({
    width,
    height,
    title: `Stack — ${stack.map((s) => s.name).join(', ')}`,
    theme,
    fontCss,
    extraCss,
    body,
  });
}

// 4. STATS CARD (630 x 340) — half width, log-scaled stacked block towers
async function renderStats({ data, theme, mode, fontLoader }) {
  const width = 630;
  const height = 340;
  const s = data.stats;
  const cols = [
    { label: 'Commits', value: s.commits ?? 0 },
    { label: 'PRs', value: s.prs ?? 0 },
    { label: 'Issues', value: s.issues ?? 0 },
    { label: 'Stars', value: s.stars ?? 0 },
    { label: 'Repos', value: s.repos ?? 0 },
  ];
  const followersText = `${s.followers ?? 0} followers`;
  const maxVal = Math.max(1, ...cols.map((c) => c.value));
  const maxBlocks = 9;
  const blockH = 14;
  const blockGap = 5;
  const blockStep = blockH + blockGap;
  const blockW = 68;
  const baseBottomY = 278;
  const colSpan = (width - 76) / cols.length;

  const badge = data.isSampleData ? renderSampleBadge({ x: width - 126, y: 24, theme }) : null;
  const title = 'Stats';
  const note = 'log scale';
  const boldChars = `${title}${cols.map((c) => String(c.value)).join('')}${badge ? badge.text : ''}`;
  const regularChars = `${followersText} · ${note}${cols.map((c) => c.label).join('')}`;
  const fontCss = await fontLoader.buildFontFaceCss({ regularChars, boldChars });

  const blockEls = [];
  const labelEls = [];
  cols.forEach((col, ci) => {
    const cx = 38 + colSpan * ci + colSpan / 2;
    const x = cx - blockW / 2;
    let blocks = 0;
    if (col.value > 0) {
      const scaled = Math.log10(col.value + 1) / Math.log10(maxVal + 1);
      blocks = Math.max(1, Math.min(maxBlocks, Math.round(scaled * maxBlocks)));
    }

    // Subtle empty column guide slots
    for (let b = 0; b < maxBlocks; b++) {
      const by = baseBottomY - (b + 1) * blockStep + blockGap;
      blockEls.push(
        `<rect x="${x.toFixed(1)}" y="${by.toFixed(1)}" width="${blockW}" height="${blockH}" rx="3.5" fill="${theme.squares[0]}" opacity="${mode === 'light' ? '0.42' : '0.32'}" />`,
      );
    }

    // Stacked filled blocks dropping in bottom-to-top
    for (let b = 0; b < blocks; b++) {
      const by = baseBottomY - (b + 1) * blockStep + blockGap;
      const shadeIdx = Math.min(4, 1 + Math.floor((b / Math.max(1, maxBlocks - 1)) * 3.9));
      const delay = (ci * 0.16 + b * 0.08).toFixed(2);
      blockEls.push(
        `<rect class="sq st-blk" x="${x.toFixed(1)}" y="${by.toFixed(1)}" width="${blockW}" height="${blockH}" rx="3.5" fill="${theme.squares[shadeIdx]}" style="animation-delay:${delay}s" />`,
      );
    }

    const valY = baseBottomY - blocks * blockStep - 8;
    const valDelay = (ci * 0.16 + blocks * 0.08 + 0.12).toFixed(2);
    labelEls.push(
      `<text class="card-text st-val" x="${cx.toFixed(1)}" y="${valY.toFixed(1)}" text-anchor="middle" font-size="16" font-weight="700" fill="${theme.text}" style="animation-delay:${valDelay}s">${escXml(col.value)}</text>`,
      `<text class="card-text" x="${cx.toFixed(1)}" y="${baseBottomY + 26}" text-anchor="middle" font-size="12.5" fill="${theme.secondary}">${escXml(col.label)}</text>`,
    );
  });

  const extraCss = `
.st-blk {
  animation: blockDrop 12s cubic-bezier(0.22, 1, 0.36, 1) infinite;
}
@keyframes blockDrop {
  0%, 3% { opacity: 0; transform: translateY(-28px); }
  12%, 86% { opacity: 1; transform: translateY(0px); }
  94%, 100% { opacity: 0; transform: translateY(10px); }
}
.st-val {
  animation: valPop 12s ease-in-out infinite;
}
@keyframes valPop {
  0%, 6% { opacity: 0; transform: translateY(-6px); }
  15%, 86% { opacity: 1; transform: translateY(0px); }
  94%, 100% { opacity: 0; transform: translateY(-4px); }
}
`.trim();

  const body = `
  <rect x="28" y="29" width="12" height="12" rx="3" fill="${theme.squares[3]}" />
  <text class="card-text" x="50" y="40" font-size="18" font-weight="700" fill="${theme.text}">${title}</text>
  <text class="card-text" x="122" y="40" font-size="12" fill="${theme.secondary}">${escXml(followersText)} · ${note}</text>
  ${badge ? badge.svg : ''}
  <line x1="28" y1="${baseBottomY + 5}" x2="${width - 28}" y2="${baseBottomY + 5}" stroke="${theme.border}" stroke-width="1.2" />
  <g>
    ${blockEls.join('\n    ')}
  </g>
  <g>
    ${labelEls.join('\n    ')}
  </g>
`.trimEnd();

  return buildCardSvg({
    width,
    height,
    title: `GitHub Stats — ${cols.map((c) => `${c.label}: ${c.value}`).join(', ')}`,
    theme,
    fontCss,
    extraCss,
    body,
  });
}

// 5. LANGUAGES CARD (630 x 340) — half width, 10x10 grid (1 square = 1%)
async function renderLanguages({ data, theme, mode, fontLoader }) {
  const width = 630;
  const height = 340;
  const distributed = distributeHundred(data.languages || []);
  const palette = getLangPalette(theme, mode);
  const badge = data.isSampleData ? renderSampleBadge({ x: width - 126, y: 24, theme }) : null;

  const title = 'Languages';
  const emptyMsg = 'No public language data yet';
  const subtitle = distributed.length > 0 ? '1 square = 1%' : 'public repos';
  const boldChars = `${title}${distributed.map((l) => `${l.percent}%`).join('')}${badge ? badge.text : ''}`;
  const regularChars = `${subtitle}${emptyMsg}${distributed.map((l) => l.name).join('')}`;
  const fontCss = await fontLoader.buildFontFaceCss({ regularChars, boldChars });

  const cell = 19.5;
  const gap = 3.5;
  const step = cell + gap;
  const gridX = 32;
  const gridY = 76;

  // Build 100 cell colors in reading order
  const colors100 = [];
  distributed.forEach((lang, idx) => {
    const c = palette[idx % palette.length];
    for (let k = 0; k < lang.count; k++) colors100.push(c);
  });
  while (colors100.length < 100) colors100.push(theme.squares[0]);

  const squares = [];
  for (let i = 0; i < 100; i++) {
    const r = Math.floor(i / 10);
    const c = i % 10;
    const x = gridX + c * step;
    const y = gridY + r * step;
    const fill = colors100[i];
    const isEmpty = distributed.length === 0;
    const delay = ((i % 10) * 0.06 + r * 0.1).toFixed(2);
    squares.push(
      `<rect class="sq lg-sq" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${cell}" height="${cell}" rx="4" fill="${fill}" opacity="${isEmpty ? '0.65' : '1'}" style="animation-delay:${delay}s" />`,
    );
  }

  // Legend on the right
  const legX = 294;
  let legendSvg = '';
  if (distributed.length === 0) {
    legendSvg = `<text class="card-text" x="${legX}" y="182" font-size="14" fill="${theme.secondary}">${escXml(emptyMsg)}</text>`;
  } else {
    const rowH = Math.min(34, 210 / distributed.length);
    const legStartY = 92 + Math.max(0, (210 - rowH * distributed.length) / 2);
    legendSvg = distributed
      .map((lang, idx) => {
        const y = legStartY + idx * rowH;
        const c = palette[idx % palette.length];
        const delay = (0.35 + idx * 0.18).toFixed(2);
        return `
    <g class="lg-row" style="animation-delay:${delay}s">
      <rect x="${legX}" y="${y - 12}" width="14" height="14" rx="3.5" fill="${c}" />
      <text class="card-text" x="${legX + 24}" y="${y}" font-size="14" fill="${theme.text}">${escXml(truncateText(lang.name, 16))}</text>
      <text class="card-text" x="${width - 34}" y="${y}" text-anchor="end" font-size="13.5" font-weight="700" fill="${theme.text}">${lang.percent}%</text>
      <line x1="${legX}" y1="${y + 10}" x2="${width - 34}" y2="${y + 10}" stroke="${theme.border}" stroke-width="0.8" opacity="0.6" />
    </g>`.trimEnd();
      })
      .join('\n');
  }

  const extraCss = `
.lg-sq {
  animation: lgPop 12s ease-in-out infinite;
}
@keyframes lgPop {
  0%, 2% { opacity: 0.1; transform: scale(0.45); }
  10%, 86% { opacity: 1; transform: scale(1); }
  94%, 100% { opacity: 0.1; transform: scale(0.5); }
}
.lg-row {
  animation: lgFade 12s ease-in-out infinite;
}
@keyframes lgFade {
  0%, 4% { opacity: 0; transform: translateX(8px); }
  13%, 86% { opacity: 1; transform: translateX(0px); }
  94%, 100% { opacity: 0; transform: translateX(6px); }
}
`.trim();

  const body = `
  <rect x="28" y="29" width="12" height="12" rx="3" fill="${theme.squares[3]}" />
  <text class="card-text" x="50" y="40" font-size="18" font-weight="700" fill="${theme.text}">${title}</text>
  <text class="card-text" x="166" y="40" font-size="12" fill="${theme.secondary}">${escXml(subtitle)}</text>
  ${badge ? badge.svg : ''}
  <g>
    ${squares.join('\n    ')}
  </g>
${legendSvg}
`.trimEnd();

  return buildCardSvg({
    width,
    height,
    title: `Languages — ${distributed.map((l) => `${l.name} ${l.percent}%`).join(', ') || emptyMsg}`,
    theme,
    fontCss,
    extraCss,
    body,
  });
}

// 6. STREAK CARD (1280 x 300) — full-year graph + longest streak ripple + stats
async function renderStreak({ data, theme, mode, fontLoader }) {
  const width = 1280;
  const height = 300;
  const badge = data.isSampleData ? renderSampleBadge({ x: width - 134, y: 24, theme }) : null;

  const calendar = [...(data.calendar || [])].sort((a, b) => a.date.localeCompare(b.date));
  const maxCount = Math.max(0, ...calendar.map((d) => d.count));
  const ls = data.longestStreak || { count: 0, start: null, end: null };
  const cs = data.currentStreak || { count: 0, start: null, end: null };

  const totalLabel = 'Total contributions';
  const currentLabel = 'Current streak';
  const longestLabel = 'Longest streak';
  const totalVal = String(data.totalContributions ?? 0);
  const currentVal = `${cs.count} day${cs.count === 1 ? '' : 's'}`;
  const longestVal = `${ls.count} day${ls.count === 1 ? '' : 's'}`;
  const currentDates = cs.count > 0 ? `${fmtDateShort(cs.start)} – ${fmtDateShort(cs.end)}` : 'No active streak';
  const longestDates = ls.count > 0 ? `${fmtDateShort(ls.start)} – ${fmtDateWithYear(ls.end)}` : 'No streak yet';

  const title = 'Activity & Streak';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const boldChars = `${title}${totalVal}${currentVal}${longestVal}${badge ? badge.text : ''}`;
  const regularChars = `${totalLabel}${currentLabel}${longestLabel}${currentDates}${longestDates}${months.join('')}past 12 monthsLessMore`;
  const fontCss = await fontLoader.buildFontFaceCss({ regularChars, boldChars });

  // Organize days into weeks aligned to weekday 0..6 (up to 53 cols)
  const weeks = [];
  let currentWeek = Array(7).fill(null);
  calendar.forEach((day, idx) => {
    const wd = day.weekday ?? new Date(`${day.date}T00:00:00Z`).getUTCDay();
    if (idx > 0 && wd === 0) {
      weeks.push(currentWeek);
      currentWeek = Array(7).fill(null);
    }
    currentWeek[wd] = day;
  });
  if (currentWeek.some(Boolean)) weeks.push(currentWeek);
  const trimmedWeeks = weeks.slice(-53);

  const cell = 13.5;
  const gap = 3.2;
  const step = cell + gap;
  const gX = 40;
  const gY = 98;
  const streakHighlightColor = mode === 'light' ? '#700509' : '#FFFFFF';
  const streakRingColor = mode === 'light' ? theme.squares[4] : theme.squares[4];

  // Track month labels
  const monthLabels = [];
  let lastMonth = -1;
  trimmedWeeks.forEach((week, wi) => {
    const first = week.find(Boolean);
    if (!first) return;
    const m = new Date(`${first.date}T00:00:00Z`).getUTCMonth();
    if (m !== lastMonth) {
      lastMonth = m;
      monthLabels.push(
        `<text class="card-text" x="${(gX + wi * step).toFixed(1)}" y="${gY - 10}" font-size="11" fill="${theme.secondary}">${months[m]}</text>`,
      );
    }
  });

  // Identify longest-streak day order
  const lsOrder = new Map();
  let orderCounter = 0;
  if (ls.count > 0 && ls.start && ls.end) {
    for (const day of calendar) {
      if (day.date >= ls.start && day.date <= ls.end) {
        lsOrder.set(day.date, orderCounter++);
      }
    }
  }

  const dayRects = [];
  trimmedWeeks.forEach((week, wi) => {
    const weekBucket = Math.min(12, Math.floor((wi / Math.max(1, trimmedWeeks.length)) * 13));
    for (let wd = 0; wd < 7; wd++) {
      const day = week[wd];
      const x = (gX + wi * step).toFixed(1);
      const y = (gY + wd * step).toFixed(1);
      if (!day) continue;
      const lvl = contributionLevel(day.count, maxCount);
      const fill = theme.squares[lvl];
      const lsIdx = lsOrder.get(day.date);

      if (lsIdx !== undefined) {
        const sDelay = (2.1 + lsIdx * 0.12).toFixed(2);
        dayRects.push(
          `<rect class="sq sk-ls" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2.8" fill="${streakRingColor}" stroke="${streakHighlightColor}" stroke-width="1.35" style="animation-delay:${sDelay}s;--base-fill:${fill}" />`,
        );
      } else {
        dayRects.push(
          `<rect class="sq sk-day sk-w${weekBucket}" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2.8" fill="${fill}" />`,
        );
      }
    }
  });

  // Legend row under heatmap
  const legY = gY + 7 * step + 18;
  const legend = `
    <text class="card-text" x="${gX}" y="${legY + 10}" font-size="11" fill="${theme.secondary}">Less</text>
    ${theme.squares.map((c, i) => `<rect x="${gX + 34 + i * 16}" y="${legY}" width="11.5" height="11.5" rx="2.5" fill="${c}" />`).join('\n    ')}
    <text class="card-text" x="${gX + 34 + 5 * 16 + 4}" y="${legY + 10}" font-size="11" fill="${theme.secondary}">More</text>
    <rect x="${gX + 200}" y="${legY}" width="11.5" height="11.5" rx="2.5" fill="${streakRingColor}" stroke="${streakHighlightColor}" stroke-width="1.2" />
    <text class="card-text" x="${gX + 218}" y="${legY + 10}" font-size="11" fill="${theme.secondary}">Longest streak</text>
  `.trim();

  // Right stats column
  const panelX = 958;
  const panelW = width - panelX - 36;
  const statBlocks = [
    { label: totalLabel, value: totalVal, sub: 'past 12 months', accent: theme.squares[2] },
    { label: currentLabel, value: currentVal, sub: currentDates, accent: theme.squares[3] },
    { label: longestLabel, value: longestVal, sub: longestDates, accent: theme.squares[4] },
  ];
  const statSvg = statBlocks
    .map((b, i) => {
      const y = 72 + i * 68;
      const delay = (0.6 + i * 0.28).toFixed(2);
      return `
  <g class="sk-stat" style="animation-delay:${delay}s">
    <rect x="${panelX}" y="${y}" width="${panelW}" height="58" rx="10" fill="${mode === 'light' ? '#FFFFFF' : '#1D0F10'}" stroke="${theme.border}" stroke-width="1.2" />
    <rect x="${panelX}" y="${y + 10}" width="4.5" height="38" rx="2.2" fill="${b.accent}" />
    <text class="card-text" x="${panelX + 18}" y="${y + 22}" font-size="11.5" fill="${theme.secondary}">${escXml(b.label)}</text>
    <text class="card-text" x="${panelX + 18}" y="${y + 44}" font-size="19" font-weight="700" fill="${theme.text}">${escXml(b.value)}</text>
    <text class="card-text" x="${panelX + panelW - 14}" y="${y + 43}" text-anchor="end" font-size="10.5" fill="${theme.secondary}">${escXml(b.sub)}</text>
  </g>`.trimEnd();
    })
    .join('\n');

  const extraCss = `
${Array.from({ length: 13 }, (_, w) => `.sk-w${w} { animation-delay: ${(w * 0.08).toFixed(2)}s; }`).join('\n')}
.sk-day {
  animation: dayIn 13s ease-in-out infinite;
}
@keyframes dayIn {
  0%, 2% { opacity: 0.1; transform: scale(0.45); }
  10%, 87% { opacity: 1; transform: scale(1); }
  94%, 100% { opacity: 0.1; transform: scale(0.5); }
}
.sk-ls {
  animation: streakPulse 13s ease-in-out infinite;
}
@keyframes streakPulse {
  0%, 10% { fill: var(--base-fill); stroke-opacity: 0; transform: scale(0.9); }
  18% { fill: ${streakRingColor}; stroke-opacity: 1; transform: scale(1.22); }
  23%, 87% { fill: ${streakRingColor}; stroke-opacity: 1; transform: scale(1); }
  94%, 100% { fill: var(--base-fill); stroke-opacity: 0; transform: scale(0.85); }
}
.sk-stat {
  animation: statIn 13s ease-in-out infinite;
}
@keyframes statIn {
  0%, 5% { opacity: 0; transform: translateX(10px); }
  14%, 87% { opacity: 1; transform: translateX(0px); }
  94%, 100% { opacity: 0; transform: translateX(8px); }
}
`.trim();

  const body = `
  <rect x="40" y="29" width="12" height="12" rx="3" fill="${theme.squares[3]}" />
  <text class="card-text" x="62" y="40" font-size="18" font-weight="700" fill="${theme.text}">${escXml(title)}</text>
  ${badge ? badge.svg : ''}
  <line x1="936" y1="68" x2="936" y2="${height - 28}" stroke="${theme.border}" stroke-width="1" stroke-dasharray="4 5" />
  <g>${monthLabels.join('')}</g>
  <g>
    ${dayRects.join('\n    ')}
  </g>
  ${legend}
${statSvg}
`.trimEnd();

  return buildCardSvg({
    width,
    height,
    title: `Activity & Streak — ${totalVal} contributions, longest streak ${longestVal}`,
    theme,
    fontCss,
    extraCss,
    body,
  });
}

// 7a. PROJECTS HEADING CARD (1280 x 84)
async function renderProjectsHeading({ config, theme, fontLoader }) {
  const width = 1280;
  const height = 84;
  const title = 'Projects';
  const sub = `${(config.projects || []).length} selected repositories & builds`;
  const fontCss = await fontLoader.buildFontFaceCss({ regularChars: sub, boldChars: title });

  const squares = Array.from({ length: 14 }, (_, i) => {
    const shade = theme.squares[Math.min(4, (i % 5))];
    return `<rect class="sq ph-sq" x="${width - 44 - (14 - i) * 18}" y="35" width="13" height="13" rx="3" fill="${shade}" style="animation-delay:${(i * 0.08).toFixed(2)}s" />`;
  }).join('\n  ');

  const extraCss = `
.ph-sq {
  animation: phPop 11s ease-in-out infinite;
}
@keyframes phPop {
  0%, 3% { opacity: 0.15; transform: scale(0.45); }
  12%, 86% { opacity: 1; transform: scale(1); }
  94%, 100% { opacity: 0.15; transform: scale(0.5); }
}
`.trim();

  const body = `
  <rect x="34" y="34" width="15" height="15" rx="4" fill="${theme.squares[3]}" />
  <text class="card-text" x="62" y="48" font-size="22" font-weight="700" fill="${theme.text}">${title}</text>
  <text class="card-text" x="190" y="47" font-size="13.5" fill="${theme.secondary}">${escXml(sub)}</text>
  ${squares}
`.trimEnd();

  return buildCardSvg({
    width,
    height,
    title: 'Projects',
    theme,
    fontCss,
    extraCss,
    body,
  });
}

// 7b. PROJECT CARD (630 x 220) — half width
async function renderProjectCard({ project, index, theme, mode, fontLoader }) {
  const width = 630;
  const height = 220;
  const descLines = wrapText(project.description || '', 50).slice(0, 2);
  const tags = (project.tags || []).slice(0, 4);
  const dur = 11 + (index % 3); // 11s, 12s, 13s

  const boldChars = `${project.name}`;
  const regularChars = `${descLines.join('')}${project.language || ''}${tags.join('')}↗`;
  const fontCss = await fontLoader.buildFontFaceCss({ regularChars, boldChars });

  // Corner 3x3 decorative square motif
  const rand = seededRand(`proj-${project.name}`);
  const cornerSq = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const lvl = 1 + Math.floor(rand() * 4);
      const delay = (0.12 * (r + c)).toFixed(2);
      cornerSq.push(
        `<rect class="sq pr-sq" x="${width - 68 + c * 14}" y="${22 + r * 14}" width="10.5" height="10.5" rx="2.5" fill="${theme.squares[lvl]}" opacity="${r + c === 0 ? '0.4' : '0.95'}" style="animation-delay:${delay}s" />`,
      );
    }
  }

  // Tags rendered bottom-right
  let tagX = width - 30;
  const tagEls = [...tags]
    .reverse()
    .map((tag, i) => {
      const tw = Math.max(54, tag.length * 7.8 + 20);
      tagX -= tw;
      const el = `<g class="pr-item" style="animation-delay:${(0.35 + i * 0.1).toFixed(2)}s">
    <rect x="${tagX.toFixed(1)}" y="160" width="${tw.toFixed(1)}" height="26" rx="7" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1" />
    <text class="card-text" x="${(tagX + tw / 2).toFixed(1)}" y="177" text-anchor="middle" font-size="11.5" fill="${theme.text}">${escXml(tag)}</text>
  </g>`;
      tagX -= 8;
      return el;
    })
    .reverse()
    .join('\n  ');

  const extraCss = `
.pr-sq {
  animation: prPop ${dur}s ease-in-out infinite;
}
@keyframes prPop {
  0%, 3% { opacity: 0.12; transform: scale(0.45); }
  12%, 86% { opacity: 1; transform: scale(1); }
  94%, 100% { opacity: 0.12; transform: scale(0.5); }
}
.pr-item {
  animation: prFade ${dur}s ease-in-out infinite;
}
@keyframes prFade {
  0%, 4% { opacity: 0; transform: translateY(6px); }
  14%, 86% { opacity: 1; transform: translateY(0px); }
  94%, 100% { opacity: 0; transform: translateY(4px); }
}
`.trim();

  const body = `
  <rect x="30" y="28" width="12" height="12" rx="3" fill="${theme.squares[3]}" />
  <text class="card-text pr-item" x="52" y="40" font-size="20" font-weight="700" fill="${theme.text}">${escXml(project.name)}</text>
  <g>${cornerSq.join('')}</g>
  ${descLines.map((l, i) => `<text class="card-text pr-item" x="30" y="${84 + i * 24}" font-size="14" fill="${theme.secondary}" style="animation-delay:${(0.15 + i * 0.12).toFixed(2)}s">${escXml(l)}</text>`).join('\n  ')}
  <line x1="30" y1="142" x2="${width - 30}" y2="142" stroke="${theme.border}" stroke-width="1" />
  <g class="pr-item" style="animation-delay:0.25s">
    <circle cx="38" cy="173" r="6" fill="${project.languageColor || theme.squares[3]}" />
    <text class="card-text" x="52" y="177.5" font-size="13" fill="${theme.text}">${escXml(project.language || 'Code')}</text>
  </g>
  ${tagEls}
`.trimEnd();

  return buildCardSvg({
    width,
    height,
    title: `${project.name} — ${project.description}`,
    theme,
    fontCss,
    extraCss,
    body,
  });
}

// 8. LINK BUTTON CARD (300 x 110)
async function renderLinkCard({ link, index, theme, mode, fontLoader }) {
  const width = 300;
  const height = 110;
  const dur = 10 + (index % 3); // 10s, 11s, 12s
  const boldChars = `${link.label}`;
  const regularChars = `${link.handle || ''}`;
  const fontCss = await fontLoader.buildFontFaceCss({ regularChars, boldChars });

  const bars = Array.from({ length: 10 }, (_, i) => {
    const shade = theme.squares[i % 5 === 0 ? 1 : Math.min(4, 1 + Math.floor(i / 2.5))];
    return `<rect class="sq lk-sq" x="${22 + i * 26}" y="86" width="20" height="7" rx="2.5" fill="${shade}" style="animation-delay:${(i * 0.08).toFixed(2)}s" />`;
  }).join('\n  ');

  const extraCss = `
.lk-sq {
  animation: lkFill ${dur}s ease-in-out infinite;
}
@keyframes lkFill {
  0%, 3% { opacity: 0.16; transform: scaleX(0.35); }
  12%, 86% { opacity: 1; transform: scaleX(1); }
  94%, 100% { opacity: 0.16; transform: scaleX(0.4); }
}
.lk-ico {
  animation: lkPop ${dur}s ease-in-out infinite;
}
@keyframes lkPop {
  0%, 4% { opacity: 0.25; transform: scale(0.8); }
  13%, 86% { opacity: 1; transform: scale(1); }
  94%, 100% { opacity: 0.25; transform: scale(0.85); }
}
`.trim();

  const body = `
  <rect x="20" y="20" width="52" height="52" rx="12" fill="${mode === 'light' ? '#FFFFFF' : '#1D0F10'}" stroke="${theme.border}" stroke-width="1.2" />
  <g class="sq lk-ico">
    ${renderIcon(link.icon, { x: 32, y: 32, size: 28, color: theme.text })}
  </g>
  <text class="card-text" x="86" y="42" font-size="18" font-weight="700" fill="${theme.text}">${escXml(link.label)}</text>
  <text class="card-text" x="86" y="63" font-size="12.5" fill="${theme.secondary}">${escXml(truncateText(link.handle || '', 21))}</text>
  ${bars}
`.trimEnd();

  return buildCardSvg({
    width,
    height,
    title: `${link.label} (${link.handle})`,
    theme,
    fontCss,
    extraCss,
    body,
    radius: 14,
  });
}

// 9. FOOTER CARD (1280 x 130) — git push origin main + square bar + Everything up-to-date
async function renderFooter({ config, theme, fontLoader }) {
  const width = 1280;
  const height = 130;
  const cmd = '$ git push origin main';
  const doneMsg = 'Everything up-to-date';
  const credit = `github.com/${config.username}`;
  const boldChars = `${cmd}${doneMsg}`;
  const regularChars = `${credit}`;
  const fontCss = await fontLoader.buildFontFaceCss({ regularChars, boldChars });

  const totalBars = 48;
  const barW = 20.5;
  const barGap = 4.6;
  const startX = 40;
  const barY = 60;

  const rects = Array.from({ length: totalBars }, (_, i) => {
    const shade = theme.squares[Math.min(4, 1 + Math.floor((i / (totalBars - 1)) * 3.8))];
    const delay = (0.045 * i).toFixed(3);
    return `<rect class="sq ft-sq" x="${(startX + i * (barW + barGap)).toFixed(1)}" y="${barY}" width="${barW}" height="18" rx="4" fill="${shade}" style="animation-delay:${delay}s" />`;
  }).join('\n  ');

  const extraCss = `
.ft-sq {
  animation: ftBar 11s ease-in-out infinite;
}
@keyframes ftBar {
  0%, 3% { fill: ${theme.squares[0]}; opacity: 0.45; transform: scale(0.75); }
  12%, 86% { opacity: 1; transform: scale(1); }
  94%, 100% { fill: ${theme.squares[0]}; opacity: 0.45; transform: scale(0.8); }
}
.ft-done {
  animation: ftDone 11s ease-in-out infinite;
}
@keyframes ftDone {
  0%, 24% { opacity: 0; transform: translateY(4px); }
  32%, 86% { opacity: 1; transform: translateY(0px); }
  94%, 100% { opacity: 0; transform: translateY(3px); }
}
`.trim();

  const body = `
  <text class="card-text" x="40" y="42" font-size="16" font-weight="700" fill="${theme.text}">${escXml(cmd)}</text>
  <text class="card-text" x="${width - 40}" y="42" text-anchor="end" font-size="13" fill="${theme.secondary}">${escXml(credit)}</text>
  ${rects}
  <rect class="ft-done" x="40" y="96" width="10" height="10" rx="2.5" fill="${theme.squares[4]}" />
  <text class="card-text ft-done" x="58" y="105.5" font-size="14" font-weight="700" fill="${theme.text}">${escXml(doneMsg)}</text>
`.trimEnd();

  return buildCardSvg({
    width,
    height,
    title: 'git push origin main — Everything up-to-date',
    theme,
    fontCss,
    extraCss,
    body,
  });
}

function pictureTag(name, alt, widthAttr) {
  return `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg" /><img alt="${escXml(alt)}" src="profile/cards/${name}-light.svg" width="${widthAttr}" /></picture>`;
}

function buildReadme(config) {
  const projects = config.projects || [];
  const links = config.links || [];

  const projectRows = [];
  for (let i = 0; i < projects.length; i += 2) {
    const pair = projects.slice(i, i + 2).map((p, off) => {
      const idx = i + off + 1;
      return `  <a href="${p.url}">${pictureTag(`project-${idx}`, `${p.name} — ${p.description}`, '49%')}</a>`;
    });
    projectRows.push(`<p align="center">\n${pair.join('\n')}\n</p>`);
  }

  const linkRow = links
    .map((l, i) => `  <a href="${l.url}">${pictureTag(`link-${i + 1}`, `${l.label} (${l.handle})`, '23%')}</a>`)
    .join('\n');

  return `<p align="center">
  ${pictureTag('header', `${config.name} — ${config.role}`, '100%')}
</p>

<p align="center">
  ${pictureTag('about', `About ${config.name} as a git log graph`, '100%')}
</p>

<p align="center">
  ${pictureTag('stack', `${config.name}'s stack and tools`, '100%')}
</p>

<p align="center">
  ${pictureTag('stats', `${config.username}'s GitHub stats`, '49%')}
  ${pictureTag('languages', `${config.username}'s top languages`, '49%')}
</p>

<p align="center">
  ${pictureTag('streak', `${config.username}'s contribution graph and streak`, '100%')}
</p>

<p align="center">
  ${pictureTag('projects-heading', 'Projects section heading', '100%')}
</p>

${projectRows.join('\n\n')}

<p align="center">
${linkRow}
</p>

<p align="center">
  ${pictureTag('footer', 'git push origin main — Everything up-to-date', '100%')}
</p>
`;
}

async function main() {
  const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
  const data = await loadGithubData(config.username);
  const fontLoader = createFontLoader(FONTS_DIR);

  const avatarPath = path.resolve(ROOT, config.avatar.path);
  const portrait = await generatePortraitGrid(avatarPath, config.avatar.crop);
  const portraitShades = buildPortraitShades(config.colors);

  await fs.mkdir(CARDS_DIR, { recursive: true });

  const jobs = [
    { name: 'header', fn: (theme, mode) => renderHeader({ config, theme, mode, portrait, portraitShades, fontLoader }) },
    { name: 'about', fn: (theme, mode) => renderAbout({ config, theme, mode, fontLoader }) },
    { name: 'stack', fn: (theme, mode) => renderStack({ config, theme, mode, fontLoader }) },
    { name: 'stats', fn: (theme, mode) => renderStats({ data, theme, mode, fontLoader }) },
    { name: 'languages', fn: (theme, mode) => renderLanguages({ data, theme, mode, fontLoader }) },
    { name: 'streak', fn: (theme, mode) => renderStreak({ data, theme, mode, fontLoader }) },
    { name: 'projects-heading', fn: (theme, mode) => renderProjectsHeading({ config, theme, fontLoader }) },
    ...(config.projects || []).map((project, index) => ({
      name: `project-${index + 1}`,
      fn: (theme, mode) => renderProjectCard({ project, index, theme, mode, fontLoader }),
    })),
    ...(config.links || []).map((link, index) => ({
      name: `link-${index + 1}`,
      fn: (theme, mode) => renderLinkCard({ link, index, theme, mode, fontLoader }),
    })),
    { name: 'footer', fn: (theme, mode) => renderFooter({ config, theme, fontLoader }) },
  ];

  let written = 0;
  for (const job of jobs) {
    for (const mode of ['light', 'dark']) {
      const svg = await job.fn(config.colors[mode], mode);
      await fs.writeFile(path.join(CARDS_DIR, `${job.name}-${mode}.svg`), svg, 'utf8');
      written += 1;
    }
  }

  const readme = buildReadme(config);
  await fs.writeFile(README_PATH, readme, 'utf8');

  console.log(
    `Rendered ${written} SVG cards (${jobs.length} light + ${jobs.length} dark) into profile/cards/ and updated README.md [${data.isSampleData ? 'SAMPLE DATA' : 'LIVE GITHUB DATA'}].`,
  );
}

main().catch((err) => {
  console.error(`render.mjs failed: ${err.message}`);
  process.exit(1);
});
