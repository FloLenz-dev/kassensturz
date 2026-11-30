'use strict';
/* global Logik */

const SPEICHER_SCHLUESSEL = 'kassensturz-v1';
const $ = (sel) => document.querySelector(sel);

// ---------- Zustand ----------
let zustand = laden();
let bearbeiteId = null;

function laden() {
  try {
    const roh = localStorage.getItem(SPEICHER_SCHLUESSEL);
    if (roh) return pruefeDaten(JSON.parse(roh));
  } catch (e) {
    console.warn('Gespeicherte Daten unlesbar, starte neu.', e);
  }
  return { personen: ['Person A', 'Person B'], eintraege: [] };
}

function speichern() {
  localStorage.setItem(SPEICHER_SCHLUESSEL, JSON.stringify(zustand));
}

function pruefeDaten(d) {
  if (!d || !Array.isArray(d.personen) || d.personen.length !== 2 || !Array.isArray(d.eintraege)) {
    throw new Error('Ungültiges Datenformat');
  }
  for (const e of d.eintraege) {
    const ok = Number.isInteger(e.betragCent) && (e.bezahltVon === 0 || e.bezahltVon === 1) &&
      Array.isArray(e.anteile) && e.anteile[0] + e.anteile[1] === e.betragCent;
    if (!ok) throw new Error('Ungültiger Eintrag: ' + JSON.stringify(e));
  }
  return d;
}

const name = (i) => zustand.personen[i];
const heute = () => new Date().toISOString().slice(0, 10);
const neueId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()));

// ---------- Darstellung ----------
function zeichneAlles() {
  zeichnePersonen();
  zeichneBilanz();
  zeichneListe();
  aktualisiereWertFeld();
}

function zeichnePersonen() {
  document.querySelectorAll('.personen-auswahl').forEach((sel) => {
    const alt = sel.value || '0';
    sel.innerHTML = zustand.personen.map((n, i) => `<option value="${i}">${esc(n)}</option>`).join('');
    sel.value = alt;
  });
  aktualisiereAusgleichEmpfaenger();
}

function zeichneBilanz() {
  const s = Logik.saldo(zustand.eintraege);
  const el = $('#bilanz');
  if (s === 0) {
    el.innerHTML = `<p class="gross">Alles ausgeglichen</p><p class="hinweis">${esc(name(0))} und ${esc(name(1))} sind quitt.</p>`;
    el.dataset.stand = 'null';
  } else {
    const schuldner = s > 0 ? 1 : 0;
    el.innerHTML = `<p class="hinweis">${esc(name(schuldner))} schuldet ${esc(name(1 - schuldner))}</p>
      <p class="gross">${Logik.formatBetrag(Math.abs(s))}</p>`;
    el.dataset.stand = 'offen';
  }
}

