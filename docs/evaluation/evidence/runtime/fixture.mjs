// Matched evaluation fixture for the Redline × Raval runtime comparison.
// One HTTP server (primary origin) + one tiny second-origin server for a stylesheet
// that is loadable but whose cssRules are inaccessible (CORS-restricted reads throw).
// Same file, same fonts (system-ui only), same geometry for both products.
// Query params: ?theme=light|dark (default light). Any path under /fixture/ works so
// each task gets its own page key (isolated per-page storage).
import { createServer } from 'node:http';

const CSS = `
:root { --eval-brand: #2563eb; --eval-accent: #b45309; --eval-space: 18.5px; --eval-radius: 7px; }
html, body { margin: 0; }
body { font: 15px/22.5px system-ui, -apple-system, sans-serif; height: 2400px; }
body.light { background: #fafafa; color: #111827; }
body.dark { background: #0f172a; color: #e2e8f0; }
body.dark .box { background: #1e3a8a; color: #dbeafe; }
body.dark #ov-a, body.dark #ov-b { background: #7c2d12; color: #ffedd5; }
body.dark #outer { background: #14532d; }
body.dark .scroller { background: #111827; border-color: #475569; }
body.dark .type-card { background: #1e293b; border-color: #334155; }
body.dark #sticky-bar { background: #7f1d1d; }
body.dark #fixed-chip { background: #052e16; color: #bbf7d0; }
.box { position: absolute; background: #dbeafe; color: #1e3a8a; padding: 4px; box-sizing: border-box; }
#box-a { left: 120.5px;  top: 140.25px;  width: 200.5px;  height: 80.25px; }   /* right 321, bottom 220.5 */
#box-b { left: 380.75px; top: 190.5px;   width: 160.25px; height: 100.5px; }  /* gapX 59.75, offsetY +50.25 */
#box-v1 { left: 600px; top: 120px; width: 120.5px; height: 60.25px; }
#box-v2 { left: 640px; top: 260px; width: 120.5px; height: 60.25px; }         /* vGap 79.75, offsetX +40 */
#ov-a { position: absolute; left: 880px; top: 140px; width: 140.5px; height: 100px; background: #fee2e2; color: #7f1d1d; padding: 4px; box-sizing: border-box; }
#ov-b { position: absolute; left: 960px; top: 180px; width: 140.5px; height: 100px; background: #fee2e2; color: #7f1d1d; padding: 4px; box-sizing: border-box; }
#outer { position: absolute; left: 880px; top: 340px; width: 200px; height: 160px; background: #dcfce7; padding: 20px; border: 4px solid #16a34a; box-sizing: border-box; }
#inner { width: 100px; height: 60px; background: #16a34a; color: #fff; padding: 4px; box-sizing: border-box; }
#t1 { left: 120px;  top: 460px; width: 100px; height: 60px; }
#t2 { left: 220px;  top: 460px; width: 100px; height: 60px; }                  /* touching: t1.right == t2.left */
#d1 { left: 120px;  top: 580px; width: 100.5px; height: 60px; }
#d2 { left: 340.5px; top: 700.5px; width: 100.5px; height: 60px; }             /* diagonal gapX 120, gapY 60.25... ground truth from layout */
.scroller { position: absolute; left: 600px; top: 460px; width: 320px; height: 180px; overflow: auto; border: 1px solid #94a3b8; background: #fff; }
.scroller .inner { height: 1200px; padding: 8px; }
#scroll-target { margin-top: 480px; width: 140px; height: 60px; background: #fae8ff; padding: 4px; box-sizing: border-box; }
#sticky-bar { position: sticky; top: 0; background: #fecaca; padding: 6px 10px; z-index: 5; width: 240px; }
#fixed-chip { position: fixed; right: 16px; top: 16px; background: #dcfce7; color: #14532d; padding: 6px 10px; border-radius: 6px; z-index: 5; }
#shift-bar { height: 0; overflow: hidden; background: #fde68a; transition: height .15s; }
#shift-bar.on { height: 64px; }
.type-card { position: absolute; left: 120px; top: 860px; width: 380px; background: #fff; border: 1px solid #e5e7eb; border-radius: var(--eval-radius); padding: var(--eval-space); box-sizing: border-box; }
.type-card h2 { font: 650 27.5px/33px system-ui; letter-spacing: -0.02em; margin: 0 0 8px; color: var(--eval-brand); }
.type-card .lead { font: 15px/22.5px system-ui; margin: 0 0 12px; }
.type-card .fine { font: 11.5px/15px system-ui; color: var(--eval-accent); margin: 0; }
#btn-row { position: absolute; left: 120px; top: 1150px; display: flex; gap: 12px; }
#far { position: absolute; left: 90px; top: 1900px; width: 140px; height: 70px; }
.cross-origin-styled { border: 2px dashed #f59e0b; }
`;

// Sent from a second origin: loaded fine, but cssRules access throws SecurityError.
const CROSS_CSS = `.cross-origin-styled { outline: 3px dotted #ef4444; }\n`;

