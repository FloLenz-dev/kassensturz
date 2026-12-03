/* global Logik */
import { auth, db, fa, fs } from './firebase.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);
const ALTER_SPEICHER = 'kassensturz-v1'; // localStorage der ersten, rein lokalen Version

// ---------- Zustand ----------
let nutzer = null;          // Firebase-User
let haushalt = null;        // { id, mitglieder, personen }
let eintraege = [];
let bearbeiteId = null;
let offenId = null;
let neuId = null;            // gerade eingetragen → kurz hervorheben
let letzterSaldo = null;     // für die kleine Feier beim Ausgleichen          // angetippter Eintrag, zeigt Bearbeiten/Löschen
let abmeldenHaushalte = null;
let abmeldenEintraege = null;

const name = (i) => haushalt.personen[i];
const meinIndex = () => Math.max(0, haushalt.mitglieder.indexOf(meineMail()));
const meineMail = () => (nutzer?.email || '').toLowerCase();
const heute = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const centAlsText = (c) => (c / 100).toFixed(2).replace('.', ',');
const eintragRef = (id) => fs.doc(db, 'haushalte', haushalt.id, 'eintraege', id);
const neueId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2));

function zeigeAnsicht(welche) {
  for (const a of ['laden', 'anmelden', 'einrichten', 'app']) $(`#ansicht-${a}`).hidden = a !== welche;
  $('#btn-einstellungen').hidden = welche !== 'app';
}

// ---------- Anmeldung ----------
fa.onAuthStateChanged(auth, (u) => {
  nutzer = u;
  abmeldenHaushalte?.();
  abmeldenEintraege?.();
  haushalt = null;
  eintraege = [];
  if (!u) { zeigeAnsicht('anmelden'); return; }
  $$('.meine-mail').forEach((el) => { el.textContent = meineMail(); });
  zeigeAnsicht('laden');
  beobachteHaushalt();
});

$('#btn-anmelden').addEventListener('click', async () => {
  const provider = new fa.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  $('#fehler-anmelden').textContent = '';
  try {
    await fa.signInWithPopup(auth, provider);
  } catch (e) {
    if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment'].includes(e.code)) {
      await fa.signInWithRedirect(auth, provider);
    } else if (e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') {
      $('#fehler-anmelden').textContent = e.code === 'auth/unauthorized-domain'
        ? `Diese Adresse (${location.hostname}) ist in Firebase noch nicht freigegeben (Authentication → Settings → Authorized domains).`
        : 'Anmeldung fehlgeschlagen: ' + (e.code || e.message);
    }
  }
});

$$('.btn-abmelden').forEach((b) => b.addEventListener('click', () => {
  if ($('#dlg-einstellungen').open) $('#dlg-einstellungen').close();
  fa.signOut(auth);
}));

// ---------- Haushalt ----------
function beobachteHaushalt() {
  const q = fs.query(fs.collection(db, 'haushalte'), fs.where('mitglieder', 'array-contains', meineMail()));
  abmeldenHaushalte = fs.onSnapshot(q, { includeMetadataChanges: true }, (snap) => {
    if (snap.empty) {
      // Leerer Cache heißt noch nicht "kein Haushalt" – auf den Server warten,
      // sonst würde offline womöglich ein zweiter Haushalt angelegt.
      if (snap.metadata.fromCache) {
        if (!navigator.onLine) $('#ansicht-laden').innerHTML = '<p class="hinweis">Keine Verbindung – beim ersten Start wird Internet gebraucht.</p>';
        return;
      }
      haushalt = null;
      abmeldenEintraege?.();
      zeigeAnsicht('einrichten');
      return;
    }
    const d = snap.docs[0];
    const neu = { id: d.id, ...d.data() };
    const wechsel = !haushalt || haushalt.id !== neu.id;
    haushalt = neu;
    if (wechsel) beobachteEintraege();
    else zeichneAlles();
  }, (e) => zeigeFehlerGlobal(e));
}