function zeichneListe() {
  const liste = $('#liste');
  const sortiert = [...zustand.eintraege].sort((a, b) =>
    b.datum.localeCompare(a.datum) || (b.erstellt || 0) - (a.erstellt || 0));
  if (!sortiert.length) {
    liste.innerHTML = '<li class="leer">Noch keine Einträge.</li>';
    return;
  }
  liste.innerHTML = sortiert.map((e) => {
    const datum = new Date(e.datum + 'T00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
    let titel, detail, wirkung;
    if (e.typ === 'ausgleich') {
      titel = 'Ausgleichszahlung';
      detail = `${esc(name(e.bezahltVon))} → ${esc(name(1 - e.bezahltVon))}`;
      wirkung = '';
    } else {
      titel = esc(e.beschreibung);
      detail = `${esc(name(e.bezahltVon))} hat bezahlt · ${beschreibeAufteilung(e)}`;
      const andere = 1 - e.bezahltVon;
      const geliehen = e.anteile[andere];
      wirkung = geliehen
        ? `<span class="wirkung">${esc(name(andere))}: ${Logik.formatBetrag(geliehen)}</span>`
        : '<span class="wirkung">nichts zu teilen</span>';
    }
    return `<li class="eintrag ${e.typ}${e.id === bearbeiteId ? ' markiert' : ''}" data-id="${e.id}">
      <span class="datum">${datum}</span>
      <span class="text"><strong>${titel}</strong><small>${detail}</small></span>
      <span class="betrag">${Logik.formatBetrag(e.betragCent)}${wirkung}</span>
      <span class="knoepfe">
        ${e.typ === 'ausgabe' ? '<button class="leise mini" data-aktion="bearbeiten" title="Bearbeiten">✎</button>' : ''}
        <button class="leise mini" data-aktion="loeschen" title="Löschen">✕</button>
      </span>
    </li>`;
  }).join('');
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

// ---------- Formular Ausgabe ----------
const fa = $('#form-ausgabe');

function aktualisiereWertFeld() {
  const modus = fa.modus.value;
  const feld = $('#feld-wert');
  feld.hidden = !(modus === 'prozent' || modus === 'betrag');
  $('#feld-wert-text').textContent = modus === 'prozent'
    ? `Anteil von ${name(0)} (%)`
    : `Anteil von ${name(0)} (€)`;
  aktualisiereVorschau();
}

/** Liest das Ausgabe-Formular aus; wirft bei ungültigen Eingaben. */
function leseAusgabe() {
  const betragCent = Logik.parseBetrag(fa.betrag.value);
  if (!betragCent) throw new Error('Bitte einen gültigen Betrag größer 0 eingeben.');
  const bezahltVon = Number(fa.bezahltVon.value);
  const modus = fa.modus.value;
  let wert = null;
  if (modus === 'prozent') {
    wert = Number(fa.wert.value.replace(',', '.'));
    if (fa.wert.value.trim() === '' || Number.isNaN(wert)) throw new Error('Bitte einen Prozentwert eingeben.');
  } else if (modus === 'betrag') {
    wert = Logik.parseBetrag(fa.wert.value);
    if (wert === null) throw new Error('Bitte den Anteil als Betrag eingeben.');
  }
  const anteile = Logik.berechneAnteile(betragCent, bezahltVon, modus, wert);
  return {
    typ: 'ausgabe',
    beschreibung: fa.beschreibung.value.trim(),
    betragCent, datum: fa.datum.value, bezahltVon, modus, wert, anteile,
  };
}

function aktualisiereVorschau() {
  const v = $('#vorschau');
  try {
    if (!fa.betrag.value.trim()) { v.textContent = ''; return; }
    const e = leseAusgabe();
    v.textContent = `${name(0)}: ${Logik.formatBetrag(e.anteile[0])} · ${name(1)}: ${Logik.formatBetrag(e.anteile[1])}`;
  } catch {
    v.textContent = '';
  }
}

function formularZuruecksetzen() {
  fa.reset();
  fa.datum.value = heute();
  bearbeiteId = null;
  $('#btn-speichern').textContent = 'Hinzufügen';
  $('#btn-abbrechen').hidden = true;
  aktualisiereWertFeld();
  zeichneListe();
}

fa.addEventListener('submit', (ev) => {
  ev.preventDefault();
  try {
    const daten = leseAusgabe();
    if (bearbeiteId) {
      const i = zustand.eintraege.findIndex((e) => e.id === bearbeiteId);
      zustand.eintraege[i] = { ...zustand.eintraege[i], ...daten };
    } else {
      zustand.eintraege.push({ id: neueId(), erstellt: Date.now(), ...daten });
    }
    speichern();
    fehler('');
    formularZuruecksetzen();
    zeichneBilanz();
    fa.beschreibung.focus();
  } catch (e) {
    fehler(e.message);
  }
});

fa.modus.addEventListener('change', aktualisiereWertFeld);
fa.addEventListener('input', aktualisiereVorschau);
$('#btn-abbrechen').addEventListener('click', formularZuruecksetzen);

function bearbeiten(id) {
  const e = zustand.eintraege.find((x) => x.id === id);
  if (!e) return;
  zeigeTab('ausgabe');
  bearbeiteId = id;
  fa.beschreibung.value = e.beschreibung;
  fa.betrag.value = (e.betragCent / 100).toFixed(2).replace('.', ',');
  fa.datum.value = e.datum;
  fa.bezahltVon.value = String(e.bezahltVon);
  fa.modus.value = e.modus;
  fa.wert.value = e.modus === 'betrag' ? (e.wert / 100).toFixed(2).replace('.', ',')
    : e.modus === 'prozent' ? String(e.wert) : '';
  $('#btn-speichern').textContent = 'Änderung speichern';
  $('#btn-abbrechen').hidden = false;
  aktualisiereWertFeld();
  zeichneListe();
  fa.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// ---------- Formular Ausgleich ----------
const fg = $('#form-ausgleich');

function aktualisiereAusgleichEmpfaenger() {
  fg.an.value = name(1 - Number(fg.von.value || 0));
}

fg.von.addEventListener('change', aktualisiereAusgleichEmpfaenger);

$('#btn-alles-ausgleichen').addEventListener('click', () => {
  const s = Logik.saldo(zustand.eintraege);
  if (s === 0) { fehler('Es ist nichts offen.'); return; }
  fg.von.value = s > 0 ? '1' : '0';
  aktualisiereAusgleichEmpfaenger();
  fg.betrag.value = (Math.abs(s) / 100).toFixed(2).replace('.', ',');
  fehler('');
});

fg.addEventListener('submit', (ev) => {
  ev.preventDefault();
  const betragCent = Logik.parseBetrag(fg.betrag.value);
  if (!betragCent) { fehler('Bitte einen gültigen Betrag größer 0 eingeben.'); return; }
  const von = Number(fg.von.value);
  zustand.eintraege.push({
    id: neueId(), erstellt: Date.now(), typ: 'ausgleich', beschreibung: 'Ausgleichszahlung',
    betragCent, datum: fg.datum.value, bezahltVon: von, anteile: Logik.ausgleichsAnteile(von, betragCent),
  });
  speichern();
  fehler('');
  fg.reset();
  fg.datum.value = heute();
  zeichneAlles();
});

// ---------- Tabs ----------
function zeigeTab(tab) {
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('aktiv', b.dataset.tab === tab));
  fa.hidden = tab !== 'ausgabe';
  fg.hidden = tab !== 'ausgleich';
  fehler('');
}
document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => zeigeTab(b.dataset.tab)));

