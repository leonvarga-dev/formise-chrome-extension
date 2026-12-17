// Formise Local PDF Scanner — 100% in-browser, zero uploads, zero dependencies.
// Compatible with Chrome MV3 Extension pages and Node.js (>=20) unit tests.

export const PORTAL_LIMITS = Object.freeze([
  { id: '500kb', label: '500 KB', subtitle: 'Strict web / visa', maxBytes: 500 * 1024 },
  { id: '1mb', label: '1 MB', subtitle: 'HR / tax / bank', maxBytes: 1024 * 1024 },
  { id: '2mb', label: '2 MB', subtitle: 'Gov portals', maxBytes: 2 * 1024 * 1024 },
  { id: '6mb_uscis', label: '6 MB USCIS', subtitle: 'USCIS filing', maxBytes: 6 * 1024 * 1024 },
]);

export const FORMISE_TOOLS = Object.freeze({
  fillSign: {
    id: 'fill-sign',
    code: '01',
    name: 'Fill & Sign',
    meta: 'PDF / DOCX',
    cta: 'Fill & Sign PDF / DOCX',
    shortCta: 'Fill & Sign',
    url: 'https://formise.app/tools/fill-and-sign-pdf',
  },
  compress500kb: {
    id: 'compress-500kb',
    code: '02',
    name: 'Compress <500KB',
    meta: 'Strict portal',
    cta: 'Compress Under 500KB',
    shortCta: 'Compress <500KB',
    url: 'https://formise.app/tools/compress-pdf-under-500kb',
  },
  compress1mb: {
    id: 'compress-1mb',
    code: '02',
    name: 'Compress <1MB',
    meta: 'Portal limits',
    cta: 'Compress Under 1MB',
    shortCta: 'Compress <1MB',
    url: 'https://formise.app/tools/compress-pdf-under-1mb',
  },
  compress2mb: {
    id: 'compress-2mb',
    code: '02',
    name: 'Compress <2MB',
    meta: 'Gov portals',
    cta: 'Compress Under 2MB',
    shortCta: 'Compress <2MB',
    url: 'https://formise.app/tools/compress-pdf-under-2mb',
  },
  compressUscis: {
    id: 'compress-uscis',
    code: '02',
    name: 'Compress <6MB',
    meta: 'USCIS limit',
    cta: 'Compress Under 6MB (USCIS)',
    shortCta: 'Compress <6MB',
    url: 'https://formise.app/tools/compress-pdf-for-uscis',
  },
  redactSsn: {
    id: 'redact-ssn',
    code: '03',
    name: 'Redact SSN',
    meta: 'True burn-in',
    cta: 'Permanently Redact SSN',
    shortCta: 'Redact SSN',
    url: 'https://formise.app/tools/permanently-redact-ssn-from-pdf',
  },
  fixXfa: {
    id: 'fix-xfa',
    code: '04',
    name: 'Fix XFA',
    meta: '"Please wait..."',
    cta: "Fix XFA 'Please Wait' Error",
    shortCta: 'Fix XFA Lock',
    url: 'https://formise.app/tools/fix-please-wait-xfa-pdf-chrome',
  },
  flattenStrip: {
    id: 'flatten-strip',
    code: '04',
    name: 'Flatten PDF',
    meta: 'Strip scripts',
    cta: 'Flatten & Strip Active Scripts',
    shortCta: 'Flatten & Strip JS',
    url: 'https://formise.app/tools/flatten-and-export-pdf',
  },
  mergeSplit: {
    id: 'merge-split',
    code: '05',
    name: 'Merge / Split',
    meta: 'Local pages',
    cta: 'Merge or Split PDF Pages',
    shortCta: 'Merge / Split',
    url: 'https://formise.app/tools/merge-and-split-pdf',
  },
  whatsappSign: {
    id: 'whatsapp-sign',
    code: '06',
    name: 'WhatsApp Sign',
    meta: 'E2EE link',
    cta: 'Send WhatsApp E2EE Sign Link',
    shortCta: 'WhatsApp Sign',
    url: 'https://formise.app/tools/send-pdf-to-sign-on-whatsapp',
  },
});