function beobachteEintraege(versuch = 0) {
  abmeldenEintraege?.();
  const hid = haushalt.id;
  const ref = fs.collection(db, 'haushalte', hid, 'eintraege');
  abmeldenEintraege = fs.onSnapshot(ref, { includeMetadataChanges: true }, (snap) => {
    versuch = 0;
    eintraege = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    $('#sync').textContent = snap.metadata.hasPendingWrites ? 'wird synchronisiert …'
      : snap.metadata.fromCache ? 'offline' : '';
    const ersterAufruf = $('#ansicht-app').hidden;
    zeigeAnsicht('app');
    if (ersterAufruf) formularZuruecksetzen();
    zeichneAlles();
  }, (e) => {
    // Direkt nach dem Anlegen kennt der Server den Haushalt noch nicht, die Regeln
    // lehnen das Mitlesen dann ab. Der Listener ist damit tot – kurz warten, neu starten.
    if (e.code === 'permission-denied' && versuch < 5) {
      setTimeout(() => { if (haushalt?.id === hid) beobachteEintraege(versuch + 1); }, 1000 * (versuch + 1));
      return;
    }
    zeigeFehlerGlobal(e);
  });
}

function zeigeFehlerGlobal(e) {
  console.error(e);
  const text = e.code === 'permission-denied'
    ? `Kein Zugriff – ist ${meineMail()} freigeschaltet (config/zugang) und sind die Firestore-Regeln eingespielt?`
    : 'Fehler bei der Verbindung: ' + (e.code || e.message);
  zeigeAnsicht(haushalt ? 'app' : 'einrichten');
  fehler(text);
  $('#fehler-einrichten').textContent = text;
}

$('#form-einrichten').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = ev.target;
  const mail1 = f.mail1.value.trim().toLowerCase();
  if (mail1 === meineMail()) { $('#fehler-einrichten').textContent = 'Bitte die Adresse der anderen Person eintragen.'; return; }
  try {
    await fs.setDoc(fs.doc(db, 'haushalte', neueId()), {
      mitglieder: [meineMail(), mail1],
      personen: [f.name0.value.trim(), f.name1.value.trim()],
      erstellt: fs.serverTimestamp(),
    });
  } catch (e) {
    $('#fehler-einrichten').textContent = 'Anlegen fehlgeschlagen: ' + (e.code || e.message);
  }
});

// ---------- Darstellung ----------
function zeichneAlles() {
  if (!haushalt) return;
  zeichnePersonen();
  zeichneBilanz();
  zeichneListe();
  aktualisiereWertFeld();
}

function zeichnePersonen() {
  $$('.personen-auswahl').forEach((sel) => {
    const alt = sel.value || String(meinIndex());
    sel.innerHTML = haushalt.personen.map((n, i) => `<option value="${i}">${esc(n)}</option>`).join('');
    sel.value = alt;
  });
  aktualisiereAusgleichEmpfaenger();
}

const initiale = (i) => esc((name(i) || '?').trim().charAt(0).toUpperCase() || '?');
const avatar = (i, extra = '') => `<span class="avatar p${i} ${extra}" aria-hidden="true">${initiale(i)}</span>`;

function gruss() {
  const h = new Date().getHours();
  const wort = h < 5 ? 'Gute Nacht' : h < 11 ? 'Guten Morgen' : h < 18 ? 'Hallo' : 'Guten Abend';
  return `${wort}, ${esc(name(meinIndex()))}!`;
}

function zeichneBilanz() {
  const s = Logik.saldo(eintraege);
  const el = $('#bilanz');
  const ich = meinIndex(), du = 1 - ich;
  const kopf = `<p class="gruss">${gruss()}</p><div class="paar">${avatar(0)}${avatar(1)}</div>`;
  if (letzterSaldo !== null && letzterSaldo !== 0 && s === 0) konfetti(el);
  letzterSaldo = s;
  if (s === 0) {
    el.innerHTML = `${kopf}<p class="gross">Ihr seid quitt 🎉</p>
      <p class="unter">Alles ausgeglichen zwischen ${esc(name(0))} und ${esc(name(1))}.</p>`;
    el.dataset.stand = 'null';
    return;
  }
  // s > 0: Person 1 schuldet Person 0.
  const glaeubiger = s > 0 ? 0 : 1;
  const betrag = Logik.formatBetrag(Math.abs(s));
  if (glaeubiger === ich) {
    el.innerHTML = `${kopf}<p class="unter">Du bekommst von ${esc(name(du))}</p><p class="gross">${betrag}</p>`;
    el.dataset.stand = 'plus';
  } else {
    el.innerHTML = `${kopf}<p class="unter">Du schuldest ${esc(name(du))}</p><p class="gross">${betrag}</p>`;
    el.dataset.stand = 'minus';
  }
}

