// Ersatz für firebase.js in der lokalen Vorschau: liefert feste Testdaten,
// ohne Anmeldung und ohne Netz. Wird von werkzeuge/vorschau/vorschau.mjs
// anstelle der echten firebase.js ausgeliefert.
//
// URL-Parameter:  ?leer  → Haushalt ohne Einträge (Saldo 0, leere Liste)

const E = (id, d) => ({ id, ...d });
const DATEN = [
  E('a', { typ: 'ausgabe', beschreibung: 'Wocheneinkauf Rewe', betragCent: 8640, datum: '2026-12-02', bezahltVon: 0, modus: 'gleich', wert: null, anteile: [4320, 4320], erstellt: 4 }),
  E('b', { typ: 'ausgabe', beschreibung: 'Pizza Freitagabend', betragCent: 3150, datum: '2026-12-01', bezahltVon: 1, modus: 'gleich', wert: null, anteile: [1575, 1575], erstellt: 3 }),
  E('c', { typ: 'ausgleich', beschreibung: 'Ausgleichszahlung', betragCent: 2000, datum: '2026-11-28', bezahltVon: 1, anteile: [2000, 0], erstellt: 2 }),
  E('d', { typ: 'ausgabe', beschreibung: 'Kinokarten', betragCent: 2400, datum: '2026-11-20', bezahltVon: 0, modus: 'voll', wert: null, anteile: [0, 2400], erstellt: 1 }),
  E('e', { typ: 'ausgabe', beschreibung: 'Miete November', betragCent: 95000, datum: '2026-11-01', bezahltVon: 1, modus: 'prozent', wert: 50, anteile: [47500, 47500], erstellt: 0 }),
];
const HAUSHALT = { id: 'h', mitglieder: ['flo@example.com', 'anna@example.com'], personen: ['Flo', 'Anna'] };

const leer = new URLSearchParams(location.search).has('leer');
const schnappschuss = (docs) => ({
  empty: !docs.length,
  docs: docs.map((d) => ({ id: d.id, data: () => d, metadata: {} })),
  metadata: { fromCache: false, hasPendingWrites: false },
});

export const auth = {};
export const db = {};
export const fa = {
  onAuthStateChanged: (_auth, cb) => setTimeout(() => cb({ email: HAUSHALT.mitglieder[0] })),
  GoogleAuthProvider: class {},
  signInWithPopup: async () => {},
  signOut: async () => {},
};
export const fs = {
  query: (ref) => ref,
  collection: (_db, ...pfad) => pfad.join('/'),
  where: () => null,
  doc: () => null,
  serverTimestamp: () => null,
  onSnapshot: (ref, _optionen, cb) => {
    const eintraege = String(ref).endsWith('eintraege');
    setTimeout(() => cb(schnappschuss(eintraege ? (leer ? [] : DATEN) : [HAUSHALT])));
    return () => {};
  },
  setDoc: async () => {},
  updateDoc: async () => {},
  deleteDoc: async () => {},
  writeBatch: () => ({ set() {}, delete() {}, commit: async () => {} }),
};
