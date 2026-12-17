import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const EXT_DIR = path.join(ROOT_DIR, 'extension');

function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  // PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
  assert.equal(buf[0], 0x89, `${filePath} must be a PNG`);
  assert.equal(buf.toString('ascii', 1, 4), 'PNG', `${filePath} must have PNG header`);
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return { width, height };
}

function walkFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === 'dist') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else {
      out.push(full);
    }
  }
  return out;
}

test('manifest.json is valid Manifest V3 with minimal contextMenus-only permissions', () => {
  const manifestPath = path.join(EXT_DIR, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, 'Formise — Zero-Upload PDF Toolkit');
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.ok(manifest.description.length > 20 && manifest.description.length <= 132, 'manifest description must be <= 132 chars');
  assert.equal(manifest.homepage_url, 'https://formise.app/tools');

  // Minimal permissions: ONLY contextMenus!
  assert.deepEqual(manifest.permissions, ['contextMenus']);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.optional_permissions, undefined);
  assert.equal(manifest.optional_host_permissions, undefined);

  const banned = ['<all_urls>', 'tabs', 'webRequest', 'activeTab', 'scripting', 'storage', 'cookies', 'history'];
  for (const perm of banned) {
    assert.ok(!manifest.permissions.includes(perm), `Banned permission found: ${perm}`);
  }

  // Strict CSP
  assert.ok(manifest.content_security_policy?.extension_pages);
  assert.match(manifest.content_security_policy.extension_pages, /script-src 'self'/);
  assert.doesNotMatch(manifest.content_security_policy.extension_pages, /unsafe-inline|unsafe-eval|https?:\/\//);

  // Entrypoints exist
  assert.equal(manifest.background?.service_worker, 'background.js');
  assert.ok(fs.existsSync(path.join(EXT_DIR, manifest.background.service_worker)));
  assert.equal(manifest.action?.default_popup, 'popup.html');
  assert.ok(fs.existsSync(path.join(EXT_DIR, manifest.action.default_popup)));
});

test('all declared icons exist with exact expected PNG dimensions', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT_DIR, 'manifest.json'), 'utf8'));
  for (const size of ['16', '32', '48', '128']) {
    const relPath = manifest.icons[size];
    assert.ok(relPath, `Missing icon size ${size}`);
    assert.equal(manifest.action.default_icon[size], relPath);
    const absPath = path.join(EXT_DIR, relPath);
    assert.ok(fs.existsSync(absPath), `Icon file missing: ${absPath}`);
    const dims = readPngDimensions(absPath);
    assert.equal(dims.width, Number(size), `Icon ${relPath} width mismatch`);
    assert.equal(dims.height, Number(size), `Icon ${relPath} height mismatch`);
  }
});

test('strict MV3 CSP compliance: zero inline scripts, zero inline handlers, zero eval, zero remote scripts', () => {
  const popupHtml = fs.readFileSync(path.join(EXT_DIR, 'popup.html'), 'utf8');

  // Every <script> tag must have a local src attribute and no inline body
  const scriptTags = [...popupHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  assert.ok(scriptTags.length >= 1, 'Expected at least one local module script tag');
  for (const [, attrs, body] of scriptTags) {
    assert.match(attrs, /\bsrc="(?!https?:\/\/)[^"]+"/i, 'Script tag must reference a local src');
    assert.equal(body.trim(), '', 'Inline script body is forbidden under MV3 CSP');
  }

  // Zero inline event handlers (onclick=, onchange=, etc.)
  assert.doesNotMatch(popupHtml, /\son[a-z]+\s*=/i, 'Inline event handlers are forbidden');
  // Zero remote stylesheet/font/script links in <head>
  assert.doesNotMatch(popupHtml, /<(?:script|link)\b[^>]+https?:\/\//i, 'Remote script/stylesheet tags are forbidden');

  // Check all JS files inside extension/
  const jsFiles = walkFiles(EXT_DIR).filter((f) => f.endsWith('.js'));
  assert.ok(jsFiles.length >= 3, 'Expected background.js, popup.js, and lib/pdf-scanner.js');
  for (const jsFile of jsFiles) {
    const src = fs.readFileSync(jsFile, 'utf8');
    assert.doesNotMatch(src, /\beval\s*\(/, `eval() forbidden in ${jsFile}`);
    assert.doesNotMatch(src, /\bnew\s+Function\s*\(/, `new Function() forbidden in ${jsFile}`);
    assert.doesNotMatch(src, /\.innerHTML\s*=/, `innerHTML assignment avoided for safety in ${jsFile}`);
  }
});

test('background.js registers PDF link context menu opening formise.app/tools/fill-and-sign-pdf', () => {
  const bg = fs.readFileSync(path.join(EXT_DIR, 'background.js'), 'utf8');
  assert.match(bg, /chrome\.contextMenus\.create/);
  assert.match(bg, /Formise: Fill, Sign, Redact or Compress \(Zero-Upload\)/);
  assert.match(bg, /https:\/\/formise\.app\/tools\/fill-and-sign-pdf/);
  assert.match(bg, /\*:\/\/\*\/\*\.pdf/);
});

test('repository contains zero forbidden personal username references', () => {
  const forbidden = ['caner', 'gulay'].join('');
  const files = walkFiles(ROOT_DIR).filter((f) => /\.(js|mjs|json|html|css|md|sh|txt)$/.test(f));
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8').toLowerCase();
    assert.ok(!content.includes(forbidden), `Forbidden reference found in ${file}`);
  }
});

test('Chrome Web Store visual assets exist with exact required dimensions', () => {
  const expected = [
    ['store-assets/screenshot-1-popup.png', 1280, 800],
    ['store-assets/screenshot-2-xfa-scan.png', 1280, 800],
    ['store-assets/screenshot-3-tools.png', 1280, 800],
    ['store-assets/marquee-440x280.png', 440, 280],
  ];
  for (const [rel, w, h] of expected) {
    const abs = path.join(ROOT_DIR, rel);
    assert.ok(fs.existsSync(abs), `Missing store asset: ${rel}`);
    const dims = readPngDimensions(abs);
    assert.equal(dims.width, w, `${rel} width mismatch`);
    assert.equal(dims.height, h, `${rel} height mismatch`);
  }
});