function zeichneListe() {
  const liste = $('#liste');
  const sortiert = [...eintraege].sort((a, b) =>
    b.datum.localeCompare(a.datum) || (b.erstellt || 0) - (a.erstellt || 0));
  if (!sortiert.length) {
    liste.innerHTML = `<li class="leer"><span class="leer-symbol" aria-hidden="true">🧾</span>
      Noch nichts eingetragen.<br>Die erste gemeinsame Ausgabe kommt bestimmt!</li>`;
    return;
  }
  const ich = meinIndex();
  let monat = '';
  liste.innerHTML = sortiert.map((e) => {
    const d = new Date(e.datum + 'T00:00');
    const m = d.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
    const kopf = m !== monat ? `<li class="monat">${esc(m)}</li>` : '';
    monat = m;
    const tag = d.toLocaleDateString('de-DE', { day: '2-digit', month: 'short' });
    const zahler = e.bezahltVon;
    let titel, detail, wirkung;
    if (e.typ === 'ausgleich') {
      titel = 'Ausgleich';
      detail = `${tag} · ${esc(name(zahler))} hat ${esc(name(1 - zahler))} bezahlt`;
      wirkung = '<span class="wirkung">beglichen</span>';
    } else {
      titel = esc(e.beschreibung);
      detail = `${tag} · ${esc(name(zahler))} hat bezahlt · ${beschreibeAufteilung(e)}`;
      const andere = 1 - zahler;
      const offen = e.anteile[andere];
      if (!offen) wirkung = '<span class="wirkung">nichts zu teilen</span>';
      else if (zahler === ich) wirkung = `<span class="wirkung plus">bekommst ${Logik.formatBetrag(offen)}</span>`;
      else wirkung = `<span class="wirkung minus">schuldest ${Logik.formatBetrag(offen)}</span>`;
    }
    const klassen = [e.typ, e.id === bearbeiteId && 'markiert', e.id === offenId && 'offen', e.id === neuId && 'neu']
      .filter(Boolean).join(' ');
    const symbol = e.typ === 'ausgleich'
      ? `<span class="symbol ausgleich-symbol" aria-hidden="true">🤝</span>`
      : `<span class="symbol" aria-hidden="true">${Logik.symbolFuer(e.beschreibung)}${avatar(zahler, 'mini')}</span>`;
    return `${kopf}<li class="eintrag ${klassen}" data-id="${esc(e.id)}">
      ${symbol}
      <span class="text"><strong>${titel}</strong><small>${detail}</small></span>
      <span class="betrag">${Logik.formatBetrag(e.betragCent)}${wirkung}</span>
      <span class="knoepfe">
        ${e.typ === 'ausgabe' ? '<button class="leise klein" data-aktion="bearbeiten">✎ Bearbeiten</button>' : ''}
        <button class="leise klein warn" data-aktion="loeschen">✕ Löschen</button>
      </span>
    </li>`;
  }).join('');
}

function konfetti(ziel) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const farben = ['#ffd166', '#ef476f', '#06d6a0', '#4f86d9', '#ffffff'];
  for (let i = 0; i < 28; i++) {
    const k = document.createElement('i');
    k.className = 'konfetti';
    k.style.left = `${10 + Math.random() * 80}%`;
    k.style.background = farben[i % farben.length];
    k.style.setProperty('--dx', `${(Math.random() - 0.5) * 120}px`);
    k.style.setProperty('--dreh', `${Math.random() * 720 - 360}deg`);
    k.style.animationDelay = `${Math.random() * 0.25}s`;
    ziel.appendChild(k);
    setTimeout(() => k.remove(), 1800);
  }
}

