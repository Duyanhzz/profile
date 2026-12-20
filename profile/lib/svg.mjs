import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import subsetFont from 'subset-font';

export function escXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function shortHash(text, length = 7) {
  return crypto.createHash('sha1').update(String(text)).digest('hex').slice(0, length);
}

export function seededRand(seed) {
  let state = 0;
  for (let i = 0; i < seed.length; i++) {
    state = (state * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function wrapText(text, maxChars) {
  const words = String(text).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines = [];
  let line = words[0];
  for (let i = 1; i < words.length; i++) {
    const next = `${line} ${words[i]}`;
    if (next.length <= maxChars) {
      line = next;
    } else {
      lines.push(line);
      line = words[i];
    }
  }
  lines.push(line);
  return lines;
}

export function truncateText(text, maxChars) {
  const s = String(text);
  if (s.length <= maxChars) return s;
  return `${s.slice(0, Math.max(0, maxChars - 1)).trimEnd()}…`;
}

export function uniqueChars(chunks) {
  const set = new Set();
  for (const chunk of chunks) {
    if (!chunk) continue;
    for (const ch of String(chunk)) {
      if (ch !== '\n' && ch !== '\r') set.add(ch);
    }
  }
  // Always keep space so font metrics stay valid
  set.add(' ');
  return [...set].sort().join('');
}

export function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function rgbToHex(r, g, b) {
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  return `#${clamp(r).toString(16).padStart(2, '0')}${clamp(g).toString(16).padStart(2, '0')}${clamp(b).toString(16).padStart(2, '0')}`.toUpperCase();
}

export function mixHex(hexA, hexB, t) {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

export function fmtDateShort(iso) {
  if (!iso) return '';
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

export function fmtDateWithYear(iso) {
  if (!iso) return '';
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

export function createFontLoader(fontsDir) {
  let buffersPromise = null;
  const subsetCache = new Map();

  async function loadBuffers() {
    if (!buffersPromise) {
      buffersPromise = Promise.all([
        fs.readFile(path.join(fontsDir, 'JetBrainsMono-Regular.ttf')),
        fs.readFile(path.join(fontsDir, 'JetBrainsMono-Bold.ttf')),
      ]).then(([regular, bold]) => ({ regular, bold }));
    }
    return buffersPromise;
  }

  async function buildFontFaceCss({ regularChars = '', boldChars = '' }) {
    const { regular, bold } = await loadBuffers();
    const rules = [];

    if (regularChars.length > 0) {
      const chars = uniqueChars([regularChars]);
      const key = `400:${chars}`;
      let b64 = subsetCache.get(key);
      if (!b64) {
        const out = await subsetFont(regular, chars, { targetFormat: 'woff2' });
        b64 = Buffer.from(out).toString('base64');
        subsetCache.set(key, b64);
      }
      rules.push(
        `@font-face{font-family:'JetBrains Mono';font-style:normal;font-weight:400;src:url('data:font/woff2;base64,${b64}') format('woff2');}`,
      );
    }

    if (boldChars.length > 0) {
      const chars = uniqueChars([boldChars]);
      const key = `700:${chars}`;
      let b64 = subsetCache.get(key);
      if (!b64) {
        const out = await subsetFont(bold, chars, { targetFormat: 'woff2' });
        b64 = Buffer.from(out).toString('base64');
        subsetCache.set(key, b64);
      }
      rules.push(
        `@font-face{font-family:'JetBrains Mono';font-style:normal;font-weight:700;src:url('data:font/woff2;base64,${b64}') format('woff2');}`,
      );
    }

    return rules.join('\n');
  }

  return { buildFontFaceCss };
}

export function buildCardSvg({
  width,
  height,
  title,
  theme,
  fontCss,
  extraCss = '',
  defs = '',
  body,
  radius = 16,
  strokeWidth = 1.5,
}) {
  const baseCss = `
${fontCss}
.card-text { font-family: 'JetBrains Mono', monospace; }
.card-bg { fill: ${theme.card}; stroke: ${theme.border}; stroke-width: ${strokeWidth}; }
.sq { transform-box: fill-box; transform-origin: center; }
${extraCss}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation: none !important;
    transition: none !important;
  }
}
`.trim();

  // Ensure CSS text never contains unescaped XML sequences (<, >, &)
  const safeCss = baseCss
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escXml(title)}">
  <title>${escXml(title)}</title>
  <style>
${safeCss}
  </style>${defs ? `\n  <defs>\n${defs}\n  </defs>` : ''}
  <rect class="card-bg" x="${strokeWidth / 2}" y="${strokeWidth / 2}" width="${width - strokeWidth}" height="${height - strokeWidth}" rx="${radius}" />
${body}
</svg>
`;
}

export function renderSampleBadge({ x, y, theme }) {
  const label = 'Sample data';
  const w = 96;
  const h = 22;
  return {
    text: label,
    svg: `  <g>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${theme.squares[0]}" stroke="${theme.squares[2]}" stroke-width="1" />
    <rect x="${x + 8}" y="${y + 7}" width="8" height="8" rx="2" fill="${theme.squares[3]}" />
    <text class="card-text" x="${x + 21}" y="${y + 15}" font-size="10.5" font-weight="700" fill="${theme.text}">${escXml(label)}</text>
  </g>`,
  };
}
