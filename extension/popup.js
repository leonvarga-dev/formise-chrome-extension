// Formise — Zero-Upload PDF Toolkit Popup Controller
// Strict MV3 CSP: zero inline handlers, zero eval, zero remote requests.

import { inspectPdfBytesAsync } from './lib/pdf-scanner.js';

const dropZone = document.getElementById('drop-zone');
const fileInput = document.getElementById('pdf-file-input');
const scanError = document.getElementById('scan-error');
const scanErrorText = document.getElementById('scan-error-text');
const errorResetBtn = document.getElementById('error-reset-btn');
const scanResult = document.getElementById('scan-result');
const resFilename = document.getElementById('res-filename');
const resMeta = document.getElementById('res-meta');
const resResetBtn = document.getElementById('res-reset-btn');
const resLimits = document.getElementById('res-limits');
const resXfa = document.getElementById('res-xfa');
const resAcroform = document.getElementById('res-acroform');
const resScripts = document.getElementById('res-scripts');
const recPrimary = document.getElementById('rec-primary');
const recPrimaryLabel = document.getElementById('rec-primary-label');
const recPrimaryReason = document.getElementById('rec-primary-reason');
const recSecondary = document.getElementById('rec-secondary');

function clearElement(el) {
  while (el.firstChild) {
    el.removeChild(el.firstChild);
  }
}

function createBadge(text, variant) {
  const span = document.createElement('span');
  span.className = `badge badge-${variant}`;
  span.textContent = text;
  return span;
}

function createDetailText(text) {
  const span = document.createElement('span');
  span.className = 'telemetry-detail';
  span.textContent = text;
  span.title = text;
  return span;
}

function resetInspector() {
  fileInput.value = '';
  scanError.hidden = true;
  scanResult.hidden = true;
  dropZone.hidden = false;
  dropZone.classList.remove('is-dragover');
}

function renderError(message) {
  dropZone.hidden = true;
  scanResult.hidden = true;
  scanErrorText.textContent = message;
  scanError.hidden = false;
}

function renderReport(report) {
  dropZone.hidden = true;
  scanError.hidden = true;

  // File strip
  resFilename.textContent = report.fileName;
  resFilename.title = report.fileName;
  const pageText = report.pageCount > 0 ? `${report.pageCount}p` : '?p';
  resMeta.textContent = `%PDF-${report.pdfVersion} · ${report.sizeFormatted} · ${pageText}`;

  // Portal limits matrix
  clearElement(resLimits);
  for (const limit of report.portalLimits) {
    const cell = document.createElement('div');
    cell.className = 'limit-cell';
    cell.setAttribute('role', 'listitem');

    const label = document.createElement('span');
    label.className = 'limit-label';
    label.textContent = limit.label;

    const badge = createBadge(limit.pass ? 'PASS' : 'OVER', limit.pass ? 'pass' : 'over');
    cell.appendChild(label);
    cell.appendChild(badge);
    resLimits.appendChild(cell);
  }

  // XFA status
  clearElement(resXfa);
  if (report.xfa.detected) {
    resXfa.appendChild(
      createDetailText(report.xfa.hasPleaseWait ? '"Please wait..." lock' : report.xfa.markers.join(', '))
    );
    resXfa.appendChild(createBadge(report.xfa.dynamic ? 'DYNAMIC XFA' : 'XFA', 'over'));
  } else {
    resXfa.appendChild(createDetailText('Standard layout'));
    resXfa.appendChild(createBadge('CLEAN', 'pass'));
  }

  // AcroForm status
  clearElement(resAcroform);
  if (report.acroForm.detected) {
    const parts = [];
    if (report.acroForm.fieldCount > 0) {
      parts.push(`${report.acroForm.fieldCount} field${report.acroForm.fieldCount === 1 ? '' : 's'}`);
    }
    if (report.acroForm.hasSignatureField) {
      parts.push('SIG');
    }
    if (parts.length > 0) {
      resAcroform.appendChild(createDetailText(parts.join(' · ')));
    }
    resAcroform.appendChild(createBadge('FILLABLE', 'info'));
  } else {
    resAcroform.appendChild(createDetailText('No form fields'));
    resAcroform.appendChild(createBadge('FLAT', 'muted'));
  }

  // Active scripts status
  clearElement(resScripts);
  if (report.scripts.findings.length > 0) {
    resScripts.appendChild(createDetailText(report.scripts.tokens.slice(0, 3).join(', ')));
    resScripts.appendChild(
      createBadge(report.scripts.hasHighRisk ? 'ALERT' : 'NOTICE', 'over')
    );
  } else {
    resScripts.appendChild(createDetailText('0 scripts found'));
    resScripts.appendChild(createBadge('SAFE', 'pass'));
  }

  // Recommended 1-click actions
  const [primary, ...rest] = report.recommendedActions;
  if (primary) {
    recPrimary.href = primary.url;
    recPrimaryLabel.textContent = primary.label;
    recPrimaryReason.textContent = primary.reason;
    recPrimary.classList.toggle('is-critical', primary.priority === 'critical');
  }

  clearElement(recSecondary);
  for (const item of rest.slice(0, 2)) {
    const link = document.createElement('a');
    link.className = 'rec-sec-link';
    link.href = item.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.title = `${item.label} — ${item.reason}`;

    const textSpan = document.createElement('span');
    textSpan.className = 'rec-sec-label';
    textSpan.textContent = item.shortLabel || item.label;
    const arrowSpan = document.createElement('span');
    arrowSpan.className = 'rec-sec-arrow';
    arrowSpan.textContent = '→';
    arrowSpan.setAttribute('aria-hidden', 'true');

    link.appendChild(textSpan);
    link.appendChild(arrowSpan);
    recSecondary.appendChild(link);
  }

  scanResult.hidden = false;
}

async function handleFile(file) {
  if (!file) return;
  try {
    const buffer = await file.arrayBuffer();
    const report = await inspectPdfBytesAsync(new Uint8Array(buffer), file.name);
    if (!report.valid) {
      renderError(report.errorMessage);
      return;
    }
    renderReport(report);
  } catch (err) {
    renderError(err instanceof Error ? err.message : 'Unable to inspect this file locally.');
  }
}

// Click & keyboard triggers for drop zone
dropZone.addEventListener('click', () => {
  fileInput.click();
});

dropZone.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    fileInput.click();
  }
});

fileInput.addEventListener('change', () => {
  const file = fileInput.files && fileInput.files[0];
  if (file) {
    handleFile(file);
  }
});

// Drag & drop handlers
dropZone.addEventListener('dragenter', (event) => {
  event.preventDefault();
  dropZone.classList.add('is-dragover');
});

dropZone.addEventListener('dragover', (event) => {
  event.preventDefault();
  dropZone.classList.add('is-dragover');
});

dropZone.addEventListener('dragleave', (event) => {
  if (event.target === dropZone) {
    dropZone.classList.remove('is-dragover');
  }
});

dropZone.addEventListener('drop', (event) => {
  event.preventDefault();
  dropZone.classList.remove('is-dragover');
  const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
  if (file) {
    handleFile(file);
  }
});

// Prevent Chrome from navigating away if dropped anywhere else on the popup
window.addEventListener('dragover', (event) => event.preventDefault());
window.addEventListener('drop', (event) => {
  event.preventDefault();
  const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
  if (file) {
    handleFile(file);
  }
});

resResetBtn.addEventListener('click', resetInspector);
errorResetBtn.addEventListener('click', resetInspector);
