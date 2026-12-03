// Lokale Vorschau der App mit Testdaten statt Firebase – plus Screenshots.
//
// Aufruf:
//   node werkzeuge/vorschau/vorschau.mjs            Screenshots hell + dunkel + leer
//   node werkzeuge/vorschau/vorschau.mjs --server   nur Server starten (Strg+C beendet),
//                                                   dann http://localhost:8765/ im Browser öffnen
//
// Die Screenshots zeigen eine Handybreite von 360 px und landen im Temp-Ordner
// (nicht im Repo); der Pfad wird ausgegeben. Benötigt Edge oder Chrome; ein anderer
// Browser lässt sich über die Umgebungsvariable BROWSER angeben.
//
// Der Server liefert die Projektdateien aus, ersetzt aber firebase.js durch
// firebase-attrappe.js und schaltet den Service Worker ab (sonst würde er die
// Vorschau zwischenspeichern).

import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { join, dirname, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const HIER = dirname(fileURLToPath(import.meta.url));
const PROJEKT = join(HIER, '..', '..');
const PORT = Number(process.env.PORT) || 8765;
const BREITE = 360;
const TYPEN = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  let pfad = decodeURIComponent(url.pathname);
  if (pfad === '/') pfad = '/index.html';
  try {
    let inhalt;
    if (pfad === '/firebase.js') {
      inhalt = await readFile(join(HIER, 'firebase-attrappe.js'));
    } else if (pfad === '/sw.js') {
      inhalt = 'self.addEventListener("install", () => self.skipWaiting());'; // kein Caching
    } else {
      const datei = normalize(join(PROJEKT, pfad));
      if (!datei.startsWith(normalize(PROJEKT))) throw new Error('außerhalb');
      inhalt = await readFile(datei);
      if (pfad === '/index.html' && url.searchParams.has('schmal')) {
        // Headless-Browser haben eine Mindestfensterbreite – die Handybreite über den body erzwingen.
        inhalt = String(inhalt).replace('<body>', `<body style="width:${BREITE}px;overflow-x:hidden">`);
      }
    }
    res.writeHead(200, { 'Content-Type': TYPEN[extname(pfad)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(inhalt);
  } catch {
    res.writeHead(404).end('nicht gefunden');
  }
});

function findeBrowser() {
  const kandidaten = [
    process.env.BROWSER,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium',
  ].filter(Boolean);
  const gefunden = kandidaten.find((p) => existsSync(p));
  if (!gefunden) throw new Error('Kein Edge/Chrome gefunden – Pfad über BROWSER=... angeben.');
  return gefunden;
}

function screenshot(browser, ziel, url, dunkel) {
  const args = [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--virtual-time-budget=3000',
    `--window-size=${BREITE * 2},1400`, `--screenshot=${ziel}`,
    ...(dunkel ? ['--force-dark-mode', '--blink-settings=preferredColorScheme=0'] : []),
    url,
  ];
  return new Promise((ok, fehler) => execFile(browser, args, (e) => (e ? fehler(e) : ok(ziel))));
}

await new Promise((ok) => server.listen(PORT, ok));
const basis = `http://localhost:${PORT}/`;

if (process.argv.includes('--server')) {
  console.log(`Vorschau läuft: ${basis}   (leer: ${basis}?leer)   – Strg+C beendet.`);
} else {
  try {
    const browser = findeBrowser();
    const ordner = join(tmpdir(), 'kassensturz-vorschau');
    await mkdir(ordner, { recursive: true });
    const bilder = [
      await screenshot(browser, join(ordner, 'hell.png'), `${basis}?schmal`, false),
      await screenshot(browser, join(ordner, 'dunkel.png'), `${basis}?schmal`, true),
      await screenshot(browser, join(ordner, 'leer.png'), `${basis}?schmal&leer`, false),
    ];
    console.log('Screenshots:\n' + bilder.map((b) => '  ' + b).join('\n'));
  } finally {
    server.close();
  }
}
