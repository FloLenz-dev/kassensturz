// Erzeugt die App-Symbole als PNG – ohne Abhängigkeiten.
// Aufruf: node werkzeuge/icons.mjs
// Motiv: zwei sich überlappende Kreise (zwei Personen, ein gemeinsamer Teil).
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ZIEL = join(dirname(fileURLToPath(import.meta.url)), '..', 'icons');
const HG = [0x2f, 0x7d, 0x6d];
const KREIS_A = [0xff, 0xff, 0xff];
const KREIS_B = [0xbf, 0xe6, 0xdc];
const SCHNITT = [0x1d, 0x5c, 0x50];

/**
 * @param {number} groesse  Kantenlänge in Pixeln
 * @param {number} inhalt   Anteil der Fläche für das Motiv (maskable: kleiner, wegen Sicherheitszone)
 * @param {number} radius   Eckenradius des Hintergrunds relativ zur Größe (0 = volle Fläche)
 */
function zeichne(groesse, inhalt, radius) {
  const SS = 4; // Supersampling für glatte Kanten
  const px = Buffer.alloc(groesse * groesse * 4);
  const r = 0.2 * inhalt;            // Kreisradius (relativ)
  const ax = 0.5 - 0.11 * inhalt, bx = 0.5 + 0.11 * inhalt, cy = 0.5;
  const ecke = radius;

  for (let y = 0; y < groesse; y++) {
    for (let x = 0; x < groesse; x++) {
      let sum = [0, 0, 0, 0];
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const u = (x + (sx + 0.5) / SS) / groesse;
          const v = (y + (sy + 0.5) / SS) / groesse;
          // Abgerundetes Quadrat als Hintergrund
          const dx = Math.max(ecke - u, 0, u - (1 - ecke));
          const dy = Math.max(ecke - v, 0, v - (1 - ecke));
          if (ecke > 0 && dx * dx + dy * dy > ecke * ecke) continue;
          const inA = (u - ax) ** 2 + (v - cy) ** 2 <= r * r;
          const inB = (u - bx) ** 2 + (v - cy) ** 2 <= r * r;
          const f = inA && inB ? SCHNITT : inA ? KREIS_A : inB ? KREIS_B : HG;
          sum[0] += f[0]; sum[1] += f[1]; sum[2] += f[2]; sum[3] += 255;
        }
      }
      const n = SS * SS, i = (y * groesse + x) * 4;
      const a = sum[3] / n;
      // Farben ungewichtet mitteln, Alpha separat (vorher nur deckende Samples addiert)
      const deckend = sum[3] / 255 || 1;
      px[i] = sum[0] / deckend; px[i + 1] = sum[1] / deckend; px[i + 2] = sum[2] / deckend; px[i + 3] = a;
    }
  }
  return png(groesse, px);
}

// ---- minimaler PNG-Encoder ----
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(typ, daten) {
  const len = Buffer.alloc(4); len.writeUInt32BE(daten.length);
  const td = Buffer.concat([Buffer.from(typ, 'ascii'), daten]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(groesse, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(groesse, 0); ihdr.writeUInt32BE(groesse, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8 Bit, RGBA
  const zeilen = Buffer.alloc(groesse * (groesse * 4 + 1));
  for (let y = 0; y < groesse; y++) rgba.copy(zeilen, y * (groesse * 4 + 1) + 1, y * groesse * 4, (y + 1) * groesse * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(zeilen, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(ZIEL, { recursive: true });
writeFileSync(join(ZIEL, 'icon-192.png'), zeichne(192, 1, 0.22));
writeFileSync(join(ZIEL, 'icon-512.png'), zeichne(512, 1, 0.22));
writeFileSync(join(ZIEL, 'maskable-512.png'), zeichne(512, 0.8, 0)); // volle Fläche, Motiv in der Sicherheitszone
console.log('Symbole erzeugt in', ZIEL);