// Hervorhebung nur einmal abspielen, nicht bei jedem späteren Neuzeichnen.
function merkeNeu(id) {
  neuId = id;
  setTimeout(() => { if (neuId === id) neuId = null; }, 1500);
  return id;
}

let toastTimer = null;
function toast(text) {
  const el = $('#toast');
  if (!el) return; // z. B. kurz nach einem Update mit noch altem index.html
  el.textContent = text;
  el.classList.add('sichtbar');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('sichtbar'), 2000);
}

function beschreibeAufteilung(e) {
  switch (e.modus) {
    case 'gleich': return 'halbe-halbe';
    case 'prozent': return `${e.wert} % / ${100 - e.wert} %`;
    case 'betrag': return `${Logik.formatBetrag(e.anteile[0])} / ${Logik.formatBetrag(e.anteile[1])}`;
    case 'voll': return `${esc(name(1 - e.bezahltVon))} übernimmt alles`;
    default: return '';
  }
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fehler(text) {
  $('#fehler').textContent = text || '';
}

// Schreibvorgänge nicht abwarten: Firestore übernimmt sie sofort lokal und
// synchronisiert im Hintergrund (auch offline). Fehler werden trotzdem angezeigt.
function schreibe(promise) {
  promise.catch((e) => fehler('Speichern fehlgeschlagen: ' + (e.code || e.message)));
}

// ---------- Formular Ausgabe ----------
const fa_ = $('#form-ausgabe');

function aktualisiereWertFeld() {
  const modus = fa_.modus.value;
  $('#feld-wert').hidden = !(modus === 'prozent' || modus === 'betrag');
  $('#feld-wert-text').textContent = modus === 'prozent'
    ? `Anteil von ${name(0)} (%)`
    : `Anteil von ${name(0)} (€)`;
  aktualisiereVorschau();
}

/** Liest das Ausgabe-Formular aus; wirft bei ungültigen Eingaben. */
function leseAusgabe() {
  const betragCent = Logik.parseBetrag(fa_.betrag.value);
  if (!betragCent) throw new Error('Bitte einen gültigen Betrag größer 0 eingeben.');
  const bezahltVon = Number(fa_.bezahltVon.value);
  const modus = fa_.modus.value;
  let wert = null;
  if (modus === 'prozent') {
    wert = Number(fa_.wert.value.replace(',', '.'));
    if (fa_.wert.value.trim() === '' || Number.isNaN(wert)) throw new Error('Bitte einen Prozentwert eingeben.');
  } else if (modus === 'betrag') {
    wert = Logik.parseBetrag(fa_.wert.value);
    if (wert === null) throw new Error('Bitte den Anteil als Betrag eingeben.');
  }
  const anteile = Logik.berechneAnteile(betragCent, bezahltVon, modus, wert);
  return {
    typ: 'ausgabe',
    beschreibung: fa_.beschreibung.value.trim(),
    betragCent, datum: fa_.datum.value, bezahltVon, modus, wert, anteile,
  };
}

function aktualisiereVorschau() {
  const v = $('#vorschau');
  try {
    if (!fa_.betrag.value.trim()) { v.textContent = ''; return; }
    const e = leseAusgabe();
    v.textContent = `${name(0)}: ${Logik.formatBetrag(e.anteile[0])} · ${name(1)}: ${Logik.formatBetrag(e.anteile[1])}`;
  } catch {
    v.textContent = '';
  }
}

function formularZuruecksetzen() {
  fa_.reset();
  fa_.datum.value = heute();
  fa_.bezahltVon.value = String(meinIndex());
  bearbeiteId = null;
  $('#btn-speichern').textContent = 'Hinzufügen';
  $('#btn-abbrechen').hidden = true;
  aktualisiereWertFeld();
  zeichneListe();
}

fa_.addEventListener('submit', (ev) => {
  ev.preventDefault();
  try {
    const daten = leseAusgabe();
    if (bearbeiteId) {
      schreibe(fs.updateDoc(eintragRef(bearbeiteId), { ...daten, geaendertVon: meineMail() }));
      toast('Änderung gespeichert ✓');
    } else {
      schreibe(fs.setDoc(eintragRef(merkeNeu(neueId())), { ...daten, erstellt: Date.now(), erstelltVon: meineMail() }));
      toast('Ausgabe eingetragen ✓');
    }
    fehler('');
    formularZuruecksetzen();
    fa_.beschreibung.focus();
  } catch (e) {
    fehler(e.message);
  }
});

fa_.modus.addEventListener('change', aktualisiereWertFeld);
fa_.addEventListener('input', aktualisiereVorschau);
$('#btn-abbrechen').addEventListener('click', formularZuruecksetzen);

function bearbeiten(id) {
  const e = eintraege.find((x) => x.id === id);
  if (!e) return;
  zeigeTab('ausgabe');
  bearbeiteId = id;
  fa_.beschreibung.value = e.beschreibung;
  fa_.betrag.value = centAlsText(e.betragCent);
  fa_.datum.value = e.datum;
  fa_.bezahltVon.value = String(e.bezahltVon);
  fa_.modus.value = e.modus;
  fa_.wert.value = e.modus === 'betrag' ? centAlsText(e.wert) : e.modus === 'prozent' ? String(e.wert) : '';
  $('#btn-speichern').textContent = 'Änderung speichern';
  $('#btn-abbrechen').hidden = false;
  aktualisiereWertFeld();
  zeichneListe();
  fa_.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// ---------- Formular Ausgleich ----------
const fg = $('#form-ausgleich');

function aktualisiereAusgleichEmpfaenger() {
  fg.an.value = name(1 - Number(fg.von.value || 0));
}

fg.von.addEventListener('change', aktualisiereAusgleichEmpfaenger);

$('#btn-alles-ausgleichen').addEventListener('click', () => {
  const s = Logik.saldo(eintraege);
  if (s === 0) { fehler('Es ist nichts offen.'); return; }
  fg.von.value = s > 0 ? '1' : '0';
  aktualisiereAusgleichEmpfaenger();
  fg.betrag.value = centAlsText(Math.abs(s));
  fehler('');
});

fg.addEventListener('submit', (ev) => {
  ev.preventDefault();
  const betragCent = Logik.parseBetrag(fg.betrag.value);
  if (!betragCent) { fehler('Bitte einen gültigen Betrag größer 0 eingeben.'); return; }
  const von = Number(fg.von.value);
  schreibe(fs.setDoc(eintragRef(merkeNeu(neueId())), {
    typ: 'ausgleich', beschreibung: 'Ausgleichszahlung', betragCent, datum: fg.datum.value,
    bezahltVon: von, anteile: Logik.ausgleichsAnteile(von, betragCent),
    erstellt: Date.now(), erstelltVon: meineMail(),
  }));
  toast('Zahlung eingetragen ✓');
  fehler('');
  fg.reset();
  fg.datum.value = heute();
  fg.von.value = String(meinIndex());
  aktualisiereAusgleichEmpfaenger();
});

// ---------- Tabs ----------
function zeigeTab(tab) {
  $$('.tab').forEach((b) => b.classList.toggle('aktiv', b.dataset.tab === tab));
  fa_.hidden = tab !== 'ausgabe';
  fg.hidden = tab !== 'ausgleich';
  fehler('');
}
$$('.tab').forEach((b) => b.addEventListener('click', () => zeigeTab(b.dataset.tab)));

// ---------- Liste: Bearbeiten / Löschen ----------
$('#liste').addEventListener('click', (ev) => {
  const knopf = ev.target.closest('button[data-aktion]');
  if (!knopf) {
    // Antippen eines Eintrags blendet Bearbeiten/Löschen ein bzw. aus.
    const li = ev.target.closest('.eintrag[data-id]');
    if (!li) return;
    offenId = offenId === li.dataset.id ? null : li.dataset.id;
    zeichneListe();
    return;
  }
  const id = knopf.closest('[data-id]').dataset.id;
  if (knopf.dataset.aktion === 'bearbeiten') bearbeiten(id);
  if (knopf.dataset.aktion === 'loeschen') {
    const e = eintraege.find((x) => x.id === id);
    if (!e || !confirm(`„${e.beschreibung}“ (${Logik.formatBetrag(e.betragCent)}) löschen?`)) return;
    if (bearbeiteId === id) formularZuruecksetzen();
    schreibe(fs.deleteDoc(eintragRef(id)));
    toast('Gelöscht');
  }
});

// ---------- Einstellungen ----------
const dlg = $('#dlg-einstellungen');
const fe = $('#form-einstellungen');

$('#btn-einstellungen').addEventListener('click', () => {
  fe.name0.value = name(0);
  fe.name1.value = name(1);
  fe.mail1.value = haushalt.mitglieder[1];
  // Person 2 soll sich nicht versehentlich selbst aussperren.
  fe.mail1.disabled = meinIndex() === 1;
  $('#btn-lokal-uebernehmen').hidden = !lokaleDaten();
  dlg.showModal();
});

dlg.addEventListener('close', () => {
  if (dlg.returnValue !== 'speichern') return;
  const n0 = fe.name0.value.trim(), n1 = fe.name1.value.trim();
  const mail1 = fe.mail1.value.trim().toLowerCase();
  if (!n0 || !n1 || !mail1) return;
  if (mail1 === haushalt.mitglieder[0]) { fehler('Person 2 braucht eine andere Adresse als Person 1.'); return; }
  schreibe(fs.updateDoc(fs.doc(db, 'haushalte', haushalt.id), {
    personen: [n0, n1],
    mitglieder: [haushalt.mitglieder[0], mail1],
  }));
});

// ---------- Export / Import ----------
function pruefeEintraege(liste) {
  if (!Array.isArray(liste)) throw new Error('Ungültiges Datenformat');
  for (const e of liste) {
    const ok = Number.isInteger(e.betragCent) && e.betragCent > 0 && (e.bezahltVon === 0 || e.bezahltVon === 1) &&
      Array.isArray(e.anteile) && e.anteile[0] + e.anteile[1] === e.betragCent &&
      ['ausgabe', 'ausgleich'].includes(e.typ) && /^\d{4}-\d{2}-\d{2}$/.test(e.datum);
    if (!ok) throw new Error('Ungültiger Eintrag: ' + JSON.stringify(e));
  }
  return liste;
}

function lokaleDaten() {
  try {
    const d = JSON.parse(localStorage.getItem(ALTER_SPEICHER));
    return d && Array.isArray(d.eintraege) && d.eintraege.length ? d : null;
  } catch { return null; }
}

/** Ersetzt alle Einträge des Haushalts (in Paketen, Firestore erlaubt max. 500 pro Batch). */
async function ersetzeAlleEintraege(neue) {
  const ops = [
    ...eintraege.map((e) => (b) => b.delete(eintragRef(e.id))),
    ...neue.map((e) => {
      const { id, ...rest } = e;
      return (b) => b.set(eintragRef(id || neueId()), { ...rest, wert: rest.wert ?? null });
    }),
  ];
  for (let i = 0; i < ops.length; i += 400) {
    const batch = fs.writeBatch(db);
    ops.slice(i, i + 400).forEach((op) => op(batch));
    await batch.commit();
  }
}

$('#btn-export').addEventListener('click', () => {
  const daten = { personen: haushalt.personen, eintraege };
  const blob = new Blob([JSON.stringify(daten, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `kassensturz-${heute()}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});

async function importiere(daten) {
  const neue = pruefeEintraege(daten.eintraege);
  if (!confirm(`${neue.length} Einträge übernehmen? Die ${eintraege.length} vorhandenen Einträge werden ersetzt.`)) return false;
  await ersetzeAlleEintraege(neue);
  formularZuruecksetzen();
  dlg.close();
  return true;
}

$('#datei-import').addEventListener('change', async (ev) => {
  const datei = ev.target.files[0];
  ev.target.value = '';
  if (!datei) return;
  try {
    await importiere(JSON.parse(await datei.text()));
  } catch (e) {
    alert('Import fehlgeschlagen: ' + e.message);
  }
});

$('#btn-lokal-uebernehmen').addEventListener('click', async () => {
  try {
    if (await importiere(lokaleDaten())) localStorage.removeItem(ALTER_SPEICHER);
  } catch (e) {
    alert('Übernahme fehlgeschlagen: ' + e.message);
  }
});

// ---------- PWA ----------
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('Service Worker:', e));
}
