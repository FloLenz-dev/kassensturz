// Reine Rechenlogik – ohne DOM, damit sie im Browser und in Node (Tests) läuft.
// Alle Beträge werden intern in Cent (ganze Zahlen) geführt, um Rundungsfehler zu vermeiden.

(function (global) {
  'use strict';

  /** "12,34" / "12.34" / "1.234,5" → 1234 Cent; ungültig → null */
  function parseBetrag(text) {
    if (typeof text === 'number') return Number.isFinite(text) ? Math.round(text * 100) : null;
    let s = String(text).trim().replace(/\s|€/g, '');
    if (!s) return null;
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); // deutsches Format
    if (!/^\d+(\.\d{0,2})?$/.test(s)) return null;
    return Math.round(parseFloat(s) * 100);
  }

  /** 1234 → "12,34 €" */
  function formatBetrag(cent) {
    const vorzeichen = cent < 0 ? '-' : '';
    const abs = Math.abs(cent);
    const euro = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return `${vorzeichen}${euro},${String(abs % 100).padStart(2, '0')} €`;
  }

  /**
   * Berechnet, welchen Anteil jede Person an einer Ausgabe trägt.
   * @param {number} betragCent  Gesamtbetrag
   * @param {number} zahler      0 oder 1 – wer bezahlt hat
   * @param {string} modus       'gleich' | 'prozent' | 'betrag' | 'voll'
   * @param {number} wert        prozent: Anteil von Person 0 in %; betrag: Anteil von Person 0 in Cent
   * @returns {[number, number]} Anteile in Cent (Summe = betragCent)
   */
  function berechneAnteile(betragCent, zahler, modus, wert) {
    let a0;
    switch (modus) {
      case 'gleich': {
        // Ungerader Cent geht an den Zahler, damit niemand "zu viel" schuldet.
        const halb = Math.floor(betragCent / 2);
        a0 = zahler === 0 ? betragCent - halb : halb;
        break;
      }
      case 'prozent':
        if (!(wert >= 0 && wert <= 100)) throw new Error('Prozent muss zwischen 0 und 100 liegen.');
        a0 = Math.round((betragCent * wert) / 100);
        break;
      case 'betrag':
        if (!(Number.isInteger(wert) && wert >= 0 && wert <= betragCent)) {
          throw new Error('Anteil muss zwischen 0 und dem Gesamtbetrag liegen.');
        }
        a0 = wert;
        break;
      case 'voll':
        // Die jeweils andere Person schuldet den vollen Betrag.
        a0 = zahler === 0 ? 0 : betragCent;
        break;
      default:
        throw new Error('Unbekannter Aufteilungsmodus: ' + modus);
    }
    return [a0, betragCent - a0];
  }

  /**
   * Saldo von Person 0: positiv = Person 1 schuldet Person 0, negativ = umgekehrt.
   * Ausgaben: Zahler bekommt seinen Betrag gutgeschrieben, jeder wird mit seinem Anteil belastet.
   * Ausgleichszahlungen sind als Einträge mit anteile = [0, b] bzw. [b, 0] modelliert.
   */
  function saldo(eintraege) {
    let s = 0;
    for (const e of eintraege) {
      if (e.bezahltVon === 0) s += e.betragCent;
      s -= e.anteile[0];
    }
    return s;
  }

  /** Erzeugt einen Ausgleichs-Eintrag: von → an zahlt betragCent. */
  function ausgleichsAnteile(von, betragCent) {
    return von === 0 ? [0, betragCent] : [betragCent, 0];
  }

  // Symbol passend zur Beschreibung. Kurze Stichwörter (≤ 3 Zeichen) nur als ganzes Wort,
  // längere auch mitten im Wort („Wocheneinkauf“ → einkauf).
  const SYMBOLE = [
    ['🍕', ['pizza']],
    ['🍔', ['burger', 'döner', 'doener', 'imbiss', 'pommes']],
    ['🍣', ['sushi']],
    ['🍽️', ['restaurant', 'essen gehen', 'abendessen', 'mittagessen', 'lieferando', 'wolt']],
    ['☕', ['café', 'cafe', 'kaffee', 'cappuccino']],
    ['🥐', ['bäcker', 'baecker', 'brötchen', 'frühstück']],
    ['🍻', ['bier', 'kneipe', 'drinks', 'cocktail', 'bar']],
    ['🍷', ['wein']],
    ['🧴', ['drogerie', 'rossmann', 'müller', 'dm']],
    ['🛒', ['einkauf', 'supermarkt', 'rewe', 'edeka', 'aldi', 'lidl', 'netto', 'penny', 'kaufland', 'markt', 'lebensmittel']],
    ['🎬', ['kino', 'film']],
    ['📺', ['netflix', 'disney', 'streaming', 'prime']],
    ['🎵', ['spotify', 'konzert', 'musik']],
    ['🏠', ['miete', 'wohnung', 'nebenkosten']],
    ['⚡', ['strom', 'gas']],
    ['📶', ['internet', 'wlan', 'handy']],
    ['⛽', ['tanken', 'benzin', 'diesel', 'sprit']],
    ['🚆', ['bahn', 'zug', 'ticket', 'öpnv', 'bus']],
    ['🚕', ['taxi', 'uber']],
    ['🚗', ['auto', 'parken', 'werkstatt']],
    ['✈️', ['flug', 'urlaub', 'reise']],
    ['🏨', ['hotel', 'airbnb', 'ferienwohnung']],
    ['🎁', ['geschenk', 'geburtstag']],
    ['💊', ['apotheke', 'arzt', 'medikament']],
    ['🐾', ['tierfutter', 'futter', 'tierarzt', 'katze', 'hund']],
    ['🛋️', ['ikea', 'möbel', 'deko']],
    ['👕', ['kleidung', 'schuhe', 'jacke']],
    ['🧹', ['putzmittel', 'haushalt', 'putzen']],
    ['🌷', ['blumen', 'pflanze']],
    ['🎟️', ['eintritt', 'museum', 'zoo', 'theater']],
  ].map(([sym, woerter]) => [sym, woerter.map((w) => (w.length <= 3
    ? new RegExp(`(^|[^a-zäöüß])${w}($|[^a-zäöüß])`)
    : { test: (t) => t.includes(w) }))]);

  function symbolFuer(beschreibung) {
    const t = String(beschreibung || '').toLowerCase();
    for (const [sym, muster] of SYMBOLE) if (muster.some((m) => m.test(t))) return sym;
    return '🧾';
  }

  const Logik = { parseBetrag, formatBetrag, berechneAnteile, saldo, ausgleichsAnteile, symbolFuer };
  if (typeof module !== 'undefined' && module.exports) module.exports = Logik;
  else global.Logik = Logik;
})(typeof window !== 'undefined' ? window : globalThis);
