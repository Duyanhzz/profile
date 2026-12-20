import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CARDS_DIR = path.join(ROOT, 'profile', 'cards');
const CONFIG_PATH = path.join(ROOT, 'profile', 'config.json');
const DATA_PATH = path.join(ROOT, 'profile', 'data', 'github.json');
const PORT = Number(process.env.PORT || 4173);

async function buildHtml() {
  const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
  let dataLabel = 'Sample data';
  try {
    await fs.access(DATA_PATH);
    dataLabel = 'Live GitHub data';
  } catch {
    dataLabel = 'Sample data';
  }

  const files = (await fs.readdir(CARDS_DIR)).filter((f) => f.endsWith('.svg'));
  const cardCount = files.length;

  const projects = config.projects || [];
  const links = config.links || [];

  const renderColumn = (mode) => {
    const img = (name, alt, width) =>
      `<img src="/profile/cards/${name}-${mode}.svg" alt="${alt}" width="${width}" />`;

    const projectRows = [];
    for (let i = 0; i < projects.length; i += 2) {
      const items = projects
        .slice(i, i + 2)
        .map((p, off) => `<a href="${p.url}" target="_blank" rel="noreferrer">${img(`project-${i + off + 1}`, p.name, '49%')}</a>`)
        .join('');
      projectRows.push(`<div class="row pair">${items}</div>`);
    }

    const linkRow = links
      .map((l, i) => `<a href="${l.url}" target="_blank" rel="noreferrer">${img(`link-${i + 1}`, l.label, '23%')}</a>`)
      .join('');

    return `
      <div class="gh-frame gh-${mode}">
        <div class="gh-bar">
          <span>${config.username}/README.md</span>
          <span class="gh-mode-tag">${mode}</span>
        </div>
        <div class="gh-readme">
          <div class="row">${img('header', config.name, '100%')}</div>
          <div class="row">${img('about', 'About', '100%')}</div>
          <div class="row">${img('stack', 'Stack', '100%')}</div>
          <div class="row pair">
            ${img('stats', 'Stats', '49%')}
            ${img('languages', 'Languages', '49%')}
          </div>
          <div class="row">${img('streak', 'Streak', '100%')}</div>
          <div class="row">${img('projects-heading', 'Projects', '100%')}</div>
          ${projectRows.join('\n          ')}
          <div class="row links">${linkRow}</div>
          <div class="row">${img('footer', 'Footer', '100%')}</div>
        </div>
      </div>
    `;
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${config.name} — GitHub Profile Card Preview</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
      background: #16181d;
      color: #f0f2f5;
      min-height: 100vh;
    }
    header {
      position: sticky;
      top: 0;
      z-index: 10;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 24px;
      background: rgba(22, 24, 29, 0.92);
      backdrop-filter: blur(8px);
      border-bottom: 1px solid #2c303a;
    }
    .title { font-size: 14px; font-weight: 600; }
    .meta { font-size: 12px; color: #9aa3b2; margin-left: 10px; }
    .controls { display: flex; gap: 8px; }
    button {
      padding: 6px 14px;
      border-radius: 7px;
      border: 1px solid #3c4250;
      background: #232730;
      color: #e5e8ee;
      font-size: 13px;
      cursor: pointer;
    }
    button.active {
      background: #E1141A;
      border-color: #E1141A;
      color: #ffffff;
      font-weight: 600;
    }
    main {
      padding: 28px 20px 64px;
      display: flex;
      justify-content: center;
      gap: 28px;
      flex-wrap: wrap;
      align-items: flex-start;
    }
    .gh-frame {
      width: 100%;
      max-width: 896px;
      border-radius: 8px;
      overflow: hidden;
      border: 1px solid #30363d;
    }
    body.mode-split .gh-frame {
      width: calc(50% - 14px);
      min-width: 340px;
    }
    .gh-light { background: #ffffff; color: #1f2328; border-color: #d0d7de; }
    .gh-dark { background: #0d1117; color: #e6edf3; border-color: #30363d; }
    .gh-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 10px 16px;
      font-size: 12px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      border-bottom: 1px solid;
    }
    .gh-light .gh-bar { background: #f6f8fa; border-color: #d0d7de; color: #57606a; }
    .gh-dark .gh-bar { background: #161b22; border-color: #30363d; color: #8b949e; }
    .gh-mode-tag { text-transform: uppercase; letter-spacing: 0.08em; font-weight: 600; }
    .gh-readme {
      padding: 24px 32px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .row {
      display: flex;
      justify-content: center;
      align-items: stretch;
      gap: 2%;
      width: 100%;
    }
    .row a { display: contents; }
    .row img {
      display: block;
      height: auto;
      max-width: 100%;
    }
    .row.pair img { width: 49%; }
    .row.links { justify-content: space-between; }
    .row.links img { width: 23.5%; }
    body.mode-light .gh-dark { display: none; }
    body.mode-dark .gh-light { display: none; }
  </style>
</head>
<body class="mode-split">
  <header>
    <div>
      <span class="title">${config.name} Profile Card Preview</span>
      <span class="meta">${cardCount} SVG cards · ${dataLabel} · GitHub README width (896px)</span>
    </div>
    <div class="controls">
      <button data-mode="light">Light</button>
      <button data-mode="dark">Dark</button>
      <button data-mode="split" class="active">Side by side</button>
    </div>
  </header>
  <main>
    ${renderColumn('light')}
    ${renderColumn('dark')}
  </main>
  <script>
    const buttons = document.querySelectorAll('button[data-mode]');
    buttons.forEach((btn) => {
      btn.addEventListener('click', () => {
        document.body.className = 'mode-' + btn.dataset.mode;
        buttons.forEach((b) => b.classList.toggle('active', b === btn));
      });
    });
  </script>
</body>
</html>`;
}

const server = http.createServer(async (req, res) => {
  try {
    const urlPath = (req.url || '/').split('?')[0];
    if (urlPath === '/' || urlPath === '/index.html') {
      const html = await buildHtml();
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(html);
      return;
    }

    if (urlPath.startsWith('/profile/cards/') && urlPath.endsWith('.svg')) {
      const fileName = path.basename(urlPath);
      const safePath = path.join(CARDS_DIR, fileName);
      if (!safePath.startsWith(CARDS_DIR)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      const svg = await fs.readFile(safePath);
      res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(svg);
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  } catch (err) {
    res.writeHead(500);
    res.end(`Server error: ${err.message}`);
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Preview server running at http://localhost:${PORT}`);
});
