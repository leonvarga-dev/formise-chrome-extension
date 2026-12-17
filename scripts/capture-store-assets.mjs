#!/usr/bin/env node
// Standalone headless Chromium / Playwright screenshot generator for Chrome Web Store assets.
// Captures the real extension popup (idle + live Dynamic XFA/Oversize/JS scan) and
// composes 3x 1280x800 promotional screenshots + 440x280 marquee tile in Wim Crouwel style.

import http from 'node:http';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const EXT_DIR = path.join(ROOT_DIR, 'extension');
const OUT_DIR = path.join(ROOT_DIR, 'store-assets');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

function findHeadlessChromium() {
  if (process.env.CHROME_BIN && fsSync.existsSync(process.env.CHROME_BIN)) {
    return process.env.CHROME_BIN;
  }
  const home = os.homedir();
  const cacheDirs = [
    path.join(home, 'Library', 'Caches', 'ms-playwright'),
    path.join(home, '.cache', 'ms-playwright'),
  ];
  for (const dir of cacheDirs) {
    if (!fsSync.existsSync(dir)) continue;
    for (const entry of fsSync.readdirSync(dir)) {
      if (entry.startsWith('chromium_headless_shell-')) {
        for (const arch of ['chrome-headless-shell-mac-arm64', 'chrome-headless-shell-mac-x64', 'chrome-linux']) {
          const bin = path.join(dir, entry, arch, 'chrome-headless-shell');
          if (fsSync.existsSync(bin)) return bin;
        }
      }
    }
  }
  const fallbacks = [
    '/opt/homebrew/bin/chromium',
    '/usr/local/bin/chromium',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ];
  for (const bin of fallbacks) {
    if (fsSync.existsSync(bin)) return bin;
  }
  throw new Error('No headless Chromium binary found. Set CHROME_BIN or install playwright.');
}

async function launchCdpSession() {
  const chromeBin = findHeadlessChromium();
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'formise-cws-shot-'));
  const proc = spawn(
    chromeBin,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--hide-scrollbars',
      '--disable-background-networking',
      '--disable-default-apps',
      '--no-first-run',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );

  const wsUrl = await new Promise((resolve, reject) => {
    let stderrBuf = '';
    const timer = setTimeout(() => reject(new Error(`Timed out starting headless Chromium:\n${stderrBuf}`)), 15000);
    proc.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
      const m = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    proc.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Headless Chromium exited early (${code}):\n${stderrBuf}`));
    });
  });

  const baseHttp = wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '');
  const targets = await (await fetch(`${baseHttp}/json/list`)).json();
  const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
  if (!pageTarget?.webSocketDebuggerUrl) {
    throw new Error('Could not find CDP page target.');
  }

  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  const listeners = new Map();

  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method && listeners.has(msg.method)) {
      for (const fn of listeners.get(msg.method)) fn(msg.params);
    }
  });

  function send(method, params = {}) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  function onceEvent(method, timeoutMs = 10000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${method}`)), timeoutMs);
      const set = listeners.get(method) || new Set();
      const handler = (params) => {
        clearTimeout(timer);
        set.delete(handler);
        resolve(params);
      };
      set.add(handler);
      listeners.set(method, set);
    });
  }

  await send('Page.enable');
  await send('Runtime.enable');

  async function setViewport(width, height, deviceScaleFactor = 1) {
    await send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor,
      mobile: false,
    });
  }

  async function goto(url) {
    const loaded = onceEvent('Page.loadEventFired');
    await send('Page.navigate', { url });
    await loaded;
    await evaluate('document.fonts.ready.then(() => true)');
  }

  async function setContent(html) {
    const { frameTree } = await send('Page.getFrameTree');
    const loaded = onceEvent('Page.loadEventFired');
    await send('Page.setDocumentContent', { frameId: frameTree.frame.id, html });
    await loaded;
    await evaluate(`(async () => {
      await document.fonts.ready;
      const imgs = [...document.images];
      await Promise.all(imgs.map((img) => img.complete ? null : new Promise((r) => { img.onload = r; img.onerror = r; })));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return true;
    })()`);
  }

  async function evaluate(expression) {
    const res = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.text || 'Runtime.evaluate exception');
    }
    return res.result?.value;
  }

  async function screenshot({ clip } = {}) {
    const params = { format: 'png' };
    if (clip) params.clip = { ...clip, scale: 1 };
    const { data } = await send('Page.captureScreenshot', params);
    return Buffer.from(data, 'base64');
  }

  async function close() {
    try { ws.close(); } catch {}
    proc.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 200));
    await fs.rm(userDataDir, { recursive: true, force: true });
  }

  return { setViewport, goto, setContent, evaluate, screenshot, close };
}

