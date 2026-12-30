// Cloud mode: one shared library in Firestore for a small invited group.
// Loaded on demand by app.js (dynamic import), so the public app never
// downloads Firebase unless someone opens the shared library.
//
// Layout:
//   shared/library/songs/{songId}   { data, title, updated, updatedBy }
//   shared/library/meta/setlists    { data, updated, updatedBy }
//   shared/library/meta/groups      { data, … } — every folder path, so empty folders persist
//   shared/library/takes/{takeId}   { songId, songTitle, ts, durMs, ext, mime, name, size, by }
//   shared/library/checks/{songId}  { items: { itemId: { by, at } } } — the album checklist's ticks
//   Storage: library/takes/{takeId}.{ext} — the take's audio
// `data` is the song (or setlist array) as JSON text: songs carry nested arrays
// (riffs, strums) that Firestore can't store as fields, and JSON keeps the
// stored shape identical to what localStorage holds.
//
// Who may read/write is decided by firestore.rules (an email allow-list), not
// here. Firestore's offline cache keeps the library usable without signal;
// edits sync when the connection returns.

import { firebaseConfig } from './cloud-config.js?v=2';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js';
import {
  getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut as fbSignOut,
} from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, onSnapshot, writeBatch, setDoc, deleteDoc, serverTimestamp, getDocs, getDoc, deleteField, increment,
} from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js';
import {
  getStorage, ref, uploadBytes, getDownloadURL, deleteObject,
} from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-storage.js';

export const configured = !!(firebaseConfig.apiKey && firebaseConfig.projectId);

let app, auth, db, storage;
function init() {
  if (app) return;
  if (!configured) throw new Error('cloud-config.js has no Firebase config yet');
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });
  storage = getStorage(app);
}

const songsCol = () => collection(db, 'shared', 'library', 'songs');
const metaDoc = (name) => doc(db, 'shared', 'library', 'meta', name);
const takesCol = () => collection(db, 'shared', 'library', 'takes');
const checksCol = () => collection(db, 'shared', 'library', 'checks');
const takeRef = (t) => ref(storage, `library/takes/${t.id}.${t.ext}`);

// Resolves with the signed-in user (or null) once Firebase has restored the
// session from its own storage.
export function whenUser() {
  init();
  return new Promise((resolve) => {
    const off = onAuthStateChanged(auth, (u) => { off(); resolve(u); });
  });
}

export async function signIn() {
  init();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  return cred.user;
}

export async function signOut() {
  init();
  await fbSignOut(auth);
}

// Notes that this member opened the shared library: when last, and how many
// times. Nothing in the app waits for it or shows it.
export function markOpened() {
  const u = auth && auth.currentUser;
  if (!u) return Promise.resolve();
  return setDoc(doc(db, 'shared', 'library', 'visits', u.uid),
    { email: u.email, app: { last: serverTimestamp(), opens: increment(1) } }, { merge: true }).catch(() => {});
}

// What an account that has been shut out is told: its message the first time,
// '' after that, null if it was never shut out. Only that account can read its
// own document: blocked/{email} { message, seen }.
export async function fetchBlocked() {
  const u = auth && auth.currentUser;
  if (!u) return null;
  try {
    const at = doc(db, 'blocked', u.email.toLowerCase());
    const snap = await getDoc(at);
    if (!snap.exists()) return null;
    if (snap.get('seen')) return '';
    await setDoc(at, { seen: serverTimestamp() }, { merge: true }).catch(() => {});
    return snap.get('message');
  } catch { return null; }
}

export function userEmail() {
  return auth && auth.currentUser ? auth.currentUser.email : null;
}

// What was last written to or read from the server, by id, as the JSON text
// stored in `data`. sync() writes only what differs; the listener ignores
// snapshots that match, so our own writes never bounce back as "remote" edits.
const known = new Map();
const knownMeta = {}; // meta doc name -> its last-known `data` text
// Songs the app reshaped as it read them (an older stored form, see `normalize`
// in watchSongs), as the JSON they would now save as. sync() treats that as
// unchanged too, so reading an old song never writes it: its stored copy only
// moves to the new form when someone edits it.
const clean = new Map();
function readSong(id, data, normalize) {
  const s = JSON.parse(data);
  if (normalize && normalize(s)) clean.set(id, songJson(s));
  else clean.delete(id);
  return s;
}

// When the server stored a song, in ms (null for older docs, or a write it hasn't confirmed).
function serverMillis(d) {
  const at = d.get('at', { serverTimestamps: 'estimate' });
  return at && at.toMillis ? at.toMillis() : null;
}

