import {
  siFacebook,
  siTiktok,
  siGooglegemini,
  siClaude,
  siGithub,
  siGit,
} from 'simple-icons';

const SIMPLE_ICON_MAP = {
  facebook: siFacebook,
  tiktok: siTiktok,
  gemini: siGooglegemini,
  claude: siClaude,
  github: siGithub,
  git: siGit,
};

const CUSTOM_LINE_ICONS = {
  // Simple geometric knot/blossom line icon representing ChatGPT
  chatgpt: (color) => `
    <g fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <path d="M12 3.2c2.1 0 3.9 1.4 4.4 3.4 2 .2 3.6 1.8 3.6 3.9 0 1.4-.7 2.7-1.9 3.4.2 2-.8 3.9-2.7 4.7-1.3.6-2.8.5-4-.2-1.4 1.5-3.6 1.9-5.4.9-1.9-1-2.8-3.1-2.3-5.1C2.3 13 1.9 10.9 2.9 9.1c.9-1.6 2.7-2.4 4.4-2.1.6-2.2 2.5-3.8 4.7-3.8Z" />
      <polygon points="12,8.4 15.1,10.2 15.1,13.8 12,15.6 8.9,13.8 8.9,10.2" />
      <line x1="12" y1="8.4" x2="12" y2="3.8" />
      <line x1="15.1" y1="10.2" x2="19.1" y2="8.2" />
      <line x1="15.1" y1="13.8" x2="18.2" y2="16.9" />
      <line x1="12" y1="15.6" x2="12" y2="19.8" />
      <line x1="8.9" y1="13.8" x2="5.1" y2="15.8" />
      <line x1="8.9" y1="10.2" x2="5.8" y2="7.2" />
    </g>
  `.trim(),

  // Crisp rising delta/orbit line icon representing Antigravity
  antigravity: (color) => `
    <g fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
      <path d="M12 3.5 L19.2 18.5 Q12 14.2 4.8 18.5 Z" />
      <path d="M7.5 11.5 Q12 8.2 16.5 11.5" />
      <circle cx="12" cy="14" r="1.4" fill="${color}" stroke="none" />
      <line x1="4" y1="20.5" x2="20" y2="20.5" stroke-dasharray="2.5 2.5" />
    </g>
  `.trim(),

  // Clean repository / folder-book line icon
  repos: (color) => `
    <g fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
      <path d="M5 4.5 A1.5 1.5 0 0 1 6.5 3 H19 V18 H6.5 A2 2 0 0 0 4.5 20 V6 A1.5 1.5 0 0 1 5 4.5 Z" />
      <path d="M4.5 19.5 A1.5 1.5 0 0 1 6 18 H19 V21 H6 A1.5 1.5 0 0 1 4.5 19.5 Z" />
      <line x1="9" y1="7.5" x2="15.5" y2="7.5" />
      <line x1="9" y1="11" x2="13.5" y2="11" />
    </g>
  `.trim(),

  // Minimal location pin line icon
  pin: (color) => `
    <g fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M12 21s-6.5-5.6-6.5-10.5a6.5 6.5 0 1 1 13 0C18.5 15.4 12 21 12 21Z" />
      <circle cx="12" cy="10.5" r="2.2" />
    </g>
  `.trim(),
};

export function renderIcon(iconName, { x = 0, y = 0, size = 24, color = '#1E0B0C' } = {}) {
  const key = String(iconName || '').toLowerCase();
  const scale = size / 24;
  const si = SIMPLE_ICON_MAP[key];
  let inner = '';

  if (si) {
    inner = `<path d="${si.path}" fill="${color}" />`;
  } else if (CUSTOM_LINE_ICONS[key]) {
    inner = CUSTOM_LINE_ICONS[key](color);
  } else {
    // Generic clean square-grid fallback icon
    inner = `
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" fill="none" stroke="${color}" stroke-width="1.8" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" fill="none" stroke="${color}" stroke-width="1.8" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" fill="none" stroke="${color}" stroke-width="1.8" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" fill="${color}" />
    `.trim();
  }

  return `<g transform="translate(${x}, ${y}) scale(${scale.toFixed(4)})">${inner}</g>`;
}