async function startStaticServer(rootDir) {
  const server = http.createServer(async (req, res) => {
    try {
      const reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const cleanRel = reqPath === '/' ? 'popup.html' : reqPath.replace(/^\/+/, '');
      const fullPath = path.resolve(rootDir, cleanRel);
      if (!fullPath.startsWith(rootDir)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      const data = await fs.readFile(fullPath);
      const ext = path.extname(fullPath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end('Not found');
    }
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

function makeSampleXfaPdfText() {
  // Realistic ~2.38 MB Dynamic XFA + AcroForm + Active Script PDF fixture
  const targetPad = Math.floor(2.38 * 1024 * 1024);
  const parts = [
    '%PDF-1.7',
    '1 0 obj',
    '<< /Type /Catalog /Pages 2 0 R /NeedsRendering true /OpenAction 9 0 R /AcroForm 3 0 R >>',
    'endobj',
    '2 0 obj',
    '<< /Type /Pages /Count 4 >>',
    'endobj',
    '3 0 obj',
    '<< /XFA 8 0 R /Fields [4 0 R 5 0 R 6 0 R 7 0 R] >>',
    'endobj',
    '4 0 obj\n<< /FT /Tx /T (Surname) >>\nendobj',
    '5 0 obj\n<< /FT /Tx /T (GivenName) >>\nendobj',
    '6 0 obj\n<< /FT /Btn /T (Consent) >>\nendobj',
    '7 0 obj\n<< /FT /Sig /T (ApplicantSign) >>\nendobj',
    '8 0 obj',
    '<< /Length 102 >>',
    'stream',
    'Please wait... If this message is not eventually replaced by the proper contents of the document.',
    'endstream',
    'endobj',
    '9 0 obj',
    '<< /S /JavaScript /JS (app.alert("XFA init");) >>',
    'endobj',
    '10 0 obj\n<< /Type /Page /Parent 2 0 R >>\nendobj',
    '11 0 obj\n<< /Type /Page /Parent 2 0 R >>\nendobj',
    '12 0 obj\n<< /Type /Page /Parent 2 0 R >>\nendobj',
    '13 0 obj\n<< /Type /Page /Parent 2 0 R >>\nendobj',
    `%${'0'.repeat(targetPad)}`,
    '%%EOF',
  ];
  return parts.join('\n');
}

function baseFontsCss(baseUrl) {
  return `
    @font-face {
      font-family: "Chakra Petch";
      font-weight: 600;
      src: url("${baseUrl}/fonts/chakra-petch-600-latin.woff2") format("woff2");
    }
    @font-face {
      font-family: "Chakra Petch";
      font-weight: 700;
      src: url("${baseUrl}/fonts/chakra-petch-700-latin.woff2") format("woff2");
    }
    @font-face {
      font-family: "Archivo";
      font-weight: 400 700;
      src: url("${baseUrl}/fonts/archivo-latin.woff2") format("woff2");
    }
    @font-face {
      font-family: "JetBrains Mono";
      font-weight: 400 700;
      src: url("${baseUrl}/fonts/jetbrains-mono-latin.woff2") format("woff2");
    }
  `;
}

function renderSlide1Html({ baseUrl, popupIdleDataUri }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
${baseFontsCss(baseUrl)}
* { box-sizing: border-box; border-radius: 0; }
html, body {
  margin: 0; width: 1280px; height: 800px; overflow: hidden;
  background-color: #FAF9F6;
  background-image:
    linear-gradient(to right, rgba(0, 87, 255, 0.06) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(0, 87, 255, 0.06) 1px, transparent 1px);
  background-size: 32px 32px;
  font-family: "Archivo", sans-serif; color: #111111;
}
.canvas { width: 1280px; height: 800px; padding: 34px 42px; display: flex; flex-direction: column; }
.frame {
  flex: 1; border: 2px solid #0057FF; background: rgba(250, 249, 246, 0.88);
  display: flex; flex-direction: column;
}
.topbar {
  display: flex; justify-content: space-between; align-items: center;
  padding: 12px 22px; background: #FFFFFF; border-bottom: 2px solid #0057FF;
  font-family: "JetBrains Mono", monospace; font-size: 12px; font-weight: 700; letter-spacing: 0.08em;
}
.topbar-brand { display: flex; align-items: center; gap: 10px; color: #111111; }
.topbar-brand img { width: 24px; height: 24px; border: 1px solid #111111; }
.topbar-right { display: flex; gap: 16px; color: #0057FF; }
.grid { flex: 1; display: grid; grid-template-columns: 1.14fr 0.86fr; }
.left {
  padding: 42px 42px 34px; border-right: 2px solid #0057FF;
  display: flex; flex-direction: column; justify-content: space-between;
}
.kicker {
  display: inline-flex; align-items: center; gap: 8px;
  padding: 6px 12px; background: #ECFDF3; border: 1px solid #0B7A43;
  color: #0B7A43; font-family: "JetBrains Mono", monospace; font-size: 12px; font-weight: 700;
  letter-spacing: 0.08em; width: fit-content; margin-bottom: 22px;
}
.kicker-dot { width: 8px; height: 8px; background: #0B7A43; }
h1 {
  margin: 0 0 18px; font-family: "Chakra Petch", sans-serif; font-weight: 700;
  font-size: 56px; line-height: 1.02; letter-spacing: 0.01em; color: #111111;
}
h1 span { color: #0057FF; }
.sub {
  margin: 0 0 28px; font-size: 18.5px; line-height: 1.5; color: #283244; max-width: 540px;
}
.specs {
  display: grid; grid-template-columns: repeat(3, 1fr); gap: 1px;
  background: #0057FF; border: 1px solid #0057FF;
}
.spec { background: #FFFFFF; padding: 14px 14px; }
.spec-k {
  font-family: "JetBrains Mono", monospace; font-size: 10.5px; font-weight: 700;
  color: #0057FF; letter-spacing: 0.08em; margin-bottom: 6px;
}
.spec-v { font-family: "Chakra Petch", sans-serif; font-size: 17px; font-weight: 700; color: #111111; }
.spec-s { margin-top: 3px; font-family: "JetBrains Mono", monospace; font-size: 10.5px; color: #4B5568; }
.right {
  padding: 24px 36px; display: flex; flex-direction: column;
  align-items: center; justify-content: center; background: #F1F5FF;
}
.chrome-bar {
  width: 396px; height: 34px; background: #111111; color: #FAF9F6;
  display: flex; align-items: center; justify-content: space-between;
  padding: 0 10px; border: 2px solid #111111; border-bottom: none;
  font-family: "JetBrains Mono", monospace; font-size: 11px;
}
.chrome-dots { display: flex; gap: 6px; }
.chrome-dots span { width: 8px; height: 8px; border: 1px solid #6B7894; }
.chrome-ext { display: flex; align-items: center; gap: 6px; background: #0057FF; padding: 2px 6px; }
.chrome-ext img { width: 16px; height: 16px; display: block; }
.popup-mount {
  width: 396px; padding: 8px; background: #FAF9F6;
  border: 2px solid #111111; box-shadow: 10px 10px 0 #0057FF;
  display: flex; justify-content: center;
}
.popup-mount img { display: block; width: 380px; height: auto; }
</style>
</head>
<body>
  <div class="canvas">
    <div class="frame">
      <div class="topbar">
        <div class="topbar-brand">
          <img src="${baseUrl}/icons/icon-48.png" alt="">
          <span>FORMISE // ZERO-UPLOAD PDF TOOLKIT</span>
        </div>
        <div class="topbar-right">
          <span>FIG. 01</span>
          <span>MANIFEST V3</span>
          <span>FORMISE.APP</span>
        </div>
      </div>
      <div class="grid">
        <div class="left">
          <div>
            <div class="kicker"><span class="kicker-dot"></span>100% LOCAL IN-BROWSER · 0 BYTES SENT</div>
            <h1>INSPECT &amp; FIX<br>PDFs. <span>ZERO<br>UPLOAD.</span></h1>
            <p class="sub">Drop any PDF inside the toolbar popup to check portal file-size limits, Dynamic XFA &ldquo;Please wait&hellip;&rdquo; locks, fillable fields, and hidden scripts&mdash;before launching the exact zero-upload tool.</p>
          </div>
          <div class="specs">
            <div class="spec">
              <div class="spec-k">PERMISSIONS</div>
              <div class="spec-v">contextMenus</div>
              <div class="spec-s">Minimal CWS footprint</div>
            </div>
            <div class="spec">
              <div class="spec-k">PORTAL LIMITS</div>
              <div class="spec-v">500KB – 6MB</div>
              <div class="spec-s">USCIS / Visa / HR</div>
            </div>
            <div class="spec">
              <div class="spec-k">DATA UPLOADED</div>
              <div class="spec-v">0 BYTES</div>
              <div class="spec-s">Runs strictly in RAM</div>
            </div>
          </div>
        </div>
        <div class="right">
          <div class="chrome-bar">
            <div class="chrome-dots"><span></span><span></span><span></span></div>
            <span>chrome://extensions · MV3</span>
            <div class="chrome-ext">
              <img src="${baseUrl}/icons/icon-32.png" alt="">
              <span>ACTIVE</span>
            </div>
          </div>
          <div class="popup-mount">
            <img src="${popupIdleDataUri}" alt="Formise Chrome Extension Popup">
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function renderSlide2Html({ baseUrl, popupScanDataUri }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
${baseFontsCss(baseUrl)}
* { box-sizing: border-box; border-radius: 0; }
html, body {
  margin: 0; width: 1280px; height: 800px; overflow: hidden;
  background-color: #FAF9F6;
  background-image:
    linear-gradient(to right, rgba(0, 87, 255, 0.06) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(0, 87, 255, 0.06) 1px, transparent 1px);
  background-size: 32px 32px;
  font-family: "Archivo", sans-serif; color: #111111;
}
.canvas { width: 1280px; height: 800px; padding: 34px 42px; display: flex; flex-direction: column; }
.frame { flex: 1; border: 2px solid #0057FF; background: rgba(250, 249, 246, 0.9); display: flex; flex-direction: column; }
.topbar {
  display: flex; justify-content: space-between; align-items: center;
  padding: 12px 22px; background: #FFFFFF; border-bottom: 2px solid #0057FF;
  font-family: "JetBrains Mono", monospace; font-size: 12px; font-weight: 700; letter-spacing: 0.08em;
}
.topbar-brand { display: flex; align-items: center; gap: 10px; }
.topbar-brand img { width: 24px; height: 24px; border: 1px solid #111111; }
.topbar-right { display: flex; gap: 16px; color: #FF3B1D; }
.grid { flex: 1; display: grid; grid-template-columns: 1.08fr 0.92fr; }
.left {
  padding: 34px 40px; border-right: 2px solid #0057FF;
  display: flex; flex-direction: column; justify-content: space-between;
}
.alert-pill {
  display: inline-flex; align-items: center; gap: 8px; padding: 6px 12px;
  background: #FFF3F0; border: 1px solid #FF3B1D; color: #C21F06;
  font-family: "JetBrains Mono", monospace; font-size: 12px; font-weight: 700;
  letter-spacing: 0.08em; width: fit-content; margin-bottom: 16px;
}
h1 {
  margin: 0 0 14px; font-family: "Chakra Petch", sans-serif; font-weight: 700;
  font-size: 46px; line-height: 1.05; color: #111111;
}
h1 span { color: #FF3B1D; }
.lead { margin: 0 0 22px; font-size: 17px; line-height: 1.48; color: #283244; }
.callouts { display: flex; flex-direction: column; gap: 12px; }
.callout {
  background: #FFFFFF; border: 1px solid #0057FF; border-left: 4px solid #0057FF;
  padding: 12px 14px;
}
.callout.is-red { border-color: #FF3B1D; border-left-color: #FF3B1D; background: #FFF8F7; }
.callout-h {
  font-family: "JetBrains Mono", monospace; font-size: 11px; font-weight: 700;
  letter-spacing: 0.08em; color: #0057FF; margin-bottom: 4px;
}
.callout.is-red .callout-h { color: #C21F06; }
.callout-t { font-size: 14px; color: #1E2533; line-height: 1.4; }
.callout-t code { font-family: "JetBrains Mono", monospace; font-size: 12.5px; color: #C21F06; }
.right {
  padding: 18px 28px; display: flex; align-items: center; justify-content: center;
  background: #F1F5FF;
}
.popup-shot {
  border: 2px solid #111111;
  box-shadow: 10px 10px 0 #FF3B1D;
  background: #FAF9F6;
  display: flex;
  align-items: center;
  justify-content: center;
}
.popup-shot img { display: block; max-height: 625px; width: auto; }
</style>
</head>
<body>
  <div class="canvas">
    <div class="frame">
      <div class="topbar">
        <div class="topbar-brand">
          <img src="${baseUrl}/icons/icon-48.png" alt="">
          <span>FORMISE // LOCAL DIAGNOSTIC ENGINE</span>
        </div>
        <div class="topbar-right">
          <span>FIG. 02</span>
          <span>XFA + PORTAL LIMIT + SCRIPT SCAN</span>
        </div>
      </div>
      <div class="grid">
        <div class="left">
          <div>
            <div class="alert-pill">INSTANT RAM TELEMETRY · ZERO CLOUD</div>
            <h1>CATCH <span>&ldquo;PLEASE WAIT&hellip;&rdquo;</span> XFA &amp; OVERSIZE PDFs</h1>
            <p class="lead">Drop government, visa, tax, or HR PDFs directly into the popup. Get instant pass/fail telemetry and a 1-click launch to the exact Formise zero-upload fix.</p>
          </div>
          <div class="callouts">
            <div class="callout">
              <div class="callout-h">01 // PORTAL LIMIT MATRIX (PASS / OVER)</div>
              <div class="callout-t">Checks exact byte ceilings for <strong>500 KB</strong>, <strong>1 MB</strong>, <strong>2 MB</strong>, and <strong>6 MB USCIS</strong> upload portals instantly.</div>
            </div>
            <div class="callout is-red">
              <div class="callout-h">02 // DYNAMIC XFA &ldquo;PLEASE WAIT&hellip;&rdquo; DETECTOR</div>
              <div class="callout-t">Identifies Adobe LiveCycle XFA forms (even inside FlateDecode streams) and links straight to the Chrome XFA fixer.</div>
            </div>
            <div class="callout is-red">
              <div class="callout-h">03 // ACTIVE SCRIPT &amp; ACROFORM AUDIT</div>
              <div class="callout-t">Flags <code>/JavaScript</code>, <code>/OpenAction</code>, <code>/AA</code>, and <code>/Launch</code> triggers while counting fillable AcroForm fields.</div>
            </div>
          </div>
        </div>
        <div class="right">
          <div class="popup-shot">
            <img src="${popupScanDataUri}" alt="Formise Diagnostic Scan State">
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function renderSlide3Html({ baseUrl }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
${baseFontsCss(baseUrl)}
* { box-sizing: border-box; border-radius: 0; }
html, body {
  margin: 0; width: 1280px; height: 800px; overflow: hidden;
  background-color: #FAF9F6;
  background-image:
    linear-gradient(to right, rgba(0, 87, 255, 0.06) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(0, 87, 255, 0.06) 1px, transparent 1px);
  background-size: 32px 32px;
  font-family: "Archivo", sans-serif; color: #111111;
}
.canvas { width: 1280px; height: 800px; padding: 34px 42px; display: flex; flex-direction: column; }
.frame { flex: 1; border: 2px solid #0057FF; background: rgba(250, 249, 246, 0.92); display: flex; flex-direction: column; }
.topbar {
  display: flex; justify-content: space-between; align-items: center;
  padding: 12px 22px; background: #FFFFFF; border-bottom: 2px solid #0057FF;
  font-family: "JetBrains Mono", monospace; font-size: 12px; font-weight: 700; letter-spacing: 0.08em;
}
.topbar-brand { display: flex; align-items: center; gap: 10px; }
.topbar-brand img { width: 24px; height: 24px; border: 1px solid #111111; }
.topbar-right { display: flex; gap: 16px; color: #0057FF; }
.grid { flex: 1; display: grid; grid-template-columns: 1.04fr 0.96fr; }
.left {
  padding: 32px 36px 46px; border-right: 2px solid #0057FF;
  display: flex; flex-direction: column; justify-content: space-between;
}
.sec-label {
  font-family: "JetBrains Mono", monospace; font-size: 11px; font-weight: 700;
  color: #0057FF; letter-spacing: 0.08em; margin-bottom: 10px;
}
h1 { margin: 0 0 12px; font-family: "Chakra Petch", sans-serif; font-weight: 700; font-size: 40px; line-height: 1.05; }
h1 span { color: #0057FF; }
.sub { margin: 0 0 22px; font-size: 16px; color: #283244; line-height: 1.45; }
.sub code { font-family: "JetBrains Mono", monospace; font-size: 14px; color: #0057FF; }
.browser-mock {
  position: relative; background: #FFFFFF; border: 2px solid #111111;
  box-shadow: 8px 8px 0 #0057FF; margin-bottom: 20px;
}
.browser-bar {
  display: flex; align-items: center; gap: 10px; padding: 9px 12px;
  background: #111111; color: #FAF9F6; font-family: "JetBrains Mono", monospace; font-size: 11px;
}
.browser-url { flex: 1; background: #232A38; padding: 4px 10px; color: #D7E1F5; }
.pdf-list { padding: 14px 16px 36px; display: flex; flex-direction: column; gap: 10px; }
.pdf-row {
  display: flex; align-items: center; justify-content: space-between;
  padding: 10px 12px; border: 1px solid #CFD9EC; background: #FAF9F6;
  font-family: "JetBrains Mono", monospace; font-size: 12px;
}
.pdf-row.is-active { background: #EEF3FF; border: 2px solid #0057FF; color: #0042C8; font-weight: 700; }
.ctx-menu {
  position: absolute; right: 14px; bottom: -28px; width: 422px;
  background: #FFFFFF; border: 2px solid #111111; box-shadow: 6px 6px 0 #111111;
}
.ctx-item { padding: 9px 12px; font-size: 12.5px; color: #4B5568; border-bottom: 1px solid #E4EAF4; }
.ctx-item.is-formise {
  display: flex; align-items: center; gap: 9px; background: #0057FF; color: #FFFFFF;
  font-weight: 700; border-bottom: none; padding: 11px 12px; font-size: 12px;
}
.ctx-item.is-formise img { width: 18px; height: 18px; border: 1px solid #FFFFFF; flex-shrink: 0; }
.right {
  padding: 32px 34px; display: flex; flex-direction: column; justify-content: space-between;
  background: #FFFFFF;
}
.tools-heading {
  font-family: "JetBrains Mono", monospace; font-size: 11px; font-weight: 700;
  color: #0057FF; letter-spacing: 0.08em; margin-bottom: 14px;
}
.tool-cards {
  display: grid; grid-template-columns: repeat(2, 1fr); gap: 1px;
  background: #0057FF; border: 2px solid #0057FF;
}
.tool-card { background: #FAF9F6; padding: 15px 14px; }
.tc-idx { font-family: "JetBrains Mono", monospace; font-size: 10.5px; font-weight: 700; color: #0057FF; }
.tc-name { margin-top: 5px; font-family: "Chakra Petch", sans-serif; font-size: 18px; font-weight: 700; }
.tc-desc { margin-top: 4px; font-size: 12px; color: #465268; line-height: 1.35; }
.ios-card {
  margin-top: 20px; background: #111111; color: #FAF9F6; padding: 16px 18px;
  border: 2px solid #111111; display: flex; align-items: center; justify-content: space-between; gap: 14px;
}
.ios-left { display: flex; align-items: center; gap: 13px; }
.ios-left img { width: 40px; height: 40px; border: 1px solid #FAF9F6; }
.ios-k { font-family: "JetBrains Mono", monospace; font-size: 10px; color: #8FB4FF; letter-spacing: 0.08em; }
.ios-t { font-family: "Chakra Petch", sans-serif; font-size: 18px; font-weight: 700; color: #FFFFFF; margin-top: 2px; }
.ios-s { font-family: "JetBrains Mono", monospace; font-size: 10.5px; color: #C7D0DF; margin-top: 2px; }
.ios-badge {
  padding: 9px 12px; background: #0057FF; color: #FFFFFF; border: 1px solid #FFFFFF;
  font-family: "JetBrains Mono", monospace; font-size: 11px; font-weight: 700; white-space: nowrap;
}
</style>
</head>
<body>
  <div class="canvas">
    <div class="frame">
      <div class="topbar">
        <div class="topbar-brand">
          <img src="${baseUrl}/icons/icon-48.png" alt="">
          <span>FORMISE // RIGHT-CLICK &amp; 6 ZERO-UPLOAD TOOLS</span>
        </div>
        <div class="topbar-right">
          <span>FIG. 03</span>
          <span>1-CLICK LAUNCHER</span>
          <span>iOS COMPANION</span>
        </div>
      </div>
      <div class="grid">
        <div class="left">
          <div>
            <div class="sec-label">RIGHT-CLICK ANY .PDF LINK</div>
            <h1>1-CLICK <span>CONTEXT<br>MENU</span> LAUNCH</h1>
            <p class="sub">Right-click any <code>.pdf</code> link on government, HR, or banking pages to jump straight into Formise&rsquo;s zero-upload workspace&mdash;zero page scraping, zero tracking.</p>
          </div>
          <div class="browser-mock">
            <div class="browser-bar">
              <span>PDF PORTAL</span>
              <div class="browser-url">https://portal.gov/forms/downloads</div>
            </div>
            <div class="pdf-list">
              <div class="pdf-row is-active">
                <span>IRS_Form_W-9_Rev2026.pdf</span>
                <span>412 KB</span>
              </div>
              <div class="pdf-row">
                <span>USCIS_I-485_Packet.pdf</span>
                <span>5.84 MB</span>
              </div>
              <div class="pdf-row">
                <span>Lease_Agreement_Final.pdf</span>
                <span>1.22 MB</span>
              </div>
            </div>
            <div class="ctx-menu">
              <div class="ctx-item">Open link in new tab</div>
              <div class="ctx-item">Save link as&hellip;</div>
              <div class="ctx-item is-formise">
                <img src="${baseUrl}/icons/icon-32.png" alt="">
                <span>Formise: Fill, Sign, Redact or Compress (Zero-Upload)</span>
              </div>
            </div>
          </div>
        </div>
        <div class="right">
          <div>
            <div class="tools-heading">SIX ZERO-UPLOAD BROWSER TOOLS ON FORMISE.APP</div>
            <div class="tool-cards">
              <div class="tool-card">
                <div class="tc-idx">01 // FILL &amp; SIGN</div>
                <div class="tc-name">PDF &amp; Word (.docx)</div>
                <div class="tc-desc">Type, check boxes, and draw crisp vector signatures locally.</div>
              </div>
              <div class="tool-card">
                <div class="tc-idx">02 // COMPRESS</div>
                <div class="tc-name">Under 500KB / 1MB</div>
                <div class="tc-desc">Hit strict USCIS, visa, and HR upload limits without cloud servers.</div>
              </div>
              <div class="tool-card">
                <div class="tc-idx">03 // REDACT SSN</div>
                <div class="tc-name">True Raster Burn-In</div>
                <div class="tc-desc">Destroys underlying text so nobody can copy-paste under black bars.</div>
              </div>
              <div class="tool-card">
                <div class="tc-idx">04 // FIX XFA</div>
                <div class="tc-name">Unlock &ldquo;Please wait&hellip;&rdquo;</div>
                <div class="tc-desc">Convert locked Adobe LiveCycle XFA forms for Chrome &amp; Mac.</div>
              </div>
              <div class="tool-card">
                <div class="tc-idx">05 // MERGE / SPLIT</div>
                <div class="tc-name">Local Page Assembly</div>
                <div class="tc-desc">Combine, reorder, or extract PDF pages directly in RAM.</div>
              </div>
              <div class="tool-card">
                <div class="tc-idx">06 // WHATSAPP SIGN</div>
                <div class="tc-name">E2EE Sign Links</div>
                <div class="tc-desc">Place Sign-Here boxes and send end-to-end encrypted sign links.</div>
              </div>
            </div>
          </div>
          <div class="ios-card">
            <div class="ios-left">
              <img src="${baseUrl}/icons/icon-128.png" alt="">
              <div>
                <div class="ios-k">COMPANION APP</div>
                <div class="ios-t">Formise on iPhone &amp; iPad</div>
                <div class="ios-s">Paper scans · Offline Passport &amp; ID Face ID Vault</div>
              </div>
            </div>
            <div class="ios-badge">APP STORE →</div>
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function renderMarqueeHtml({ baseUrl }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
${baseFontsCss(baseUrl)}
* { box-sizing: border-box; border-radius: 0; }
html, body {
  margin: 0; width: 440px; height: 280px; overflow: hidden;
  background-color: #FAF9F6;
  background-image:
    linear-gradient(to right, rgba(0, 87, 255, 0.065) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(0, 87, 255, 0.065) 1px, transparent 1px);
  background-size: 20px 20px;
  font-family: "Archivo", sans-serif; color: #111111;
}
.tile {
  width: 440px; height: 280px; border: 3px solid #0057FF;
  display: flex; flex-direction: column; justify-content: space-between;
}
.head {
  display: flex; align-items: center; justify-content: space-between;
  padding: 12px 16px; background: #FFFFFF; border-bottom: 2px solid #0057FF;
}
.brand { display: flex; align-items: center; gap: 10px; }
.brand img { width: 32px; height: 32px; border: 1px solid #111111; }
.brand-name {
  font-family: "Chakra Petch", sans-serif; font-weight: 700; font-size: 20px;
  letter-spacing: 0.07em; line-height: 1;
}
.pill {
  display: inline-flex; align-items: center; gap: 5px;
  padding: 4px 8px; background: #ECFDF3; border: 1px solid #0B7A43;
  color: #0B7A43; font-family: "JetBrains Mono", monospace; font-size: 10px; font-weight: 700;
}
.dot { width: 6px; height: 6px; background: #0B7A43; }
.body {
  padding: 16px 18px 14px; flex: 1; display: flex; flex-direction: column; justify-content: center;
}
h1 {
  margin: 0 0 8px; font-family: "Chakra Petch", sans-serif; font-weight: 700;
  font-size: 31px; line-height: 1.04; color: #111111;
}
h1 span { color: #0057FF; }
.sub { margin: 0; font-size: 13px; color: #364156; line-height: 1.38; }
.foot {
  display: flex; align-items: center; justify-content: space-between;
  padding: 9px 16px; background: #111111; color: #FAF9F6;
  font-family: "JetBrains Mono", monospace; font-size: 10.5px; font-weight: 700; letter-spacing: 0.06em;
}
.foot-accent { display: inline-flex; align-items: center; gap: 6px; color: #FFFFFF; }
.sq { width: 8px; height: 8px; background: #FF3B1D; display: inline-block; }
</style>
</head>
<body>
  <div class="tile">
    <div class="head">
      <div class="brand">
        <img src="${baseUrl}/icons/icon-128.png" alt="">
        <span class="brand-name">FORMISE</span>
      </div>
      <span class="pill"><span class="dot"></span>0-UPLOAD</span>
    </div>
    <div class="body">
      <h1>ZERO-UPLOAD<br><span>PDF TOOLKIT</span></h1>
      <p class="sub">Local XFA, portal size-limit &amp; script inspector. 1-click Fill, Sign, Redact &amp; Compress.</p>
    </div>
    <div class="foot">
      <span>XFA · &lt;1MB · REDACT · SIGN</span>
      <span class="foot-accent"><span class="sq"></span>MV3</span>
    </div>
  </div>
</body>
</html>`;
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const { server, baseUrl } = await startStaticServer(EXT_DIR);
  const cdp = await launchCdpSession();

  try {
    // 1. Capture REAL popup.html in Idle state at 2x DPI
    await cdp.setViewport(380, 900, 2);
    await cdp.goto(`${baseUrl}/popup.html`);
    const idleBox = await cdp.evaluate(`(() => {
      const r = document.querySelector('.sheet').getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    })()`);
    const popupIdleBuf = await cdp.screenshot({ clip: idleBox });
    const popupIdleDataUri = `data:image/png;base64,${popupIdleBuf.toString('base64')}`;
    console.log(`Captured real popup (idle): ${Math.round(idleBox.width)}x${Math.round(idleBox.height)} CSS px`);

    // 2. Feed realistic Dynamic XFA + Oversize + Active JS PDF through the real file input handler
    const samplePdfText = makeSampleXfaPdfText();
    await cdp.evaluate(`(async () => {
      const raw = ${JSON.stringify(samplePdfText)};
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i) & 0xff;
      const file = new File([bytes], 'IRCC_IMM5257E_Form.pdf', { type: 'application/pdf' });
      const dt = new DataTransfer();
      dt.items.add(file);
      const input = document.getElementById('pdf-file-input');
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      for (let i = 0; i < 60; i += 1) {
        if (!document.getElementById('scan-result').hidden) break;
        await new Promise((r) => setTimeout(r, 50));
      }
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return !document.getElementById('scan-result').hidden;
    })()`);

    const scanBox = await cdp.evaluate(`(() => {
      const r = document.querySelector('.sheet').getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    })()`);
    const popupScanBuf = await cdp.screenshot({ clip: scanBox });
    const popupScanDataUri = `data:image/png;base64,${popupScanBuf.toString('base64')}`;
    console.log(`Captured real popup (XFA scan): ${Math.round(scanBox.width)}x${Math.round(scanBox.height)} CSS px`);

    // 3. Render 3x 1280x800 Chrome Web Store screenshots
    await cdp.setViewport(1280, 800, 1);
    const slides = [
      {
        file: path.join(OUT_DIR, 'screenshot-1-popup.png'),
        html: renderSlide1Html({ baseUrl, popupIdleDataUri }),
      },
      {
        file: path.join(OUT_DIR, 'screenshot-2-xfa-scan.png'),
        html: renderSlide2Html({ baseUrl, popupScanDataUri }),
      },
      {
        file: path.join(OUT_DIR, 'screenshot-3-tools.png'),
        html: renderSlide3Html({ baseUrl }),
      },
    ];

    for (const s of slides) {
      await cdp.setContent(s.html);
      const png = await cdp.screenshot({ clip: { x: 0, y: 0, width: 1280, height: 800 } });
      await fs.writeFile(s.file, png);
      console.log(`Saved: ${s.file}`);
    }

    // 4. Render 440x280 Chrome Web Store small promo marquee
    await cdp.setViewport(440, 280, 1);
    await cdp.setContent(renderMarqueeHtml({ baseUrl }));
    const marqueePath = path.join(OUT_DIR, 'marquee-440x280.png');
    const marqueePng = await cdp.screenshot({ clip: { x: 0, y: 0, width: 440, height: 280 } });
    await fs.writeFile(marqueePath, marqueePng);
    console.log(`Saved: ${marqueePath}`);
  } finally {
    await cdp.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