function songJson(s) {
  // Folder-mode and draft bookkeeping never belongs in the shared copy, nor
  // do fields the app keeps for itself (`_by`, who last saved it).
  const { draft, libId, path, subpath, ...rest } = s;
  for (const k of Object.keys(rest)) if (k.startsWith('_')) delete rest[k];
  return JSON.stringify(rest);
}

// Watch the library. `onInit(songs)` fires once with the full list; after that
// `onChange({ type: 'set'|'removed', song|id })` fires per edit someone else
// made. `onError(err)` gets permission failures (not on the allow-list).
// `normalize(song)` brings an older stored form up to date in place and
// returns whether it changed anything.
export function watchSongs({ onInit, onChange, onError, normalize }) {
  init();
  let first = true, pending = null, timer = null;
  const start = (snap) => {
    first = false;
    clearTimeout(timer);
    const list = [];
    snap.forEach((d) => {
      const data = d.get('data');
      try {
        const s = readSong(d.id, data, normalize);
        s._by = d.get('updatedBy') || ''; // who saved it last, for "changed since you looked"
        s._at = serverMillis(d);
        list.push(s);
        known.set(d.id, data);
      } catch { /* skip a corrupt doc */ }
    });
    onInit(list);
  };
  // The first answer usually comes from this browser's offline copy, which can
  // be days old. Online, wait for the server's (a few seconds at most) so the
  // app opens on what's really there; offline, the copy is all there is.
  return onSnapshot(songsCol(), { includeMetadataChanges: true }, (snap) => {
    if (first) {
      if (snap.metadata.fromCache && navigator.onLine) {
        pending = snap;
        if (!timer) timer = setTimeout(() => { if (first) start(pending); }, 4000);
        return;
      }
      start(snap);
      return;
    }
    if (snap.metadata.hasPendingWrites) return; // our own write, already applied
    for (const ch of snap.docChanges()) {
      const id = ch.doc.id;
      if (ch.type === 'removed') {
        if (!known.has(id)) continue;
        known.delete(id);
        onChange({ type: 'removed', id });
        continue;
      }
      const data = ch.doc.get('data');
      if (known.get(id) === data) continue; // unchanged, or only its sync state moved
      let song;
      try { song = readSong(id, data, normalize); } catch { continue; }
      known.set(id, data);
      song._by = ch.doc.get('updatedBy') || '';
      song._at = serverMillis(ch.doc);
      onChange({ type: 'set', song, by: song._by });
    }
  }, onError);
}

// Bring the server in line with the local song list: write changed or new
// songs, delete ones that are gone. Cheap to call after every edit.
export async function syncSongs(songs) {
  init();
  const batch = writeBatch(db);
  let n = 0;
  const live = new Set();
  const by = userEmail() || '';
  const before = new Map(); // to undo `known` if the write is refused
  for (const s of songs) {
    if (s.draft) continue;
    live.add(s.id);
    const data = songJson(s);
    if (known.get(s.id) === data || clean.get(s.id) === data) continue;
    clean.delete(s.id);
    before.set(s.id, known.get(s.id));
    known.set(s.id, data);
    batch.set(doc(songsCol(), s.id), { data, title: s.title || '', updated: s.updated || Date.now(), updatedBy: by, at: serverTimestamp() });
    n++;
  }
  for (const id of [...known.keys()]) {
    if (live.has(id)) continue;
    before.set(id, known.get(id));
    known.delete(id);
    batch.delete(doc(songsCol(), id));
    n++;
  }
  // With the offline cache, commit() resolves once the server has the write;
  // offline it waits, so don't await it from the UI.
  if (!n) return;
  try { await batch.commit(); }
  catch (err) {
    for (const [id, v] of before) { if (v === undefined) known.delete(id); else known.set(id, v); }
    throw err;
  }
  // Only once the server has it: a refused write leaves the last editor as it was.
  for (const s of songs) if (before.has(s.id)) s._by = by;
}

// Copy songs in from elsewhere (this browser, open folders) on joining.
// Batches top out at 500 writes.
export async function copyIn(songs) {
  init();
  const by = userEmail() || '';
  for (let i = 0; i < songs.length; i += 400) {
    const batch = writeBatch(db);
    for (const s of songs.slice(i, i + 400)) {
      batch.set(doc(songsCol(), s.id), { data: songJson(s), title: s.title || '', updated: s.updated || Date.now(), updatedBy: by, at: serverTimestamp() });
    }
    await batch.commit();
  }
}

// The library's small shared lists (setlists, folders), one JSON doc each.
export function watchMeta(name, onValue) {
  init();
  return onSnapshot(metaDoc(name), (snap) => {
    if (snap.metadata.hasPendingWrites) return;
    const data = snap.exists() ? snap.get('data') : '[]';
    if (data === knownMeta[name]) return;
    knownMeta[name] = data;
    // Second argument: when the server stored it, in ms, for "edited 2 h ago".
    const at = snap.exists() ? snap.get('updated', { serverTimestamps: 'estimate' }) : null;
    try { onValue(JSON.parse(data), { at: at && at.toMillis ? at.toMillis() : null }); } catch { /* keep what we have */ }
  }, () => {});
}

