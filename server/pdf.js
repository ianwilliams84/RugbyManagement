// Turns an HTML page into a PDF with the Chrome or Edge already on this
// computer, run headless. No extra packages needed. Set PDF_BROWSER in the
// env file to point at a different Chromium-based browser.
import { execFile } from 'child_process';
import fs from 'fs/promises';
import { existsSync } from 'fs';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';

const CANDIDATES = [
  process.env.PDF_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge',
].filter(Boolean);

export function findBrowser() {
  return CANDIDATES.find(p => existsSync(p)) || null;
}

export async function htmlToPdf(html) {
  const browser = findBrowser();
  if (!browser) throw new Error('No Chrome or Edge found to make the PDF. Install one, or set PDF_BROWSER in the env file.');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rugby-pdf-'));
  try {
    const page = path.join(dir, 'plan.html');
    const out = path.join(dir, 'plan.pdf');
    await fs.writeFile(page, html, 'utf8');
    const args = [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--disable-extensions', '--hide-scrollbars', `--user-data-dir=${path.join(dir, 'profile')}`,
      '--no-pdf-header-footer', '--print-to-pdf-no-header', '--run-all-compositor-stages-before-draw',
      '--virtual-time-budget=2000', `--print-to-pdf=${out}`, pathToFileURL(page).href,
    ];
    await new Promise((resolve, reject) => {
      execFile(browser, args, { timeout: 60000, windowsHide: true }, (err) => {
        // The browser can exit non-zero after writing the file; judge by the file.
        if (err && !existsSync(out)) reject(new Error(`The browser couldn't make the PDF: ${err.message}`));
        else resolve();
      });
    });
    const pdf = await fs.readFile(out);
    if (pdf.length < 100) throw new Error('The PDF came out empty.');
    return pdf;
  } finally {
    fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