export const ACTIVE_SCRIPT_RULES = Object.freeze([
  {
    token: '/JavaScript',
    pattern: /\/JavaScript(?![A-Za-z0-9_])/g,
    severity: 'high',
    summary: 'Embedded PDF JavaScript action',
  },
  {
    token: '/JS',
    pattern: /\/JS(?![A-Za-z0-9_])/g,
    severity: 'high',
    summary: 'Inline or referenced JavaScript code',
  },
  {
    token: '/OpenAction',
    pattern: /\/OpenAction(?![A-Za-z0-9_])/g,
    severity: 'high',
    summary: 'Auto-run action triggered on open',
  },
  {
    token: '/AA',
    pattern: /\/AA(?![A-Za-z0-9_])/g,
    severity: 'high',
    summary: 'Additional page/field trigger actions',
  },
  {
    token: '/Launch',
    pattern: /\/Launch(?![A-Za-z0-9_])/g,
    severity: 'high',
    summary: 'External program/file launch action',
  },
  {
    token: '/SubmitForm',
    pattern: /\/SubmitForm(?![A-Za-z0-9_])/g,
    severity: 'medium',
    summary: 'Remote form submission action',
  },
]);

export const MAX_SCAN_BYTES = 50 * 1024 * 1024; // 50 MB UI safety limit
const MAX_STREAM_SCAN_BYTES = 2 * 1024 * 1024; // 2 MB per stream cap
const MAX_INFLATED_BYTES = 2 * 1024 * 1024; // Anti-zip-bomb cap per stream
const MAX_STREAMS_TO_INFLATE = 24;

const latin1Decoder = new TextDecoder('latin1');

function toUint8Array(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  throw new TypeError('Expected Uint8Array or ArrayBuffer.');
}

function bytesToLatin1(bytes) {
  return latin1Decoder.decode(bytes);
}

/**
 * Format byte sizes concisely for monospace telemetry.
 */
export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Locate `stream ... endstream` ranges in a PDF byte buffer.
 */
function findStreams(bytes, text) {
  const streams = [];
  const streamRe = /(?:^|[\r\n\s>\]])stream(\r\n|\n|\r)/g;
  let match;

  while ((match = streamRe.exec(text)) !== null) {
    const streamKwStart = match.index + match[0].indexOf('stream');
    const dataStart = streamKwStart + 6 + match[1].length;
    const endIdx = text.indexOf('endstream', dataStart);
    if (endIdx === -1) break;

    let dataEnd = endIdx;
    if (dataEnd > dataStart && bytes[dataEnd - 1] === 0x0a) dataEnd -= 1;
    if (dataEnd > dataStart && bytes[dataEnd - 1] === 0x0d) dataEnd -= 1;

    const dictLookbackStart = Math.max(0, streamKwStart - 768);
    const dictSlice = text.slice(dictLookbackStart, streamKwStart);
    const lastDictOpen = dictSlice.lastIndexOf('<<');
    const dictText = lastDictOpen !== -1 ? dictSlice.slice(lastDictOpen) : dictSlice;

    streams.push({
      dataStart,
      dataEnd,
      endstreamEnd: endIdx + 9,
      dictText,
    });
    streamRe.lastIndex = endIdx + 9;
  }

  return streams;
}

/**
 * Extract non-stream PDF structural text (dictionaries, catalogs, annotations, trailers).
 */
function extractStructureText(text, streams) {
  if (streams.length === 0) return text;
  const parts = [];
  let cursor = 0;
  for (const s of streams) {
    if (s.dataStart > cursor) {
      parts.push(text.slice(cursor, s.dataStart));
    }
    cursor = s.endstreamEnd;
  }
  if (cursor < text.length) {
    parts.push(text.slice(cursor));
  }
  return parts.join('\n');
}

/**
 * Inflate a FlateDecode PDF stream via Web Compression Streams API (zero deps).
 */
