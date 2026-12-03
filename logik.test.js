// Ausführen mit: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('./logik.js');

test('parseBetrag versteht deutsches und englisches Format', () => {
  assert.equal(L.parseBetrag('12,34'), 1234);
  assert.equal(L.parseBetrag('12.34'), 1234);
  assert.equal(L.parseBetrag('1.234,5'), 123450);
  assert.equal(L.parseBetrag('7 €'), 700);
  assert.equal(L.parseBetrag('0,1'), 10);
  assert.equal(L.parseBetrag('abc'), null);
  assert.equal(L.parseBetrag('1,234'), null);
  assert.equal(L.parseBetrag(''), null);
});

test('formatBetrag', () => {
  assert.equal(L.formatBetrag(1234), '12,34 €');
  assert.equal(L.formatBetrag(-5), '-0,05 €');
  assert.equal(L.formatBetrag(123456789), '1.234.567,89 €');
});

test('gleiche Aufteilung: ungerader Cent geht an den Zahler', () => {
  assert.deepEqual(L.berechneAnteile(1001, 0, 'gleich'), [501, 500]);
  assert.deepEqual(L.berechneAnteile(1001, 1, 'gleich'), [500, 501]);
});

test('Prozent, Betrag, voll', () => {
  assert.deepEqual(L.berechneAnteile(1000, 0, 'prozent', 30), [300, 700]);
  assert.deepEqual(L.berechneAnteile(1000, 0, 'betrag', 250), [250, 750]);
  assert.deepEqual(L.berechneAnteile(1000, 0, 'voll'), [0, 1000]);
  assert.deepEqual(L.berechneAnteile(1000, 1, 'voll'), [1000, 0]);
  assert.throws(() => L.berechneAnteile(1000, 0, 'betrag', 2000));
  assert.throws(() => L.berechneAnteile(1000, 0, 'prozent', 120));
});

test('Saldo und Ausgleich', () => {
  const eintraege = [
    // A zahlt 100 €, halbe-halbe → B schuldet 50 €
    { bezahltVon: 0, betragCent: 10000, anteile: L.berechneAnteile(10000, 0, 'gleich') },
    // B zahlt 30 €, halbe-halbe → A schuldet 15 €
    { bezahltVon: 1, betragCent: 3000, anteile: L.berechneAnteile(3000, 1, 'gleich') },
  ];
  assert.equal(L.saldo(eintraege), 3500); // B schuldet A 35 €
  // B gleicht 35 € an A aus
  eintraege.push({ bezahltVon: 1, betragCent: 3500, anteile: L.ausgleichsAnteile(1, 3500) });
  assert.equal(L.saldo(eintraege), 0);
});

test('symbolFuer erkennt typische Ausgaben', () => {
  assert.equal(L.symbolFuer('Wocheneinkauf Rewe'), '🛒');
  assert.equal(L.symbolFuer('Pizza Freitagabend'), '🍕');
  assert.equal(L.symbolFuer('Kinokarten'), '🎬');
  assert.equal(L.symbolFuer('dm Zahnpasta'), '🧴');
  assert.equal(L.symbolFuer('Admin-Gebühr'), '🧾');   // „dm“ nur als ganzes Wort
  assert.equal(L.symbolFuer('Barbecue'), '🧾');       // „bar“ nur als ganzes Wort
  assert.equal(L.symbolFuer('Miete Dezember'), '🏠');
  assert.equal(L.symbolFuer(''), '🧾');
});
