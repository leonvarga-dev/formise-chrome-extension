import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';

import {
  inspectPdfBytes,
  inspectPdfBytesAsync,
  PORTAL_LIMITS,
} from '../extension/lib/pdf-scanner.js';

function makeMinimalPdf({
  version = '1.7',
  extraCatalog = '',
  extraObjects = '',
  pages = 1,
  padBytes = 0,
} = {}) {
  const pageObjs = [];
  for (let i = 0; i < pages; i += 1) {
    pageObjs.push(`${10 + i} 0 obj\n<< /Type /Page /Parent 2 0 R >>\nendobj`);
  }
  const body = [
    `%PDF-${version}`,
    `1 0 obj\n<< /Type /Catalog /Pages 2 0 R ${extraCatalog} >>\nendobj`,
    `2 0 obj\n<< /Type /Pages /Count ${pages} >>\nendobj`,
    ...pageObjs,
    extraObjects,
    padBytes > 0 ? `%${'0'.repeat(padBytes)}` : '',
    '%%EOF',
  ]
    .filter(Boolean)
    .join('\n');
  return new TextEncoder().encode(body);
}

test('clean PDF passes all portal limits, has no XFA, no active scripts', async () => {
  const pdf = makeMinimalPdf({ pages: 2 });
  const report = await inspectPdfBytesAsync(pdf, 'clean-contract.pdf');

  assert.equal(report.valid, true);
  assert.equal(report.pdfVersion, '1.7');
  assert.equal(report.pageCount, 2);
  assert.equal(report.portalLimits.length, PORTAL_LIMITS.length);
  assert.ok(report.portalLimits.every((l) => l.pass === true));
  assert.equal(report.xfa.detected, false);
  assert.equal(report.acroForm.detected, false);
  assert.equal(report.scripts.risk, 'CLEAN');
  assert.equal(report.scripts.findings.length, 0);
  assert.equal(report.recommendedActions[0].url, 'https://formise.app/tools/fill-and-sign-pdf');
});

test('rejects invalid non-PDF file cleanly without throwing', () => {
  const notPdf = new TextEncoder().encode('<html><body>Hello world</body></html>');
  const report = inspectPdfBytes(notPdf, 'fake.pdf');

  assert.equal(report.valid, false);
  assert.equal(report.errorCode, 'INVALID_HEADER');
  assert.match(report.errorMessage, /%PDF-/);
});

test('detects AcroForm fillable fields and signature widgets', async () => {
  const pdf = makeMinimalPdf({
    extraCatalog: '/AcroForm 3 0 R',
    extraObjects: [
      '3 0 obj\n<< /Fields [4 0 R 5 0 R 6 0 R] >>\nendobj',
      '4 0 obj\n<< /FT /Tx /T (FullName) >>\nendobj',
      '5 0 obj\n<< /FT /Btn /T (AgreeBox) >>\nendobj',
      '6 0 obj\n<< /FT /Sig /T (ApplicantSignature) >>\nendobj',
    ].join('\n'),
  });

  const report = await inspectPdfBytesAsync(pdf, 'w9-fillable.pdf');

  assert.equal(report.valid, true);
  assert.equal(report.acroForm.detected, true);
  assert.equal(report.acroForm.fieldCount, 3);
  assert.equal(report.acroForm.hasSignatureField, true);
  assert.equal(report.xfa.detected, false);
  assert.equal(report.recommendedActions[0].label, 'Fill & Sign PDF / DOCX');
});