async function inflateStreamSafe(rawBytes) {
  if (typeof DecompressionStream === 'undefined') return null;
  if (rawBytes.byteLength === 0 || rawBytes.byteLength > MAX_STREAM_SCAN_BYTES) return null;

  for (const format of ['deflate', 'deflate-raw']) {
    try {
      const ds = new DecompressionStream(format);
      const writer = ds.writable.getWriter();
      const writePromise = writer.write(rawBytes).then(() => writer.close());
      const reader = ds.readable.getReader();

      const chunks = [];
      let total = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_INFLATED_BYTES) {
          await reader.cancel();
          break;
        }
        chunks.push(value);
      }
      await writePromise.catch(() => {});

      const merged = new Uint8Array(total);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.byteLength;
      }
      return bytesToLatin1(merged);
    } catch {
      // Try next format or skip malformed stream
    }
  }
  return null;
}

function buildRecommendations({ isXfa, hasHighRiskScripts, sizeBytes, hasAcroForm }) {
  const actions = [];
  const seen = new Set();

  const pushAction = (tool, reason, priority) => {
    if (seen.has(tool.url)) return;
    seen.add(tool.url);
    actions.push({
      id: tool.id,
      label: tool.cta,
      shortLabel: tool.shortCta,
      url: tool.url,
      reason,
      priority,
    });
  };

  if (isXfa) {
    pushAction(FORMISE_TOOLS.fixXfa, 'Dynamic XFA lock detected', 'critical');
  }

  if (hasHighRiskScripts) {
    pushAction(
      FORMISE_TOOLS.flattenStrip,
      'Active PDF scripts detected',
      isXfa ? 'high' : 'critical'
    );
  }

  if (sizeBytes > 6 * 1024 * 1024) {
    pushAction(FORMISE_TOOLS.compressUscis, 'Exceeds 6 MB USCIS limit', 'high');
  } else if (sizeBytes > 2 * 1024 * 1024) {
    pushAction(FORMISE_TOOLS.compress2mb, 'Exceeds 2 MB portal limit', 'high');
  } else if (sizeBytes > 1024 * 1024) {
    pushAction(FORMISE_TOOLS.compress1mb, 'Exceeds 1 MB portal limit', 'high');
  } else if (sizeBytes > 500 * 1024) {
    pushAction(FORMISE_TOOLS.compress500kb, 'Exceeds 500 KB strict limit', 'medium');
  }

  if (hasAcroForm) {
    pushAction(FORMISE_TOOLS.fillSign, 'Fillable AcroForm fields ready', 'primary');
    pushAction(FORMISE_TOOLS.whatsappSign, 'Request remote signature via E2EE', 'secondary');
  } else {
    pushAction(FORMISE_TOOLS.fillSign, 'Add text, checkboxes & signature', 'primary');
  }

  pushAction(FORMISE_TOOLS.redactSsn, 'True raster burn-in redaction', 'secondary');
  pushAction(FORMISE_TOOLS.whatsappSign, 'End-to-end encrypted sign link', 'secondary');

  return actions.slice(0, 3);
}