// ---------- Liste: Bearbeiten / Löschen ----------
$('#liste').addEventListener('click', (ev) => {
  const knopf = ev.target.closest('button[data-aktion]');
  if (!knopf) return;
  const id = knopf.closest('[data-id]').dataset.id;
  if (knopf.dataset.aktion === 'bearbeiten') bearbeiten(id);
  if (knopf.dataset.aktion === 'loeschen') {
    const e = zustand.eintraege.find((x) => x.id === id);
    if (!confirm(`„${e.beschreibung}“ (${Logik.formatBetrag(e.betragCent)}) löschen?`)) return;
    zustand.eintraege = zustand.eintraege.filter((x) => x.id !== id);
    if (bearbeiteId === id) formularZuruecksetzen();
    speichern();
    zeichneAlles();
  }
});

// ---------- Einstellungen, Export, Import ----------
const dlg = $('#dlg-einstellungen');
const fe = $('#form-einstellungen');

$('#btn-einstellungen').addEventListener('click', () => {
  fe.name0.value = name(0);
  fe.name1.value = name(1);
  dlg.showModal();
});

dlg.addEventListener('close', () => {
  if (dlg.returnValue !== 'speichern') return;
  const n0 = fe.name0.value.trim(), n1 = fe.name1.value.trim();
  if (n0 && n1) {
    zustand.personen = [n0, n1];
    speichern();
    zeichneAlles();
  }
});

$('#btn-export').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(zustand, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `kassensturz-${heute()}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});

$('#datei-import').addEventListener('change', async (ev) => {
  const datei = ev.target.files[0];
  ev.target.value = '';
  if (!datei) return;
  try {
    const daten = pruefeDaten(JSON.parse(await datei.text()));
    if (!confirm(`${daten.eintraege.length} Einträge importieren? Die aktuellen Daten werden ersetzt.`)) return;
    zustand = daten;
    speichern();
    formularZuruecksetzen();
    zeichneAlles();
    dlg.close();
  } catch (e) {
    alert('Import fehlgeschlagen: ' + e.message);
  }
});

// ---------- Start ----------
fa.datum.value = heute();
fg.datum.value = heute();
zeichneAlles();