export function fixtureHtml(theme = 'light') {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Eval fixture (${theme})</title>
<style>${CSS}</style>
<link rel="stylesheet" href="CROSS_CSS_URL">
</head><body class="${theme}">
<div id="shift-bar"></div>
<div id="sticky-bar">sticky bar — sticks to top on scroll</div>
<div id="fixed-chip">fixed chip</div>
<div id="box-a" class="box" onclick="window.__clicks=(window.__clicks||0)+1">Alpha</div>
<div id="box-b" class="box" onclick="window.__clicks=(window.__clicks||0)+1">Beta</div>
<div id="box-v1" class="box" onclick="window.__clicks=(window.__clicks||0)+1">V1</div>
<div id="box-v2" class="box" onclick="window.__clicks=(window.__clicks||0)+1">V2</div>
<div id="ov-a" onclick="window.__clicks=(window.__clicks||0)+1">Overlap A</div>
<div id="ov-b" onclick="window.__clicks=(window.__clicks||0)+1">Overlap B</div>
<div id="outer"><div id="inner" onclick="window.__clicks=(window.__clicks||0)+1">inner</div></div>
<div id="t1" class="box" onclick="window.__clicks=(window.__clicks||0)+1">Touch1</div>
<div id="t2" class="box" onclick="window.__clicks=(window.__clicks||0)+1">Touch2</div>
<div id="d1" class="box" onclick="window.__clicks=(window.__clicks||0)+1">Diag1</div>
<div id="d2" class="box cross-origin-styled" onclick="window.__clicks=(window.__clicks||0)+1">Diag2 · xorigin css</div>
<div class="scroller" onclick="window.__clicks=(window.__clicks||0)+1"><div class="inner">
  nested scroller content
  <div id="scroll-target" onclick="window.__clicks=(window.__clicks||0)+1">deep target</div>
</div></div>
<section class="type-card">
  <h2 id="type-h">Heading — Syne-free 27.5/33</h2>
  <p class="lead">Lead paragraph in system-ui 15/22.5 for inspection tasks.</p>
  <p class="fine">Fine print 11.5/15 var(--eval-accent)</p>
</section>
<div id="btn-row">
  <button id="click-btn" onclick="window.__clicks=(window.__clicks||0)+1">Page button</button>
  <button id="shift-btn" onclick="document.getElementById('shift-bar').classList.toggle('on')">Toggle layout shift</button>
  <input id="key-input" placeholder="focus target" onkeydown="window.__keys=(window.__keys||0)+1">
</div>
<div id="far" class="box" onclick="window.__clicks=(window.__clicks||0)+1">Far below</div>
</body></html>`;
}

export function nodesHtml(n) {
  // Neutral generated page: n divs of varying depth, a few clickable.
  let body = '';
  for (let i = 0; i < n; i++) {
    const style = i % 10 === 0 ? ' style="padding:1px"' : '';
    body += `<div id="n${i}"${style}>node ${i}${i % 97 === 0 ? ' <span>leaf</span>' : ''}</div>`;
  }
  return `<!doctype html><html><head><meta charset="utf-8"><title>nodes ${n}</title>
<style>html,body{margin:0;font:12px system-ui}div{border-left:1px solid #eee}</style></head>
<body onclick="window.__clicks=(window.__clicks||0)+1">${body}</body></html>`;
}

/** Start primary + cross-origin servers. Returns { base, crossBase, close }. */
export async function startFixtureServer() {
  const primary = createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname.startsWith('/nodes')) {
      const n = Math.min(200000, Math.max(1, Number(u.searchParams.get('n') ?? 100)));
      res.writeHead(200, { 'content-type': 'text/html' }).end(nodesHtml(n));
      return;
    }
    const theme = u.searchParams.get('theme') === 'dark' ? 'dark' : 'light';
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(fixtureHtml(theme).replace('CROSS_CSS_URL', `__CROSS__/cross.css`));
  });
  const cross = createServer((_q, res) => {
    res.writeHead(200, { 'content-type': 'text/css', 'access-control-allow-origin': 'null' }).end(CROSS_CSS);
  });
  await new Promise((ok) => primary.listen(0, '127.0.0.1', ok));
  await new Promise((ok) => cross.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${primary.address().port}`;
  const crossBase = `http://127.0.0.1:${cross.address().port}`;
  // Rewire the placeholder now that the cross port is known.
  primary.removeAllListeners('request');
  primary.on('request', (req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname.startsWith('/nodes')) {
      const n = Math.min(200000, Math.max(1, Number(u.searchParams.get('n') ?? 100)));
      res.writeHead(200, { 'content-type': 'text/html' }).end(nodesHtml(n));
      return;
    }
    const theme = u.searchParams.get('theme') === 'dark' ? 'dark' : 'light';
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(fixtureHtml(theme).replace('CROSS_CSS_URL', `${crossBase}/cross.css`));
  });
  return { base, crossBase, close: () => { primary.close(); cross.close(); } };
}