function analyzePdfCore(bytes, fileName, extraDecodedStreamTexts = []) {
  const sizeBytes = bytes.byteLength;
  const headerSlice = bytes.subarray(0, Math.min(1024, sizeBytes));
  const headerText = bytesToLatin1(headerSlice);
  const headerIdx = headerText.indexOf('%PDF-');

  if (headerIdx === -1) {
    return {
      valid: false,
      errorCode: 'INVALID_HEADER',
      errorMessage: 'Not a valid PDF file (missing %PDF- signature header).',
      fileName: fileName || 'document.pdf',
      sizeBytes,
      sizeFormatted: formatBytes(sizeBytes),
    };
  }

  const versionMatch = headerText.slice(headerIdx).match(/^%PDF-(\d+\.\d+)/);
  const pdfVersion = versionMatch ? versionMatch[1] : 'unknown';

  const fullText = bytesToLatin1(bytes);
  const streams = findStreams(bytes, fullText);
  const structureText = extractStructureText(fullText, streams);

  // Portal limits evaluation
  const portalLimits = PORTAL_LIMITS.map((limit) => ({
    id: limit.id,
    label: limit.label,
    subtitle: limit.subtitle,
    maxBytes: limit.maxBytes,
    pass: sizeBytes <= limit.maxBytes,
    overByBytes: sizeBytes > limit.maxBytes ? sizeBytes - limit.maxBytes : 0,
  }));

  // Page count estimate
  const pageMatches = structureText.match(/\/Type\s*\/Page(?![A-Za-z0-9_])/g);
  let pageCount = pageMatches ? pageMatches.length : 0;
  if (pageCount === 0) {
    const countMatches = [...structureText.matchAll(/\/Type\s*\/Pages[\s\S]{0,240}?\/Count\s+(\d+)/g)];
    if (countMatches.length > 0) {
      pageCount = Math.max(...countMatches.map((m) => parseInt(m[1], 10)));
    }
  }

  // AcroForm fillable fields detection
  const hasAcroForm = /\/AcroForm(?![A-Za-z0-9_])/.test(structureText);
  const fieldMatches = structureText.match(/\/FT\s*\/(Tx|Btn|Ch|Sig)(?![A-Za-z0-9_])/g);
  const fieldCount = fieldMatches ? fieldMatches.length : 0;
  const hasSignatureField = /\/FT\s*\/Sig(?![A-Za-z0-9_])|\/ByteRange\s*\[/.test(structureText);

  // Dynamic XFA ("Please wait...") detection
  const xfaMarkers = [];
  if (/\/XFA(?![A-Za-z0-9_])/.test(structureText)) {
    xfaMarkers.push('/XFA');
  }
  if (/\/NeedsRendering\s+true/i.test(structureText)) {
    xfaMarkers.push('/NeedsRendering');
  }

  const pleaseWaitRe = /please wait\.\.\.|if this message is not eventually replaced/i;
  const xdpXmlRe = /<xdp:xdp|http:\/\/www\.xfa\.org\/schema\//i;

  let hasPleaseWait = pleaseWaitRe.test(structureText);
  let hasXdpXml = xdpXmlRe.test(structureText);

  // Check uncompressed non-image streams synchronously
  for (const s of streams) {
    if (hasPleaseWait && hasXdpXml) break;
    if (/\/Subtype\s*\/Image(?![A-Za-z0-9_])/.test(s.dictText)) continue;
    if (/\/(FlateDecode|DCTDecode|JPXDecode|JBIG2Decode|CCITTFaxDecode)(?![A-Za-z0-9_])/.test(s.dictText)) {
      continue;
    }
    const len = s.dataEnd - s.dataStart;
    if (len <= 0 || len > MAX_STREAM_SCAN_BYTES) continue;
    const chunk = fullText.slice(s.dataStart, s.dataEnd);
    if (!hasPleaseWait && pleaseWaitRe.test(chunk)) hasPleaseWait = true;
    if (!hasXdpXml && xdpXmlRe.test(chunk)) hasXdpXml = true;
  }

  // Also check any asynchronously inflated FlateDecode streams
  for (const decoded of extraDecodedStreamTexts) {
    if (!hasPleaseWait && pleaseWaitRe.test(decoded)) hasPleaseWait = true;
    if (!hasXdpXml && xdpXmlRe.test(decoded)) hasXdpXml = true;
  }

  if (hasXdpXml) xfaMarkers.push('XDP/XML');
  if (hasPleaseWait) xfaMarkers.push('"Please wait..."');

  const isXfa = xfaMarkers.length > 0;
  const isDynamicXfa =
    isXfa &&
    (hasPleaseWait ||
      /\/NeedsRendering\s+true/i.test(structureText) ||
      /dynamic/i.test(structureText));

  // Active scripts & dangerous PDF actions scan (structural objects only)
  const activeScripts = [];
  for (const rule of ACTIVE_SCRIPT_RULES) {
    const matches = structureText.match(rule.pattern);
    if (matches && matches.length > 0) {
      activeScripts.push({
        token: rule.token,
        count: matches.length,
        severity: rule.severity,
        summary: rule.summary,
      });
    }
  }

  const hasHighRiskScripts = activeScripts.some((s) => s.severity === 'high');
  const scriptRisk = hasHighRiskScripts
    ? 'HIGH'
    : activeScripts.length > 0
      ? 'MEDIUM'
      : 'CLEAN';

  const recommendedActions = buildRecommendations({
    isXfa,
    hasHighRiskScripts,
    sizeBytes,
    hasAcroForm,
  });

  return {
    valid: true,
    fileName: fileName || 'document.pdf',
    pdfVersion,
    sizeBytes,
    sizeFormatted: formatBytes(sizeBytes),
    pageCount,
    portalLimits,
    xfa: {
      detected: isXfa,
      dynamic: isDynamicXfa,
      hasPleaseWait,
      markers: xfaMarkers,
    },
    acroForm: {
      detected: hasAcroForm,
      fieldCount,
      hasSignatureField,
    },
    scripts: {
      risk: scriptRisk,
      hasHighRisk: hasHighRiskScripts,
      findings: activeScripts,
      tokens: activeScripts.map((f) => f.token),
    },
    recommendedActions,
  };
}

/**
 * Synchronous local PDF inspection (fast, zero-dependency, covers headers, limits,
 * uncompressed XFA, AcroForm, and structural active scripts).
 */
export function inspectPdfBytes(input, fileName = 'document.pdf') {
  const bytes = toUint8Array(input);
  if (bytes.byteLength > MAX_SCAN_BYTES) {
    return {
      valid: false,
      errorCode: 'TOO_LARGE',
      errorMessage: `File exceeds ${formatBytes(MAX_SCAN_BYTES)} local inspector limit.`,
      fileName,
      sizeBytes: bytes.byteLength,
      sizeFormatted: formatBytes(bytes.byteLength),
    };
  }
  return analyzePdfCore(bytes, fileName);
}

/**
 * Full async local PDF inspection: also decompresses up to 24 FlateDecode text/XML
 * streams in-RAM via Web DecompressionStream to catch compressed XFA "Please wait..." pages.
 */
export async function inspectPdfBytesAsync(input, fileName = 'document.pdf') {
  const bytes = toUint8Array(input);
  if (bytes.byteLength > MAX_SCAN_BYTES) {
    return {
      valid: false,
      errorCode: 'TOO_LARGE',
      errorMessage: `File exceeds ${formatBytes(MAX_SCAN_BYTES)} local inspector limit.`,
      fileName,
      sizeBytes: bytes.byteLength,
      sizeFormatted: formatBytes(bytes.byteLength),
    };
  }

  const headerSlice = bytes.subarray(0, Math.min(1024, bytes.byteLength));
  if (bytesToLatin1(headerSlice).indexOf('%PDF-') === -1) {
    return analyzePdfCore(bytes, fileName);
  }

  const fullText = bytesToLatin1(bytes);
  const streams = findStreams(bytes, fullText);
  const decodedTexts = [];

  let inflatedCount = 0;
  for (const s of streams) {
    if (inflatedCount >= MAX_STREAMS_TO_INFLATE) break;
    if (/\/Subtype\s*\/Image(?![A-Za-z0-9_])/.test(s.dictText)) continue;
    if (!/\/FlateDecode(?![A-Za-z0-9_])/.test(s.dictText)) continue;
    const len = s.dataEnd - s.dataStart;
    if (len <= 0 || len > MAX_STREAM_SCAN_BYTES) continue;

    inflatedCount += 1;
    const inflated = await inflateStreamSafe(bytes.subarray(s.dataStart, s.dataEnd));
    if (inflated) {
      decodedTexts.push(inflated);
    }
  }

  return analyzePdfCore(bytes, fileName, decodedTexts);
}
