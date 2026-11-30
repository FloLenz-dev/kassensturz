// Firebase-Anbindung. Die Konfiguration ist nicht geheim – geschützt werden die Daten
// durch die Anmeldung und die Regeln in firestore.rules.
const V = '13.4.0';
const { initializeApp } = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`);
const authMod = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-auth.js`);
const fsMod = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-firestore.js`);

const firebaseConfig = {
  apiKey: 'AIzaSyBiu9tNPK7qqnNYIuf_e8anjLfPfeYf04U',
  authDomain: 'kassensturz-ddb51.firebaseapp.com',
  projectId: 'kassensturz-ddb51',
  storageBucket: 'kassensturz-ddb51.firebasestorage.app',
  messagingSenderId: '521313859945',
  appId: '1:521313859945:web:e50902bb19f128d5f6e5f8',
};

const app = initializeApp(firebaseConfig);
export const auth = authMod.getAuth(app);
auth.languageCode = 'de';

// Offline-Cache: Einträge funktionieren auch ohne Netz und werden später abgeglichen.
export const db = fsMod.initializeFirestore(app, {
  localCache: fsMod.persistentLocalCache({ tabManager: fsMod.persistentMultipleTabManager() }),
});

export const fa = authMod; // Auth-Funktionen
export const fs = fsMod;   // Firestore-Funktionen