test('detects Dynamic XFA ("Please wait...") lock in both uncompressed and FlateDecode streams', async () => {
  // 1. Uncompressed Dynamic XFA
  const uncompressedXfa = makeMinimalPdf({
    extraCatalog: '/NeedsRendering true /AcroForm << /XFA 3 0 R >>',
    extraObjects:
      '3 0 obj\n<< /Length 96 >>\nstream\nPlease wait... If this message is not eventually replaced by the proper contents of the document\nendstream\nendobj',
  });
  const syncReport = inspectPdfBytes(uncompressedXfa, 'imm5257e.pdf');
  assert.equal(syncReport.valid, true);
  assert.equal(syncReport.xfa.detected, true);
  assert.equal(syncReport.xfa.dynamic, true);
  assert.equal(syncReport.xfa.hasPleaseWait, true);
  assert.equal(syncReport.recommendedActions[0].url, 'https://formise.app/tools/fix-please-wait-xfa-pdf-chrome');
  assert.equal(syncReport.recommendedActions[0].priority, 'critical');

  // 2. FlateDecode compressed XFA placeholder stream (caught by inspectPdfBytesAsync)
  const payload = Buffer.from(
    'BT (Please wait... If this message is not eventually replaced) Tj ET',
    'latin1'
  );
  const deflated = zlib.deflateSync(payload);
  const prefix = Buffer.from(
    `%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Count 1 >>\nendobj\n3 0 obj\n<< /Filter /FlateDecode /Length ${deflated.length} >>\nstream\n`,
    'latin1'
  );
  const suffix = Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1');
  const compressedPdf = Buffer.concat([prefix, deflated, suffix]);

  const asyncReport = await inspectPdfBytesAsync(compressedPdf, 'compressed-xfa.pdf');
  assert.equal(asyncReport.valid, true);
  assert.equal(asyncReport.xfa.detected, true);
  assert.equal(asyncReport.xfa.hasPleaseWait, true);
  assert.equal(asyncReport.recommendedActions[0].url, 'https://formise.app/tools/fix-please-wait-xfa-pdf-chrome');
});

test('detects oversize PDFs against 500KB, 1MB, 2MB, and 6MB USCIS portal limits', () => {
  // ~1.4 MB PDF -> fails 500KB and 1MB, passes 2MB and 6MB USCIS
  const mediumPdf = makeMinimalPdf({ padBytes: Math.floor(1.4 * 1024 * 1024) });
  const medReport = inspectPdfBytes(mediumPdf, 'tax-return-scan.pdf');
  const medById = Object.fromEntries(medReport.portalLimits.map((l) => [l.id, l.pass]));
  assert.deepEqual(medById, {
    '500kb': false,
    '1mb': false,
    '2mb': true,
    '6mb_uscis': true,
  });
  assert.equal(medReport.recommendedActions[0].url, 'https://formise.app/tools/compress-pdf-under-1mb');

  // ~6.4 MB PDF -> fails all 4 including 6MB USCIS
  const hugePdf = makeMinimalPdf({ padBytes: Math.floor(6.4 * 1024 * 1024) });
  const hugeReport = inspectPdfBytes(hugePdf, 'i485-packet.pdf');
  const hugeById = Object.fromEntries(hugeReport.portalLimits.map((l) => [l.id, l.pass]));
  assert.deepEqual(hugeById, {
    '500kb': false,
    '1mb': false,
    '2mb': false,
    '6mb_uscis': false,
  });
  assert.equal(hugeReport.recommendedActions[0].url, 'https://formise.app/tools/compress-pdf-for-uscis');
});

test('detects dangerous active PDF scripts (/JavaScript, /OpenAction, /AA, /Launch)', () => {
  const jsPdf = makeMinimalPdf({
    extraCatalog: '/OpenAction 4 0 R /AA << /O 5 0 R >>',
    extraObjects: [
      '4 0 obj\n<< /S /JavaScript /JS (app.alert("pwned");) >>\nendobj',
      '5 0 obj\n<< /S /Launch /F (cmd.exe) >>\nendobj',
    ].join('\n'),
  });

  const report = inspectPdfBytes(jsPdf, 'invoice-untrusted.pdf');
  assert.equal(report.valid, true);
  assert.equal(report.scripts.risk, 'HIGH');
  assert.equal(report.scripts.hasHighRisk, true);
  assert.ok(report.scripts.tokens.includes('/JavaScript'));
  assert.ok(report.scripts.tokens.includes('/JS'));
  assert.ok(report.scripts.tokens.includes('/OpenAction'));
  assert.ok(report.scripts.tokens.includes('/AA'));
  assert.ok(report.scripts.tokens.includes('/Launch'));
  assert.equal(report.recommendedActions[0].url, 'https://formise.app/tools/flatten-and-export-pdf');
  assert.equal(report.recommendedActions[0].priority, 'critical');
});
