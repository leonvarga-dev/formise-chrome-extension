// Formise — Zero-Upload PDF Toolkit (Manifest V3 Service Worker)
// Permissions: contextMenus ONLY. Zero tracking, zero telemetry, zero remote calls.

const MENU_ID = 'formise-pdf-open';
const TARGET_URL = 'https://formise.app/tools/fill-and-sign-pdf';

const PDF_LINK_PATTERNS = [
  '*://*/*.pdf',
  '*://*/*.pdf?*',
  '*://*/*.pdf#*',
  '*://*/*.PDF',
  '*://*/*.PDF?*',
  '*://*/*.PDF#*',
];

function registerContextMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_ID,
      title: 'Formise: Fill, Sign, Redact or Compress (Zero-Upload)',
      contexts: ['link'],
      targetUrlPatterns: PDF_LINK_PATTERNS,
    });
  });
}

chrome.runtime.onInstalled.addListener(() => {
  registerContextMenus();
});

chrome.runtime.onStartup.addListener(() => {
  registerContextMenus();
});

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId !== MENU_ID) return;
  chrome.tabs.create({ url: TARGET_URL });
});