export async function syncMeta(name, value) {
  init();
  const data = JSON.stringify(value);
  if (data === knownMeta[name]) return;
  const before = knownMeta[name];
  knownMeta[name] = data;
  try { await setDoc(metaDoc(name), { data, updated: serverTimestamp(), updatedBy: userEmail() || '' }); }
  catch (err) { knownMeta[name] = before; throw err; }
}

export const watchSetlists = (onSetlists) => watchMeta('setlists', onSetlists);
export const syncSetlists = (list) => syncMeta('setlists', list);

// One-off reads, for copying in from outside the library (nothing is watched yet).
export async function fetchSongs(normalize) {
  init();
  const snap = await getDocs(songsCol());
  const list = [];
  snap.forEach((d) => {
    try {
      const s = JSON.parse(d.get('data'));
      if (normalize) normalize(s);
      s._by = d.get('updatedBy') || ''; // who saved it last, for the copy-in preview
      list.push(s);
    } catch { /* skip */ }
  });
  return list;
}

export async function fetchMeta(name) {
  init();
  const snap = await getDoc(metaDoc(name));
  try { return snap.exists() ? JSON.parse(snap.get('data')) : []; } catch { return []; }
}

// ---- Takes -----------------------------------------------------------------
// Audio goes to Storage first and the Firestore record second, so a take only
// appears in anyone's list once its audio is there to play.

const TAKE_MIME = { wav: 'audio/wav', m4a: 'audio/mp4', webm: 'audio/webm', mp3: 'audio/mpeg' };

export async function uploadTake(t, songId) {
  init();
  const contentType = t.mime || TAKE_MIME[t.ext] || 'audio/wav';
  await uploadBytes(takeRef(t), t.blob, { contentType });
  await setDoc(doc(takesCol(), t.id), {
    songId, songTitle: t.songTitle || '', ts: t.ts, durMs: t.durMs || 0, ext: t.ext,
    mime: contentType, name: t.name, size: t.blob.size, by: userEmail() || '', kind: t.kind || '',
    label: t.label || '', tags: t.tags || [],
    backing: t.backing || null, // which track it was recorded to, and where they met
  });
}

// Refile, rename or retag a shared take for everyone: `fields` is any of
// kind, label, name and tags.
export async function setTakeMeta(id, fields) {
  init();
  await setDoc(doc(takesCol(), id), fields, { merge: true });
}

// One-off read of every take's record, for copying in (nothing is watched yet).
export async function fetchTakes() {
  init();
  const snap = await getDocs(takesCol());
  return snap.docs.map((d) => Object.assign({ id: d.id }, d.data()));
}

// `onTakes(list)` gets every take's record, now and after each change.
export function watchTakes(onTakes) {
  init();
  return onSnapshot(takesCol(), (snap) => {
    onTakes(snap.docs.map((d) => Object.assign({ id: d.id }, d.data())));
  }, () => {});
}

export function takeUrl(t) {
  init();
  return getDownloadURL(takeRef(t));
}

export async function deleteTake(t) {
  init();
  try { await deleteObject(takeRef(t)); }
  catch (err) { if (!err || err.code !== 'storage/object-not-found') throw err; }
  await deleteDoc(doc(takesCol(), t.id));
}

// ---- Album checklist -------------------------------------------------------
// One document per song holding its ticks as a map, written with merge so each
// tick is its own field: two people ticking different boxes on the same song,
// or ticking while someone edits the lyrics, never overwrite each other.

// `onChecks({ songId: { itemId: { by, at } } })` with every song's ticks,
// now and after each change (including your own, straight away).
export function watchChecks(onChecks) {
  init();
  return onSnapshot(checksCol(), (snap) => {
    const all = {};
    snap.forEach((d) => {
      const items = d.get('items', { serverTimestamps: 'estimate' }) || {};
      const out = {};
      for (const [id, v] of Object.entries(items)) {
        if (!v) continue;
        out[id] = { by: v.by || '', at: v.at && v.at.toMillis ? v.at.toMillis() : null };
      }
      all[d.id] = out;
    });
    onChecks(all);
  }, () => {});
}

export async function setCheck(songId, itemId, on) {
  init();
  const value = on ? { by: userEmail() || '', at: serverTimestamp() } : deleteField();
  await setDoc(doc(checksCol(), songId), { items: { [itemId]: value } }, { merge: true });
}
