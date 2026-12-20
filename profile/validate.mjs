import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CARDS_DIR = path.join(ROOT, 'profile', 'cards');
const README_PATH = path.join(ROOT, 'README.md');

function checkXmlWellFormed(xml, file) {
  const errors = [];
  // Strip XML declaration and comments
  const cleaned = xml
    .replace(/^\s*<\?xml[^?]*\?>/, '')
    .replace(/<!--[\s\S]*?-->/g, '');

  const stack = [];
  const tagRe = /<\/?([a-zA-Z_][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  let lastIndex = 0;
  let match;

  while ((match = tagRe.exec(cleaned)) !== null) {
    const textBetween = cleaned.slice(lastIndex, match.index);
    const parent = stack[stack.length - 1];
    // Validate text nodes for stray unescaped & or <
    if (textBetween) {
      if (textBetween.includes('<')) {
        errors.push(`${file}: stray '<' in text content near "${textBetween.slice(0, 40)}"`);
      }
      const badAmp = textBetween.match(/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-fA-F]+;)/);
      if (badAmp && parent !== 'style') {
        errors.push(`${file}: unescaped '&' in text content near "${textBetween.slice(0, 40)}"`);
      }
    }

    const full = match[0];
    const tag = match[1];
    const attrs = match[2];
    const selfClose = match[3] === '/';
    const isClose = full.startsWith('</');

    if (attrs) {
      const badAttrAmp = attrs.match(/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-fA-F]+;)/);
      if (badAttrAmp) {
        errors.push(`${file}: unescaped '&' in attributes of <${tag}>`);
      }
    }

    if (isClose) {
      if (stack.length === 0) {
        errors.push(`${file}: unexpected closing tag </${tag}>`);
      } else {
        const expected = stack.pop();
        if (expected !== tag) {
          errors.push(`${file}: mismatched tag </${tag}>, expected </${expected}>`);
        }
      }
    } else if (!selfClose) {
      stack.push(tag);
    }

    lastIndex = tagRe.lastIndex;
  }

  const trailing = cleaned.slice(lastIndex).trim();
  if (trailing.length > 0) {
    errors.push(`${file}: trailing content after root element`);
  }
  if (stack.length > 0) {
    errors.push(`${file}: unclosed tags remaining: ${stack.join(', ')}`);
  }

  return errors;
}

function validateSvgContent(svg, file) {
  const errors = checkXmlWellFormed(svg, file);

  if (!svg.includes('xmlns="http://www.w3.org/2000/svg"')) {
    errors.push(`${file}: missing xmlns="http://www.w3.org/2000/svg"`);
  }
  if (/<script\b/i.test(svg)) {
    errors.push(`${file}: forbidden <script> tag found`);
  }
  if (/<foreignObject\b/i.test(svg)) {
    errors.push(`${file}: forbidden <foreignObject> tag found`);
  }
  if (/:hover\b/i.test(svg)) {
    errors.push(`${file}: forbidden :hover rule found`);
  }
  if (/\bon[a-z]+\s*=/i.test(svg)) {
    errors.push(`${file}: forbidden inline event handler attribute found`);
  }
  if (/@import\b/i.test(svg)) {
    errors.push(`${file}: forbidden @import found`);
  }
  if (/(href|src)\s*=\s*["']https?:\/\//i.test(svg) || /url\(\s*["']?https?:\/\//i.test(svg)) {
    errors.push(`${file}: forbidden external URL reference found`);
  }
  if (!svg.includes('data:font/woff2;base64,') || !svg.includes("font-family:'JetBrains Mono'")) {
    errors.push(`${file}: missing embedded base64 WOFF2 JetBrains Mono font`);
  }
  if (!svg.includes('prefers-reduced-motion: reduce')) {
    errors.push(`${file}: missing prefers-reduced-motion rule`);
  }

  // Verify animation durations stay in 10s..14s
  const styleMatch = svg.match(/<style>([\s\S]*?)<\/style>/);
  const style = styleMatch ? styleMatch[1] : '';
  const durRe = /animation(?:-duration)?\s*:[^;{}]*?(\d+(?:\.\d+)?)s/g;
  let dMatch;
  let foundDurs = 0;
  while ((dMatch = durRe.exec(style)) !== null) {
    const val = Number(dMatch[1]);
    foundDurs += 1;
    if (val < 10 || val > 14) {
      errors.push(`${file}: animation duration ${val}s is outside required 10s..14s range`);
    }
  }
  if (foundDurs === 0) {
    errors.push(`${file}: no CSS animation duration found`);
  }

  return errors;
}

async function main() {
  const entries = (await fs.readdir(CARDS_DIR)).filter((f) => f.endsWith('.svg')).sort();
  if (entries.length === 0) {
    console.error('No SVG files found in profile/cards/. Run node profile/render.mjs first.');
    process.exit(1);
  }

  const allErrors = [];
  let totalBytes = 0;

  for (const file of entries) {
    const fullPath = path.join(CARDS_DIR, file);
    const svg = await fs.readFile(fullPath, 'utf8');
    totalBytes += Buffer.byteLength(svg, 'utf8');
    allErrors.push(...validateSvgContent(svg, file));
  }

  // Verify every card has both -light and -dark variants
  const set = new Set(entries);
  for (const file of entries) {
    if (file.endsWith('-light.svg')) {
      const dark = file.replace(/-light\.svg$/, '-dark.svg');
      if (!set.has(dark)) allErrors.push(`Missing dark counterpart: ${dark}`);
    } else if (file.endsWith('-dark.svg')) {
      const light = file.replace(/-dark\.svg$/, '-light.svg');
      if (!set.has(light)) allErrors.push(`Missing light counterpart: ${light}`);
    }
  }

  // Verify README references exist
  const readme = await fs.readFile(README_PATH, 'utf8');
  const refs = new Set();
  for (const m of readme.matchAll(/(?:src|srcset)="(profile\/cards\/[^"]+)"/g)) {
    refs.add(m[1]);
  }
  if (refs.size === 0) {
    allErrors.push('README.md does not reference any profile/cards/*.svg files');
  }
  for (const rel of refs) {
    try {
      await fs.access(path.join(ROOT, rel));
    } catch {
      allErrors.push(`README.md references missing file: ${rel}`);
    }
  }

  if (allErrors.length > 0) {
    console.error(`Validation FAILED (${allErrors.length} issues):`);
    for (const err of allErrors) console.error(`  - ${err}`);
    process.exit(1);
  }

  const kb = (totalBytes / 1024).toFixed(1);
  console.log(`Validation PASSED: ${entries.length} SVG cards (${kb} KB total), ${refs.size} README references verified.`);
}

main().catch((err) => {
  console.error(`validate.mjs failed: ${err.message}`);
  process.exit(1);
});
