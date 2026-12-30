/* Jam Tab Writer — chords-over-lyrics editor.
   No build step, no dependencies. State lives in localStorage; songs
   can also be exported to / imported from plain text files. */

'use strict';

const STORE_KEY = 'gtw.songs.v1';
const LAST_KEY = 'gtw.lastId';
const PREFS_KEY = 'gtw.prefs';

// ---- Chord model & transposition ------------------------------------------

const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT  = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const NOTE_INDEX = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

// One chord piece: root (+accidental) + a quality suffix built only from real
// chord tokens, optional /bass. The strict suffix stops ordinary words like
// "Chorus" or "Bridge" (which start with A–G) from being read as chords.
const CHORD_RE = /^([A-G])([#b]?)((?:maj|min|sus|add|aug|dim|m|M|Δ|ø|°|\+|-|[0-9]|#|b|\(|\))*)(?:\/([A-G])([#b]?))?$/;

function isChord(token) {
  return CHORD_RE.test(token);
}

// Forgive typed case at the input boundaries ('c#' -> 'C#', 'em' -> 'Em',
// 'g/b' -> 'G/B'). Only the root and bass letters are touched — the suffix is
// left as written, since its case is meaningful ('m' minor vs 'M' major).
// Chart text itself stays strict; this runs where chords are typed in.
function normalizeChordInput(tok) {
  tok = String(tok).trim();
  const fix = (part) => part.charAt(0).toUpperCase() + part.slice(1);
  const i = tok.indexOf('/');
  return i === -1 ? fix(tok) : fix(tok.slice(0, i)) + '/' + fix(tok.slice(i + 1));
}

// Reject a typed value visibly: the field flashes instead of the app silently
// doing nothing (or worse, installing the bad value).
function flashInvalid(input) {
  input.classList.add('invalid-flash');
  setTimeout(() => input.classList.remove('invalid-flash'), 900);
}

function shiftNote(letter, accidental, semitones, preferFlat) {
  let idx = NOTE_INDEX[letter];
  if (accidental === '#') idx += 1;
  else if (accidental === 'b') idx -= 1;
  idx = (((idx + semitones) % 12) + 12) % 12;
  return (preferFlat ? FLAT : SHARP)[idx];
}

function transposeChord(token, semitones) {
  if (semitones === 0) return token;
  const m = token.match(CHORD_RE);
  if (!m) return token;
  const [, root, acc, suffix, bassRoot, bassAcc] = m;
  // Flats read better for a handful of keys; sharps otherwise.
  const preferFlat = acc === 'b' || bassAcc === 'b';
  let out = shiftNote(root, acc, semitones, preferFlat) + suffix;
  if (bassRoot) out += '/' + shiftNote(bassRoot, bassAcc || '', semitones, preferFlat);
  return out;
}

// ---- Rendering -------------------------------------------------------------

function escapeHtml(s) {
  return s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
}

// Retitle a button without disturbing its icon, and keep the accessible name in
// step — on a wide screen some of these show the icon alone.
function setBtnLabel(btn, text) {
  if (!btn) return;
  const label = btn.querySelector('.btn-label');
  if (label) label.textContent = text;
  else btn.textContent = text;
  btn.setAttribute('aria-label', text);
}

function renderLine(raw, semitones, numKey, li) {
  const trimmed = raw.trim();
  // Line number of the source text, so a dragged chord knows which line to edit.
  const lat = li == null ? '' : ` data-l="${li}"`;

  if (trimmed === '') return `<div class="blank"${lat}></div>`;

  // Page break: {page} / {pagebreak} / {newpage} on their own line.
  if (/^\{(page|pagebreak|newpage|page break)\}$/i.test(trimmed)) {
    return `<div class="page-break"${lat}></div>`;
  }

  // Section labels: {Verse 1}  or a single lone bracket token that isn't a
  // chord: [Chorus]. The bracket must hold no inner brackets, so a chords-only
  // line like "[Dm]  [Am]  [F]" is NOT mistaken for a section.
  let sectionMatch = trimmed.match(/^\{(.+)\}$/);
  const loneBracket = trimmed.match(/^\[([^\[\]]+)\]$/);
  if (!sectionMatch && loneBracket && !isChord(loneBracket[1])) sectionMatch = loneBracket;
  if (sectionMatch) {
    return `<div class="section"${lat}>${escapeHtml(sectionMatch[1])}</div>`;
  }

  // Walk the line, pulling out [chords] and tracking their column in the lyric.
  const chords = [];
  let lyric = '';
  const re = /\[([^\[\]]*)\]/g;
  let last = 0, m;
  while ((m = re.exec(raw)) !== null) {
    lyric += raw.slice(last, m.index);
    let text = isChord(m[1]) ? transposeChord(m[1], semitones) : m[1];
    if (numKey !== null && numKey !== undefined && isChord(m[1])) text = chordToNumber(text, numKey);
    chords.push({ pos: lyric.length, text });
    last = m.index + m[0].length;
  }
  lyric += raw.slice(last);

  if (chords.length === 0) {
    // Reserve an empty chord row above every lyric line so all lines are the
    // same height and align on a uniform grid. (It also gives a chord dragged
    // from another line somewhere to land.)
    return `<div class="line chordline"${lat}> </div><div class="line lyricline">${escapeHtml(raw)}</div>`;
  }

  // Lay chords onto their own line, nudging right so they always keep at least
  // one space between them (<= so chords that land exactly adjacent still gap).
  // Each chord is its own span: the spaces around it still do the aligning, but
  // there's now something to grab hold of and drag (see startChordDrag).
  let chordLine = '', chordSpans = '';
  for (let ci = 0; ci < chords.length; ci++) {
    const c = chords[ci];
    let pos = c.pos;
    if (pos <= chordLine.length && chordLine.length > 0) pos = chordLine.length + 1;
    chordSpans += ' '.repeat(pos - chordLine.length) +
      `<span class="ch" data-c="${ci}" title="Drag to move this chord">${escapeHtml(c.text)}</span>`;
    chordLine += ' '.repeat(pos - chordLine.length) + c.text;
  }

  const chordHtml = `<div class="line chordline"${lat}>${chordSpans || ' '}</div>`;
  if (lyric.trim() === '') return chordHtml; // instrumental / chords only
  return chordHtml + `<div class="line lyricline">${escapeHtml(lyric)}</div>`;
}

// A {Notes} section inside the chart is prose (a reminder mid-song), not
// something to play: no chord row reserved above each line, wrapped text.
// Section labels other than Notes, and {page}, end it. The song's own notes
// live apart from the chart (see liftNotes).
function sectionLabel(trimmed) {
  if (/^\{(page|pagebreak|newpage|page break)\}$/i.test(trimmed)) return null;
  const sec = trimmed.match(/^\{(.+)\}$/);
  if (sec) return sec[1];
  const lone = trimmed.match(/^\[([^\[\]]+)\]$/);
  return lone && !isChord(lone[1]) ? lone[1] : null;
}
function isNotesLabel(label) { return /^notes?$/i.test(label.trim()); }
const PAGE_BREAK_RE = /^\{(page|pagebreak|newpage|page break)\}$/i;
// One line of notes prose. Bullets ("- ") hang their indent.
function noteLineHtml(l, i) {
  const trimmed = l.trim();
  const lat = i == null ? '' : ` data-l="${i}"`;
  if (!trimmed) return `<div class="note-gap"${lat}></div>`;
  const bullet = /^[-*•]\s/.test(trimmed);
  return `<div class="noteline${bullet ? ' bullet' : ''}"${lat}>${escapeHtml(bullet ? trimmed.slice(2) : trimmed)}</div>`;
}
// A song's notes are their own field (`notes`), beside the chart (`body`).
// Older songs and .cho files kept them as a {Notes} section at the top of the
// body: lift that out, in place. Only a section with nothing but blank lines
// above it counts; one further down belongs to the chart and stays there.
// Notes already in the field are never dropped: the same text again is
// ignored, different text goes underneath. Returns whether the song changed.
// Notes found somewhere else, added to the ones a song has: the same text
// again changes nothing, different text goes underneath.
function mergeNotes(have, text) {
  const trimBlank = (t) => {
    const rows = (t || '').split('\n');
    let a = 0;
    while (a < rows.length && !rows[a].trim()) a++;
    return rows.slice(a).join('\n').trimEnd();
  };
  const [h, t] = [trimBlank(have), trimBlank(text)];
  if (!h) return t;
  return t && t !== h ? h + '\n\n' + t : h;
}
function liftNotes(s) {
  const lines = (s.body || '').split('\n');
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  if (i >= lines.length) return false;
  const label = sectionLabel(lines[i].trim());
  if (label === null || !isNotesLabel(label)) return false;
  let j = i + 1;
  while (j < lines.length && sectionLabel(lines[j].trim()) === null && !PAGE_BREAK_RE.test(lines[j].trim())) j++;
  const text = lines.slice(i + 1, j).join('\n');
  // A {page} that ended the notes only kept them off the chart's sheet.
  while (j < lines.length && (!lines[j].trim() || PAGE_BREAK_RE.test(lines[j].trim()))) j++;
  s.body = lines.slice(j).join('\n');
  s.notes = mergeNotes(s.notes, text);
  return true;
}
// Each source line rendered by `one`, except a Notes section's lines.
function renderLines(body, one) {
  let inNotes = false;
  return body.split('\n').map((l, i) => {
    const trimmed = l.trim();
    const label = sectionLabel(trimmed);
    if (label !== null) {
      inNotes = isNotesLabel(label);
      return inNotes ? `<div class="section notes-head" data-l="${i}">${escapeHtml(label)}</div>` : one(l, i);
    }
    if (/^\{(page|pagebreak|newpage|page break)\}$/i.test(trimmed)) inNotes = false;
    return inNotes ? noteLineHtml(l, i) : one(l, i);
  }).join('');
}

function render(body, semitones, numKey) {
  if (!body.trim()) {
    return '<div class="empty-hint">Nothing yet — start typing in the editor. ' +
      'Chords go in brackets, e.g. <code>[Am]</code>.</div>';
  }
  const html = renderLines(body, (l, i) => renderLine(l, semitones, numKey, i));
  // Each stretch between {page} markers becomes its own block. On paper a
  // two-column chart is then one multicol box per stretch, so the forced break
  // between them really starts a new sheet — inside a single box Chrome only
  // starts a new column, which is how a {page} used to vanish in 2-col prints.
  // On screen the blocks are invisible wrappers; the marker stays between them.
  const parts = html.split(/(<div class="page-break"[^>]*><\/div>)/);
  return parts.map((part, i) => (i % 2 ? part : `<div class="pg">${part}</div>`)).join('');
}

// ---- Wrapping chord/lyric rendering (phone performance view) ---------------
// The chart lays chords on their own space-aligned line, which cannot wrap
// without drifting off the syllable underneath. For a phone we instead attach
// each chord to the word it lands on and let the words reflow, so a long line
// wraps down the screen instead of running off the edge.
function renderLineWrapped(raw, semitones, numKey) {
  const trimmed = raw.trim();
  if (trimmed === '') return '<div class="blank"></div>';
  if (/^\{(page|pagebreak|newpage|page break)\}$/i.test(trimmed)) return '';

  let sectionMatch = trimmed.match(/^\{(.+)\}$/);
  const loneBracket = trimmed.match(/^\[([^\[\]]+)\]$/);
  if (!sectionMatch && loneBracket && !isChord(loneBracket[1])) sectionMatch = loneBracket;
  if (sectionMatch) return `<div class="section">${escapeHtml(sectionMatch[1])}</div>`;

  // Same parse as renderLine: pull out [chords] and note where each lands.
  const chords = [];
  let lyric = '';
  const re = /\[([^\[\]]*)\]/g;
  let last = 0, m;
  while ((m = re.exec(raw)) !== null) {
    lyric += raw.slice(last, m.index);
    let text = isChord(m[1]) ? transposeChord(m[1], semitones) : m[1];
    if (numKey !== null && numKey !== undefined && isChord(m[1])) text = chordToNumber(text, numKey);
    chords.push({ pos: lyric.length, text });
    last = m.index + m[0].length;
  }
  lyric += raw.slice(last);

  if (!chords.length) return `<div class="wline">${escapeHtml(lyric) || '&nbsp;'}</div>`;

  // One segment per word (leading space kept with its word) so the line can
  // break between words while each chord stays glued above its syllable.
  const toks = [];
  let lead = '';
  for (const part of lyric.match(/\s+|\S+/g) || []) {
    if (part.trim()) { toks.push(lead + part); lead = ''; } else lead = part;
  }
  if (lead) toks.push(lead);
  const segs = [];
  let i = 0;
  for (const t of toks) {
    const start = i, end = i + t.length;
    const hit = chords.filter((c) => c.pos >= start && c.pos < end).map((c) => c.text);
    segs.push({ chord: hit.join(' '), text: t });
    i = end;
  }
  const tail = chords.filter((c) => c.pos >= lyric.length).map((c) => c.text);
  if (tail.length) segs.push({ chord: tail.join(' '), text: '' });

  return '<div class="wline">' + segs.map((s) =>
    `<span class="wseg"><span class="wc">${escapeHtml(s.chord)}</span>` +
    `<span class="wt">${escapeHtml(s.text)}</span></span>`).join('') + '</div>';
}

function renderWrapped(body, semitones, numKey) {
  if (!body.trim()) return '<div class="empty-hint">Nothing yet.</div>';
  return renderLines(body, (l) => renderLineWrapped(l, semitones, numKey));
}

// Nashville Number System: show chords as scale degrees relative to the tonic,
// so the band can follow in any key. Transposition-invariant by construction.
const NASH_DEG = ['1', 'b2', '2', 'b3', '3', '4', 'b5', '5', 'b6', '6', 'b7', '7'];
function chordToNumber(name, tonicPc) {
  const m = name.match(CHORD_RE);
  if (!m) return name;
  const deg = (pc) => NASH_DEG[(((pc - tonicPc) % 12) + 12) % 12];
  let out = deg(chordRootPc(m[1], m[2])) + (m[3] || '');
  if (m[4]) out += '/' + deg(chordRootPc(m[4], m[5] || ''));
  return out;
}
// The tonic pitch class in the same shift reference as the displayed chords, or
// null when numbering is off / no chord to anchor on.
function numberKeyFor(s) {
  if (!prefs.nashville) return null;
  const raw = firstChordPc(s.body);
  if (raw === null) return null;
  return (((raw + inlineShift(s)) % 12) + 12) % 12;
}

// ---- Storage ---------------------------------------------------------------

function loadSongs() {
  try {
    const list = JSON.parse(localStorage.getItem(STORE_KEY) || '[]');
    list.forEach(liftNotes);
    return list;
  } catch {
    return [];
  }
}

function saveSongs(songs) {
  if (mode === 'cloud') { cloudSave(); return; }
  localStorage.setItem(STORE_KEY, JSON.stringify(songs));
}

let idCounter = Date.now();
function newId() {
  return 's' + (idCounter++).toString(36);
}

// ---- File-backed libraries (File System Access API) ------------------------
// The app starts in localStorage ('local') mode. When you "establish a
// collection" — open your first folder — your browser songs are copied into it
// as .cho files and the app switches to 'folder' mode, editing files on disk.
// From then on you can open additional folders; each open folder is a
// "library". Handles are remembered in IndexedDB so folders reconnect (with one
// permission click) next session.

// A third mode, 'cloud', is a shared library in Firestore for a small invited
// group (cloud.js, loaded only when it's used). It behaves like 'local' — one
// flat list, autosave — but saveSongs writes to the server. A browser stays in
// cloud mode across reloads until you pick "Back to this browser's songs".
const CLOUD_ON_KEY = 'gtw.cloud.on';          // this browser opens the shared library
const CLOUD_UNLOCK_KEY = 'gtw.cloud.unlocked'; // offer it in the source picker (set by ?cloud)
const CLOUD_LAST_KEY = 'gtw.cloud.lastId';
function lsGet(key) { try { return localStorage.getItem(key); } catch { return null; } }
function lsSet(key, val) { try { if (val === null) localStorage.removeItem(key); else localStorage.setItem(key, val); } catch { /* private mode */ } }

let mode = lsGet(CLOUD_ON_KEY) ? 'cloud' : 'local'; // 'local' | 'folder' | 'cloud'
let libraries = [];           // [{ id, name, handle, kind, color, subdirs }] — open folders
let activeLibId = null;       // folder that + New / Import target
let activeSubpath = '';       // subfolder within that folder that new charts target
const fileHandles = {};       // song id -> FileSystemFileHandle
const collapsed = new Set();  // collapsed nodes: libId, or libId+'\0'+subpath

// Every storage system carries an accent colour so charts from different places
// never look like they belong together. The Collection (your managed home
// folder) is always the same green; external folders cycle through a palette;
// browser (localStorage) is neutral grey.
const COLLECTION_DIR = 'GuitarTabWriterCollection';
const COLLECTION_COLOR = '#5db073';
const BROWSER_COLOR = '#909090';
const CLOUD_COLOR = '#e0706a';
const EXTERNAL_PALETTE = ['#5b9dd9', '#e0a458', '#a986d6', '#4bb5a8', '#d97aa6', '#c98b4b'];
function nextExternalColor() {
  const n = libraries.filter((l) => l.kind === 'external').length;
  return EXTERNAL_PALETTE[n % EXTERNAL_PALETTE.length];
}
// Build a library record from a directory handle. Collection is the managed
// home ("Collection"); anything else is an ad-hoc external folder.
function makeLib(handle, kind) {
  return {
    id: newLibId(),
    name: kind === 'collection' ? 'Collection' : handle.name,
    handle,
    kind,
    color: kind === 'collection' ? COLLECTION_COLOR : nextExternalColor(),
  };
}
// The colour + label for whatever system is active right now (for breadcrumb).
function systemInfo() {
  if (mode === 'cloud') return { color: CLOUD_COLOR, label: 'Shared library', kind: 'cloud' };
  if (mode !== 'folder') return { color: BROWSER_COLOR, label: 'Browser', kind: 'browser' };
  const lib = activeLib();
  return lib
    ? { color: lib.color, label: lib.name, kind: lib.kind }
    : { color: BROWSER_COLOR, label: 'Browser', kind: 'browser' };
}

// ---- Shared library (cloud mode) -------------------------------------------
// Hidden from the public app: the source picker offers it only in a browser
// that has visited with ?cloud once (or is already in it). Who can actually
// read and write is enforced by firestore.rules, not by hiding the option.

let cloud = null;         // the cloud.js module, once loaded
let cloudLoading = null;  // its import() promise
let cloudReady = false;   // the library has arrived; before that, nothing is written

// ?join is the band's invite link: the same, plus a sign-in screen and the
// band tour (band.js).
if (/[?&](cloud|join)(=|&|$)/.test(location.search)) {
  lsSet(CLOUD_UNLOCK_KEY, '1');
  const q = new URLSearchParams(location.search);
  if (q.has('join')) lsSet(BAND_JOIN_KEY, '1');
  q.delete('cloud');
  q.delete('join');
  history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash);
}
function cloudUnlocked() { return mode === 'cloud' || !!lsGet(CLOUD_UNLOCK_KEY); }

function loadCloud() {
  if (!cloudLoading) {
    cloudLoading = import('./cloud.js?v=161').then((m) => (cloud = m));
    cloudLoading.catch(() => { cloudLoading = null; }); // offline: try again next time
  }
  return cloudLoading;
}

function cloudSave() {
  if (!cloud || !cloudReady) return;
  cloud.syncSongs(songs).catch(cloudFailed);
}

function cloudFailed(err) {
  const denied = err && err.code === 'permission-denied';
  el.status.textContent = denied ? 'Not saved — this account isn’t on the shared library’s list'
    : 'Sync failed — will retry on the next edit';
  renderBreadcrumb('Sync failed');
}

// Someone else changed the library. Their edit replaces ours unless the song
// is open here with a newer local edit (which our next save will write).
function applyRemote(ch) {
  if (ch.type === 'removed') {
    songs = songs.filter((s) => s.id !== ch.id);
    if (currentId === ch.id) {
      if (songs.length) selectSong([...songs].sort((a, b) => b.updated - a.updated)[0].id);
      else showEmptyState();
      el.status.textContent = 'That song was deleted from the shared library';
    } else renderList();
    return;
  }
  const s = ch.song;
  const i = songs.findIndex((x) => x.id === s.id);
  if (i < 0) { songs.push(s); renderList(); return; }
  if (s.id !== currentId) { songs[i] = s; renderList(); return; }
  if ((songs[i].updated || 0) > (s.updated || 0)) return;
  // Re-show the open song without throwing the cursor to the top.
  const ed = el.editor;
  const focused = document.activeElement === ed;
  const [a, b, top] = [ed.selectionStart, ed.selectionEnd, ed.scrollTop];
  const nt = el.notes;
  const ntFocused = document.activeElement === nt;
  const [na, nb, ntop] = [nt.selectionStart, nt.selectionEnd, nt.scrollTop];
  songs[i] = s;
  selectSong(s.id);
  if (focused) { ed.focus(); ed.setSelectionRange(Math.min(a, ed.value.length), Math.min(b, ed.value.length)); }
  ed.scrollTop = top;
  if (ntFocused) { nt.focus(); nt.setSelectionRange(Math.min(na, nt.value.length), Math.min(nb, nt.value.length)); }
  nt.scrollTop = ntop;
  el.status.textContent = 'Updated' + (ch.by ? ' by ' + ch.by : '');
}

function startCloudSync() {
  return new Promise((resolve) => {
    cloud.watchSongs({
      onInit(list) {
        // Anything typed before the list arrived is kept and sent up.
        const early = songs.filter((s) => !list.some((x) => x.id === s.id));
        songs = list.concat(early);
        cloudReady = true;
        seenSince(); // a first visit starts the "changed since you looked" clock now
        if (early.length) cloudSave();
        updateModeUI();
        // A first visit opens on the album, the other folders folded away.
        const album = bandAlbum();
        if (album && !lsGet(GROUP_COLLAPSED_KEY)) {
          for (const p of allGroupPaths()) if (!p.includes('/') && p !== album) groupCollapsed.add(p);
          lsSet(GROUP_COLLAPSED_KEY, JSON.stringify([...groupCollapsed]));
        }
        let last = lsGet(CLOUD_LAST_KEY);
        if (album && !last) {
          const first = songs.filter((s) => normGroup(s.group) === album).sort(songOrder)[0];
          if (first) last = first.id;
        }
        if (currentSong()) renderList();
        else if (songs.some((s) => s.id === last)) selectSong(last);
        else if (songs.length) selectSong([...songs].sort((a, b) => b.updated - a.updated)[0].id);
        else showEmptyState();
        resolve();
      },
      onChange: applyRemote,
      normalize: liftNotes,
      onError(err) { void cloudRefused(err); resolve(); },
    });
    cloud.watchSetlists((list) => {
      setlists = list;
      if (!document.getElementById('setlist-modal').hidden) renderSetlistModal();
    });
    cloud.watchMeta('band', (v) => { setBandInfo(v); updateModeUI(); });
    watchAlbumDetails();
    watchChecklist();
    cloud.watchMeta('groups', (list) => {
      cloudGroups = list.map(normGroup).filter(Boolean);
      renderList();
    });
    cloud.watchTakes((list) => {
      cloudTakes = new Map(list.map((x) => [x.id, x]));
      cloudTakesLoaded = true;
      refreshTakes();
    });
  }).then(() => { void uploadPendingTakes(); });
}

// ---- Shared takes ----------------------------------------------------------
// A take recorded on a shared-library song is kept on this device first (so
// recording never waits on the network) and then uploaded; the list shows
// everyone's takes for the open song. Unfiled takes stay on this device.

let cloudTakes = new Map();    // id -> the shared library's take records
let cloudTakesLoaded = false;
const takeUrlCache = new Map(); // id -> download URL
const takesUploading = new Set();

// The shared-library song a local take belongs to, or null.
function cloudSongIdForTake(t) {
  if (mode !== 'cloud' || !t.songKey || !t.songKey.startsWith('local:')) return null;
  const s = resolveKey(t.songKey);
  return s ? s.id : null;
}

async function uploadPendingTakes() {
  if (mode !== 'cloud' || !cloud || !cloudReady) return;
  let sent = false;
  for (const t of await takesAll()) {
    if (t.shared || takesUploading.has(t.id)) continue;
    const songId = cloudSongIdForTake(t);
    if (!songId) continue;
    takesUploading.add(t.id);
    refreshTakes();
    try { await cloud.uploadTake(t, songId); t.shared = true; await takesPut(t); sent = true; }
    catch { /* offline or refused — tried again on the next take or reconnect */ }
    finally { takesUploading.delete(t.id); }
  }
  if (sent) refreshTakes();
}
window.addEventListener('online', () => { void uploadPendingTakes(); });

function refreshTakes() {
  const panel = document.getElementById('capture-panel');
  if (panel && !panel.hidden) void renderTakes();
}

// This device's takes plus the shared library's, one record per take.
function mergeCloudTakes(local) {
  const out = [];
  const have = new Set();
  for (const t of local) {
    // Shared once, gone from the library now: someone deleted it.
    if (t.shared && cloudTakesLoaded && !cloudTakes.has(t.id)) { void takesDelete(t.id); continue; }
    have.add(t.id);
    const m = cloudTakes.get(t.id);
    if (m) { // refiled, renamed or tagged by someone else
      if (m.kind) t.kind = m.kind;
      if (m.label !== undefined) t.label = m.label;
      if (m.tags) t.tags = m.tags;
    }
    t.pending = !t.shared && !!cloudSongIdForTake(t);
    out.push(t);
  }
  for (const m of cloudTakes.values()) {
    if (have.has(m.id)) continue;
    out.push({ id: m.id, songKey: 'local:' + m.songId, songTitle: m.songTitle, ts: m.ts, durMs: m.durMs,
      ext: m.ext, mime: m.mime, name: m.name, size: m.size, by: m.by, kind: m.kind || '',
      label: m.label || '', tags: m.tags || [], backing: m.backing || null, remote: true });
  }
  return out;
}

async function cachedTakeUrl(t) {
  if (!takeUrlCache.has(t.id)) {
    try { takeUrlCache.set(t.id, await cloud.takeUrl(t)); } catch { return ''; }
  }
  return takeUrlCache.get(t.id);
}


async function cloudRefused(err) {
  if (!err || err.code !== 'permission-denied') {
    el.status.textContent = 'Couldn’t reach the shared library';
    return;
  }
  const text = await cloud.fetchBlocked() ?? `${cloud.userEmail() || 'This account'} isn’t on the shared library’s list, so it can’t open it.`;
  if (text) alert(text);
  lsSet(BAND_JOIN_KEY, null); // the invite was for another account: stop offering it
  await leaveCloud(true);
}

// Opened with the flag set: load Firebase, restore the sign-in, fetch the songs.
async function bootCloud() {
  const fallBack = (msg) => {
    // Work on this browser's songs for now; the flag stays, so the next load
    // tries the shared library again.
    mode = 'local';
    songs = loadSongs();
    setlists = loadSetlists();
    updateModeUI();
    if (songs.length) selectSong([...songs].sort((a, b) => b.updated - a.updated)[0].id);
    else showEmptyState();
    el.status.textContent = msg;
  };
  try { await loadCloud(); }
  catch { fallBack('Couldn’t reach the shared library — showing this browser’s songs'); return; }
  if (!cloud.configured) { lsSet(CLOUD_ON_KEY, null); fallBack('The shared library isn’t set up yet'); return; }
  const user = await cloud.whenUser();
  updateModeUI();
  if (!user) { el.status.textContent = 'Signed out — pick Sign in… above the song list'; return; }
  void cloud.markOpened();
  try { setBandInfo(await cloud.fetchMeta('band')); } catch { /* not a member, or offline: no band extras */ }
  await startCloudSync();
}

// Write any edit still waiting on the autosave timer before the page reloads.
async function flushPersist() {
  clearTimeout(persistTimer);
  const s = currentSong();
  if (mode === 'folder') { if (s && fileHandles[s.id]) await writeSong(s).catch(() => {}); return; }
  if (mode === 'local') { saveSongs(songs); return; }
  if (cloud && cloudReady) {
    // Offline the write waits for the network; the local cache keeps it, so
    // don't hold the reload hostage to it.
    await Promise.race([cloud.syncSongs(songs).catch(() => {}), new Promise((r) => setTimeout(r, 1500))]);
  }
}

async function openCloud() {
  try { await loadCloud(); }
  catch { alert('Couldn’t load the shared library — check your connection.'); return; }
  if (!cloud.configured) { alert('The shared library isn’t set up yet: cloud-config.js has no Firebase config.'); return; }
  let user = await cloud.whenUser();
  if (!user) {
    try { user = await cloud.signIn(); }
    catch (err) {
      if (err && err.code === 'auth/popup-blocked') alert('The sign-in window was blocked — pick the option again.');
      return;
    }
  }
  if (mode === 'cloud') { void cloud.markOpened(); updateModeUI(); await startCloudSync(); return; } // signed back in
  const mine = songs.filter((s) => !s.example && !s.draft);
  if (mine.length) {
    // Look first, so songs already there aren't added twice.
    let plan, groups;
    try { [plan, groups] = await Promise.all([cloud.fetchSongs(liftNotes).then((ex) => planCopy(mine, ex)), cloud.fetchMeta('groups')]); }
    catch (err) {
      if (err && err.code === 'permission-denied') await cloudRefused(err);
      else alert('Couldn\u2019t reach the shared library — check your connection and try again.');
      return;
    }
    try { plan.recordings = await findAlbumRecordings(plan, await cloud.fetchTakes()); }
    catch { plan.recordings = []; } // no takes access (Storage not set up): charts still go
    if (plan.updates.length || plan.writes.length || plan.recordings.length) {
      // Cancel stays where you are; nothing is written until you say so.
      const picked = await openCopyPreview(plan, mode);
      if (!picked) return;
      const writes = picked.writes.concat(picked.updates);
      if (writes.length) {
        el.status.textContent = 'Writing to the shared library…';
        const merged = [...new Set(groups.map(normGroup).concat(writes.map((w) => normGroup(w.group))))].filter(Boolean);
        try { await cloud.copyIn(writes); await cloud.syncMeta('groups', merged); }
        catch (err) {
          if (err && err.code === 'permission-denied') await cloudRefused(err);
          else alert('Writing to the shared library failed — check your connection and try again.');
          return;
        }
      }
      if (picked.recordings.length) {
        const failed = await uploadRecordings(picked.recordings);
        if (failed) alert(`${failed} of ${picked.recordings.length} recordings didn\u2019t upload. Opening the shared library from your folders again offers just those.`);
      }
    }
  }
  await flushPersist();
  lsSet(CLOUD_ON_KEY, '1');
  location.reload();
}

async function leaveCloud(signOut) {
  // Album details still waiting to save go first (bounded, as offline they'd wait for the network).
  await Promise.race([closeAlbumBoard(), new Promise((r) => setTimeout(r, 1500))]);
  await flushPersist();
  if (signOut && cloud) await cloud.signOut().catch(() => {});
  lsSet(CLOUD_ON_KEY, null);
  location.reload();
}

// ---- Shared-library folders ------------------------------------------------
// Songs in the shared library carry a folder path (`group`, e.g. "Band/Album")
// and a sort key (`order`, the filename they came from, so albums keep track
// order). The sidebar draws them as a tree like folder mode. The list of
// folder paths is stored too, so a folder survives being emptied.

let cloudGroups = [];   // every folder path the library knows about
let activeGroup = '';   // where + New / Import land ('' = Ungrouped)
const GROUP_COLLAPSED_KEY = 'gtw.cloud.collapsed';
const groupCollapsed = new Set((() => { try { return JSON.parse(lsGet(GROUP_COLLAPSED_KEY) || '[]'); } catch { return []; } })());
const UNGROUPED = '\0ungrouped';

function normGroup(p) {
  return (p || '').split('/').map((x) => x.trim()).filter(Boolean).join('/');
}
// Top-level folders take the palette in alphabetical order, so up to six
// folders never share a colour (a hash of the name put three in one orange).
function groupColor(path) {
  const top = (path || '').split('/')[0];
  if (!top) return BROWSER_COLOR;
  const tops = [...new Set(cloudGroups.concat(songs.map((s) => normGroup(s.group)))
    .map((p) => p.split('/')[0]).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const i = tops.indexOf(top);
  return EXTERNAL_PALETTE[(i < 0 ? tops.length : i) % EXTERNAL_PALETTE.length];
}
function saveGroups() {
  if (cloud && cloudReady) cloud.syncMeta('groups', cloudGroups).catch(cloudFailed);
}
function rememberGroup(path) {
  path = normGroup(path);
  if (path && !cloudGroups.includes(path)) cloudGroups.push(path);
}
function songOrder(a, b) {
  return (a.order || a.title || '').localeCompare(b.order || b.title || '', undefined, { numeric: true, sensitivity: 'base' });
}

function buildGroupTree() {
  const root = { folders: new Map(), songs: [] };
  const descend = (path) => {
    let node = root;
    for (const seg of path.split('/').filter(Boolean)) {
      if (!node.folders.has(seg)) node.folders.set(seg, { folders: new Map(), songs: [] });
      node = node.folders.get(seg);
    }
    return node;
  };
  for (const g of cloudGroups) descend(g);
  for (const s of songs) descend(normGroup(s.group)).songs.push(s);
  return root;
}
function allGroupPaths() {
  const out = [];
  const walk = (node, path) => {
    for (const name of [...node.folders.keys()].sort((a, b) => a.localeCompare(b))) {
      const p = path ? path + '/' + name : name;
      out.push(p);
      walk(node.folders.get(name), p);
    }
  };
  walk(buildGroupTree(), '');
  return out;
}

function setActiveGroup(path) {
  activeGroup = normGroup(path);
  let acc = '';
  for (const seg of activeGroup.split('/').filter(Boolean)) {
    acc = acc ? acc + '/' + seg : seg;
    groupCollapsed.delete(acc);
  }
  renderTargetBar();
  renderList();
}
function toggleGroup(path) {
  if (groupCollapsed.has(path)) groupCollapsed.delete(path); else groupCollapsed.add(path);
  lsSet(GROUP_COLLAPSED_KEY, JSON.stringify([...groupCollapsed]));
  renderList();
}

// A folder row: top-level folders read as headers, nested ones as subfolders.
// Every row takes dropped songs.
function groupRow(name, path, depth, count) {
  const top = depth === 0;
  const isAlbum = path === bandAlbum();
  const fresh = freshGroups.has(path);
  const isCollapsed = groupCollapsed.has(path);
  const row = document.createElement('li');
  row.className = (top ? 'lib-header' : 'subfolder-row') + (isCollapsed ? ' collapsed' : '') +
    (path === activeGroup && path !== UNGROUPED ? ' active-lib' : '');
  row.style.setProperty('--lib-color', path === UNGROUPED ? BROWSER_COLOR : groupColor(path));
  if (!top) row.style.paddingLeft = (6 + depth * 14) + 'px';
  row.dataset.group = path;
  const real = path !== UNGROUPED;
  row.innerHTML =
    `<span class="lib-caret" title="${isCollapsed ? 'Expand' : 'Collapse'}">${isCollapsed ? '▸' : '▾'}</span>` +
    (top ? '<span class="lib-dot"></span>' : '') +
    `<span class="${top ? 'lib-name' : 'sf-name'}" title="${real ? 'Make this where + New and Import put songs' : 'Songs in no folder'}">${escapeHtml(name)}</span>` +
    (fresh ? '<span class="new-dot" title="Something in here changed since you last looked"></span>' : '') +
    `<span class="lib-count">${count}</span>` +
    (real ? '<button class="lib-btn sf-add" title="New folder inside">+</button>' +
      '<button class="lib-btn g-rename" title="Rename this folder">✎</button>' +
      (count ? '' : '<button class="lib-btn lib-close g-delete" title="Delete this empty folder">×</button>') : '') +
    // Last in the row, so the hover buttons appearing don't move it.
    (isAlbum ? '<button class="g-board" title="The album: where each song stands, and its direction, constraints and notes">Album</button>' : '');
  row.querySelector('.lib-caret').addEventListener('click', (e) => { e.stopPropagation(); toggleGroup(path); });
  row.querySelector(top ? '.lib-name' : '.sf-name').addEventListener('click', () => setActiveGroup(real ? path : ''));
  if (isAlbum) row.querySelector('.g-board').addEventListener('click', (e) => { e.stopPropagation(); openAlbumBoard(); });
  if (real) {
    row.querySelector('.sf-add').addEventListener('click', (e) => { e.stopPropagation(); newGroup(path); });
    row.querySelector('.g-rename').addEventListener('click', (e) => { e.stopPropagation(); renameGroup(path); });
    const del = row.querySelector('.g-delete');
    if (del) del.addEventListener('click', (e) => { e.stopPropagation(); deleteGroup(path); });
  }
  // Drag a song onto a folder to move it there.
  row.addEventListener('dragover', (e) => {
    if (!e.dataTransfer.types.includes('text/x-gtw-song')) return;
    e.preventDefault();
    row.classList.add('drop-target');
  });
  row.addEventListener('dragleave', () => row.classList.remove('drop-target'));
  row.addEventListener('drop', (e) => {
    e.preventDefault();
    row.classList.remove('drop-target');
    const id = e.dataTransfer.getData('text/x-gtw-song');
    if (id) moveSong(id, real ? path : '');
  });
  return row;
}

function countUnderGroup(node) {
  let n = node.songs.length;
  for (const child of node.folders.values()) n += countUnderGroup(child);
  return n;
}
function renderGroupNode(node, path, depth) {
  const album = path ? '' : bandAlbum().split('/')[0]; // the album's folder leads the list
  const names = [...node.folders.keys()].sort((a, b) => (b === album) - (a === album) || a.localeCompare(b));
  for (const name of names) {
    const child = node.folders.get(name);
    const childPath = path ? path + '/' + name : name;
    el.list.appendChild(groupRow(name, childPath, depth, countUnderGroup(child)));
    if (!groupCollapsed.has(childPath)) renderGroupNode(child, childPath, depth + 1);
  }
  if (path) for (const s of node.songs.sort(songOrder)) el.list.appendChild(songItem(s, true, depth));
}

// Folders holding something changed since you last looked (and their parents),
// worked out once per render rather than once per folder row.
let freshGroups = new Set();
function renderCloudTree() {
  freshGroups = new Set();
  for (const s of songs) {
    if (s.id === currentId || !isNewToMe(s)) continue;
    const segs = normGroup(s.group).split('/').filter(Boolean);
    for (let i = 1; i <= segs.length; i++) freshGroups.add(segs.slice(0, i).join('/'));
  }
  const root = buildGroupTree();
  // A library with no folders yet stays the plain recent-first list.
  if (!root.folders.size) {
    for (const s of [...songs].sort((a, b) => b.updated - a.updated)) el.list.appendChild(songItem(s, true));
    return;
  }
  renderGroupNode(root, '', 0);
  if (root.songs.length) {
    el.list.appendChild(groupRow('Ungrouped', UNGROUPED, 0, root.songs.length));
    if (!groupCollapsed.has(UNGROUPED)) for (const s of root.songs.sort(songOrder)) el.list.appendChild(songItem(s, true, 1));
  }
}

// The "+ New →" bar under the source picker, naming where new songs land.
function renderTargetBar() {
  const bar = document.getElementById('folder-bar');
  if (!bar) return;
  if (mode === 'folder') {
    bar.hidden = false;
    const active = activeLib();
    const dot = active ? `<span class="fb-dot" style="background:${active.color}"></span>` : '';
    const target = active ? active.name + (activeSubpath ? ' / ' + activeSubpath : '') : '—';
    bar.innerHTML = `<span class="fb-name" title="+ New, Import and PDF drops create files here — click a folder to change">` +
      `${dot}+ New → ${escapeHtml(target)}</span>`;
  } else if (mode === 'cloud' && cloudReady) {
    bar.hidden = false;
    renderSourcePicker(); // its "Save … to a folder" option names this folder
    const target = activeGroup ? activeGroup.split('/').join(' / ') : 'Ungrouped';
    bar.innerHTML = `<span class="fb-name" title="+ New and Import put songs here — click a folder to change">` +
      `<span class="fb-dot" style="background:${groupColor(activeGroup)}"></span>+ New → ${escapeHtml(target)}</span>` +
      `<button class="lib-btn fb-new-group" title="New top-level folder" style="opacity:1">+ Folder</button>`;
    bar.querySelector('.fb-new-group').addEventListener('click', () => newGroup(''));
  } else {
    bar.hidden = true;
    bar.innerHTML = '';
  }
}

function newGroup(parent) {
  const where = parent ? ` inside "${parent.split('/').pop()}"` : '';
  const name = prompt(`New folder name${where}:`, '');
  if (name === null) return null;
  const clean = name.trim().replace(/\//g, '-');
  if (!clean) return null;
  const path = parent ? parent + '/' + clean : clean;
  rememberGroup(path);
  saveGroups();
  setActiveGroup(path);
  return path;
}

function renameGroup(path) {
  const segs = path.split('/');
  const old = segs.pop();
  const name = prompt('Rename folder:', old);
  if (name === null) return;
  const clean = name.trim().replace(/\//g, '-');
  if (!clean || clean === old) return;
  const np = segs.concat(clean).join('/');
  if (allGroupPaths().includes(np)) { alert(`There's already a folder called "${clean}" there.`); return; }
  const swap = (p) => (p === path ? np : p.startsWith(path + '/') ? np + p.slice(path.length) : p);
  for (const s of songs) {
    const g = normGroup(s.group);
    if (swap(g) !== g) s.group = swap(g);
  }
  cloudGroups = cloudGroups.map(swap);
  activeGroup = swap(activeGroup);
  if (bandAlbum() && swap(bandAlbum()) !== bandAlbum()) {
    setBandInfo(Object.assign({}, bandInfo, { album: swap(bandAlbum()) }));
    cloud.syncMeta('band', bandInfo).catch(cloudFailed);
  }
  for (const k of [...groupCollapsed]) if (swap(k) !== k) { groupCollapsed.delete(k); groupCollapsed.add(swap(k)); }
  saveSongs(songs);
  saveGroups();
  renderTargetBar();
  renderList();
}

function deleteGroup(path) {
  if (songs.some((s) => { const g = normGroup(s.group); return g === path || g.startsWith(path + '/'); })) return;
  cloudGroups = cloudGroups.filter((p) => p !== path && !p.startsWith(path + '/'));
  if (activeGroup === path || activeGroup.startsWith(path + '/')) activeGroup = '';
  saveGroups();
  renderTargetBar();
  renderList();
}

function moveSong(id, path) {
  const s = songs.find((x) => x.id === id);
  path = normGroup(path);
  if (!s || normGroup(s.group) === path) return;
  rememberGroup(s.group); // the folder it leaves stays, even if now empty
  rememberGroup(path);
  s.group = path;
  s.updated = Date.now();
  saveSongs(songs);
  saveGroups();
  renderList();
  if (s.id === currentId) { activeGroup = path; renderTargetBar(); }
}

// "Move to…" on a song row: the touch-friendly way to file a song.
let movePop = null;
function closeMovePicker() {
  if (!movePop) return;
  movePop.remove();
  movePop = null;
  document.removeEventListener('mousedown', onMovePopDismiss, true);
  document.removeEventListener('keydown', onMovePopKey, true);
}
function onMovePopDismiss(e) { if (movePop && !movePop.contains(e.target) && !movePop.anchor.contains(e.target)) closeMovePicker(); }
function onMovePopKey(e) { if (e.key === 'Escape') { e.stopPropagation(); closeMovePicker(); } }
function openMovePicker(song, anchor) {
  if (movePop && movePop.anchor === anchor) { closeMovePicker(); return; }
  closeMovePicker();
  const cur = normGroup(song.group);
  const pop = document.createElement('div');
  pop.className = 'setlist-pop';
  pop.anchor = anchor;
  const item = (path, label, depth) =>
    `<div class="setlist-pop-item" data-path="${escapeHtml(path)}" style="padding-left:${10 + depth * 12}px">` +
    `${path === cur ? '<span class="sp-check">✓</span>' : ''}${escapeHtml(label)}</div>`;
  pop.innerHTML = item('', 'Ungrouped', 0) +
    allGroupPaths().map((p) => item(p, p.split('/').pop(), p.split('/').length - 1)).join('') +
    '<div class="setlist-pop-item setlist-pop-new">+ New folder…</div>';
  document.body.appendChild(pop);
  const r = anchor.getBoundingClientRect();
  pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - pop.offsetWidth - 8)) + 'px';
  pop.style.top = (r.bottom + 4 + pop.offsetHeight > window.innerHeight - 8
    ? Math.max(8, r.top - pop.offsetHeight - 4) : r.bottom + 4) + 'px';
  movePop = pop;
  pop.querySelectorAll('.setlist-pop-item[data-path]').forEach((it) => it.addEventListener('click', () => {
    closeMovePicker();
    moveSong(song.id, it.dataset.path);
  }));
  pop.querySelector('.setlist-pop-new').addEventListener('click', () => {
    closeMovePicker();
    const path = newGroup('');
    if (path) moveSong(song.id, path);
  });
  document.addEventListener('mousedown', onMovePopDismiss, true);
  document.addEventListener('keydown', onMovePopKey, true);
}

// Copying in from folders: each song's folder becomes its group (the folder's
// name, then any subfolders) and its filename its sort key. A song already in
// the library (same title and lyrics) isn't added again; if it has no folder
// yet it's given this one, so copying again sorts an earlier copy. A song whose
// title is already in that folder but whose chart has changed is an update: the
// library's copy takes the file's chart and keeps its id, so its takes and
// checklist ticks stay with it. Updates are only written once ticked in the
// preview (openCopyPreview).
function folderGroupOf(s) {
  if (!s.libId) return '';
  const lib = libraries.find((l) => l.id === s.libId);
  const segs = (s.path || '').split('/');
  segs.pop();
  return normGroup([lib ? lib.name : ''].concat(segs).join('/'));
}
// What a .cho file holds; an update replaces exactly these.
const CHART_FIELDS = ['title', 'artist', 'key', 'transpose', 'capo', 'tempo', 'time', 'tuning', 'palette', 'notes', 'body', 'strums', 'riffs'];
function planCopy(incoming, existing) {
  const titleOf = (s) => (s.title || '').trim().toLowerCase();
  const key = (s) => titleOf(s) + '\0' + (s.body || '').trim();
  const pool = new Map();
  for (const e of existing) {
    if (!pool.has(key(e))) pool.set(key(e), []);
    pool.get(key(e)).push(e);
  }
  const byPlace = new Map(); // folder + title → the library's songs there
  for (const e of existing) {
    const k = normGroup(e.group) + '\0' + titleOf(e);
    if (!byPlace.has(k)) byPlace.set(k, []);
    byPlace.get(k).push(e);
  }
  // A folder opened higher up than last time (the whole repo rather than one
  // album's charts) still lands in the library's folder for it: its path ends
  // in that folder's, segment for segment. The longest such folder wins.
  const known = [...new Set(existing.map((e) => normGroup(e.group)).filter(Boolean))];
  const fitGroup = (g) => {
    let best = '';
    for (const k of known) {
      if ((g === k || g.endsWith('/' + k)) && k.length > best.length) best = k;
    }
    return best || g;
  };
  const used = new Set();
  const take = (list) => { const m = (list || []).find((e) => !used.has(e)); if (m) used.add(m); return m; };
  const plan = { writes: [], adds: [], updates: [], placed: [], added: 0, sorted: 0, already: 0, groups: new Set() };
  // Nested folders open at once (an album's charts and the repo above it)
  // bring the same file in twice: the second copy goes where the first did.
  const seen = new Map();
  const place = (k, s, id, add) => { seen.set(k, { id, add }); plan.placed.push({ s, id, add }); };
  for (const s of incoming) {
    const group = fitGroup(folderGroupOf(s));
    const order = s.libId ? ((s.path || '').split('/').pop() || '').replace(/\.cho$/i, '') : '';
    if (group) plan.groups.add(group);
    const twin = group + '\0' + titleOf(s) + '\0' + songToCho(s);
    if (seen.has(twin)) { const f = seen.get(twin); plan.placed.push({ s, id: f.id, add: f.add }); continue; }
    const same = group && take(byPlace.get(group + '\0' + titleOf(s)));
    if (same) {
      const from = songToCho(same), to = songToCho(s);
      place(twin, s, same.id);
      if (from === to) { plan.already++; continue; }
      const next = Object.assign({}, same, { updated: Date.now() });
      for (const f of CHART_FIELDS) next[f] = s[f];
      plan.updates.push({ song: next, group, from, to, by: same._by || '', path: s.path || '' });
      continue;
    }
    const match = take(pool.get(key(s)));
    if (!match) {
      const add = Object.assign({}, s, { group, order });
      plan.writes.push(add); plan.adds.push(add); plan.added++;
      place(twin, s, add.id, add);
      continue;
    }
    place(twin, s, match.id);
    if (group && !normGroup(match.group)) {
      plan.writes.push(Object.assign({}, match, { group, order: match.order || order }));
      plan.sorted++;
    } else plan.already++;
  }
  return plan;
}

// Album recordings: a chart at <album>/charts/<Album>/NN-song.cho has its mix
// at <album>/audio/full/NN-song.mp3. Each one the library doesn't have yet is
// offered as a take on its song. The take's id is fixed per song, so copying
// in again never uploads a second copy.
const recTakeId = (songId) => 'rec-' + songId;
async function findAlbumRecordings(plan, takes) {
  const have = new Set(takes.map((t) => t.id));
  const out = [];
  for (const p of plan.placed) {
    const lib = p.s.libId && libraries.find((l) => l.id === p.s.libId);
    if (!lib || !lib.handle || have.has(recTakeId(p.id)) || out.some((r) => r.songId === p.id)) continue;
    const segs = (p.s.path || '').split('/');
    if (segs.length < 3 || segs[segs.length - 3] !== 'charts') continue;
    const name = segs[segs.length - 1].replace(/\.cho$/i, '.mp3');
    try {
      const dir = await resolveDir(lib, segs.slice(0, -3).concat(['audio', 'full']).join('/'), false);
      const handle = await dir.getFileHandle(name);
      const file = await handle.getFile();
      out.push({ songId: p.id, add: p.add || null, title: p.s.title || '', name, file });
    } catch { /* no recording for this one */ }
  }
  return out;
}
function audioDurationMs(file) {
  return new Promise((resolve) => {
    const a = new Audio();
    const url = URL.createObjectURL(file);
    const done = (ms) => { URL.revokeObjectURL(url); resolve(ms); };
    a.preload = 'metadata';
    a.onloadedmetadata = () => done(Number.isFinite(a.duration) ? Math.round(a.duration * 1000) : 0);
    a.onerror = () => done(0);
    a.src = url;
  });
}
async function uploadRecordings(recs) {
  let failed = 0;
  for (let k = 0; k < recs.length; k++) {
    const r = recs[k];
    el.status.textContent = `Uploading recordings ${k + 1} of ${recs.length}: ${r.name}…`;
    const t = { id: recTakeId(r.songId), songTitle: r.title, ts: r.file.lastModified || Date.now(),
      durMs: await audioDurationMs(r.file), ext: 'mp3', mime: 'audio/mpeg', name: r.name, blob: r.file };
    try { await cloud.uploadTake(t, r.songId); } catch { failed++; }
  }
  return failed;
}

// Line diff of two charts (longest common subsequence; charts are short).
// Returns [{ op: ' ' | '-' | '+', text }].
function diffLines(a, b) {
  const x = a.split('\n'), y = b.split('\n');
  const n = x.length, m = y.length;
  const lcs = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] = x[i] === y[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const out = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) { out.push({ op: ' ', text: x[i] }); i++; j++; }
    else if (lcs[i + 1][j] >= lcs[i][j + 1]) out.push({ op: '-', text: x[i++] });
    else out.push({ op: '+', text: y[j++] });
  }
  while (i < n) out.push({ op: '-', text: x[i++] });
  while (j < m) out.push({ op: '+', text: y[j++] });
  return out;
}
// The diff as HTML, unchanged runs folded down to a line of context either side.
function diffHtml(rows) {
  const keep = rows.map((r, k) => r.op !== ' ' || (rows[k - 1] && rows[k - 1].op !== ' ') || (rows[k + 1] && rows[k + 1].op !== ' '));
  let html = '', gap = false;
  rows.forEach((r, k) => {
    if (!keep[k]) { if (!gap) html += '<div class="cp-gap">⋯</div>'; gap = true; return; }
    gap = false;
    const cls = r.op === '-' ? 'cp-del' : r.op === '+' ? 'cp-add' : 'cp-same';
    html += `<div class="${cls}"><span class="cp-op">${r.op}</span>${escapeHtml(r.text) || '&nbsp;'}</div>`;
  });
  return html;
}

// Show what copying in would do, and let each update and new song be ticked
// off. Resolves to the writes to make (possibly none), or null on Cancel.
function openCopyPreview(plan, where) {
  const modal = document.getElementById('copy-modal');
  const list = document.getElementById('copy-list');
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  const sorts = plan.writes.filter((w) => !plan.adds.includes(w));
  document.getElementById('copy-sub').textContent =
    `What opening the shared library ${where === 'folder' ? 'from your open folders' : 'from this browser'} would change. ` +
    'Everyone on its list will see it. Untick anything to leave it alone.';
  let html = '';
  if (plan.updates.length) {
    html += `<div class="cp-section">${n(plan.updates.length, 'chart changed', 'charts changed')} — the library's copy takes your file's chart; its takes and ticks stay with it</div>`;
    plan.updates.forEach((u, k) => {
      const rows = diffLines(u.from, u.to);
      const del = rows.filter((r) => r.op === '-').length, add = rows.filter((r) => r.op === '+').length;
      // Someone else saved it last: this would replace their version.
      const me = (cloud && cloud.userEmail && cloud.userEmail()) || '';
      const by = u.by && u.by !== me ? ` · <span class="cp-warn">last saved by ${escapeHtml(u.by)}</span>` : '';
      html += `<details class="cp-item"><summary><label><input type="checkbox" data-upd="${k}" checked> ` +
        `<b>${escapeHtml(u.song.title || 'Untitled')}</b></label> <span class="cp-meta" title="${escapeHtml(u.group).replace(/"/g, '&quot;')}">${escapeHtml(u.group.split('/').pop())}${by} · ` +
        `<span class="cp-del-n">−${del}</span> <span class="cp-add-n">+${add}</span></span></summary>` +
        `<div class="cp-diff">${diffHtml(rows)}</div></details>`;
    });
  }
  if (plan.adds.length) {
    html += `<div class="cp-section">${n(plan.adds.length, 'new song', 'new songs')} — not in the library under that folder and title</div>`;
    plan.adds.forEach((s, k) => {
      html += `<div class="cp-item cp-row"><label><input type="checkbox" data-add="${k}" checked> ` +
        `<b>${escapeHtml(s.title || 'Untitled')}</b></label> <span class="cp-meta" title="${escapeHtml(s.group || '').replace(/"/g, '&quot;')}">${escapeHtml((s.group || 'Ungrouped').split('/').pop())}</span></div>`;
    });
  }
  const recs = plan.recordings || [];
  if (recs.length) {
    const mb = recs.reduce((t, r) => t + r.file.size, 0) / 1048576;
    html += `<div class="cp-section">${n(recs.length, 'album recording', 'album recordings')} to attach as takes (${mb.toFixed(0)} MB to upload)</div>`;
    recs.forEach((r, k) => {
      html += `<div class="cp-item cp-row"><label><input type="checkbox" data-rec="${k}" checked> ` +
        `<b>${escapeHtml(r.title || 'Untitled')}</b></label> <span class="cp-meta">${escapeHtml(r.name)} · ${(r.file.size / 1048576).toFixed(1)} MB</span></div>`;
    });
  }
  if (sorts.length) html += `<div class="cp-section">${n(sorts.length, 'song', 'songs')} already there will be sorted into ${sorts.length === 1 ? 'its folder' : 'their folders'}</div>`;
  if (plan.already) html += `<div class="cp-section cp-quiet">${n(plan.already, 'song is', 'songs are')} already there and unchanged</div>`;
  list.innerHTML = html;
  const go = document.getElementById('copy-go');
  const count = () => {
    // A new song's recording can't go up without the song.
    recs.forEach((r, k) => {
      if (!r.add) return;
      const box = list.querySelector(`input[data-add="${plan.adds.indexOf(r.add)}"]`);
      list.querySelector(`input[data-rec="${k}"]`).disabled = !!box && !box.checked;
    });
    const k = list.querySelectorAll('input:checked:not(:disabled)').length + sorts.length;
    go.textContent = k ? `Write ${n(k, 'change', 'changes')}` : 'Open without changes';
  };
  list.addEventListener('change', count);
  count();
  modal.hidden = false;
  return new Promise((resolve) => {
    const done = (v) => {
      modal.hidden = true;
      list.removeEventListener('change', count);
      go.onclick = null;
      document.getElementById('copy-cancel').onclick = null;
      resolve(v);
    };
    go.onclick = () => {
      const ticked = (attr) => [...list.querySelectorAll(`input[${attr}]:checked`)].map((c) => Number(c.getAttribute(attr)));
      const adds = ticked('data-add').map((k) => plan.adds[k]);
      done({
        updates: ticked('data-upd').map((k) => plan.updates[k].song),
        writes: sorts.concat(adds),
        // A recording for a new song only goes up if the song does.
        recordings: ticked('data-rec').map((k) => recs[k]).filter((r) => !r.add || adds.includes(r.add)),
      });
    };
    document.getElementById('copy-cancel').onclick = () => done(null);
  });
}

// ---- Saving the shared library to a folder ---------------------------------
// The way back down: the library's charts written to .cho files in a folder you
// pick, so a repo can hold what the band has been editing. Each song goes to
// its library folder's full path under the picked folder, named after the file
// it was first copied in from (its `order`), or its title when it never came
// from a file. Opening that folder and then the shared library again finds
// every song where it left (same folder, same title), so the round trip adds
// nothing. Files on disk the library doesn't have are left alone; nothing is
// deleted. A preview comes first, with a diff for every file that would change.

// A library song's place on disk, relative to the picked folder. A library
// folder whose path passes through a folder of the picked folder's name starts
// below it: picking the repo a folder was copied in from writes back into it,
// rather than into a second copy of the repo nested inside.
function pullDirOf(group, rootName) {
  let segs = normGroup(group).split('/').filter(Boolean);
  const at = rootName ? segs.indexOf(rootName) : -1;
  if (at >= 0) segs = segs.slice(at + 1);
  return segs.map(safeSegment).join('/');
}
function pullPathOf(s, used, rootName) {
  const dir = pullDirOf(s.group, rootName);
  const taken = used.get(dir) || new Set();
  used.set(dir, taken);
  const stem = safeSegment((s.order || '').trim());
  let name;
  if (stem && !taken.has((stem + '.cho').toLowerCase())) {
    name = stem + '.cho';
    taken.add(name.toLowerCase());
  } else {
    name = slugFilename(s.title, taken);
  }
  return { dir, name, path: dir ? dir + '/' + name : name };
}
// A folder or file name any desktop system accepts.
function safeSegment(seg) {
  return (seg || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/^\.+/, '').trim();
}

// The songs `scope` covers: one library folder and everything under it, or the
// whole library when scope is ''. Drafts and the example song stay behind.
function pullScopeSongs(scope) {
  scope = normGroup(scope);
  return songs.filter((s) => !s.example && !s.draft &&
    (!scope || normGroup(s.group) === scope || normGroup(s.group).startsWith(scope + '/')))
    .sort((a, b) => normGroup(a.group).localeCompare(normGroup(b.group)) || songOrder(a, b));
}

// The album board's Details (direction, constraints, notes) as album-notes.md
// in the album's folder, when `scope` covers the album. Copying a folder in
// reads only .cho files, so the notes never come back as a song. Leaves out
// who edited and when, so saving twice in a row writes nothing new.
function albumNotesFile(scope, rootName) {
  const album = typeof bandAlbum === 'function' ? bandAlbum() : '';
  scope = normGroup(scope);
  if (!album || (scope && album !== scope && !album.startsWith(scope + '/'))) return null;
  const parts = ALBUM_FIELDS.map((f) => [f.label, ((albumDetails[f.key] || {}).text || '').trim()])
    .filter(([, text]) => text);
  if (!parts.length) return null;
  const text = `# ${album.split('/').pop()}\n\n` +
    parts.map(([label, body]) => `## ${label}\n\n${body}\n`).join('\n');
  const dir = pullDirOf(album, rootName);
  const name = 'album-notes.md';
  return { s: { title: 'Album notes', group: album }, p: { dir, name, path: dir ? dir + '/' + name : name }, text };
}

// What writing `list` into `root` would do: each file new, changed or the same.
// `scope` decides whether the album's notes go too (see albumNotesFile).
async function planPull(list, root, scope) {
  const used = new Map();
  const plan = { adds: [], changes: [], same: 0 };
  const files = list.map((s) => ({ s, p: pullPathOf(s, used, root.name), text: songToCho(s) }));
  const notes = albumNotesFile(scope, root.name);
  if (notes) files.push(notes);
  for (const { s, p, text } of files) {
    let old = null;
    try {
      let dir = root;
      for (const seg of p.dir.split('/').filter(Boolean)) dir = await dir.getDirectoryHandle(seg);
      old = await (await (await dir.getFileHandle(p.name)).getFile()).text();
    } catch { /* no such folder or file yet */ }
    const item = { song: s, dir: p.dir, name: p.name, path: p.path, text, old };
    if (old === null) plan.adds.push(item);
    else if (old.replace(/\r\n/g, '\n') === text) plan.same++;
    else plan.changes.push(item);
  }
  return plan;
}

// The preview, in the copy dialog. Resolves to the files to write, or null.
function openPullPreview(plan, rootName, scope) {
  const modal = document.getElementById('copy-modal');
  const list = document.getElementById('copy-list');
  const head = document.getElementById('copy-head');
  const sub = document.getElementById('copy-sub');
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  const was = head.textContent;
  head.textContent = 'Into a folder';
  sub.textContent = `What saving ${scope ? `“${scope.split('/').pop()}”` : 'the shared library'} into “${rootName}” would write. ` +
    'Each song goes under its library folder’s path, starting below this folder if the path passes through it. Files the library doesn’t have are left alone; nothing is deleted.';
  const meta = (it) => `<span class="cp-meta" title="${escapeHtml(it.path).replace(/"/g, '&quot;')}">${escapeHtml(it.path)}</span>`;
  let html = '';
  if (plan.changes.length) {
    html += `<div class="cp-section">${n(plan.changes.length, 'file changes', 'files change')} — the file takes the library’s chart</div>`;
    plan.changes.forEach((it, k) => {
      const rows = diffLines(it.old.replace(/\r\n/g, '\n'), it.text);
      const del = rows.filter((r) => r.op === '-').length, add = rows.filter((r) => r.op === '+').length;
      html += `<details class="cp-item"><summary><label><input type="checkbox" data-chg="${k}" checked> ` +
        `<b>${escapeHtml(it.song.title || 'Untitled')}</b></label> ${meta(it)} · ` +
        `<span class="cp-del-n">−${del}</span> <span class="cp-add-n">+${add}</span></summary>` +
        `<div class="cp-diff">${diffHtml(rows)}</div></details>`;
    });
  }
  if (plan.adds.length) {
    html += `<div class="cp-section">${n(plan.adds.length, 'new file', 'new files')}</div>`;
    plan.adds.forEach((it, k) => {
      // An Ungrouped song would land loose in this folder, and copying the
      // folder in later files it under the folder's name: left unticked.
      const loose = !normGroup(it.song.group);
      html += `<div class="cp-item cp-row"><label><input type="checkbox" data-new="${k}"${loose ? '' : ' checked'}> ` +
        `<b>${escapeHtml(it.song.title || 'Untitled')}</b></label> ${meta(it)}${loose ? ' <span class="cp-meta">\u00B7 Ungrouped</span>' : ''}</div>`;
    });
  }
  if (plan.same) html += `<div class="cp-section cp-quiet">${n(plan.same, 'file is', 'files are')} already the same</div>`;
  if (!plan.changes.length && !plan.adds.length) html += '<div class="cp-section cp-quiet">Nothing to write.</div>';
  list.innerHTML = html;
  const go = document.getElementById('copy-go');
  const count = () => {
    const k = list.querySelectorAll('input:checked').length;
    go.textContent = k ? `Write ${n(k, 'file', 'files')}` : 'Close';
  };
  list.addEventListener('change', count);
  count();
  modal.hidden = false;
  return new Promise((resolve) => {
    const done = (v) => {
      modal.hidden = true;
      head.textContent = was;
      list.removeEventListener('change', count);
      go.onclick = null;
      document.getElementById('copy-cancel').onclick = null;
      resolve(v);
    };
    go.onclick = () => {
      const ticked = (attr, from) => [...list.querySelectorAll(`input[${attr}]:checked`)].map((c) => from[Number(c.getAttribute(attr))]);
      done(ticked('data-chg', plan.changes).concat(ticked('data-new', plan.adds)));
    };
    document.getElementById('copy-cancel').onclick = () => done(null);
  });
}

async function writePulled(root, items) {
  let failed = 0;
  for (const it of items) {
    try {
      let dir = root;
      for (const seg of it.dir.split('/').filter(Boolean)) dir = await dir.getDirectoryHandle(seg, { create: true });
      const fh = await dir.getFileHandle(it.name, { create: true });
      const w = await fh.createWritable();
      await w.write(it.text);
      await w.close();
    } catch { failed++; }
  }
  return failed;
}

// Source picker: "Save … to a folder…". `scope` is a library folder path, or ''
// for the whole library.
async function pullToFolder(scope) {
  if (mode !== 'cloud' || !cloudReady) return;
  if (!window.showDirectoryPicker) { alert('Saving to a folder needs Chrome or Edge.'); return; }
  const list = pullScopeSongs(scope);
  if (!list.length) { alert('There are no songs in that folder to save.'); return; }
  let root;
  try { root = await window.showDirectoryPicker({ mode: 'readwrite', id: 'gtw-pull', startIn: 'documents' }); }
  catch { return; } // cancelled
  el.status.textContent = 'Comparing with the folder…';
  const plan = await planPull(list, root, scope);
  el.status.textContent = '';
  const picked = await openPullPreview(plan, root.name, normGroup(scope));
  if (!picked || !picked.length) return;
  el.status.textContent = `Writing ${picked.length} file${picked.length === 1 ? '' : 's'}…`;
  const failed = await writePulled(root, picked);
  el.status.textContent = failed
    ? `${failed} of ${picked.length} files couldn’t be written`
    : `Saved ${picked.length} file${picked.length === 1 ? '' : 's'} into ${root.name}`;
}

const IDB = { name: 'gtw', store: 'kv' };
function idbReq(fn) {
  return new Promise((resolve) => {
    const open = indexedDB.open(IDB.name, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(IDB.store);
    open.onerror = () => resolve(null);
    open.onsuccess = () => {
      try { fn(open.result, resolve); } catch { resolve(null); }
    };
  });
}
function idbGet(key) {
  return idbReq((db, resolve) => {
    const r = db.transaction(IDB.store).objectStore(IDB.store).get(key);
    r.onsuccess = () => resolve(r.result || null);
    r.onerror = () => resolve(null);
  });
}
function idbSet(key, val) {
  return idbReq((db, resolve) => {
    const tx = db.transaction(IDB.store, 'readwrite');
    tx.objectStore(IDB.store).put(val, key);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => resolve(false);
  });
}

let libCounter = 1;
function newLibId() { return 'lib' + (libCounter++).toString(36) + newId(); }

// Recorded takes are app-managed audio filed under a takes/ subfolder beside
// the chart they belong to. Their names carry the recording timestamp.
const TAKES_DIR = 'takes';
const TAKE_FILE_RE = /-\d{4}-\d{2}-\d{2}-\d{6}\.(wav|webm|m4a)$/;

async function scanDir(dir, prefix, out, dirs, loose) {
  for await (const entry of dir.values()) {
    if (entry.kind === 'file' && entry.name.endsWith('.cho')) {
      out.push({ name: entry.name, path: prefix + entry.name, handle: entry });
    } else if (entry.kind === 'file' && loose && TAKE_FILE_RE.test(entry.name)) {
      loose.push({ name: entry.name, dir, handle: entry }); // take outside takes/
    } else if (entry.kind === 'directory') {
      if (entry.name === TAKES_DIR) continue;   // app-managed audio, not charts
      if (dirs) dirs.add(prefix + entry.name);            // remember (incl. empty)
      await scanDir(entry, prefix + entry.name + '/', out, dirs, loose);
    }
  }
}

// One-time tidy: takes recorded before the takes/ subfolder existed sit loose
// beside the charts — move them in (a real rename where the browser supports
// it, else copy-then-delete). Runs unawaited on folder load; a file that can't
// be moved just stays where it is until the next open.
async function tidyLooseTakes(loose) {
  for (const f of loose) {
    try {
      const dest = await f.dir.getDirectoryHandle(TAKES_DIR, { create: true });
      if (f.handle.move) {
        await f.handle.move(dest, f.name);
      } else {
        const blob = await f.handle.getFile();
        const out = await dest.getFileHandle(f.name, { create: true });
        const w = await out.createWritable();
        await w.write(blob);
        await w.close();
        await f.dir.removeEntry(f.name);
      }
    } catch { /* permission lapsed or file locked — leave it loose */ }
  }
}

// Read every .cho in a library's folder into song objects tagged with libId.
// Also records the folder's subdirectory paths (so empty ones show in the tree).
async function loadLibrarySongs(lib) {
  const found = [];
  const dirs = new Set();
  const loose = [];
  await scanDir(lib.handle, '', found, dirs, loose);
  lib.subdirs = dirs;
  if (loose.length) void tidyLooseTakes(loose);
  found.sort((a, b) => a.path.localeCompare(b.path));
  const loaded = [];
  for (const f of found) {
    const text = await (await f.handle.getFile()).text();
    const s = parseCho(text, f.name.replace(/\.cho$/, ''));
    s.id = newId();
    s.path = f.path;
    s.libId = lib.id;
    fileHandles[s.id] = f.handle;
    loaded.push(s);
  }
  return loaded;
}

function persistLibraries() {
  return idbSet('libraries', libraries.map((l) => ({ id: l.id, name: l.name, handle: l.handle, kind: l.kind, color: l.color })));
}

// Turn a title into a safe, unique .cho filename within a folder.
function slugFilename(title, used) {
  const base = (title || 'untitled').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'untitled';
  let name = base + '.cho', i = 2;
  while (used.has(name.toLowerCase())) name = base + '-' + (i++) + '.cho';
  used.add(name.toLowerCase());
  return name;
}

// Where new / imported songs land. Tracked explicitly so an EMPTY folder can be
// the target (you can't select a song in it to imply it). Set by opening a
// folder or clicking its header; selecting a song points it at that folder too.
function activeLib() {
  return libraries.find((l) => l.id === activeLibId) || libraries[0] || null;
}

function setActiveLib(libId) {
  setActiveTarget(libId, '');
}

// Point + New / Import / PDF-drop at a specific folder AND subfolder.
function setActiveTarget(libId, subpath) {
  activeLibId = libId;
  activeSubpath = subpath || '';
  collapsed.delete(libId); // expand the library so you can see / fill it
  // expand each ancestor folder down to the target
  let acc = '';
  for (const seg of activeSubpath.split('/').filter(Boolean)) {
    acc = acc ? acc + '/' + seg : seg;
    collapsed.delete(libId + '\0' + acc);
  }
  updateModeUI();          // refreshes the "new →" bar and re-renders the list
}

// Walk (optionally creating) the directory handle for a subpath inside a library.
async function resolveDir(lib, subpath, create) {
  let dir = lib.handle;
  for (const seg of (subpath || '').split('/').filter(Boolean)) {
    dir = await dir.getDirectoryHandle(seg, { create: !!create });
  }
  return dir;
}

// Join a subfolder path and filename into a library-relative path.
function joinPath(subpath, fname) {
  return subpath ? subpath + '/' + fname : fname;
}

// First folder opened from browser mode: copy browser songs into it and switch
// to editing files on disk. `lib` already carries kind + colour.
async function adoptFolderFromLocal(lib) {
  const handle = lib.handle;
  const localSongs = songs.filter((s) => !s.example); // the built-in example isn't yours to file
  const dest = lib.kind === 'collection' ? 'your Collection' : `"${handle.name}"`;
  if (localSongs.length &&
      !confirm(`Copy your ${localSongs.length} browser song${localSongs.length === 1 ? '' : 's'} into ${dest} as .cho files and switch to editing files on disk?\n\n(Your browser copy is kept as a backup.)`)) {
    return;
  }
  const onDisk = await loadLibrarySongs(lib);   // .cho already sitting in the folder
  mode = 'folder';
  libraries = [lib];
  activeLibId = lib.id;
  songs = onDisk;
  const used = new Set(onDisk.map((s) => (s.path || '').toLowerCase()));
  for (const ls of localSongs) {
    const fname = slugFilename(ls.title, used);
    let fh;
    try { fh = await handle.getFileHandle(fname, { create: true }); }
    catch { continue; }
    const s = Object.assign({}, ls, { id: newId(), path: fname, libId: lib.id });
    fileHandles[s.id] = fh;
    try { await writeSong(s); }
    catch { delete fileHandles[s.id]; continue; } // browser copy is still there
    songs.push(s);
  }
  await persistLibraries();
  updateModeUI();
  if (songs.length) selectSong(songs[0].id);
}

// Add another already-built library alongside the open ones (folder mode).
async function addLibrary(lib) {
  for (const l of libraries) {
    let same = l.handle === lib.handle;
    try { same = same || await lib.handle.isSameEntry(l.handle); } catch { /* ignore */ }
    if (same) { alert(`"${l.name}" is already open.`); setActiveLib(l.id); return; }
  }
  const loaded = await loadLibrarySongs(lib);
  libraries.push(lib);
  songs.push(...loaded);
  activeLibId = lib.id; // the folder you just opened becomes the new-file target
  await persistLibraries();
  updateModeUI();
  if (loaded.length) selectSong(loaded[0].id); else renderList();
}

// Bring a freshly-built library into the app, whichever mode we're in.
async function openLibrary(lib) {
  try {
    if (mode === 'folder') await addLibrary(lib);
    else await adoptFolderFromLocal(lib);
  } catch { alert(`Could not read "${lib.name}".`); }
}

async function openFolder() {
  if (!window.showDirectoryPicker) {
    alert('Folder mode needs Chrome or Edge, served over http://localhost or https:// (not file://).');
    return;
  }
  let handle;
  try {
    handle = await window.showDirectoryPicker({ mode: 'readwrite' });
  } catch { return; } // user cancelled
  await openLibrary(makeLib(handle, 'external'));
}

// Set up (or focus) the managed Collection: a GuitarTabWriterCollection folder
// in a location you pick once. The picker opens in Documents by default.
async function setupCollection() {
  if (!window.showDirectoryPicker) {
    alert('The Collection needs Chrome or Edge, served over http://localhost or https:// (not file://).');
    return;
  }
  const existing = libraries.find((l) => l.kind === 'collection');
  if (existing) { setActiveLib(existing.id); return; } // already open — just target it
  // The folder you pick is the PARENT: a "GuitarTabWriterCollection" folder is
  // created inside it to hold your charts. Spell that out so the picked folder
  // isn't mistaken for the collection root itself.
  if (!confirm(
    `Pick where your Collection should live.\n\n` +
    `A folder named "${COLLECTION_DIR}" will be created inside the folder you choose, ` +
    `and all your charts will live in there.\n\n` +
    `So pick the PARENT location (e.g. Documents) — not an existing collection folder.`)) return;
  let parent;
  try {
    parent = await window.showDirectoryPicker({ mode: 'readwrite', startIn: 'documents', id: 'gtw-collection' });
  } catch { return; } // cancelled
  let handle;
  try {
    handle = await parent.getDirectoryHandle(COLLECTION_DIR, { create: true });
  } catch { alert(`Could not create "${COLLECTION_DIR}" in that location.`); return; }
  await openLibrary(makeLib(handle, 'collection'));
}

// Re-scan one library from disk (picks up edits / new / removed files made
// outside the app). Song ids are regenerated, so we re-select by path.
async function reloadLibrary(libId) {
  const lib = libraries.find((l) => l.id === libId);
  if (!lib) return;
  const cur = currentSong();
  const keepPath = cur && cur.libId === libId ? cur.path : null;
  // Read first: if the folder can't be read, what's on screen stays put.
  let loaded;
  try { loaded = await loadLibrarySongs(lib); }
  catch { alert(`Could not re-read "${lib.name}" — the folder may have moved or its permission lapsed.`); return; }
  songs.filter((s) => s.libId === libId).forEach((s) => delete fileHandles[s.id]);
  songs = songs.filter((s) => s.libId !== libId);
  songs.push(...loaded);
  const again = keepPath ? loaded.find((s) => s.path === keepPath) : currentSong();
  if (again) selectSong(again.id);
  else if (songs.length && !songs.some((s) => s.id === currentId)) selectSong(songs[0].id);
  else renderList();
}

// Close (forget) one library. Closing the last one returns to browser songs.
async function closeLibrary(libId) {
  libraries = libraries.filter((l) => l.id !== libId);
  songs.filter((s) => s.libId === libId).forEach((s) => delete fileHandles[s.id]);
  songs = songs.filter((s) => s.libId !== libId);
  collapsed.delete(libId);
  if (activeLibId === libId) activeLibId = (libraries[0] || {}).id || null;
  await persistLibraries();
  if (!libraries.length) { returnToLocal(); return; }
  updateModeUI();
  if (!songs.some((s) => s.id === currentId)) { if (songs.length) selectSong(songs[0].id); else renderList(); }
  else renderList();
}

function returnToLocal() {
  mode = 'local';
  songs = loadSongs();
  updateModeUI();
  if (!songs.length) showEmptyState();
  else selectSong([...songs].sort((a, b) => b.updated - a.updated)[0].id);
}

async function writeSong(s) {
  const h = fileHandles[s.id];
  if (!h) return;
  const w = await h.createWritable();
  await w.write(songToCho(s));
  await w.close();
}

// Persist the current song: to its file in folder mode, else to localStorage.
let persistTimer = null;
function schedulePersist() {
  const s = currentSong();
  if (!s) return;
  // A folder draft has no file to autosave into; leave it in memory until the
  // user hits Save (which writes it to the folder). Don't claim it's "Saved".
  if (mode === 'folder' && s.draft && !fileHandles[s.id]) {
    el.status.textContent = 'Draft · Save to write to folder';
    renderBreadcrumb('Draft — not yet saved to folder');
    return;
  }
  el.status.textContent = 'Saving…';
  renderBreadcrumb('Saving…');
  clearTimeout(persistTimer);
  persistTimer = setTimeout(async () => {
    if (mode === 'folder') {
      try { await writeSong(s); el.status.textContent = 'Saved · ' + (s.path || 'file'); renderBreadcrumb('Saved ✓'); }
      catch { el.status.textContent = 'Save failed'; renderBreadcrumb('Save failed'); }
    } else {
      saveSongs(songs);
      el.status.textContent = 'Saved';
      renderBreadcrumb('Saved ✓');
    }
    renderList();
  }, mode === 'folder' ? 600 : 400);
}

// The breadcrumb under the title: which system + folder path the current chart
// lives in, plus its save state. Colour matches the sidebar system colour.
function renderBreadcrumb(stateText) {
  const bc = el.breadcrumb;
  if (!bc) return;
  const s = currentSong();
  if (!s) { bc.hidden = true; bc.innerHTML = ''; return; }
  const sys = systemInfo();
  // In the browser the sidebar's source picker already names the place, so the
  // breadcrumb carries only the state; folder mode adds the path to the file.
  const loc = mode === 'folder' ? [
    `<span class="bc-dot" style="background:${sys.color}"></span>`,
    `<span class="bc-sys">${escapeHtml(sys.label)}</span>`,
  ] : [];
  if (mode === 'folder') {
    const segs = (s.path || '').split('/');
    const file = segs.pop() || '';
    for (const seg of segs)
      loc.push(`<span class="bc-sep">›</span><span class="bc-seg">${escapeHtml(seg)}</span>`);
    loc.push(`<span class="bc-sep">›</span><span class="bc-file">${escapeHtml(file)}</span>`);
  }
  if (stateText === undefined)
    stateText = s.draft ? 'Draft — not yet saved to folder'
      : ({ folder: '', cloud: 'Autosaves to the shared library' }[mode] ?? 'Autosaves to this browser');
  let cls = '';
  if (/^Saved/.test(stateText)) cls = 'ok';
  else if (/fail|Draft/i.test(stateText)) cls = 'warn';
  const chip = stateText ? `<span class="bc-state ${cls}">${escapeHtml(stateText)}</span>` : '';
  bc.innerHTML = `<span class="bc-loc">${loc.join('')}</span>${chip}`;
  bc.hidden = false;
}

// ---- App state -------------------------------------------------------------

const el = {
  list: document.getElementById('song-list'),
  count: document.getElementById('song-count'),
  title: document.getElementById('title-input'),
  artist: document.getElementById('artist-input'),
  editor: document.getElementById('editor'),
  notes: document.getElementById('notes-editor'),
  sectionBar: document.getElementById('section-bar'),
  palette: document.getElementById('chord-palette'),
  preview: document.getElementById('preview'),
  previewBody: document.getElementById('preview-body'),
  printHeader: document.getElementById('print-header'),
  trAmount: document.getElementById('tr-amount'),
  capoAmount: document.getElementById('capo-amount'),
  shapeGoal: document.getElementById('shape-goal'),
  shapeGoalWrap: document.getElementById('shape-goal-wrap'),
  tempoInput: document.getElementById('tempo-input'),
  status: document.getElementById('save-status'),
  breadcrumb: document.getElementById('save-breadcrumb'),
  capoBanner: document.getElementById('capo-banner'),
  tuningBanner: document.getElementById('tuning-banner'),
  songTuning: document.getElementById('song-tuning'),
  instBar: document.getElementById('instrument-bar'),
  instPanels: document.getElementById('instrument-panels'),
  roadmap: document.getElementById('roadmap'),
  riffPanels: document.getElementById('riff-panels'),
  riffEditors: document.getElementById('riff-editors'),
  strumPanels: document.getElementById('strum-panels'),
  theoryPanel: document.getElementById('theory-panel'),
  strumEditors: document.getElementById('strum-editors'),
  harmonica: document.getElementById('harmonica-panel'),
  toggleNumbers: document.getElementById('toggle-numbers'),
};

let songs = mode === 'cloud' ? [] : loadSongs(); // cloud songs arrive in bootCloud
let currentId = null;

// Default jam: two guitars, uke, piano, harmonica on; lap steel, mandolin + bass off.
const ENSEMBLE_DEFAULTS = { guitar1: true, guitar2: true, lapsteel: false, ukulele: true, mandolin: false, piano: true, bass: false, harmonica: true };

// The neck a lap steel insert is drawn for, in inches: a 22.5 in six-string
// until the player measures their own (see the neck insert dialog).
const LAP_NECK_DEFAULTS = { scale: 22.5, length: 18.375, frets: 28, nutW: 1.8, endW: 2.6, nutSpan: 1.45, endSpan: 1.95 };

function loadPrefs() {
  const defaults = {
    showChords: true, showScales: true, showTheory: true, harmonica: true, chordMode: 'shapes', nashville: false,
    scaleType: 'majPent',
    voicings: { guitar1: {}, guitar2: {} }, pianoInv: { piano: {} },
    ensemble: Object.assign({}, ENSEMBLE_DEFAULTS),
    perform: { cols: 4, font: 22, autoSecs: 25, scrollSpeed: 30, autoFit: true, panels: { instruments: true } },
    layout: 'split',   // 'split' | 'editor' | 'preview' (desktop only)
    sidebarWidth: null, // song-list width in px (desktop); null = the CSS default
    editorWidth: null,  // editor's share of the split view, in %; null = half
    printCols: 1,
    printNotes: false,  // the song's notes on paper too, ahead of the chart
    capture: { deviceId: null, deviceLabel: '', format: 'wav' },
    metro: { bpm: 100, steps: 16, click: true, pattern: null },
    tunerPreset: 'standard',
    lapTuning: 'lapC6', // a TUNER_PRESETS id; checked when it's read (see lapTuning)
    showIntro: true,    // the welcome screen, each time the app opens
    lapZones: true,     // the triad zones under the lap steel's fret map
    lapZoneSet: 0,      // which three strings they're on: 0 = strings 1–3, 1 = 2–4 …
    triads: {},         // each guitar's triad finder: { on, chord, regions: [id…] }
    folded: {},         // reference sections folded shut on screen, by id
    rightTab: 'chart',  // the right column's tab in split view: 'chart' | 'ref'
    previewRef: true,   // Preview view: the reference column beside the chart
  };
  let p = defaults;
  try { p = Object.assign(defaults, JSON.parse(localStorage.getItem(PREFS_KEY) || '{}')); } catch { /* keep defaults */ }
  // Migrate the old rhythm/lead voicing stores onto the new guitar1/guitar2 slots.
  if (!p.voicings || Array.isArray(p.voicings)) p.voicings = {};
  p.voicings.guitar1 = p.voicings.guitar1 || p.voicings.rhythm || {};
  p.voicings.guitar2 = p.voicings.guitar2 || p.voicings.lead || {};
  if (!p.pianoInv || Array.isArray(p.pianoInv)) p.pianoInv = {};
  p.pianoInv.piano = p.pianoInv.piano || p.pianoInv.rhythm || {};
  p.ensemble = Object.assign({}, ENSEMBLE_DEFAULTS, p.ensemble);
  // The Chords / Scales / Theory switches are gone — folding a section on the
  // Reference tab took their place — so whatever an old switch left off comes back.
  p.showChords = true; p.showScales = true; p.showTheory = true;
  p.folded = Object.assign({}, p.folded);
  p.perform = Object.assign({ cols: 4, font: 22, autoSecs: 25, autoFit: true, panels: {} }, p.perform);
  p.perform.panels = Object.assign({ instruments: true }, p.perform.panels);
  // The harmonica used to have its own Perform switch; it is one of the
  // instruments now, so an old harp-only setting keeps the group showing.
  if ('harp' in p.perform.panels) {
    p.perform.panels.instruments = !!(p.perform.panels.instruments || p.perform.panels.harp);
    delete p.perform.panels.harp;
  }
  p.metro = Object.assign({ bpm: 100, steps: 16, click: true, pattern: null }, p.metro);
  p.learn = Object.assign({ topic: 'chords', lens: true }, p.learn);
  p.capture = Object.assign({ deviceId: null, deviceLabel: '', format: 'wav' }, p.capture);
  p.lapNeck = Object.assign({}, LAP_NECK_DEFAULTS, p.lapNeck);
  p.lapInsert = Object.assign({ labels: 'both', color: true, bars: true, positions: true, zones: true }, p.lapInsert);
  p.triads = p.triads && typeof p.triads === 'object' && !Array.isArray(p.triads) ? p.triads : {};
  return p;
}
let prefs = loadPrefs();

function currentSong() {
  return songs.find((s) => s.id === currentId) || null;
}

function blankSong() {
  return { id: newId(), title: '', artist: '', body: '', notes: '', transpose: 0, capo: 0, key: null, scaleRoot: null, focusChord: null, palette: [], riffs: [], strums: [], tempo: null, time: null, tuning: null, updated: Date.now() };
}

function selectSong(id) {
  const s = songs.find((x) => x.id === id);
  if (!s) return;
  // Flush any pending debounced write for the outgoing song before switching,
  // so a quick switch never drops unsaved edits to its file.
  if (mode === 'folder' && currentId && currentId !== id) {
    const prev = currentSong();
    clearTimeout(persistTimer);
    if (prev) writeSong(prev).catch(() => {});
  }
  currentId = id;
  if (mode === 'local') localStorage.setItem(LAST_KEY, id);
  else if (mode === 'cloud') {
    lsSet(CLOUD_LAST_KEY, id);
    markSeen(id);
    activeGroup = normGroup(s.group); // + New lands beside what you're looking at
    renderTargetBar();
  }
  else {
    // Selecting a chart points the new-file target at its folder + subfolder, so
    // + New / Import / PDF-drop land next to what you're looking at.
    if (s.libId) { activeLibId = s.libId; activeSubpath = (s.path || '').split('/').slice(0, -1).join('/'); }
    if (s.path) void idbSet('lastPath', s.path);
  }
  el.title.value = s.title;
  el.artist.value = s.artist;
  el.editor.value = s.body;
  el.notes.value = s.notes || '';
  markNotesTab();
  el.trAmount.textContent = (s.transpose > 0 ? '+' : '') + s.transpose;
  el.capoAmount.textContent = s.capo || 0;
  el.tempoInput.value = s.tempo || '';
  el.songTuning.value = s.tuning || 'standard';
  renderTimeSelect(s);
  applyTimeToMetro(s);
  renderPreview();
  renderPalette();
  renderList();
  renderBreadcrumb();
  renderRiffEditor(s);
  renderStrumEditor(s);
  // The takes list is a view on the open song, so it follows the selection
  // whenever the capture panel is showing. (renderTakes is defined later.)
  const capPanel = document.getElementById('capture-panel');
  if (capPanel && !capPanel.hidden) void renderTakes();
}

// Two views of every chord:
//  - shape:    what your fingers fret. Moves with transpose; a capo does NOT
//              change the shape ("still a G").
//  - sounding: what it actually sounds as = shape + capo. This is what a
//              capo-less bandmate plays and what the harmonica must match.
function shapeShift(s) {
  return s.transpose;
}
function soundShift(s) {
  return s.transpose + (s.capo || 0);
}
// Which one the chords above the lyrics display (toggled from the capo banner).
function inlineShift(s) {
  return prefs.chordMode === 'sounding' ? soundShift(s) : shapeShift(s);
}

// The chart is space-aligned and cannot wrap without the chords drifting off
// their syllables, so on a phone screen the preview uses the wrapping renderer
// instead. Printing always wants the aligned chart (see the print swap below).
let forceAlignedChart = false;
function chartHtml(body, semitones, numKey) {
  return (!forceAlignedChart && window.matchMedia('(max-width: 760px)').matches)
    ? renderWrapped(body, semitones, numKey)
    : render(body, semitones, numKey);
}

function renderPreview() {
  const s = currentSong();
  if (!s) return;
  el.previewBody.innerHTML = chartHtml(s.body, inlineShift(s), numberKeyFor(s));
  updatePrintHeader(s);
  renderTuningBanner(s);
  renderCapoBanner(s);
  renderShapeGoal(s);
  renderKeyCard(s);
  renderSongSummary(s);
  renderInstrumentBar();
  renderTheory(s);
  renderInstruments(s);
  renderRoadmap(s);
  renderStrums(s);
  renderRiffs(s);
  if (prefs.ensemble.harmonica) renderHarmonica(s);
  else el.harmonica.innerHTML = '';
  // In performance mode the panels are relocated into the overlay and shown
  // independently of the app's own toggles, so keep them all populated.
  if (typeof perf !== 'undefined' && perf.open) perfRenderPanels(s);
  // The Learn lens describes whichever song is open, so it has to follow along
  // when you switch — otherwise it sits there describing the last one.
  if (typeof learn !== 'undefined' && learn.open) renderLearn();
  updateFrontMatter();
  highlightCaretLine(); // a render wipes the caret echo's classes; re-mark
}

// The Key card's tail: what the shapes sound in, and — once the stepper is off
// zero — the way to bake that transpose into the written chords.
function renderKeyCard(s) {
  const sounds = document.getElementById('sounds-in');
  const apply = document.getElementById('apply-transpose-btn');
  if (!sounds || !apply) return;
  const pc = soundingKeyPc(s);
  sounds.innerHTML = pc === null ? '' : `sounds in <b>${HARP_NAMES[pc]}</b>`;
  apply.hidden = !s.transpose;
}

// Phone: the song strip folded to one line — key, tempo, tuning — that opens
// the cards when tapped (see the phone block in styles.css).
function renderSongSummary(s) {
  const btn = document.getElementById('song-summary');
  if (!btn) return;
  const bits = [];
  const tonic = s.body ? shapeTonic(s) : null;
  if (tonic) bits.push(`<b>${(tonic.minor ? MINOR_NAMES : HARP_NAMES)[tonic.pc]}${tonic.minor ? 'm' : ''} shapes</b>`);
  if (s.capo) bits.push(`capo <b>${s.capo}</b>`);
  if (s.transpose) bits.push(`transpose <b>${s.transpose > 0 ? '+' : ''}${s.transpose}</b>`);
  const pc = soundingKeyPc(s);
  if (pc !== null && (s.capo || s.transpose)) bits.push(`sounds in <b class="accent">${HARP_NAMES[pc]}</b>`);
  bits.push(s.tempo ? `<b>${s.tempo}</b> bpm` : 'no tempo');
  if (timeInfo(s.time).label !== '4/4') bits.push(`<b>${timeInfo(s.time).label}</b>`);
  // Standard tuning is the assumption; only an alternate one earns a mention.
  const tuning = s.tuning && s.tuning !== 'standard' ? TUNER_PRESETS[s.tuning] : null;
  if (tuning) bits.push(escapeHtml(tuning.name));
  btn.innerHTML = `<span class="ss-text">${bits.join(' <span class="muted">·</span> ')}</span><span class="ss-caret" aria-hidden="true"></span>`;
}

// ---- Caret echo ------------------------------------------------------------
// In split view the two panes drift apart — chord rows and hidden directives
// mean line N of the editor isn't line N of the chart. While the editor has
// focus, tint the preview line the caret is on and keep it scrolled into view,
// so the eye can hop between panes without hunting.
function highlightCaretLine() {
  const body = el.previewBody;
  if (!body) return;
  body.querySelectorAll('.pv-cur').forEach((n) => n.classList.remove('pv-cur'));
  if (document.activeElement !== el.editor || !currentSong()) return;
  const li = el.editor.value.slice(0, el.editor.selectionStart).split('\n').length - 1;
  const node = body.querySelector(`[data-l="${li}"]`);
  if (!node) return; // wrapped (phone) renderer — no line map, no echo
  node.classList.add('pv-cur');
  // A lyric line renders as its chord row's next sibling; tint the pair.
  const sib = node.nextElementSibling;
  const pair = sib && sib.classList.contains('lyricline') ? sib : node;
  if (pair !== node) pair.classList.add('pv-cur');
  // Nudge only the preview pane's own scroll — never the page.
  const box = el.preview;
  const br = box.getBoundingClientRect();
  const top = node.getBoundingClientRect().top - br.top + box.scrollTop;
  const bottom = pair.getBoundingClientRect().bottom - br.top + box.scrollTop;
  const pad = 24;
  if (top < box.scrollTop + pad) box.scrollTop = top - pad;
  else if (bottom > box.scrollTop + box.clientHeight - pad) box.scrollTop = bottom - box.clientHeight + pad;
}

// Is there anything above the chart worth giving page 1 to? Reference panels
// fill a page; the title and capo banner alone don't, and reading them stranded
// on their own sheet is worse than having them head the chart. Set on every
// render rather than at print time, so it's already right however you print.
function updateFrontMatter() {
  const panels = el.instPanels.querySelector('.inst-panel, .sp-head') !== null;
  const harp = (el.harmonica.innerHTML || '').trim() !== '';
  const theory = (el.theoryPanel.innerHTML || '').trim() !== '';
  el.preview.classList.toggle('has-front-matter', panels || harp || theory);
}

// ---- The jam: instruments, their chords, and their scales ------------------
// Each instrument is one section (chords + scale). guitar1/guitar2 are two
// guitar voicing sets (low vs high — your first/second guitar). Bass is scale-
// only; harmonica keeps its own separate panel.
const INSTRUMENTS = [
  { id: 'guitar1', label: 'Guitar 1', kind: 'guitar', chords: true, scale: true, tuning: STRING_ABS, high: false },
  { id: 'guitar2', label: 'Guitar 2', kind: 'guitar', chords: true, scale: true, tuning: STRING_ABS, high: true },
  { id: 'lapsteel', label: 'Lap steel', kind: 'lap', chords: true, scale: true },
  { id: 'mandolin', label: 'Mandolin', kind: 'fret', chords: true, scale: true, tuning: MANDO_ABS, voicing: mandoVoicing, diagram: mandoDiagramSVG },
  { id: 'ukulele', label: 'Ukulele', kind: 'fret', chords: true, scale: true, tuning: UKE_ABS, voicing: ukeVoicing, diagram: ukeDiagramSVG },
  { id: 'piano', label: 'Piano', kind: 'piano', chords: true, scale: true },
  { id: 'bass', label: 'Bass', kind: 'fret', chords: false, scale: true, tuning: BASS_ABS },
  { id: 'harmonica', label: 'Harmonica', kind: 'harmonica', chords: false, scale: false },
];
function activeInstruments() { return INSTRUMENTS.filter((i) => prefs.ensemble[i.id]); }

// A song's chords, transposed to shapes, de-duplicated: [{raw, shape}].
function chordListFor(s) {
  const shapeSh = shapeShift(s);
  const seen = new Set(), out = [];
  for (const tok of s.body.match(/\[([^\[\]]*)\]/g) || []) {
    const name = tok.slice(1, -1);
    if (!isChord(name)) continue;
    const shape = transposeChord(name, shapeSh);
    if (seen.has(shape)) continue;
    seen.add(shape);
    out.push({ raw: name, shape });
  }
  return out;
}

// The jam roster: an on/off chip per instrument.
function renderInstrumentBar() {
  el.instBar.innerHTML = INSTRUMENTS.map((i) => {
    const on = !!prefs.ensemble[i.id];
    return `<button class="inst-chip${on ? ' on' : ''}" data-inst="${i.id}" ` +
      `title="${on ? 'Remove from' : 'Add to'} the jam">${escapeHtml(i.label)}</button>`;
  }).join('');
  el.instBar.querySelectorAll('.inst-chip').forEach((b) => b.addEventListener('click', () => {
    prefs.ensemble[b.dataset.inst] = !prefs.ensemble[b.dataset.inst];
    savePrefs();
    renderPreview();
  }));
}

// ---- Theory panel ----------------------------------------------------------
// The key context for the chart in front of you: which key it is in, the chords
// that key gives you, which of yours are borrowed from outside it, the relative
// minor, and the chromatic ruler the whole thing is measured on. Built from the
// same engine as the Learn charts (window.Learn.theory), so a key can't be
// described one way here and another way there.

// The key of the chords as they are written — what your hands are doing.
// soundingKeyPc folds the capo in; the chart itself doesn't.
function theoryKeyPc(s) {
  const sounding = soundingKeyPc(s);
  if (sounding === null) return null;
  return (((sounding - (s.capo || 0)) % 12) + 12) % 12;
}

function renderTheory(s) {
  const box = el.theoryPanel;
  if (!box) return;
  const T = window.Learn && window.Learn.theory;
  const pc = s ? theoryKeyPc(s) : null;
  if (!s || !T || pc === null || !prefs.showTheory) { box.innerHTML = ''; return; }

  // Which key, major or minor. Assuming the first chord is a major tonic called
  // an "Am F C G" song A major and then reported every one of its own chords as
  // borrowed; inferKey scores the song's chords against all twelve keys and
  // works out where the tonic sits inside the winner.
  const mine = uniqueShapes(s);
  const key = T.inferKey(mine, pc);
  const entry = key.entry;
  const keyName = key.tonicName;         // what the key is called: G, or A for A minor
  const dia = key.chords;
  const scale = key.scale;
  const placed = mine.map((c) => ({ name: c, at: T.degreeOf(c, dia) }));
  const inKey = new Set(placed.filter((p) => p.at.kind === 'in').map((p) => p.at.degree.num));
  const strangers = placed.filter((p) => p.at.kind !== 'in');

  // Auto-detected from the first chord unless the song says otherwise; the
  // picker writes the sounding key, which is what the rest of the app stores.
  const auto = s.key === null || s.key === undefined;
  let keyOpts = `<option value="auto"${auto ? ' selected' : ''}>Auto (${escapeHtml(key.name)})</option>`;
  for (let i = 0; i < 12; i++) {
    const nm = (T.CIRCLE.find((c) => T.keyPcOf(c.major) === i) || {}).major || HARP_NAMES[i];
    keyOpts += `<option value="${i}"${!auto && pc === i ? ' selected' : ''}>${escapeHtml(nm)}</option>`;
  }

  const capoNote = s.capo
    ? `<span class="th-fact"><span class="th-k">With capo ${s.capo}</span>sounds as ` +
      `${escapeHtml(HARP_NAMES[soundingKeyPc(s)])}</span>`
    : '';

  const degreeChips = dia.map((d) => {
    const used = inKey.has(d.num);
    return `<span class="th-chip${used ? ' on' : ''}" title="${escapeHtml(d.num + ' — ' + d.role)}">` +
      `<b>${escapeHtml(d.chord)}</b><span class="th-num">${escapeHtml(d.num)}</span></span>`;
  }).join('');

  // The chromatic ruler: all twelve semitones from the tonic, with the seven
  // that belong to the key marked. This is the thing every interval, chord and
  // scale in the song is measured against.
  const inScale = new Set(scale.map((n) => T.keyPcOf(n)));
  const chromatic = T.INTERVALS.map(([n, name]) => {
    const semis = Number(n);
    // Spell to match the shorthand under it: the slot labelled b5 has to read
    // Db, not C#, or the ruler teaches two different things at once. In flat
    // keys that honesty produces Cb and Fb, which are right but look wrong, so
    // the everyday name for the same pitch goes in the tooltip.
    const at = (pc + semis) % 12;
    const note = T.toneName(keyName, semis);
    const common = HARP_NAMES[at];
    const diatonic = inScale.has(at);
    const short = INTERVAL_LABELS[semis] || String(semis);
    const tip = `${name} — ${semis} semitone${semis === 1 ? '' : 's'}` +
      (note === common ? '' : ` · the same note as ${common}`);
    return `<span class="th-iv${diatonic ? ' th-in' : ''}" title="${escapeHtml(tip)}">` +
      `<b>${escapeHtml(note)}</b><span class="th-num">${escapeHtml(short)}</span></span>`;
  }).join('');

  const borrowed = strangers.length
    ? `<div class="th-row"><span class="th-k">Borrowed</span><span class="th-borrowed">` +
      strangers.map((p) => {
        const why = p.at.kind === 'altered'
          ? `the key would give you ${p.at.degree.chord} here`
          : 'from outside the key';
        return `<span class="th-chip th-out" title="${escapeHtml(why)}"><b>${escapeHtml(p.name)}</b></span>`;
      }).join('') + `</span></div>`
    : '';

  box.classList.toggle('collapsed', !!prefs.folded.theory);
  box.innerHTML =
    `<div class="th-head">` +
      `<button class="fold th-title" data-fold="theory" aria-expanded="${prefs.folded.theory ? 'false' : 'true'}">Theory</button>` +
      `<span class="muted th-ctl">Key</span><select id="theory-key" title="The key the chart is written in">${keyOpts}</select>` +
      `<span class="th-fact"><span class="th-k">Signature</span>${escapeHtml(T.sigText(entry.acc))}</span>` +
      // A minor key shares its signature with its relative major, so that is the
      // useful pointer in one direction and the relative minor in the other.
      `<span class="th-fact"><span class="th-k">${key.minor ? 'Relative major' : 'Relative minor'}</span>` +
        `${escapeHtml(key.minor ? entry.major : entry.minor)}</span>` +
      capoNote +
      `<span class="th-print">Key of ${escapeHtml(key.name)} · ${escapeHtml(T.sigText(entry.acc))} · ` +
        `relative ${key.minor ? 'major' : 'minor'} ${escapeHtml(key.minor ? entry.major : entry.minor)}</span>` +
    `</div>` +
    `<div class="th-body">` +
    `<div class="th-row th-table"><span class="th-k">Chords in ${escapeHtml(key.name)}</span><span class="th-chips">${degreeChips}</span></div>` +
    borrowed +
    `<div class="th-row"><span class="th-k">Notes</span><span class="th-scale">${escapeHtml(scale.join(' '))}</span></div>` +
    `<div class="th-row th-chrom"><span class="th-k">Chromatic</span><span class="th-ivs">${chromatic}</span></div>` +
    `</div>`;

  const sel = document.getElementById('theory-key');
  if (sel) sel.addEventListener('change', (e) => {
    const cur = currentSong();
    if (!cur) return;
    // s.key is stored as the sounding key, so a capo has to be added back on.
    cur.key = e.target.value === 'auto'
      ? null
      : (((Number.parseInt(e.target.value, 10) + (cur.capo || 0)) % 12) + 12) % 12;
    cur.updated = Date.now();
    schedulePersist();
    renderPreview();
  });
}

// Scale root/type/focus controls — shown once above the per-instrument scales.
function scaleControlsHtml(s, pc, auto, scale, highlight) {
  let rootOpts = `<option value="auto"${auto ? ' selected' : ''}>Auto (${HARP_NAMES[pc]})</option>`;
  for (let i = 0; i < 12; i++) rootOpts += `<option value="${i}"${!auto && s.scaleRoot === i ? ' selected' : ''}>${HARP_NAMES[i]}</option>`;
  const scaleOpts = SCALES.map((sc) => `<option value="${sc.id}"${sc.id === scale.id ? ' selected' : ''}>${sc.name}</option>`).join('');
  const focusOpts = `<option value="">none</option>` + uniqueShapes(s).map((c) =>
    `<option value="${escapeHtml(c)}"${s.focusChord === c ? ' selected' : ''}>${escapeHtml(c)}</option>`).join('');
  const legendHi = highlight ? ` <span class="sp-dot hi"></span>chord tone` : '';
  // Paper drops the pickers (the title already names the root and the scale)
  // but keeps the focus chord as text: the highlighted tones on the diagram
  // mean nothing unless you know which chord they belong to.
  const focusPrint = s.focusChord
    ? `<span class="sp-focus-print">Chord ${escapeHtml(s.focusChord)}</span>` : '';
  // The maps show the key the room hears — the theory panel's key with the
  // capo added — so the line says which frame it is in.
  const sub = s.capo
    ? `<span class="sp-sub" title="The scale maps show what the room hears: the key in Theory with the capo added. Change the key there and this follows; pick a root here to pin it.">sounding · from the key above</span>`
    : '';
  return `<div class="sp-head"><span class="sp-title">${HARP_NAMES[pc]} ${escapeHtml(scale.name)}</span>${sub}` +
    focusPrint +
    `<span class="sp-legend"><span class="sp-dot root"></span>root <span class="sp-dot note"></span>scale tone${legendHi}</span></div>` +
    `<div class="sp-ctls"><span class="sp-ctl">Root</span><select id="scale-root">${rootOpts}</select>` +
    `<span class="sp-ctl">Scale</span><select id="scale-type">${scaleOpts}</select>` +
    `<span class="sp-ctl">Chord</span><select id="scale-focus">${focusOpts}</select></div>`;
}

// Build a section for every active instrument (chords + scale, per toggles).
function renderInstruments(s) {
  const chords = chordListFor(s);
  const soundSh = soundShift(s);
  const soundOf = (c) => (s.capo ? transposeChord(c.raw, soundSh) : null);

  const auto = s.scaleRoot === null || s.scaleRoot === undefined;
  const pc = auto ? soundingKeyPc(s) : s.scaleRoot;
  const scale = scaleById(prefs.scaleType);
  let highlight = null, focusSounding = null;
  if (s.focusChord) {
    focusSounding = s.capo ? transposeChord(s.focusChord, s.capo) : s.focusChord;
    highlight = chordToneLabels(focusSounding);
  }
  const showScale = (inst) => prefs.showScales && inst.scale && pc !== null;

  const active = activeInstruments().filter((i) => i.kind !== 'harmonica');
  const lap = active.some((i) => i.kind === 'lap') ? lapChordsFor(s, chords) : null;
  let html = '';
  if (pc !== null && prefs.showScales && active.some((i) => i.scale)) {
    html += scaleControlsHtml(s, pc, auto, scale, highlight);
  }
  for (const inst of active) {
    let body = '';
    if (prefs.showChords && inst.chords) body += `<div class="inst-chords">${chordDiagramsFor(inst, chords, soundOf, lap)}</div>`;
    if (showScale(inst)) {
      let map;
      if (inst.kind === 'piano') map = pianoScaleSVG(pc, scale.iv, highlight);
      else if (inst.kind === 'lap') {
        // Positions as on the paper insert: the notes take the shape of the
        // chord bar they sit nearest, and a row of glyphs under the ruler
        // shows where each position runs.
        const pos = lapPositions(lap.t.bars, pc, scale, 15);
        const kindsAt = (f) => (pos ? pos.at(f).map((i) => pos.list[i].shape) : ['circle']);
        const ruler = lapRuler(lap);
        if (pos) ruler.push(Array.from({ length: 16 }, (_, f) => ({ shapes: kindsAt(f) })));
        const posNote = pos
          ? ` Shapes are positions — the scale around each chord bar of the key: ` +
            pos.list.map((q) => `${SHAPE_GLYPH[q.shape]} ${escapeHtml(q.chords.join(' / '))} (bar ${q.frets.join(', ')})`).join(' · ') +
            `. A note drawn with two shapes belongs to both.`
          : '';
        map = scaleDiagramSVG(pc, scale.iv, highlight, lap.abs, {
          onWire: true, ruler, shapeAt: kindsAt, gutter: 30,
          stringNames: lap.t.strings.map(([note]) => note.replace(/-?\d{1,2}$/, '')),
        }) +
          `<div class="lap-ruler-note">Notes sit on the fret, where the bar goes. ` +
          `Under the numbers: the chord a straight bar gives at each fret, this song’s in bold.${posNote}</div>` +
          (prefs.lapZones ? lapZoneHtml(lapZoneData(s, lap, pc, scale), lap, pc, scale) : '');
      } else map = scaleDiagramSVG(pc, scale.iv, highlight, inst.tuning);
      body += `<div class="inst-scale">${map}</div>`;
    }
    if (inst.kind === 'guitar' && triadPrefs(inst.id).on) body += triadFinderHtml(s, inst);
    if (!body) continue;
    const folded = !!prefs.folded[inst.id];
    const head = `<button class="fold" data-fold="${inst.id}" aria-expanded="${folded ? 'false' : 'true'}">${escapeHtml(inst.label)}</button>` +
      (inst.kind === 'lap' ? lapTuningPickerHtml(lap) : '') +
      (inst.kind === 'guitar' ? triadToggleHtml(inst) : '');
    html += `<section class="inst-panel${folded ? ' collapsed' : ''}" data-inst="${inst.id}">` +
      `<div class="inst-head">${head}</div><div class="inst-body">${body}</div></section>`;
  }
  el.instPanels.innerHTML = html ||
    '<span class="palette-empty">No instrument charts to show — switch instruments on above.</span>';
  wireInstruments(s);
}

// ---- Triad finder ----------------------------------------------------------
// Under a guitar's scale map: every close triad of one chord, in the regions of
// the neck you pick — Low / Medium / High frets by Top / Middle / Bottom
// strings (see TRIAD_REGION_IDS). Each guitar keeps its own: guitar 1 might
// want the open-position shapes and guitar 2 the ones up the neck. Chords are
// guitar shapes, like the chord diagrams above, so a capo doesn't move them.
function triadPrefs(id) {
  const t = prefs.triads[id] || (prefs.triads[id] = {});
  if (!Array.isArray(t.regions)) t.regions = TRIAD_REGION_IDS.slice();
  t.regions = t.regions.filter((r) => TRIAD_REGION_IDS.includes(r));
  return t;
}

function triadToggleHtml(inst) {
  return `<label class="lap-triads-ctl" title="Under the scale map: every triad of a chord, in the regions of the neck you pick">` +
    `<input type="checkbox" class="tr-toggle" data-inst="${inst.id}"${triadPrefs(inst.id).on ? ' checked' : ''}/> Triads</label>`;
}

// The chord the finder shows: the one picked if it still makes a triad, else
// the song's first chord that does, else C.
function triadFinderChord(s, t) {
  if (t.chord && chordTriad(t.chord)) return t.chord;
  return uniqueShapes(s).find((c) => chordTriad(c)) || 'C';
}

function triadFinderHtml(s, inst) {
  const t = triadPrefs(inst.id);
  const chord = triadFinderChord(s, t);
  const triad = chordTriad(chord);
  const all = triadsOnNeck(triad, inst.tuning);
  const sel = new Set(t.regions);
  const shown = all.filter((sh) => sel.has(sh.region));
  const count = (id) => all.filter((sh) => sh.region === id).length;
  // Spelled from the chord's own root, so B♭ reads B♭ D F rather than A♯ D F.
  const T = window.Learn && window.Learn.theory;
  const rm = chord.match(CHORD_RE);
  const spell = new Map(triad.tones.map((iv) => [(triad.rootPc + iv) % 12,
    (T && rm && T.toneName(rm[1] + rm[2], iv)) || SHARP[(triad.rootPc + iv) % 12]]));
  const notes = triad.tones.map((iv) => `${escapeHtml(spell.get((triad.rootPc + iv) % 12))} <span class="tr-deg">${INTERVAL_LABELS[iv]}</span>`).join(' · ');

  // The chord: the song's own as chips, or any chord typed in.
  const songChords = [];
  for (const c of uniqueShapes(s)) {
    const tr = chordTriad(c);
    if (tr && !songChords.some((x) => x.label === tr.label)) songChords.push({ name: c, label: tr.label });
  }
  const chips = songChords.map((c) =>
    `<button class="tr-chip${c.label === triad.label ? ' on' : ''}" data-chord="${escapeHtml(c.name)}" title="Triads of ${escapeHtml(c.label)}">${escapeHtml(c.label)}</button>`).join('');
  const typed = songChords.some((c) => c.label === triad.label) ? '' : chord;

  // The region picker: a 3×3 grid laid out like the map, rows and columns
  // toggled whole from their headings, each cell counting its triads.
  let grid = `<button class="tr-gh tr-all" data-regions="${TRIAD_REGION_IDS.join(' ')}" title="Every region, or none">All</button>`;
  for (const fb of TRIAD_FRET_BANDS) {
    const ids = TRIAD_STRING_BANDS.map((sb) => `${sb.id}-${fb.id}`).join(' ');
    grid += `<button class="tr-gh" data-regions="${ids}" title="Frets ${fb.from}–${fb.to}, every string">${fb.name} <span class="tr-sub">${fb.from}–${fb.to}</span></button>`;
  }
  for (const sb of TRIAD_STRING_BANDS) {
    const ids = TRIAD_FRET_BANDS.map((fb) => `${sb.id}-${fb.id}`).join(' ');
    grid += `<button class="tr-gh" data-regions="${ids}" title="Strings ${sb.strings.join('–')}, the whole neck">${sb.name} <span class="tr-sub">${sb.strings.join('–')}</span></button>`;
    for (const fb of TRIAD_FRET_BANDS) {
      const id = `${sb.id}-${fb.id}`, on = sel.has(id);
      grid += `<button class="tr-region${on ? ' on' : ''}" data-regions="${id}" aria-pressed="${on}" title="${escapeHtml(triadRegionName(id))}">${count(id)}</button>`;
    }
  }

  const names = TRIAD_REGION_IDS.filter((id) => sel.has(id));
  const where = names.length === TRIAD_REGION_IDS.length ? 'the whole neck' : names.map(triadRegionName).join(', ');
  const legend = [0, 1, 2].map((i) => `<span class="tr-key tr-inv${i}"><span class="tr-swatch"></span>${TRIAD_INV_LABELS[i]}</span>`).join('');
  const cards = shown.map((sh, k) => {
    const frets = [-1, -1, -1, -1, -1, -1];
    sh.set.forEach((si, j) => { frets[si] = sh.frets[j]; });
    const tail = `<div class="tr-cap">${escapeHtml(triadRegionName(sh.region))}<br>strings ${sh.nums.slice().reverse().join('-')} · ${sh.roles.join(' ')}</div>`;
    return `<div class="tr-card tr-inv${sh.inv}" data-i="${k}">` +
      fretDiagramSVG(TRIAD_INV_LABELS[sh.inv], frets, 6, null, tail, 'tr-diagram') + `</div>`;
  }).join('');

  return `<div class="triad-finder" data-inst="${inst.id}">` +
    `<div class="zm-head"><span class="zm-title">Triads</span><span class="tr-chord">${escapeHtml(triad.label)}</span><span class="tr-notes">${notes}</span>` +
      `<span class="tr-print">${escapeHtml(triad.label)} triads · ${escapeHtml(where)}</span></div>` +
    `<div class="tr-ctls">` +
      `<div class="tr-chords"><span class="sp-ctl">Chord</span>${chips}` +
        `<input class="tr-input" type="text" spellcheck="false" autocomplete="off" placeholder="any chord" value="${escapeHtml(typed)}" aria-label="Chord to find triads for" title="Type any chord — 7ths and the like come down to their triad"/></div>` +
      `<div class="tr-regions"><span class="sp-ctl">Regions</span><div class="tr-grid" role="group" aria-label="Neck regions">${grid}</div></div>` +
    `</div>` +
    triadRegionSVG(inst.tuning, shown, sel, { noteName: (pc) => spell.get(pc) || SHARP[pc] }) +
    `<div class="tr-legend">${legend}<span class="tr-count">${shown.length} of ${all.length} shapes</span></div>` +
    (shown.length ? `<div class="chord-diagrams tr-cards">${cards}</div>`
      : `<div class="lap-ruler-note">Pick a region — on the grid or on the neck itself — to see its triads.</div>`) +
    `<div class="lap-ruler-note">Every close ${escapeHtml(triad.label)} triad on three neighbouring strings, frets 0–${TRIAD_FINDER_FRETS}. ` +
      `A shape belongs to the region its middle note sits in: Top is strings 1–2, Middle 3–4, Bottom 5–6. Click a region on the neck to add or drop it; hover a shape to find it on the neck.</div>` +
    `</div>`;
}

function wireTriadFinders() {
  const box = el.instPanels;
  const rerender = () => { savePrefs(); renderInstruments(currentSong()); };
  box.querySelectorAll('.tr-toggle').forEach((cb) => cb.addEventListener('change', () => {
    triadPrefs(cb.dataset.inst).on = cb.checked;
    if (cb.checked) delete prefs.folded[cb.dataset.inst]; // switching it on should show it
    rerender();
  }));
  box.querySelectorAll('.triad-finder').forEach((fin) => {
    const t = triadPrefs(fin.dataset.inst);
    // Toggle a set of regions: all on → all off, otherwise all on.
    const flip = (ids) => {
      const cur = new Set(t.regions);
      const allOn = ids.every((id) => cur.has(id));
      ids.forEach((id) => (allOn ? cur.delete(id) : cur.add(id)));
      t.regions = TRIAD_REGION_IDS.filter((id) => cur.has(id));
      rerender();
    };
    fin.querySelectorAll('[data-regions]').forEach((b) => b.addEventListener('click', () => flip(b.dataset.regions.split(' '))));
    fin.querySelectorAll('.tr-cell').forEach((r) => r.addEventListener('click', () => flip([r.dataset.region])));
    fin.querySelectorAll('.tr-chip').forEach((b) => b.addEventListener('click', () => { t.chord = b.dataset.chord; rerender(); }));
    const input = fin.querySelector('.tr-input');
    if (input) input.addEventListener('change', () => {
      const v = input.value.trim();
      if (!v) { t.chord = null; rerender(); return; }
      if (!isChord(v) || !chordTriad(v)) { input.classList.add('bad'); input.title = `${v} doesn't come down to a triad`; return; }
      t.chord = v;
      rerender();
    });
    // Hovering a shape's diagram lights it up on the neck.
    const svg = fin.querySelector('.triad-svg');
    fin.querySelectorAll('.tr-card').forEach((card) => {
      const i = card.dataset.i;
      const on = (yes) => {
        if (!svg) return;
        svg.classList.toggle('tr-focus', yes);
        svg.querySelectorAll(`.tr-line[data-i="${i}"]`).forEach((l) => l.classList.toggle('lit', yes));
        svg.querySelectorAll('.tr-note').forEach((n) => n.classList.toggle('lit', yes && n.dataset.shapes.split(' ').includes(i)));
      };
      card.addEventListener('mouseenter', () => on(true));
      card.addEventListener('mouseleave', () => on(false));
    });
  });
}

// Chord diagrams row for one instrument. `lap` is the lap steel's state from
// lapChordsFor (only needed when that instrument is on).
function chordDiagramsFor(inst, chords, soundOf, lap) {
  let out = '';
  if (inst.kind === 'guitar') {
    const store = prefs.voicings[inst.id] || (prefs.voicings[inst.id] = {});
    for (const c of chords) {
      const voicings = chordVoicings(c.shape);
      let idx = store[c.shape];
      if (idx === undefined) idx = inst.high ? defaultLeadIndex(voicings) : 0;
      if (idx >= voicings.length) idx = 0;
      let select = '';
      if (voicings.length > 1) {
        const opts = voicings.map((v, i) => `<option value="${i}"${i === idx ? ' selected' : ''}>${escapeHtml(v.label)}</option>`).join('');
        select = `<select class="cd-voicing" data-inst="${inst.id}" data-chord="${escapeHtml(c.shape)}">${opts}</select>`;
      }
      out += chordDiagramSVG(c.shape, voicings[idx].frets, soundOf(c), select);
    }
  } else if (inst.kind === 'piano') {
    const store = prefs.pianoInv.piano || (prefs.pianoInv.piano = {});
    for (const c of chords) {
      const ci = chordIntervals(c.shape);
      const n = ci ? ci.iv.length : 0;
      let inv = store[c.shape];
      if (inv === undefined) {
        // A slash chord defaults to the inversion that puts its bass on the
        // bottom (when the bass is a chord tone); the dropdown still overrides.
        const bi = ci && ci.bassPc !== null ? ci.iv.findIndex((t) => (ci.rootPc + t) % 12 === ci.bassPc) : -1;
        inv = bi > 0 ? bi : 0;
      }
      if (inv >= n) inv = 0;
      let select = '';
      if (n > 1) {
        const opts = [];
        for (let k = 0; k < n; k++) opts.push(`<option value="${k}"${k === inv ? ' selected' : ''}>${PIANO_INV_NAMES[k] || (k + ' inv')}</option>`);
        select = `<select class="pk-inv" data-chord="${escapeHtml(c.shape)}">${opts.join('')}</select>`;
      }
      out += pianoChordSVG(c.shape, inv, soundOf(c), select);
    }
  } else if (inst.kind === 'lap') {
    for (const c of lap.chords) {
      let select = '';
      if (c.list.length > 1) {
        const opts = c.list.map((v, i) => `<option value="${i}"${i === c.idx ? ' selected' : ''}>${escapeHtml(lapVoicingLabel(v))}</option>`).join('');
        select = `<select class="cd-voicing" data-inst="${escapeHtml(lap.store)}" data-chord="${escapeHtml(c.name)}">${opts}</select>`;
      }
      // With a capo the guitar's chart names shapes, so say which one this is.
      const shape = c.name !== c.shape ? `<div class="cd-sound">guitar shape ${escapeHtml(c.shape)}</div>` : '';
      out += lapDiagramSVG(c.name, c.v, lap.abs, c.shape, shape + select);
    }
  } else { // generic fretted (ukulele, mandolin, …)
    for (const c of chords) out += inst.diagram(c.shape, inst.voicing(c.shape), soundOf(c), '');
  }
  return out;
}

// ---- Lap steel -------------------------------------------------------------
// The tuning is the player's pick, made in the lap steel's own panel. The list
// is the tuner's lap steel presets, so a tuning added there shows up here too
// and the two can't disagree about the pitches.
function lapTuningIds() {
  return Object.keys(TUNER_PRESETS).filter((id) => TUNER_PRESETS[id].inst === 'Lap steel');
}
function lapTuning() {
  const id = lapTuningIds().includes(prefs.lapTuning) ? prefs.lapTuning : 'lapC6';
  const t = TUNER_PRESETS[id];
  return { id, t, abs: t.strings.map(([note]) => noteToMidi(note)) };
}

// Everything the lap steel's charts need for this song. It plays what the band
// hears — nobody capos a lap steel, and the bar moves anyway — so its chords
// are the sounding ones, each with its grips best-first and the one chosen.
// Choices are remembered per tuning, since a grip only means something in one.
function lapChordsFor(s, chords) {
  const tuning = lapTuning();
  const store = `lapsteel:${tuning.id}`;
  const picks = prefs.voicings[store] || {};
  const list = chords.map((c) => {
    const name = s.capo ? transposeChord(c.raw, soundShift(s)) : c.shape;
    const grips = lapVoicings(name, tuning.abs);
    let idx = picks[name] || 0;
    if (idx >= grips.length) idx = 0;
    return { shape: c.shape, name, list: grips, idx, v: grips[idx] || null };
  });
  return Object.assign(tuning, { store, chords: list });
}

// The tuning picker in the lap steel's heading. Paper gets the tuning as text:
// every chart below depends on it and nothing else on the page says which.
function lapTuningPickerHtml(lap) {
  const opts = lapTuningIds().map((id) =>
    `<option value="${id}"${id === lap.id ? ' selected' : ''}>${escapeHtml(TUNER_PRESETS[id].name)}</option>`).join('');
  return `<select class="lap-tuning" title="Lap steel tuning">${opts}</select>` +
    `<button class="inline-btn lap-insert-btn" title="Print a true-size paper fretboard for a tuning and scale, to slide beneath the strings">Neck insert…</button>` +
    (prefs.showScales ? `<label class="lap-triads-ctl" title="Under the fret map: where each of this song’s chords can be picked as a three-note cluster, and the zones that hold them all">` +
      `<input type="checkbox" class="lap-zones"${prefs.lapZones ? ' checked' : ''}/> Triad zones</label>` : '') +
    `<span class="lap-tuning-print">${escapeHtml(lap.t.name)}</span>`;
}

// Rows for under the lap steel's fret map: for each chord the tuning gives with
// a straight bar (its `bars`), that chord's name at every fret 0–15. Where one
// of this song's chords is played — same root, same major/minor, at the fret
// its chosen grip uses — the cell shows the song's own name, highlighted.
function lapRuler(lap) {
  return (lap.t.bars || []).map((bar) => {
    const ci = chordIntervals(bar);
    const minor = isMinorChord(ci);
    const row = [];
    for (let f = 0; f <= 15; f++) {
      const pc = (ci.rootPc + f) % 12;
      const here = lap.chords.filter((c) => {
        const cc = c.v && c.v.fret === f && chordIntervals(c.name);
        return cc && cc.rootPc === pc && isMinorChord(cc) === minor;
      }).map((c) => c.name);
      row.push(here.length ? { text: here.join(' '), hi: true } : { text: lapBarNameAt(bar, f), hi: false });
    }
    return row;
  });
}

// The chords in the order the song plays them, as guitar shapes, with a chord
// that follows itself counted once.
function chordSequence(s) {
  const shapeSh = shapeShift(s), out = [];
  for (const tok of s.body.match(/\[([^\[\]]*)\]/g) || []) {
    const name = tok.slice(1, -1);
    if (!isChord(name)) continue;
    const shape = transposeChord(name, shapeSh);
    if (out[out.length - 1] !== shape) out.push(shape);
  }
  return out;
}

// The triad zones under the lap steel's fret map. Each of this song's chords,
// as the lap plays it, becomes a row — one per triad, so G and G7 share — with
// every single-note cluster it has on the chosen three strings, frets 0–15;
// the zones are where they all sit together, chosen for how little the song
// has to move in the order it plays them. A song with no chords yet gets the
// key's I, IV and V.
function lapZoneData(s, lap, pc, scale) {
  const sets = lapStringSets(lap.abs.length);
  const set = sets[Math.max(0, Math.min(prefs.lapZoneSet || 0, sets.length - 1))];
  const same = (a, b) => a.rootPc === b.rootPc && a.quality === b.quality;
  const rows = [], rowOf = new Map();
  for (const c of lap.chords) {
    const triad = chordTriad(c.name);
    if (!triad) continue;
    let i = rows.findIndex((r) => same(r.triad, triad));
    if (i < 0) { i = rows.length; rows.push({ triad, label: triad.label, names: [], clusters: lapClusters(triad, lap.abs, set, 15) }); }
    if (!rows[i].names.includes(c.name)) rows[i].names.push(c.name);
    rowOf.set(c.shape, i);
  }
  let seq = chordSequence(s).map((shape) => rowOf.get(shape)).filter((i) => i !== undefined);
  let key = false;
  if (!rows.length && pc !== null) {
    key = true;
    const names = lapInsertNoteNames(pc, scale);
    for (const k of keyPrimaries(pc, scale, (p) => names[p])) {
      rows.push({ triad: k.triad, label: k.label, numeral: k.numeral, names: [k.label], clusters: lapClusters(k.triad, lap.abs, set, 15) });
    }
    seq = rows.length === 3 ? [0, 1, 0, 2] : rows.map((r, i) => i);
  }
  const z = lapZones(rows, seq, 15);
  return Object.assign({ set, sets, rows, key, missing: z.missing, span: z.span, zones: z.zones }, lapZoneNames(z.zones, rows));
}

// The zone map, its tab and a word on reading them; the string-set picker in
// its heading. Everything here also prints, bar the picker.
function lapZoneHtml(zd, lap, pc, scale) {
  if (!zd.rows.length) return '';
  const N = lap.abs.length;
  const spell = pc === null ? SHARP : lapInsertNoteNames(pc, scale);
  const noteName = (p) => spell[p];
  const nums = (set) => set.map((si) => N - si);
  const setLabel = (set) => { const n = nums(set); return `strings ${Math.min(...n)}–${Math.max(...n)}`; };
  const opts = zd.sets.map((set, i) => `<option value="${i}"${set === zd.set ? ' selected' : ''}>${setLabel(set)} (${set.slice().reverse().map((si) => noteName(lap.abs[si] % 12)).join(' ')})</option>`).join('');
  let html = `<div class="zm-head"><span class="zm-title">Triad zones</span>` +
    `<select class="lap-zone-set" title="Which three strings the clusters are on">${opts}</select>` +
    `<span class="zm-set-print">${setLabel(zd.set)}</span></div>`;
  html += lapZoneSVG(lap.abs, zd.set, zd.rows, zd.zones, zd.names, { gutter: 30, noteName });
  // The tab: one small table per zone, top string first; octave repeats are
  // named on the zone they repeat instead of getting a table of their own.
  const top = zd.set.slice().reverse();
  const tabs = zd.zones.map((z, i) => {
    if (zd.repeats[i] || z.to > 15) return '';
    const again = zd.zones.filter((w, j) => zd.repeats[j] && zd.names[j].startsWith(zd.names[i] + ' ') && w.to <= 15).map((w) => w.from);
    const head = `<th></th>` + zd.rows.map((r, ri) => `<th class="zm-c${ri % 6}">${escapeHtml(r.label)}</th>`).join('');
    const body = top.map((si) => {
      const k = zd.set.indexOf(si);
      return `<tr><th>${N - si} ${escapeHtml(noteName(lap.abs[si] % 12))}</th>` +
        zd.rows.map((r, ri) => `<td>${z.picks[ri] === null ? '–' : r.clusters[z.picks[ri]].frets[k]}</td>`).join('') + '</tr>';
    }).join('');
    return `<div class="zm-tab"><div class="zm-tab-head">${escapeHtml(zd.names[i])} · frets ${z.from}–${z.to}` +
      (again.length ? ` <span class="zm-again">again from ${again.join(', ')}</span>` : '') + `</div>` +
      `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  }).join('');
  if (tabs) html += `<div class="zm-tabs">${tabs}</div>`;
  const none = zd.missing.map((i) => zd.rows[i].label);
  const n = nums(zd.set);
  html += `<div class="lap-ruler-note">Triad zones: each chord’s root, 3rd and 5th on ${setLabel(zd.set)}, picked one note at a time, ` +
    `never more than two frets apart and joined by a line in the chord’s shape. ` +
    (zd.zones.length
      ? `In each zone every chord has one, so the whole ${zd.key ? 'I–IV–V' : 'progression'} stays in one place, and the zones are picked for how little the notes move from chord to chord. ` +
        `The tab gives each zone’s frets, string ${Math.min(...n)} at the top. `
      : `No stretch of ${LAP_ZONE_SPANS[LAP_ZONE_SPANS.length - 1] + 1} frets holds a cluster for every chord here; try other strings. `) +
    (zd.key ? 'The song has no chords yet, so these are the key’s I, IV and V. ' : '') +
    (none.length ? `${none.join(', ')} ${none.length > 1 ? 'have' : 'has'} no cluster on these strings.` : '') + `</div>`;
  return html;
}

// ---- Lap steel neck insert -------------------------------------------------
// A printable, true-size paper fretboard (drawn by lapInsertPages in chords.js)
// for one tuning, key and scale. The dialog opens on whatever the lap steel
// panel is showing but keeps its own picks from there: inserts get printed in
// batches, and that shouldn't drag the open song's scale around with it. The
// neck's measurements and the look of the strips are remembered; they belong
// to the instrument, not the song.
const INSERT_SCALES = SCALES.concat([{ id: 'chromatic', name: 'All notes', iv: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] }]);
const insert = { tuning: 'lapC6', root: 0, scale: 'majPent' };

// [pref key, label, what to measure, min, max] — all inches but the fret count.
const LAP_NECK_FIELDS = [
  ['scale', 'Scale length', 'Nut to bridge: twice the distance from the nut to the 12th fret line', 15, 30],
  ['length', 'Board length', 'From the nut to the end of the fretboard', 5, 26],
  ['frets', 'Frets', 'How many fret lines the board has', 5, 36],
  ['nutW', 'Width at the nut', '', 1, 4],
  ['endW', 'Width at the far end', '', 1, 4],
  ['nutSpan', 'String spread at the nut', 'Outer string to outer string, centre to centre', 0.5, 3.8],
  ['endSpan', 'String spread at the far end', 'The same, where the board ends', 0.5, 3.8],
];

// Note names for a scale, by pitch class. Scale tones are spelled by degree —
// the b3 of G is Bb, never A# — then put back in everyday terms where that
// lands on a Cb or an E#: a fretboard is for finding notes, not parsing them.
const MAJOR_KEY_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const SCALE_LETTER_STEPS = [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6]; // letters up from the root, by semitone
const PLAIN_NOTE = { Cb: 'B', Fb: 'E', 'E#': 'F', 'B#': 'C' };
function lapInsertNoteNames(rootPc, scale) {
  const minor = scale.iv.includes(3) && !scale.iv.includes(4);
  const rootName = (minor ? MINOR_NAMES : MAJOR_KEY_NAMES)[rootPc];
  const flatKey = /b/.test(rootName) || (minor ? [0, 2, 5, 7] : [5]).includes(rootPc);
  const names = (flatKey ? FLAT : SHARP).slice();
  const T = window.Learn && window.Learn.theory;
  if (T && scale.iv.length < 12) {
    for (const t of scale.iv) {
      const spelled = T.spellFrom(rootName, t, SCALE_LETTER_STEPS[t]);
      if (spelled) names[(rootPc + t) % 12] = PLAIN_NOTE[spelled] || spelled;
    }
  }
  return names;
}

// Everything lapInsertPages needs for the dialog's current picks.
function lapInsertOptions() {
  const id = lapTuningIds().includes(insert.tuning) ? insert.tuning : 'lapC6';
  const t = TUNER_PRESETS[id];
  const scale = INSERT_SCALES.find((sc) => sc.id === insert.scale) || INSERT_SCALES[0];
  const names = lapInsertNoteNames(insert.root, scale);
  const all = scale.id === 'chromatic';
  const lastFret = lapInsertGeometry(prefs.lapNeck, t.strings.length).d.length - 1;
  return {
    neck: prefs.lapNeck,
    tuning: t.strings.map(([note]) => noteToMidi(note)),
    tuningName: t.name,
    shortName: t.name.split(' (')[0],
    rootPc: insert.root,
    scale,
    scaleTitle: all ? `All notes · ${names[insert.root]} marked` : `${names[insert.root]} ${scale.name}`,
    names,
    // With every note on the neck, the sharps and flats step back so the
    // naturals read as the landmarks they are.
    dimPcs: all ? new Set([1, 3, 6, 8, 10].filter((pc) => pc !== insert.root)) : null,
    labels: prefs.lapInsert.labels,
    color: prefs.lapInsert.color,
    bars: prefs.lapInsert.bars ? (n) => (t.bars || []).map((bar) => lapBarNameAt(bar, n)) : null,
    positions: prefs.lapInsert.positions && !all ? lapPositions(t.bars, insert.root, scale, lastFret) : null,
    zones: prefs.lapInsert.zones && !all ? lapKeyZones(t.strings.map(([note]) => noteToMidi(note)), insert.root, scale, (pc) => names[pc], lastFret) : null,
  };
}

// The sheets as a document of their own, so they print on their own terms —
// bare pages at true size — whatever the app's print styles are doing.
function lapInsertDocHtml() {
  const o = lapInsertOptions();
  return `<!DOCTYPE html><html><head><meta charset="utf-8">` +
    `<title>${escapeHtml(`Lap steel insert - ${o.shortName} - ${o.scaleTitle}`)}</title><style>` +
    `@page { size: ${LAP_SHEET.w}in ${LAP_SHEET.h}in; margin: 0; }` +
    `html, body { margin: 0; padding: 0; background: #fff; }` +
    `svg { display: block; break-after: page; } svg:last-child { break-after: auto; }` +
    `</style></head><body>${lapInsertPages(o).join('')}</body></html>`;
}

function printLapInsert() {
  const old = document.getElementById('insert-print-frame');
  if (old) old.remove();
  const frame = document.createElement('iframe');
  frame.id = 'insert-print-frame';
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  frame.addEventListener('load', () => { frame.contentWindow.focus(); frame.contentWindow.print(); });
  frame.srcdoc = lapInsertDocHtml();
  document.body.appendChild(frame);
}

function renderInsertPreview() {
  document.getElementById('insert-preview').innerHTML = lapInsertPages(lapInsertOptions()).join('');
  // Two landmarks to hold a ruler to, since everything hangs on the scale length.
  const g = lapInsertGeometry(prefs.lapNeck, 6), last = g.d.length - 1;
  document.getElementById('insert-check').textContent = last >= 12
    ? `Check it against the board: fret 12 should sit ${g.d[12].toFixed(2)} in from the nut, fret ${last} at ${g.d[last].toFixed(2)} in.`
    : '';
}

function renderInsertForm() {
  const opt = (value, label, on) => `<option value="${value}"${on ? ' selected' : ''}>${escapeHtml(label)}</option>`;
  const pi = prefs.lapInsert;
  document.getElementById('insert-form').innerHTML =
    `<label class="in-row"><span>Tuning</span><select id="insert-tuning">` +
      lapTuningIds().map((id) => opt(id, TUNER_PRESETS[id].name, id === insert.tuning)).join('') + `</select></label>` +
    `<label class="in-row"><span>Key</span><select id="insert-root">` +
      HARP_NAMES.map((nm, i) => opt(i, nm, i === insert.root)).join('') + `</select></label>` +
    `<label class="in-row"><span>Scale</span><select id="insert-scale">` +
      INSERT_SCALES.map((sc) => opt(sc.id, sc.name, sc.id === insert.scale)).join('') + `</select></label>` +
    `<label class="in-row"><span>Dots show</span><select id="insert-labels">` +
      [['both', 'Note + degree'], ['notes', 'Note names'], ['degrees', 'Scale degrees']]
        .map(([v, l]) => opt(v, l, v === pi.labels)).join('') + `</select></label>` +
    `<label class="in-check"><input type="checkbox" id="insert-color"${pi.color ? ' checked' : ''}/> Colour (off for a black-and-white printer)</label>` +
    `<label class="in-check"><input type="checkbox" id="insert-bars"${pi.bars ? ' checked' : ''}/> Straight-bar chords beside the fret numbers</label>` +
    `<label class="in-check" title="The scale around each chord bar of the key — I, IV and V — each position with its own mark shape, so they read on a black-and-white print">` +
      `<input type="checkbox" id="insert-positions"${pi.positions ? ' checked' : ''}${insert.scale === 'chromatic' ? ' disabled' : ''}/> Positions: a mark shape per chord bar (I · IV · V)</label>` +
    `<label class="in-check" title="Where the key’s I, IV and V can each be picked as a three-note cluster on the top strings, in zones that hold all three: a line joins each chord’s notes">` +
      `<input type="checkbox" id="insert-zones"${pi.zones ? ' checked' : ''}${insert.scale === 'chromatic' ? ' disabled' : ''}/> Triad zones: I, IV and V clusters on strings 1–3</label>` +
    `<div class="in-neck"><div class="in-neck-head">Your neck <span class="muted">inches</span></div>` +
      LAP_NECK_FIELDS.map(([key, label, tip]) =>
        `<label class="in-row" title="${escapeHtml(tip)}"><span>${escapeHtml(label)}</span>` +
        `<input type="number" step="any" data-neck="${key}" value="${prefs.lapNeck[key]}"/></label>`).join('') +
      `<div id="insert-check" class="in-note"></div>` +
    `</div>`;

  const form = document.getElementById('insert-form');
  const pick = (id, apply) => form.querySelector(id).addEventListener('change', (e) => { apply(e.target); savePrefs(); renderInsertPreview(); });
  pick('#insert-tuning', (t) => { insert.tuning = t.value; });
  pick('#insert-root', (t) => { insert.root = Number.parseInt(t.value, 10); });
  pick('#insert-scale', (t) => {
    insert.scale = t.value;
    for (const id of ['#insert-positions', '#insert-zones']) form.querySelector(id).disabled = t.value === 'chromatic';
  });
  pick('#insert-labels', (t) => { prefs.lapInsert.labels = t.value; });
  pick('#insert-color', (t) => { prefs.lapInsert.color = t.checked; });
  pick('#insert-bars', (t) => { prefs.lapInsert.bars = t.checked; });
  pick('#insert-positions', (t) => { prefs.lapInsert.positions = t.checked; });
  pick('#insert-zones', (t) => { prefs.lapInsert.zones = t.checked; });
  form.querySelectorAll('[data-neck]').forEach((input) => input.addEventListener('change', () => {
    const [key, , , min, max] = LAP_NECK_FIELDS.find((f) => f[0] === input.dataset.neck);
    const v = key === 'frets' ? Number.parseInt(input.value, 10) : Number.parseFloat(input.value);
    if (!(v >= min && v <= max)) { flashInvalid(input); input.value = prefs.lapNeck[key]; return; }
    prefs.lapNeck[key] = v;
    savePrefs(); renderInsertPreview();
  }));
}

function openLapInsert() {
  const s = currentSong();
  insert.tuning = lapTuning().id;
  const pc = s ? (s.scaleRoot === null || s.scaleRoot === undefined ? soundingKeyPc(s) : s.scaleRoot) : null;
  insert.root = pc === null ? 0 : pc;
  insert.scale = prefs.scaleType;
  renderInsertForm();
  renderInsertPreview();
  document.getElementById('insert-modal').hidden = false;
}
function closeLapInsert() { document.getElementById('insert-modal').hidden = true; }
document.getElementById('insert-print').addEventListener('click', printLapInsert);
document.getElementById('insert-close').addEventListener('click', closeLapInsert);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !document.getElementById('insert-modal').hidden) closeLapInsert();
});

function wireInstruments(s) {
  el.instPanels.querySelectorAll('.cd-voicing').forEach((sel) => sel.addEventListener('change', () => {
    (prefs.voicings[sel.dataset.inst] || (prefs.voicings[sel.dataset.inst] = {}))[sel.dataset.chord] = Number.parseInt(sel.value, 10);
    savePrefs(); renderInstruments(currentSong());
  }));
  const lapSel = el.instPanels.querySelector('.lap-tuning');
  if (lapSel) lapSel.addEventListener('change', () => {
    prefs.lapTuning = lapSel.value;
    savePrefs(); renderInstruments(currentSong());
  });
  const lapInsertBtn = el.instPanels.querySelector('.lap-insert-btn');
  if (lapInsertBtn) lapInsertBtn.addEventListener('click', openLapInsert);
  el.instPanels.querySelectorAll('.pk-inv').forEach((sel) => sel.addEventListener('change', () => {
    (prefs.pianoInv.piano || (prefs.pianoInv.piano = {}))[sel.dataset.chord] = Number.parseInt(sel.value, 10);
    savePrefs(); renderInstruments(currentSong());
  }));
  const toggleFocus = (shape) => {
    const cur = currentSong();
    cur.focusChord = cur.focusChord === shape ? null : shape;
    cur.updated = Date.now();
    schedulePersist();
    renderPreview();
  };
  el.instPanels.querySelectorAll('.chord-diagram:not(.tr-diagram) .cd-name').forEach((nm) => {
    const shape = nm.dataset.chord;
    if (s.focusChord === shape) nm.classList.add('focused');
    nm.title = 'Click to highlight this chord’s notes on the scale maps';
    nm.addEventListener('click', () => toggleFocus(shape));
  });
  wireTriadFinders();
  const zoneBox = el.instPanels.querySelector('.lap-zones');
  if (zoneBox) zoneBox.addEventListener('change', () => {
    prefs.lapZones = zoneBox.checked;
    savePrefs(); renderInstruments(currentSong());
  });
  const zoneSet = el.instPanels.querySelector('.lap-zone-set');
  if (zoneSet) zoneSet.addEventListener('change', () => {
    prefs.lapZoneSet = Number.parseInt(zoneSet.value, 10) || 0;
    savePrefs(); renderInstruments(currentSong());
  });
  const rootSel = document.getElementById('scale-root');
  if (rootSel) rootSel.addEventListener('change', (e) => {
    const cur = currentSong();
    cur.scaleRoot = e.target.value === 'auto' ? null : Number.parseInt(e.target.value, 10);
    cur.updated = Date.now(); schedulePersist(); renderInstruments(cur);
  });
  const typeSel = document.getElementById('scale-type');
  if (typeSel) typeSel.addEventListener('change', (e) => { prefs.scaleType = e.target.value; savePrefs(); renderInstruments(currentSong()); });
  const focusSel = document.getElementById('scale-focus');
  if (focusSel) focusSel.addEventListener('change', (e) => {
    const cur = currentSong();
    cur.focusChord = e.target.value || null;
    cur.updated = Date.now(); schedulePersist(); renderPreview();
  });
}

// First chord's root is our best guess at the tonic.
function firstChordPc(body) {
  const m = body.match(/\[([^\[\]]*)\]/g);
  if (!m) return null;
  for (const tok of m) {
    const name = tok.slice(1, -1);
    const cm = name.match(CHORD_RE);
    if (cm) return chordRootPc(cm[1], cm[2]);
  }
  return null;
}

// What the guitar actually sounds: the fingered key raised by transpose + capo.
function soundingKeyPc(s) {
  if (s.key !== null && s.key !== undefined) return s.key; // manual override
  const pc = firstChordPc(s.body);
  if (pc === null) return null;
  return (((pc + s.transpose + (s.capo || 0)) % 12) + 12) % 12;
}

// Fill the meta-row tuning dropdown from the tuner presets (once). A song's
// tuning is the guitar it was written for — the tuner carries the bass,
// mandolin and ukulele tunings, but they aren't a property of the chart.
function isSongTuning(id) { return !!TUNER_PRESETS[id] && TUNER_PRESETS[id].inst === 'Guitar'; }
function initTuningSelect() {
  el.songTuning.innerHTML = Object.entries(TUNER_PRESETS)
    .filter(([id]) => isSongTuning(id))
    .map(([id, t]) => `<option value="${id}">${escapeHtml(id === 'standard' ? 'Standard' : t.name)}</option>`).join('');
}
// One line above the chart for what's unusual about playing it: an alternate
// tuning, a meter other than 4/4. Standard and 4/4 are assumed, so they don't
// earn a mention (on screen or on paper).
function renderTuningBanner(s) {
  const id = s.tuning;
  const parts = [];
  if (id && id !== 'standard' && isSongTuning(id)) parts.push(`<b>Tune to ${escapeHtml(TUNER_PRESETS[id].name)}</b> for this song`);
  const ti = timeInfo(s.time);
  if (ti.label !== '4/4') parts.push(`In <b>${ti.label}</b>${ti.compound ? `, felt in ${ti.counts / 3} groups of three` : ''}`);
  el.tuningBanner.innerHTML = parts.join(' &middot; ');
}

function renderCapoBanner(s) {
  if (!s.capo) { el.capoBanner.innerHTML = ''; return; }
  const pc = soundingKeyPc(s);
  const sounds = pc === null ? '' : ` &middot; the song sounds in <b>${HARP_NAMES[pc]}</b>`;
  const semis = s.capo === 1 ? '1 semitone' : `${s.capo} semitones`;
  const mode = prefs.chordMode === 'sounding' ? 'sounding' : 'shapes';
  el.capoBanner.innerHTML =
    `<div class="cb-main"><b>Capo ${s.capo}</b> &mdash; you fret the shapes below; ` +
    `they sound ${semis} higher${sounds}</div>` +
    `<div class="cb-toggle">Chords above lyrics: ` +
    `<button class="seg${mode === 'shapes' ? ' on' : ''}" data-mode="shapes">Shapes to fret</button>` +
    `<button class="seg${mode === 'sounding' ? ' on' : ''}" data-mode="sounding">Sounding (for others)</button>` +
    `</div>`;
  el.capoBanner.querySelectorAll('.seg').forEach((b) => b.addEventListener('click', () => {
    prefs.chordMode = b.dataset.mode;
    savePrefs();
    renderPreview();
  }));
}

// Unique chord shapes used in the song, in order of first appearance.
function uniqueShapes(s) {
  const shift = shapeShift(s);
  const matches = s.body.match(/\[([^\[\]]*)\]/g) || [];
  const seen = new Set();
  const out = [];
  for (const tok of matches) {
    const name = tok.slice(1, -1);
    if (!isChord(name)) continue;
    const shape = transposeChord(name, shift);
    if (seen.has(shape)) continue;
    seen.add(shape);
    out.push(shape);
  }
  return out;
}

// Lead set defaults to a triad up the neck (falling back to a barre form).
function defaultLeadIndex(voicings) {
  let i = voicings.findIndex((v) => /triad/.test(v.label));
  if (i < 0) i = voicings.findIndex((v) => /barre/.test(v.label));
  return i < 0 ? 0 : i;
}

const PIANO_INV_NAMES = ['root', '1st inv', '2nd inv', '3rd inv'];

function renderHarmonica(s) {
  const pc = soundingKeyPc(s);
  if (pc === null) { el.harmonica.innerHTML = ''; return; }
  const r = harmonicaRecs(pc);
  const auto = s.key === null || s.key === undefined;
  let opts = `<option value="auto"${auto ? ' selected' : ''}>Auto (${HARP_NAMES[pc]})</option>`;
  for (let i = 0; i < 12; i++) {
    opts += `<option value="${i}"${!auto && s.key === i ? ' selected' : ''}>${HARP_NAMES[i]}</option>`;
  }
  // Compact single line: it sits up in the header now, not the reference stack.
  el.harmonica.classList.toggle('collapsed', !!prefs.folded.harmonica);
  el.harmonica.innerHTML =
    `<button class="fold hp-title" data-fold="harmonica" aria-expanded="${prefs.folded.harmonica ? 'false' : 'true'}">Harmonica</button>` +
    `<span class="hp-body">` +
    `<select id="key-select">${opts}</select>` +
    `<span class="hp-recs">` +
      `<span class="hp-rec"><b>${r.cross}</b> cross</span>` +
      `<span class="hp-rec"><b>${r.straight}</b> straight</span>` +
      `<span class="hp-rec"><b>${r.slant}</b> slant</span>` +
    `</span></span>`;
  document.getElementById('key-select').addEventListener('change', (e) => {
    const cur = currentSong();
    cur.key = e.target.value === 'auto' ? null : Number.parseInt(e.target.value, 10);
    cur.updated = Date.now();
    schedulePersist();
    renderPreview();
  });
}

// The song's section labels, in order — mirrors renderLine's section detection
// so the roadmap chips line up 1:1 with the .section divs in the preview.
function songSections(body) {
  const out = [];
  for (const raw of body.split('\n')) {
    const t = raw.trim();
    if (!t || /^\{(page|pagebreak|newpage|page break)\}$/i.test(t)) continue;
    let m = t.match(/^\{(.+)\}$/);
    const lone = t.match(/^\[([^\[\]]+)\]$/);
    if (!m && lone && !isChord(lone[1])) m = lone;
    if (m) out.push(m[1]);
  }
  return out;
}

// Arrangement roadmap: a chip per section; click to scroll the chart to it.
function renderRoadmap(s) {
  const secs = songSections(s.body);
  if (secs.length < 2) { el.roadmap.innerHTML = ''; return; } // needs real structure
  el.roadmap.innerHTML = '<span class="rm-label">Form</span>' +
    secs.map((name, i) => `<button class="rm-chip" data-i="${i}">${escapeHtml(name)}</button>`).join('');
  el.roadmap.querySelectorAll('.rm-chip').forEach((b) => b.addEventListener('click', () => {
    const target = el.previewBody.querySelectorAll('.section')[+b.dataset.i];
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
}

// ---- Riffs: rendered output (preview/print) + authoring grid ---------------

// Rendered riffs, into #riff-panels (shown on screen; each its own print page).
function renderRiffs(s) {
  const riffs = (s && s.riffs) || [];
  el.riffPanels.innerHTML = riffs.map((riff) => {
    const lines = riffToLines(riff).map((ln) => `<div class="line">${escapeHtml(ln)}</div>`).join('');
    return `<section class="riff-block"><div class="riff-title">${escapeHtml(riff.label || 'Riff')}</div>` +
      `<div class="riff-tab">${lines}</div></section>`;
  }).join('');
}

// The authoring grid (below the editor): one editable tab grid per riff.
function renderRiffEditor(s) {
  const cont = el.riffEditors;
  if (!s) { cont.innerHTML = ''; return; }
  const riffs = s.riffs || (s.riffs = []);
  if (!riffs.length) {
    cont.innerHTML = '<div class="riff-empty">No riffs yet — “+ Riff” starts a tab that prints on its own page.</div>';
    return;
  }
  // Folded by default; a re-render (every edit) keeps it how the user left it.
  const hintWas = cont.querySelector('.riff-hint');
  const hint = `<details class="riff-hint"${hintWas && hintWas.open ? ' open' : ''}><summary>How riff tabs work</summary>` +
    'Type a fret, then add a technique linking it to the next step: ' +
    '<b>h</b> hammer · <b>p</b> pull · <b>b</b> bend · <b>/</b> <b>\\</b> slide ' +
    '(e.g. <code>5h</code> then <code>7</code> → <code>5h7</code>)</details>';
  cont.innerHTML = hint + riffs.map((riff, ri) => {
    const steps = riff.cols.length;
    let rows = '';
    for (let r = 0; r < 6; r++) {
      let cells = `<span class="rg-str">${RIFF_STRINGS[r]}</span>`;
      for (let c = 0; c < steps; c++) {
        cells += `<input class="rg-cell" maxlength="3" data-ri="${ri}" data-c="${c}" data-r="${r}" value="${escapeHtml(riff.cols[c][r] || '')}" />`;
      }
      rows += `<div class="rg-row">${cells}</div>`;
    }
    return `<div class="riff-edit">` +
      `<div class="riff-edit-head">` +
        `<input class="riff-label" data-ri="${ri}" value="${escapeHtml(riff.label || '')}" placeholder="Riff name" title="Riff name (prints as the heading)" />` +
        `<span class="riff-tools">` +
          `<button class="inline-btn rg-addstep" data-ri="${ri}" title="Add a step">+ step</button>` +
          `<button class="inline-btn rg-delstep" data-ri="${ri}" title="Remove the last step">&minus; step</button>` +
          `<button class="inline-btn rg-del" data-ri="${ri}" title="Delete this riff">Delete</button>` +
        `</span>` +
      `</div><div class="riff-grid">${rows}</div></div>`;
  }).join('');
  wireRiffEditor(s);
}

function wireRiffEditor(s) {
  const cont = el.riffEditors;
  cont.querySelectorAll('.rg-cell').forEach((inp) => {
    inp.addEventListener('input', () => {
      // fret (0–2 digits) + optional trailing technique (h p b / \)
      const m = inp.value.match(/^(\d{0,2})([hpb/\\]?)/);
      const v = m ? m[1] + m[2] : '';
      if (v !== inp.value) inp.value = v;
      s.riffs[+inp.dataset.ri].cols[+inp.dataset.c][+inp.dataset.r] = v;
      s.updated = Date.now(); schedulePersist();
      renderRiffs(s); // update the rendered tab without rebuilding the grid (keeps focus)
    });
    inp.addEventListener('keydown', (e) => riffCellNav(e, inp));
  });
  cont.querySelectorAll('.riff-label').forEach((inp) => inp.addEventListener('input', () => {
    s.riffs[+inp.dataset.ri].label = inp.value;
    s.updated = Date.now(); schedulePersist();
    renderRiffs(s);
  }));
  cont.querySelectorAll('.rg-addstep').forEach((b) => b.addEventListener('click', () => {
    s.riffs[+b.dataset.ri].cols.push(['', '', '', '', '', '']);
    s.updated = Date.now(); schedulePersist(); renderRiffEditor(s); renderRiffs(s);
  }));
  cont.querySelectorAll('.rg-delstep').forEach((b) => b.addEventListener('click', () => {
    const riff = s.riffs[+b.dataset.ri];
    if (riff.cols.length > 1) riff.cols.pop();
    s.updated = Date.now(); schedulePersist(); renderRiffEditor(s); renderRiffs(s);
  }));
  cont.querySelectorAll('.rg-del').forEach((b) => b.addEventListener('click', () => {
    if (!confirm('Delete this riff?')) return;
    s.riffs.splice(+b.dataset.ri, 1);
    s.updated = Date.now(); schedulePersist(); renderRiffEditor(s); renderRiffs(s);
  }));
}

// Arrow-key navigation across grid cells.
function riffCellNav(e, inp) {
  const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
  if (!step) return;
  // Let Left/Right move the caret inside a two-digit entry before leaving the cell.
  if (step[1] === -1 && inp.selectionStart > 0) return;
  if (step[1] === 1 && inp.selectionStart < inp.value.length) return;
  const r = +inp.dataset.r + step[0], c = +inp.dataset.c + step[1];
  const next = el.riffEditors.querySelector(`.rg-cell[data-ri="${inp.dataset.ri}"][data-c="${c}"][data-r="${r}"]`);
  if (next) { e.preventDefault(); next.focus(); next.select(); }
}

function updatePrintHeader(s) {
  const parts = [];
  if (s.title) parts.push(`<h2>${escapeHtml(s.title)}</h2>`);
  if (s.artist) parts.push(`<div class="artist">${escapeHtml(s.artist)}</div>`);
  el.printHeader.innerHTML = parts.join('');
}

// Palette of the chords already used in the current chart. Clicking a chip
// inserts that bracketed chord at the editor cursor. Reads the raw text so the
// chips match exactly what's typed (independent of transpose).
// ---- Keyboard chord placement ----------------------------------------------
// Drop a [chord] without leaving the keyboard:
//  - Alt/Option + 1–9 inserts the Nth palette chord (the chords already in use).
//  - Typing "[" (or Cmd/Ctrl+K) opens a type-ahead popup at the caret over the
//    song's chords plus common ones; arrows/typing filter, Enter/Tab inserts.
const IS_MAC = /Mac|iP(hone|ad|od)/.test(navigator.platform);
const ALT_LABEL = IS_MAC ? '⌥' : 'Alt+';
let paletteChords = [];   // chords in the song, in palette order (Alt+N maps to these)
let chordPopup = null;    // { bracketStart, active, items, el } while the popup is open

const COMMON_CHORDS = ['G', 'C', 'D', 'A', 'E', 'F', 'Am', 'Em', 'Dm', 'Bm', 'Fm',
  'Gm', 'Cm', 'Bb', 'Eb', 'Ab', 'G7', 'C7', 'D7', 'A7', 'E7', 'B7', 'Dsus4',
  'Asus4', 'Cadd9', 'Am7', 'Em7', 'Dm7', 'Gmaj7', 'Cmaj7'];

// Song chords first (so Alt+N order matches), then common ones, de-duplicated.
function chordCandidates() {
  const seen = new Set(), out = [];
  for (const c of paletteChords.concat(COMMON_CHORDS)) {
    if (!seen.has(c)) { seen.add(c); out.push(c); }
  }
  return out;
}

// Caret pixel position inside the textarea (mirror-div technique), as viewport
// coords for placing the popup just below the caret's line.
function caretCoords(ta, pos) {
  const div = document.createElement('div');
  const cs = getComputedStyle(ta);
  const props = ['boxSizing', 'width', 'paddingTop', 'paddingRight', 'paddingBottom',
    'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth',
    'borderLeftWidth', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle',
    'letterSpacing', 'lineHeight', 'textTransform', 'wordSpacing', 'tabSize'];
  for (const p of props) div.style[p] = cs[p];
  Object.assign(div.style, { position: 'absolute', visibility: 'hidden',
    whiteSpace: 'pre-wrap', wordWrap: 'break-word', overflow: 'hidden', height: 'auto' });
  div.textContent = ta.value.slice(0, pos);
  const span = document.createElement('span');
  span.textContent = ta.value.slice(pos) || '.';
  div.appendChild(span);
  document.body.appendChild(div);
  const rect = ta.getBoundingClientRect();
  const lh = Number.parseFloat(cs.lineHeight) || Number.parseFloat(cs.fontSize) * 1.2;
  const top = rect.top + span.offsetTop - ta.scrollTop + lh;
  const left = rect.left + span.offsetLeft - ta.scrollLeft;
  document.body.removeChild(div);
  return { top, left };
}

// Open the popup: insert an empty [] with the caret between, then show matches.
function triggerChordPopup() {
  if (!currentSong()) return;
  const ta = el.editor;
  const pos = ta.selectionStart;
  ta.value = ta.value.slice(0, pos) + '[]' + ta.value.slice(ta.selectionEnd);
  ta.selectionStart = ta.selectionEnd = pos + 1;
  ta.focus();
  ta.dispatchEvent(new Event('input'));
  chordPopup = { bracketStart: pos, active: 0, items: [], el: null };
  renderChordPopup();
}

// Re-filter and reposition. Closes itself if the caret has left the [ … ] it opened.
function renderChordPopup() {
  const cp = chordPopup;
  if (!cp) return;
  const ta = el.editor;
  const caret = ta.selectionStart;
  const close = ta.value.indexOf(']', cp.bracketStart);
  if (ta.value[cp.bracketStart] !== '[' || caret <= cp.bracketStart || close === -1 || caret > close) {
    closeChordPopup(); return;
  }
  const query = ta.value.slice(cp.bracketStart + 1, caret);
  if (/[\s[\]]/.test(query)) { closeChordPopup(); return; }
  const q = query.toLowerCase();
  let items = chordCandidates().filter((c) => c.toLowerCase().startsWith(q));
  // A typed chord that isn't among the candidates is offered normalized, so
  // 'c#' suggests (and inserts) C# rather than falling into the chart as-is.
  const norm = normalizeChordInput(query);
  if (query && isChord(norm) && !items.some((c) => c.toLowerCase() === q)) items.unshift(norm);
  cp.items = items.slice(0, 8);
  if (cp.active >= cp.items.length) cp.active = Math.max(0, cp.items.length - 1);
  if (!cp.items.length) { if (cp.el) cp.el.hidden = true; return; }
  if (!cp.el) { cp.el = document.createElement('div'); cp.el.className = 'chord-pop'; document.body.appendChild(cp.el); }
  cp.el.innerHTML = cp.items.map((c, i) =>
    `<div class="chord-pop-item${i === cp.active ? ' active' : ''}" data-i="${i}">${escapeHtml(c)}</div>`).join('');
  cp.el.querySelectorAll('.chord-pop-item').forEach((it) =>
    it.addEventListener('mousedown', (e) => { e.preventDefault(); cp.active = +it.dataset.i; acceptActiveChord(); }));
  const { top, left } = caretCoords(ta, caret);
  cp.el.style.top = top + 'px';
  cp.el.style.left = left + 'px';
  cp.el.hidden = false;
}

function moveChordActive(d) {
  const cp = chordPopup;
  if (!cp || !cp.items.length) return;
  cp.active = (cp.active + d + cp.items.length) % cp.items.length;
  renderChordPopup();
}

// Insert the highlighted chord (or whatever's typed if none), caret after the ].
function acceptActiveChord() {
  const cp = chordPopup;
  if (!cp) return;
  const ta = el.editor;
  const close = ta.value.indexOf(']', cp.bracketStart);
  if (close === -1) { closeChordPopup(); return; }
  let chosen = cp.items[cp.active] != null ? cp.items[cp.active] : ta.value.slice(cp.bracketStart + 1, close);
  const cn = normalizeChordInput(chosen);
  if (isChord(cn)) chosen = cn;
  const before = ta.value.slice(0, cp.bracketStart);
  const tok = '[' + chosen + ']';
  ta.value = before + tok + ta.value.slice(close + 1);
  ta.selectionStart = ta.selectionEnd = before.length + tok.length;
  closeChordPopup();
  ta.focus();
  ta.dispatchEvent(new Event('input'));
}

// Escape: bail out. If nothing was typed, remove the auto-inserted [].
function cancelChordPopup() {
  const cp = chordPopup;
  if (!cp) return;
  const ta = el.editor;
  const close = ta.value.indexOf(']', cp.bracketStart);
  const empty = close > -1 && ta.value[cp.bracketStart] === '[' && !ta.value.slice(cp.bracketStart + 1, close);
  if (empty) {
    ta.value = ta.value.slice(0, cp.bracketStart) + ta.value.slice(close + 1);
    ta.selectionStart = ta.selectionEnd = cp.bracketStart;
    ta.dispatchEvent(new Event('input'));
  }
  closeChordPopup();
  ta.focus();
}

function closeChordPopup() {
  if (chordPopup && chordPopup.el) chordPopup.el.remove();
  chordPopup = null;
}

// ---- Words: synonyms and rhymes for the lyric at the caret -----------------
// Looked up on Datamuse (free, no key, CORS-open). Answers are kept in this
// browser, newest last, so a word looked up once still works offline.
const WORDS_CACHE_KEY = 'gtw.words';
const WORDS_CACHE_MAX = 300;
const WORD_TABS = [
  { rel: 'ml', label: 'Similar' },
  { rel: 'rel_rhy', label: 'Rhymes' },
  { rel: 'rel_nry', label: 'Near rhymes' },
];
const WORD_CH = /[A-Za-zÀ-ɏ'’]/;
const WORD_LETTER = /[A-Za-zÀ-ɏ]/;
let wordPopup = null;   // { target, tab, items, active, syl, status, el } while open
let wordTabPref = 0;    // the tab the popup last showed, reopened next time
let wordsCache = null;  // Map of 'rel:word' → [{ w, s }], loaded on first use

function wordsCacheMap() {
  if (!wordsCache) {
    let obj;
    try { obj = JSON.parse(lsGet(WORDS_CACHE_KEY) || '{}') || {}; } catch { obj = {}; }
    wordsCache = new Map(Object.entries(obj));
  }
  return wordsCache;
}

function wordsCachePut(key, list) {
  const m = wordsCacheMap();
  m.delete(key);
  m.set(key, list);
  while (m.size > WORDS_CACHE_MAX) m.delete(m.keys().next().value);
  lsSet(WORDS_CACHE_KEY, JSON.stringify(Object.fromEntries(m)));
}

// rel is a Datamuse relation: ml (means like), rel_rhy, rel_nry, or sp (the
// word itself, for its syllable count). Each word comes with its syllables.
async function lookupWords(rel, word) {
  const key = rel + ':' + word.toLowerCase();
  const m = wordsCacheMap();
  if (m.has(key)) return m.get(key);
  const max = rel === 'sp' ? 1 : 40;
  const res = await fetch(`https://api.datamuse.com/words?${rel}=${encodeURIComponent(word)}&md=s&max=${max}`);
  if (!res.ok) throw new Error('word lookup failed: ' + res.status);
  const list = (await res.json()).map((d) => ({ w: d.word, s: d.numSyllables || 0 }));
  wordsCachePut(key, list);
  return list;
}

// Index into the lyric (chords lifted out) for an index into the raw line. An
// index inside a [chord] lands on the chord's column.
function lyricIndex(raw, i) {
  const re = /\[[^\[\]]*\]/g;
  let skipped = 0, m;
  while ((m = re.exec(raw)) !== null && m.index < i) skipped += Math.min(m[0].length, i - m.index);
  return i - skipped;
}

// The inverse, for a lyric column given the line's chords: a chord at the
// column itself sits after it.
function rawIndex(pos, chords) {
  return chords.reduce((n, c) => (c.pos < pos ? n + c.token.length + 2 : n), pos);
}

// The word under the caret, or the words selected on one line, as a range in
// the lyric with the chords lifted out, so [G]Hel[D]lo looks up "Hello".
function wordAtCaret(ta) {
  const val = ta.value;
  const a = ta.selectionStart, b = ta.selectionEnd;
  const lineStart = val.lastIndexOf('\n', a - 1) + 1;
  let lineEnd = val.indexOf('\n', a);
  if (lineEnd === -1) lineEnd = val.length;
  if (b > lineEnd) return null;
  const raw = val.slice(lineStart, lineEnd);
  if (/^\s*\{.*\}\s*$/.test(raw)) return null;   // a {section} or directive line
  const { lyric, chords } = parseLineChords(raw);
  let from = lyricIndex(raw, a - lineStart), to = lyricIndex(raw, b - lineStart);
  if (from === to) {
    while (from > 0 && WORD_CH.test(lyric[from - 1])) from--;
    while (to < lyric.length && WORD_CH.test(lyric[to])) to++;
  }
  while (from < to && !WORD_LETTER.test(lyric[from])) from++;
  while (to > from && !WORD_LETTER.test(lyric[to - 1])) to--;
  if (from === to) return null;
  return { lineStart, lineEnd, lyric, chords, from, to, word: lyric.slice(from, to) };
}

// "Fire" → "Flame", "FIRE" → "FLAME", "fire" → "flame".
function matchWordCase(next, like) {
  if (like.length > 1 && like === like.toUpperCase() && like !== like.toLowerCase()) return next.toUpperCase();
  if (like[0] !== like[0].toLowerCase()) return next[0].toUpperCase() + next.slice(1);
  return next;
}

function openWordPopup() {
  if (!currentSong()) return;
  const ta = el.editor;
  const target = wordAtCaret(ta);
  if (!target) { editorNote('Put the cursor on a word, or select one, to find synonyms and rhymes.'); return; }
  closeChordPopup();
  closeWordPopup();
  const wp = { target, tab: wordTabPref, items: [], active: 0, syl: 0, status: '', el: document.createElement('div') };
  wp.el.className = 'word-pop';
  // Keep focus (and the caret) in the editor while the popup is used.
  wp.el.addEventListener('mousedown', (e) => e.preventDefault());
  wp.el.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-tab]');
    if (tab) { setWordTab(+tab.dataset.tab); return; }
    const item = e.target.closest('[data-i]');
    if (item) applyWord(wp.items[+item.dataset.i].w);
  });
  document.body.appendChild(wp.el);
  wordPopup = wp;
  ta.focus();
  renderWordPopup();
  void loadWordTab();
  lookupWords('sp', target.word).then((list) => {
    if (wordPopup !== wp || !list.length || list[0].w !== target.word.toLowerCase()) return;
    wp.syl = list[0].s;
    renderWordPopup();
  }).catch(() => { /* the count is a nicety; the lists say if the lookup failed */ });
}

async function loadWordTab() {
  const wp = wordPopup;
  const tab = wp.tab;
  wp.items = [];
  wp.active = 0;
  wp.status = 'Looking up…';
  renderWordPopup();
  let status = '';
  try {
    const self = wp.target.word.toLowerCase();
    wp.items = (await lookupWords(WORD_TABS[tab].rel, wp.target.word)).filter((d) => d.w !== self);
    if (!wp.items.length) status = 'No matches.';
  } catch {
    wp.items = [];
    status = 'Couldn’t reach the word service. Words you’ve looked up before still work offline.';
  }
  if (wordPopup !== wp || wp.tab !== tab) return;   // closed, or moved to another tab meanwhile
  wp.status = status;
  renderWordPopup();
}

function setWordTab(tab) {
  const wp = wordPopup;
  if (!wp) return;
  wp.tab = wordTabPref = (tab + WORD_TABS.length) % WORD_TABS.length;
  void loadWordTab();
}

function renderWordPopup() {
  const wp = wordPopup;
  if (!wp) return;
  const sylLabel = (n) => (n === 1 ? '1 syllable' : n + ' syllables');
  wp.el.innerHTML =
    `<div class="word-pop-head"><b>${escapeHtml(wp.target.word)}</b>` +
      (wp.syl ? `<span class="word-pop-syl">${sylLabel(wp.syl)}</span>` : '') + '</div>' +
    '<div class="word-pop-tabs" role="tablist">' + WORD_TABS.map((t, i) =>
      `<button type="button" role="tab" data-tab="${i}" aria-selected="${i === wp.tab}" tabindex="-1">${t.label}</button>`).join('') +
    '</div>' +
    '<div class="word-pop-list" role="listbox">' + wp.items.map((d, i) =>
      `<div class="word-pop-item${i === wp.active ? ' active' : ''}${wp.syl && d.s === wp.syl ? ' same-syl' : ''}" role="option" data-i="${i}"` +
      ` aria-selected="${i === wp.active}"><span>${escapeHtml(d.w)}</span><span class="word-pop-n" title="${sylLabel(d.s)}">${d.s || ''}</span></div>`).join('') +
    '</div>' +
    (wp.status ? `<div class="word-pop-status">${escapeHtml(wp.status)}</div>` : '');
  const act = wp.el.querySelector('.word-pop-item.active');
  if (act) act.scrollIntoView({ block: 'nearest' });
  // Under the word, kept on screen; above it when there's no room below.
  const t = wp.target;
  const { top, left } = caretCoords(el.editor, t.lineStart + rawIndex(t.from, t.chords));
  const w = wp.el.offsetWidth, h = wp.el.offsetHeight;
  const lh = Number.parseFloat(getComputedStyle(el.editor).lineHeight) || 24;
  wp.el.style.left = Math.max(8, Math.min(left, innerWidth - w - 8)) + 'px';
  wp.el.style.top = (top + h > innerHeight - 8 ? Math.max(8, top - lh - h) : top) + 'px';
}

function moveWordActive(d) {
  const wp = wordPopup;
  if (!wp || !wp.items.length) return;
  wp.active = (wp.active + d + wp.items.length) % wp.items.length;
  renderWordPopup();
}

// Swap the word in, keeping its chords: a chord inside the word keeps its
// letter (or the new word's last), and chords after it slide with the text.
function applyWord(choice) {
  const wp = wordPopup;
  if (!wp) return;
  const { lineStart, lineEnd, lyric, chords, from, to, word } = wp.target;
  const next = matchWordCase(choice, word);
  const delta = next.length - (to - from);
  const moved = chords.map((c) => {
    if (c.pos >= to) return { ...c, pos: c.pos + delta };
    if (c.pos > from) return { ...c, pos: Math.min(c.pos, from + next.length - 1) };
    return c;
  });
  const end = from + next.length;
  closeWordPopup();
  const ta = el.editor;
  replaceRange(ta, lineStart, lineEnd, buildLineChords(lyric.slice(0, from) + next + lyric.slice(to), moved));
  const caret = lineStart + rawIndex(end, moved);
  ta.setSelectionRange(caret, caret);
}

function closeWordPopup() {
  if (wordPopup) wordPopup.el.remove();
  wordPopup = null;
}

// Pin chords onto the palette before the chart mentions them. Returns true if
// every token was a chord (all-or-nothing, so one typo in a pasted row doesn't
// half-apply); duplicates are folded in silently.
function addPaletteChords(raw) {
  ensureSongForTyping();
  const s = currentSong();
  if (!s) return false;
  const toks = String(raw).split(/[\s,]+/).filter(Boolean);
  if (!toks.length) return false;
  const norm = toks.map(normalizeChordInput);
  if (!norm.every(isChord)) return false;
  s.palette = s.palette || [];
  const have = new Set(s.palette);
  for (const c of norm) if (!have.has(c)) { have.add(c); s.palette.push(c); }
  s.updated = Date.now();
  schedulePersist();
  return true;
}

function unpinPaletteChord(chord) {
  const s = currentSong();
  if (!s || !s.palette) return;
  s.palette = s.palette.filter((c) => c !== chord);
  s.updated = Date.now();
  schedulePersist();
  renderPalette();
}

function renderPalette() {
  const s = currentSong();
  const re = /\[([^\[\]]*)\]/g;
  const seen = new Set();
  const textList = [];
  let m;
  while ((m = re.exec(el.editor.value)) !== null) {
    if (isChord(m[1]) && !seen.has(m[1])) { seen.add(m[1]); textList.push(m[1]); }
  }
  // Pinned chords lead, in the order they were pinned, so the Alt+N numbers
  // match the palette as the user built it; chords the chart uses that were
  // never pinned follow in order of first appearance.
  const pinned = (s && s.palette ? s.palette : []).filter(isChord);
  const pinSet = new Set(pinned);
  const list = pinned.concat(textList.filter((c) => !pinSet.has(c)));
  paletteChords = list; // Alt+1..9 map onto these, in order

  // The add box is rebuilt with everything else; carry its half-typed text and
  // focus across so a render mid-thought doesn't eat the user's input.
  const prevAdd = document.getElementById('palette-add');
  const addVal = prevAdd ? prevAdd.value : '';
  const addFocus = prevAdd && document.activeElement === prevAdd;

  const emptyBtn = '<button class="chip chip-empty" id="empty-chord-btn" title="Insert empty [ ] — or just type [ to search chords">[ ]</button>';
  const addBox = '<input id="palette-add" class="palette-add" type="text" placeholder="add chords…" spellcheck="false" ' +
    'title="Build the palette ahead of the song: type chords (space-separated) and press Enter to pin them here — chips and hotkeys work before the chart mentions them" />';
  el.palette.innerHTML = emptyBtn + addBox + list.map((c, i) => {
    const key = i < 9 ? `<span class="chip-key">${i + 1}</span>` : '';
    const hint = i < 9 ? `  (${ALT_LABEL}${i + 1})` : '';
    const x = pinSet.has(c) ? `<span class="chip-x" data-chord="${escapeHtml(c)}" title="Unpin ${escapeHtml(c)} from the palette">&times;</span>` : '';
    return `<button class="chip" data-chord="${escapeHtml(c)}" title="Insert [${escapeHtml(c)}]${hint}">${key}${escapeHtml(c)}${x}</button>`;
  }).join('') +
    `<span class="palette-hint" title="Alt/Option + a number drops that chord; typing [ opens a chord search">${ALT_LABEL}1–9 · type [ to search</span>`;
  el.palette.querySelectorAll('.chip[data-chord]').forEach((b) =>
    b.addEventListener('click', () => insertAtCursor('[' + b.dataset.chord + ']')));
  el.palette.querySelectorAll('.chip-x').forEach((x) =>
    x.addEventListener('click', (e) => { e.stopPropagation(); unpinPaletteChord(x.dataset.chord); }));
  document.getElementById('empty-chord-btn').addEventListener('click', insertEmptyChord);

  const add = document.getElementById('palette-add');
  add.value = addVal;
  if (addFocus) add.focus();
  add.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (addPaletteChords(add.value)) {
      renderPalette(); // rebuilds the box empty; re-focus it for the next chord
      const next = document.getElementById('palette-add');
      next.value = '';
      next.focus();
    } else if (add.value.trim()) {
      flashInvalid(add);
    }
  });

  // Keep the "Replace" dropdown in sync with the chords in use — the ones the
  // chart actually contains, not pinned-only chords with nothing to replace.
  const sel = document.getElementById('replace-from');
  if (sel) {
    const prev = sel.value;
    sel.innerHTML = textList.length
      ? textList.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')
      : '<option value="">—</option>';
    if (textList.includes(prev)) sel.value = prev;
  }
}

// Overwrite the editor's whole text (undo-friendly where supported), then fire
// input so the preview / palette / save all refresh.
function replaceEditorText(newText) {
  const ta = el.editor;
  if (newText === ta.value) return;
  ta.focus();
  ta.select();
  let ok = false;
  try { ok = document.execCommand('insertText', false, newText); } catch { ok = false; }
  if (!ok) ta.value = newText;
  ta.selectionStart = ta.selectionEnd = 0;
  ta.dispatchEvent(new Event('input'));
}

function escapeRegex(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

// Pure transforms (tested in isolation).
function transposeChordText(text, semi) {
  return text.replace(/\[([^\[\]]*)\]/g,
    (m, inner) => (isChord(inner) ? '[' + transposeChord(inner, semi) + ']' : m));
}
function replaceChordText(text, from, to) {
  return text.replace(new RegExp('\\[' + escapeRegex(from) + '\\]', 'g'), '[' + to + ']');
}

// Split one source line into the words and the chords written over them, each
// chord keeping the column of the lyric it lands on. Same walk as renderLine,
// but it keeps the token as written (untransposed) so a move can put it back
// verbatim.
function parseLineChords(raw) {
  const chords = [];
  let lyric = '';
  const re = /\[([^\[\]]*)\]/g;
  let last = 0, m;
  while ((m = re.exec(raw)) !== null) {
    lyric += raw.slice(last, m.index);
    chords.push({ pos: lyric.length, token: m[1] });
    last = m.index + m[0].length;
  }
  lyric += raw.slice(last);
  return { lyric, chords };
}

// The inverse: weave [chords] back into the lyric at their columns. A chord
// parked past the end of the words pads with spaces to hold its column (that's
// how a chords-only line spaces itself), and any pad left dangling past the last
// chord is dropped.
function buildLineChords(lyric, chords) {
  const cs = chords.slice().sort((a, b) => a.pos - b.pos);   // stable: ties keep order
  let text = lyric;
  const far = cs.length ? cs[cs.length - 1].pos : 0;
  if (far > text.length) text += ' '.repeat(far - text.length);
  let out = '', at = 0;
  for (const c of cs) {
    out += text.slice(at, c.pos) + '[' + c.token + ']';
    at = c.pos;
  }
  return trimEndBlanks(out + text.slice(at));
}

// Move one chord to a new column, and possibly a new line: the chord row is
// space-aligned monospace, so a column *is* an index into the lyric beneath it.
// Returns the whole body text with that one chord relocated.
function moveChordInBody(body, fromLine, chordIndex, toLine, col) {
  const lines = body.split('\n');
  if (lines[fromLine] == null || lines[toLine] == null) return body;
  const src = parseLineChords(lines[fromLine]);
  const moved = src.chords[chordIndex];
  if (!moved) return body;
  const at = Math.max(0, Math.min(col, 400));   // ceiling keeps a wild drop from padding forever
  if (fromLine === toLine) {
    lines[fromLine] = buildLineChords(src.lyric,
      src.chords.map((c, i) => (i === chordIndex ? { pos: at, token: c.token } : c)));
  } else {
    const dst = parseLineChords(lines[toLine]);
    lines[fromLine] = buildLineChords(src.lyric, src.chords.filter((_, i) => i !== chordIndex));
    lines[toLine] = buildLineChords(dst.lyric, dst.chords.concat({ pos: at, token: moved.token }));
  }
  return lines.join('\n');
}

// ---- Dragging chords in the preview ---------------------------------------
// A chord's place on the chart is a whole number of characters from the left, so
// a drag snaps to that grid: the chord you're dragging sits exactly where it will
// land, no drop-marker guesswork. Letting go rewrites the source line, and the
// preview re-renders from it — the text stays the one source of truth. Drop on
// another line's chord row to move it up or down.

const chordDrag = { chip: null, pid: null, armed: false, li: 0, ci: 0, col: null,
  charW: 8, grab: 0, startX: 0, startY: 0, chipX: 0, chipY: 0, out: false,
  rows: [], row: null, scroller: null, baseScroll: 0 };

// Width of one character in the chart font, measured per drag: the chart font
// size follows the pane width and the fit-to-width sizing.
function chartCharWidth() {
  const probe = document.createElement('div');
  probe.className = 'line chordline';
  probe.style.cssText = 'position:absolute;visibility:hidden;left:-9999px;top:0';
  probe.textContent = '0'.repeat(40);
  el.previewBody.appendChild(probe);
  const w = probe.getBoundingClientRect().width / 40;
  probe.remove();
  return w > 0 ? w : 8;
}

el.previewBody.addEventListener('pointerdown', (e) => {
  if (typeof perf !== 'undefined' && perf.open) return;  // performance mode is read-only
  if (chordDrag.chip || e.button !== 0) return;
  const chip = e.target.closest && e.target.closest('.ch');
  const row = chip && chip.parentElement;
  if (!chip || !row || row.dataset.l == null) return;
  startChordDrag(e, chip, row);
});

function startChordDrag(e, chip, row) {
  const cd = chordDrag;
  cd.chip = chip;
  cd.pid = e.pointerId;
  cd.armed = false;
  cd.li = +row.dataset.l;
  cd.ci = +chip.dataset.c;
  cd.col = null;
  cd.charW = chartCharWidth();
  cd.startX = e.clientX;
  cd.startY = e.clientY;
  const b = chip.getBoundingClientRect();
  cd.chipX = b.left;
  cd.chipY = b.top;
  // Grab "Am7" by its 7 and the 7 is what stays under the pointer.
  cd.grab = Math.round((e.clientX - b.left) / cd.charW);
  cd.scroller = el.preview;
  cd.baseScroll = cd.scroller.scrollTop;
  // Every chord row is a candidate landing line; measure them once up front.
  cd.rows = [...el.previewBody.querySelectorAll('.chordline[data-l]')].map((r) => {
    const rb = r.getBoundingClientRect();
    return { el: r, li: +r.dataset.l, top: rb.top, bottom: rb.bottom, left: rb.left };
  });
  cd.row = cd.rows.find((r) => r.el === row) || null;
  try { chip.setPointerCapture(e.pointerId); } catch { /* not fatal */ }
  window.addEventListener('pointermove', onChordDragMove);
  window.addEventListener('pointerup', endChordDrag);
  window.addEventListener('pointercancel', clearChordDrag);
  if (e.pointerType !== 'touch') e.preventDefault(); // no text selection under the drag
}

function onChordDragMove(e) {
  const cd = chordDrag;
  if (!cd.chip || e.pointerId !== cd.pid) return;
  if (!cd.armed) {
    if (Math.abs(e.clientX - cd.startX) < 3 && Math.abs(e.clientY - cd.startY) < 3) return;
    cd.armed = true;
    cd.chip.classList.add('dragging');
    document.body.classList.add('chord-dragging');
  }
  // Drag off the chart to think again: outside the preview pane the drop is
  // called off rather than parked at whatever column the pointer implies out
  // there. The chip dims and waits where it last made sense.
  const pane = cd.scroller.getBoundingClientRect();
  const out = e.clientX < pane.left || e.clientX > pane.right ||
              e.clientY < pane.top - 40 || e.clientY > pane.bottom + 40;
  if (out !== cd.out) {
    cd.out = out;
    cd.chip.classList.toggle('no-drop', out);
    if (cd.row) cd.row.el.classList.toggle('drop-row', !out);
  }
  if (out) return;

  // Rows were measured before the drag; if the pane scrolled under us, compare
  // the pointer in those same coordinates.
  const y = e.clientY + (cd.scroller.scrollTop - cd.baseScroll);
  let best = cd.row, bestD = Infinity;
  for (const r of cd.rows) {
    const d = y < r.top ? r.top - y : (y > r.bottom ? y - r.bottom : 0);
    if (d < bestD) { bestD = d; best = r; if (d === 0) break; }
  }
  if (best !== cd.row && cd.row) cd.row.el.classList.remove('drop-row');
  cd.row = best;
  if (!cd.row) return;
  cd.row.el.classList.add('drop-row');
  cd.col = Math.max(0, Math.min(400, Math.round((e.clientX - cd.row.left) / cd.charW) - cd.grab));
  cd.chip.style.left = (cd.row.left + cd.col * cd.charW - cd.chipX) + 'px';
  cd.chip.style.top = (cd.row.top - cd.chipY) + 'px';
}

function endChordDrag(e) {
  const cd = chordDrag;
  if (cd.chip && e.pointerId !== cd.pid) return;
  const armed = cd.armed && !cd.out, li = cd.li, ci = cd.ci, col = cd.col;
  const toLine = cd.row ? cd.row.li : null;
  clearChordDrag();
  if (!armed || toLine === null || col === null) return;
  const body = el.editor.value;
  const next = moveChordInBody(body, li, ci, toLine, col);
  if (next === body) return;
  // Keep the typist's place: replaceEditorText normally sends the caret home.
  const ta = el.editor;
  const start = ta.selectionStart, end = ta.selectionEnd, top = ta.scrollTop;
  replaceEditorText(next);
  ta.selectionStart = Math.min(start, ta.value.length);
  ta.selectionEnd = Math.min(end, ta.value.length);
  ta.scrollTop = top;
}

function clearChordDrag() {
  const cd = chordDrag;
  if (cd.chip) {
    cd.chip.classList.remove('dragging', 'no-drop');
    cd.chip.style.left = '';
    cd.chip.style.top = '';
  }
  for (const r of cd.rows) r.el.classList.remove('drop-row');
  document.body.classList.remove('chord-dragging');
  window.removeEventListener('pointermove', onChordDragMove);
  window.removeEventListener('pointerup', endChordDrag);
  window.removeEventListener('pointercancel', clearChordDrag);
  cd.chip = null; cd.pid = null; cd.armed = false; cd.out = false; cd.col = null;
  cd.rows = []; cd.row = null;
}

// Transpose every written [chord] in the editor text by `semi` semitones. This
// rewrites the source (unlike the display-only Transpose stepper).
function transposeEditorText(semi) {
  if (!currentSong()) return;
  replaceEditorText(transposeChordText(el.editor.value, semi));
}

// Replace every [from] chord token with [to] throughout the editor.
function replaceChordAll() {
  if (!currentSong()) return;
  const from = document.getElementById('replace-from').value;
  const toInput = document.getElementById('replace-to');
  const to = normalizeChordInput(toInput.value);
  if (!from || !to || !el.editor.value.includes('[' + from + ']')) return;
  // 'em' arrives as Em; what still isn't a chord gets flagged, not installed.
  if (!isChord(to)) { flashInvalid(toInput); return; }
  replaceEditorText(replaceChordText(el.editor.value, from, to));
  toInput.value = '';
  setReplaceOpen(false);
}

// The chord replacer stays folded behind one button until it's wanted, then
// opens in place; Esc or a completed replace folds it again.
function setReplaceOpen(open) {
  const btn = document.getElementById('replace-toggle');
  const tools = document.getElementById('replace-tools');
  if (!btn || !tools) return;
  tools.hidden = !open;
  btn.hidden = open;
  btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open) document.getElementById('replace-to').focus();
}

// Insert text at the cursor. cursorOffset (optional) places the caret that many
// chars into the inserted text (e.g. between empty brackets) instead of after it.
function insertAtCursor(text, cursorOffset) {
  const ta = el.editor;
  const start = ta.selectionStart, end = ta.selectionEnd;
  ta.value = ta.value.slice(0, start) + text + ta.value.slice(end);
  const caret = start + (cursorOffset == null ? text.length : cursorOffset);
  ta.selectionStart = ta.selectionEnd = caret;
  ta.focus();
  ta.dispatchEvent(new Event('input'));
}

// Empty [] at the cursor, caret between the brackets to type a chord.
function insertEmptyChord() {
  insertAtCursor('[]', 1);
}

// Empty {} section on its own line, caret between the braces to name it.
function insertEmptySection() {
  const before = el.editor.value.slice(0, el.editor.selectionStart);
  const pre = before && !before.endsWith('\n') ? '\n' : '';
  insertAtCursor(pre + '{}\n', pre.length + 1);
}

// Section-label buttons. Each inserts a {Section} on its own line; "Verse"
// auto-increments to the next number already present in the chart.
const SECTION_BUTTONS = ['Intro', 'Verse', 'Pre-Chorus', 'Chorus', 'Bridge', 'Solo', 'Outro'];

function insertSection(label) {
  const ta = el.editor;
  const before = ta.value.slice(0, ta.selectionStart);
  const pre = before && !before.endsWith('\n') ? '\n' : '';
  insertAtCursor(pre + '{' + label + '}\n');
}

function nextVerseLabel() {
  const nums = [...el.editor.value.matchAll(/\{\s*verse\s*(\d+)\s*\}/gi)].map((m) => +m[1]);
  return 'Verse ' + ((nums.length ? Math.max(...nums) : 0) + 1);
}

function initSectionBar() {
  // Both insert rows lead with their empty-bracket button: { } here, [ ] on
  // the chord row below.
  el.sectionBar.innerHTML =
    '<button class="sbtn sbtn-empty" id="empty-section-btn" title="Insert an empty { } section label to name yourself">{ }</button>' +
    SECTION_BUTTONS.map((s) =>
      `<button class="sbtn" data-section="${s}" title="Insert {${s}} section label">${s}</button>`).join('');
  el.sectionBar.querySelectorAll('.sbtn[data-section]').forEach((b) => b.addEventListener('click', () => {
    insertSection(b.dataset.section === 'Verse' ? nextVerseLabel() : b.dataset.section);
  }));
  document.getElementById('empty-section-btn').addEventListener('click', insertEmptySection);
}

function songItem(s, deletable, depth) {
  const li = document.createElement('li');
  li.className = 'song-item' + (deletable ? '' : ' in-lib') + (s.id === currentId ? ' active' : '') + (s.draft ? ' draft' : '');
  if (depth) li.style.paddingLeft = (10 + depth * 14) + 'px';
  // In a folder tree the subfolders convey location, so the leaf shows just its
  // own filename (not the whole path). Hover reveals the path within the open
  // folder — the browser doesn't expose the absolute on-disk path.
  const sub = s.draft ? 'not saved yet'
    : (mode === 'folder' ? ((s.path || '').split('/').pop() || '') : (s.artist || ''));
  if (mode === 'folder' && !s.draft) {
    const lib = libraries.find((l) => l.id === s.libId);
    li.title = (lib ? lib.name + '/' : '') + (s.path || '');
  }
  const fresh = s.id !== currentId && isNewToMe(s);
  if (fresh) li.title = `Changed by ${personName(s._by)} since you last looked`;
  li.innerHTML =
    `<span class="st"><b>${escapeHtml(s.title || 'Untitled')}${fresh ? '<span class="new-dot"></span>' : ''}</b>` +
    `<small>${escapeHtml(sub)}</small></span>` +
    (mode === 'cloud' ? '<button class="mv-song" title="Move to a folder">&#8618;</button>' : '') +
    `<button class="add-set" title="Add to setlist"><svg class="ico"><use href="#i-setlist"/></svg></button>` +
    (deletable ? `<button class="del" title="Delete">&times;</button>` : '');
  li.querySelector('.st').addEventListener('click', () => selectSong(s.id));
  if (mode === 'cloud') {
    li.querySelector('.mv-song').addEventListener('click', (e) => { e.stopPropagation(); openMovePicker(s, e.currentTarget); });
    li.draggable = true;
    li.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-gtw-song', s.id); e.dataTransfer.effectAllowed = 'move'; });
  }
  li.querySelector('.add-set').addEventListener('click', (e) => { e.stopPropagation(); openSetlistPicker(s, e.currentTarget); });
  const delBtn = li.querySelector('.del');
  if (delBtn) delBtn.addEventListener('click', (e) => { e.stopPropagation(); deleteSong(s.id); });
  return li;
}

function toggleCollapse(key) {
  if (collapsed.has(key)) collapsed.delete(key); else collapsed.add(key);
  renderList();
}

// Nested tree of a library's songs, keyed by subfolder segment. Empty
// subfolders (from lib.subdirs) are included so you can target them.
function buildLibTree(lib) {
  const root = { folders: new Map(), songs: [] };
  const descend = (segs) => {
    let node = root;
    for (const seg of segs.filter(Boolean)) {
      if (!node.folders.has(seg)) node.folders.set(seg, { folders: new Map(), songs: [] });
      node = node.folders.get(seg);
    }
    return node;
  };
  for (const s of songs.filter((x) => x.libId === lib.id)) {
    const segs = (s.path || '').split('/');
    segs.pop(); // drop filename
    descend(segs).songs.push(s);
  }
  for (const sub of (lib.subdirs || [])) descend(sub.split('/'));
  return root;
}

function countUnder(node) {
  let n = node.songs.length;
  for (const child of node.folders.values()) n += countUnder(child);
  return n;
}

// Render one folder's contents (subfolders then songs), recursing into subs.
function renderTreeNode(lib, node, subpath, depth) {
  for (const name of [...node.folders.keys()].sort((a, b) => a.localeCompare(b))) {
    const child = node.folders.get(name);
    const childPath = subpath ? subpath + '/' + name : name;
    const key = lib.id + '\0' + childPath;
    const isCollapsed = collapsed.has(key);
    const isTarget = activeLibId === lib.id && activeSubpath === childPath;
    const row = document.createElement('li');
    row.className = 'subfolder-row' + (isTarget ? ' active-lib' : '');
    row.style.setProperty('--lib-color', lib.color);
    row.style.paddingLeft = (6 + depth * 14) + 'px';
    row.title = lib.name + '/' + childPath; // path within the open folder
    row.innerHTML =
      `<span class="lib-caret" title="${isCollapsed ? 'Expand' : 'Collapse'}">${isCollapsed ? '▸' : '▾'}</span>` +
      `<span class="sf-name" title="Make this the target for + New / Import">${escapeHtml(name)}</span>` +
      `<span class="lib-count">${countUnder(child)}</span>` +
      `<button class="lib-btn sf-locate" title="Show this subfolder's location on disk (opens a system dialog)">◎</button>` +
      `<button class="lib-btn sf-add" title="New subfolder inside">+</button>`;
    row.querySelector('.lib-caret').addEventListener('click', (e) => { e.stopPropagation(); toggleCollapse(key); });
    row.querySelector('.sf-name').addEventListener('click', () => setActiveTarget(lib.id, childPath));
    row.querySelector('.sf-locate').addEventListener('click', (e) => { e.stopPropagation(); void revealFolder(lib, childPath); });
    row.querySelector('.sf-add').addEventListener('click', (e) => { e.stopPropagation(); void createSubfolder(lib, childPath); });
    el.list.appendChild(row);
    if (!isCollapsed) renderTreeNode(lib, child, childPath, depth + 1);
  }
  for (const s of node.songs.sort((a, b) => (a.path || '').localeCompare(b.path || '')))
    el.list.appendChild(songItem(s, false, depth));
}

let songFilter = '';
function songMatches(s, q) {
  return (s.title || '').toLowerCase().includes(q) ||
    (s.artist || '').toLowerCase().includes(q) ||
    (s.path || '').toLowerCase().includes(q) ||
    (mode === 'cloud' && (s.group || '').toLowerCase().includes(q));
}

// When a search is active, show a flat list of matches across every folder — a
// jam wants to jump to a called tune, not navigate the tree.
function renderFiltered(q) {
  el.list.innerHTML = '';
  const matches = songs.filter((s) => songMatches(s, q))
    .sort((a, b) => (a.title || '').localeCompare(b.title || ''));
  el.count.textContent = matches.length + ' / ' + songs.length;
  if (!matches.length) { el.list.innerHTML = '<li class="search-empty">No matches</li>'; return; }
  for (const s of matches) {
    const li = document.createElement('li');
    li.className = 'song-item' + (s.id === currentId ? ' active' : '');
    let sub = s.artist || '';
    if (mode === 'folder') { const lib = libraries.find((l) => l.id === s.libId); sub = (lib ? lib.name + '/' : '') + (s.path || ''); }
    else if (mode === 'cloud') sub = [normGroup(s.group).split('/').join(' / '), s.artist].filter(Boolean).join(' · ');
    li.innerHTML = `<span class="st"><b>${escapeHtml(s.title || 'Untitled')}</b><small>${escapeHtml(sub)}</small></span>` +
      `<button class="add-set" title="Add to setlist"><svg class="ico"><use href="#i-setlist"/></svg></button>`;
    li.querySelector('.st').addEventListener('click', () => selectSong(s.id));
    li.querySelector('.add-set').addEventListener('click', (e) => { e.stopPropagation(); openSetlistPicker(s, e.currentTarget); });
    el.list.appendChild(li);
  }
}

function renderList() {
  if (songFilter) { renderFiltered(songFilter); return; }
  el.count.textContent = songs.length ? songs.length + '' : '';
  el.list.innerHTML = '';

  if (mode === 'cloud') { renderCloudTree(); return; }

  // Local mode: one flat list, most-recently-edited first.
  if (mode !== 'folder') {
    const ordered = [...songs].sort((a, b) => b.updated - a.updated);
    for (const s of ordered) el.list.appendChild(songItem(s, true));
    return;
  }

  // Folder mode: one collapsible tree per library. The header is the library
  // root; subfolders nest below. Files can't be deleted from the tool, so folder
  // songs carry no delete button.
  for (const lib of libraries) {
    const total = songs.filter((s) => s.libId === lib.id).length;
    const isCollapsed = collapsed.has(lib.id);
    const isTarget = lib.id === activeLibId && !activeSubpath;
    const header = document.createElement('li');
    header.className = 'lib-header' + (isCollapsed ? ' collapsed' : '') + (isTarget ? ' active-lib' : '') +
      (lib.kind === 'collection' ? ' lib-collection' : '');
    header.style.setProperty('--lib-color', lib.color);
    const kindTitle = lib.kind === 'collection' ? 'Your managed Collection' : 'External folder';
    header.innerHTML =
      `<span class="lib-caret" title="${isCollapsed ? 'Expand' : 'Collapse'}">${isCollapsed ? '▸' : '▾'}</span>` +
      `<span class="lib-dot" title="${kindTitle}"></span>` +
      `<span class="lib-name" title="Make this the target for + New / Import">${escapeHtml(lib.name)}</span>` +
      `<span class="lib-count">${total}</span>` +
      `<button class="lib-btn lib-locate" title="Show this folder's location on disk (opens a system dialog)">◎</button>` +
      `<button class="lib-btn sf-add" title="New subfolder">+</button>` +
      `<button class="lib-btn lib-reload" title="Reload this folder from disk">↻</button>` +
      `<button class="lib-btn lib-close" title="Close this folder">×</button>`;
    header.querySelector('.lib-caret').addEventListener('click', () => toggleCollapse(lib.id));
    header.querySelector('.lib-name').addEventListener('click', () => setActiveTarget(lib.id, ''));
    header.querySelector('.lib-locate').addEventListener('click', (e) => { e.stopPropagation(); void revealFolder(lib, ''); });
    header.querySelector('.sf-add').addEventListener('click', (e) => { e.stopPropagation(); void createSubfolder(lib, ''); });
    header.querySelector('.lib-reload').addEventListener('click', (e) => {
      e.stopPropagation(); void reloadLibrary(lib.id);
    });
    header.querySelector('.lib-close').addEventListener('click', (e) => {
      e.stopPropagation();
      if (confirm(`Close "${lib.name}"? The files stay on disk; the folder is just removed from the sidebar.`)) void closeLibrary(lib.id);
    });
    el.list.appendChild(header);
    if (!isCollapsed) renderTreeNode(lib, buildLibTree(lib), '', 1);
  }
}

// Create a subfolder on disk inside a library (or a nested folder) and target it.
async function createSubfolder(lib, parentSubpath) {
  const inside = parentSubpath ? ` inside "${parentSubpath}"` : ` in "${lib.name}"`;
  const name = prompt(`New subfolder name${inside}:`, '');
  if (name === null) return;
  const clean = name.trim().replace(/[\\/]+/g, '-');
  if (!clean) return;
  try {
    const parent = await resolveDir(lib, parentSubpath, true);
    await parent.getDirectoryHandle(clean, { create: true });
  } catch { alert('Could not create the subfolder.'); return; }
  if (!lib.subdirs) lib.subdirs = new Set();
  lib.subdirs.add(parentSubpath ? parentSubpath + '/' + clean : clean);
  setActiveTarget(lib.id, parentSubpath ? parentSubpath + '/' + clean : clean);
}

// Reveal a folder's on-disk location. The browser can't open Finder or hand us
// the absolute path, but re-opening the system directory picker AT the folder
// shows where it lives (its full path is visible in the native dialog). The
// picker's result is ignored and cancelling is a no-op, so nothing changes.
async function revealFolder(lib, subpath) {
  if (!window.showDirectoryPicker) { alert('Showing a folder location needs Chrome or Edge.'); return; }
  let startIn = lib.handle;
  try { if (subpath) startIn = await resolveDir(lib, subpath, false); }
  catch { /* subfolder gone from disk — fall back to the library root */ }
  try { await window.showDirectoryPicker({ startIn }); }
  catch { /* user dismissed the dialog — nothing to do */ }
}

function deleteSong(id) {
  if (mode === 'folder') return; // never delete files from the tool
  const s = songs.find((x) => x.id === id);
  if (!s) return;
  if (!confirm(`Delete "${s.title || 'Untitled'}"? This can't be undone.`)) return;
  songs = songs.filter((x) => x.id !== id);
  saveSongs(songs);
  if (currentId === id) {
    if (songs.length) selectSong([...songs].sort((a, b) => b.updated - a.updated)[0].id);
    else showEmptyState();
  } else {
    renderList();
  }
}

async function createSong() {
  if (mode === 'folder') {
    const lib = activeLib();
    if (!lib) { alert('Open a folder first.'); return; }
    const where = lib.name + (activeSubpath ? ' / ' + activeSubpath : '');
    const name = prompt(
      `File name for the new chart in "${where}".\n\n` +
      `This names the .cho file only — you set the song's title and artist inside ` +
      `the editor, and they can be different from the file name.`,
      'new-song.cho');
    if (!name) return;
    const fname = name.endsWith('.cho') ? name : name + '.cho';
    let handle;
    try {
      const dir = await resolveDir(lib, activeSubpath, true);
      handle = await dir.getFileHandle(fname, { create: true });
    } catch { alert('Could not create the file.'); return; }
    const s = blankSong();
    s.path = joinPath(activeSubpath, fname);
    s.libId = lib.id;
    fileHandles[s.id] = handle;
    songs.push(s);
    await writeSong(s);
    selectSong(s.id);
    el.title.focus();
    return;
  }
  const s = blankSong();
  if (mode === 'cloud') s.group = activeGroup;
  songs.push(s);
  saveSongs(songs);
  selectSong(s.id);
  el.title.focus();
}

function commit() {
  const s = currentSong();
  if (!s) return;
  s.title = el.title.value;
  s.artist = el.artist.value;
  s.body = el.editor.value;
  // Only once there is something to keep: a song that never had notes stays as stored.
  if (el.notes.value !== (s.notes || '')) s.notes = el.notes.value;
  s.updated = Date.now();
  schedulePersist();
}

function setTranspose(delta) {
  const s = currentSong();
  if (!s) return;
  s.transpose = Math.max(-11, Math.min(11, s.transpose + delta));
  el.trAmount.textContent = (s.transpose > 0 ? '+' : '') + s.transpose;
  s.updated = Date.now();
  schedulePersist();
  renderPreview();
}

function setCapo(delta) {
  const s = currentSong();
  if (!s) return;
  s.capo = Math.max(0, Math.min(11, (s.capo || 0) + delta));
  el.capoAmount.textContent = s.capo;
  s.updated = Date.now();
  schedulePersist();
  renderPreview();
}

// ---- Goal open chords ------------------------------------------------------
// "Put this song under my fingers as G shapes." The dropdown picks the
// open-chord family you're comfortable in, and transpose + capo move as a
// pair — transpose rewrites the shapes into the goal key, the capo makes up
// the difference — so the song keeps sounding in the key it always did.
// Each option shows the capo it would land on, so a goal that needs the capo
// at fret 9 announces itself before you commit to it.

const SHAPE_GOALS_MAJOR = ['C', 'G', 'D', 'A', 'E'];
const SHAPE_GOALS_MINOR = ['Am', 'Em', 'Dm'];

// The tonic of the shapes as fretted: inferKey on what the hands play, so an
// "Am F C G" song offers minor-shape goals rather than calling itself A major.
function shapeTonic(s) {
  const pc = theoryKeyPc(s);
  if (pc === null) return null;
  const T = window.Learn && window.Learn.theory;
  if (!T) return { pc, minor: false };
  const key = T.inferKey(uniqueShapes(s), pc);
  return { pc: T.keyPcOf(key.tonicName), minor: key.minor };
}

function renderShapeGoal(s) {
  if (!el.shapeGoal) return;
  const cur = s && s.body ? shapeTonic(s) : null;
  el.shapeGoalWrap.hidden = !cur;
  if (!cur) return;
  const goals = cur.minor ? SHAPE_GOALS_MINOR : SHAPE_GOALS_MAJOR;
  let hit = false;
  const opts = goals.map((name) => {
    const pc = NOTE_INDEX[name[0]];
    const d = (((pc - cur.pc) % 12) + 12) % 12;
    const capo = ((((s.capo || 0) - d) % 12) + 12) % 12;
    const sel = pc === cur.pc;
    hit = hit || sel;
    return `<option value="${pc}"${sel ? ' selected' : ''}>` +
      `${name} shapes &middot; ${capo ? 'capo ' + capo : 'no capo'}</option>`;
  });
  // Current shapes outside the goal list (a Bb song as written): an inert
  // placeholder holds the slot so the select doesn't claim a goal it isn't at.
  const placeholder = hit ? '' : '<option value="" selected disabled>Play in&hellip;</option>';
  el.shapeGoal.innerHTML = placeholder + opts.join('');
}

function applyShapeGoal(goalPc) {
  const s = currentSong();
  if (!s) return;
  const cur = shapeTonic(s);
  if (cur === null) return;
  const d = (((goalPc - cur.pc) % 12) + 12) % 12;
  if (!d) return;
  // Opposite moves of the same size keep transpose + capo — the sounding key —
  // unchanged (mod 12), which is the entire point of the control.
  s.capo = ((((s.capo || 0) - d) % 12) + 12) % 12;
  let t = s.transpose + d;
  while (t > 6) t -= 12;
  while (t <= -6) t += 12;
  s.transpose = t;
  el.trAmount.textContent = (s.transpose > 0 ? '+' : '') + s.transpose;
  el.capoAmount.textContent = s.capo;
  s.updated = Date.now();
  schedulePersist();
  renderPreview();
}

// ---- Per-song tempo + count-in ---------------------------------------------
const DEFAULT_TEMPO = 120;
function setTempo(bpm) {
  const s = currentSong();
  if (!s) return;
  s.tempo = bpm === null ? null : Math.max(30, Math.min(300, bpm));
  el.tempoInput.value = s.tempo || '';
  s.updated = Date.now();
  schedulePersist();
}
function bumpTempo(delta) {
  const s = currentSong();
  if (!s) return;
  setTempo((s.tempo || DEFAULT_TEMPO) + delta);
}

// ---- Per-song time signature ----------------------------------------------
// Stored as "3/4" etc.; null means 4/4. Tempo stays in quarter notes whatever
// the meter, matching the metronome. Compound meters (6/8, 9/8, 12/8) are
// felt in groups of three eighths, so their click falls on each group.
const TIME_CHOICES = ['2/4', '3/4', '4/4', '5/4', '6/8', '7/8', '9/8', '12/8'];
function normTime(v) {
  const m = /^\s*(\d{1,2})\s*\/\s*(2|4|8|16)\s*$/.exec(v || '');
  if (!m || +m[1] < 1) return null;
  const sig = `${+m[1]}/${m[2]}`;
  return sig === '4/4' ? null : sig;
}
function timeInfo(sig) {
  const m = /^(\d+)\/(\d+)$/.exec(sig || '') || [null, '4', '4'];
  const n = +m[1], d = +m[2];
  const step = 16 / d;                          // 16th-note steps per counted note
  const compound = d === 8 && n % 3 === 0 && n > 3;
  return {
    label: `${n}/${d}`, counts: n, unit: d, compound,
    steps: Math.min(32, n * step),               // one bar in the drum grid
    clickEvery: compound ? 3 * step : step,      // where the metronome clicks
    strumBeats: Math.max(1, Math.round((n * 4) / d)), // quarter-note beats in a bar
  };
}
function renderTimeSelect(s) {
  const sel = document.getElementById('song-time');
  if (!sel) return;
  const cur = timeInfo(s && s.time).label;
  const opts = TIME_CHOICES.includes(cur) ? TIME_CHOICES : TIME_CHOICES.concat(cur);
  sel.innerHTML = opts.map((v) => `<option value="${v}">${v}</option>`).join('');
  sel.value = cur;
  const btn = document.getElementById('count-in-btn');
  if (btn) btn.title = `Count in one bar of ${cur} at this tempo`;
}
function setTime(v) {
  const s = currentSong();
  if (!s) return;
  s.time = normTime(v);
  s.updated = Date.now();
  schedulePersist();
  renderTimeSelect(s);
  applyTimeToMetro(s);
  renderTuningBanner(s);
  renderSongSummary(s);
}
// The metronome follows the open song's meter: one bar in the grid, clicks on
// the beat (or on each group of three in 6/8).
function applyTimeToMetro(s) {
  if (typeof metro === 'undefined' || !metro.pattern) return;
  const ti = timeInfo(s && s.time);
  metro.clickEvery = ti.clickEvery;
  if (metro.steps !== ti.steps) setSteps(ti.steps);
  else { renderDrumGrid(); saveMetro(); }
}

// A short beep at scheduled AudioContext time t.
function beepAt(ctx, t, accent, dest) {
  const osc = ctx.createOscillator(), g = ctx.createGain();
  osc.frequency.value = accent ? 1600 : 1000;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(accent ? 0.4 : 0.25, t + 0.001);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
  osc.connect(g); g.connect(dest || ctx.destination);
  osc.start(t); osc.stop(t + 0.06);
}

// Counts one bar. Returns how long until the downbeat after it, in ms, and
// leaves `countIn.cancel` set so a count in progress can be cut short.
let countCtx = null;
function countIn() {
  const s = currentSong();
  if (!s) return 0;
  if (countIn.cancel) countIn.cancel();
  const bpm = s.tempo || DEFAULT_TEMPO;
  // One bar of the song's meter. Tempo is always quarter notes, so a count in
  // eighths (6/8, 7/8) clicks twice as fast as one in quarters.
  const ti = timeInfo(s.time);
  const beat = (60 / bpm) * (4 / ti.unit);
  const counts = ti.counts;
  const ctx = countCtx || (countCtx = new (window.AudioContext || window.webkitAudioContext)());
  if (ctx.state === 'suspended') ctx.resume();
  // In performance mode the clicks follow the track to the chosen headphones.
  if (typeof perf !== 'undefined' && perf.open && ctx.setSinkId) {
    ctx.setSinkId(prefs.perform.outId || '').catch(() => { /* stays on the system output */ });
  }
  const t0 = ctx.currentTime + 0.12;
  let overlay = document.getElementById('count-overlay');
  if (!overlay) { overlay = document.createElement('div'); overlay.id = 'count-overlay'; overlay.className = 'count-overlay'; }
  // Fullscreen paints only its own subtree, so the numbers go inside it.
  const host = document.fullscreenElement || (typeof perf !== 'undefined' && perf.open ? pf.overlay : document.body);
  if (overlay.parentElement !== host) host.appendChild(overlay);
  overlay.hidden = false; overlay.textContent = '';
  const out = ctx.createGain();
  out.connect(ctx.destination);
  const timers = [];
  for (let i = 0; i < counts; i++) {
    beepAt(ctx, t0 + i * beat, i === 0 || (ti.compound && i % 3 === 0), out);
    const ms = Math.max(0, (t0 + i * beat - ctx.currentTime) * 1000);
    timers.push(setTimeout(() => { overlay.textContent = String(i + 1); }, ms));
  }
  const total = Math.max(0, (t0 + counts * beat - ctx.currentTime) * 1000);
  const done = () => {
    timers.forEach(clearTimeout);
    out.disconnect(); // silences any clicks still queued
    overlay.hidden = true;
    countIn.cancel = null;
  };
  timers.push(setTimeout(done, total));
  countIn.cancel = done;
  return total;
}

// ---- Import / Export -------------------------------------------------------

// Note name <-> pitch class, for the {key: G} directive.
function noteToPc(str) {
  const m = str.trim().match(/^([A-G])([#b]?)/);
  if (!m) return null;
  let pc = NOTE_INDEX[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  return ((pc % 12) + 12) % 12;
}

// Serialize a song to .cho text (directive block + body).
// ---- Riffs / solos (tablature) ---------------------------------------------
// ---- Strumming patterns ----------------------------------------------------
// A pattern is { id, label, div, slots }: `div` is slots per beat (2 = eighths,
// 4 = sixteenths) and `slots` is one character each — D down, U up, x muted
// chuck, - a slot the hand passes through without hitting the strings. The
// strumming hand keeps moving the whole time, so a skipped slot is information,
// not an absence: that's why '-' is a value rather than a gap.
//
// It serializes to a {start_of_strum: label} block holding the counting row and
// the pattern row, aligned. The count row is what tells a reader (and the parser)
// whether these are eighths or sixteenths, and it means the .cho file shows the
// pattern legibly to anyone who opens it in a text editor.
const STRUM_MARKS = ['D', 'U', 'x', '-'];
const STRUM_DEFAULT_BEATS = 4;

function newStrum(label) {
  const div = 2;
  const s = currentSong();
  const beats = s && s.time ? timeInfo(s.time).strumBeats : STRUM_DEFAULT_BEATS; // one bar of the song's meter
  return {
    id: newId(),
    label: label || 'Strum',
    div,
    slots: new Array(beats * div).fill('-'),
  };
}

// "1 & 2 & 3 & 4 &" for eighths, "1 e & a …" for sixteenths.
const STRUM_COUNTS = { 2: ['&'], 4: ['e', '&', 'a'] };
function strumCount(i, div) {
  return i % div === 0 ? String(i / div + 1) : STRUM_COUNTS[div][(i % div) - 1];
}
function strumCountRow(st) {
  return st.slots.map((_, i) => strumCount(i, st.div)).join(' ');
}
function strumPatternRow(st) {
  return st.slots.join(' ');
}
function strumToBlock(st) {
  return `{start_of_strum: ${st.label}}\n${strumCountRow(st)}\n${strumPatternRow(st)}\n{end_of_strum}`;
}

// Read a strum block back. The counting row gives the division; the pattern row
// gives the slots. Hand-edited files are met halfway: anything that isn't a
// known mark becomes a skipped slot rather than being dropped, so the pattern
// keeps its length and stays in time.
function strumFromBlock(label, lines) {
  const rows = lines.map((l) => l.trim()).filter(Boolean);
  const countRow = rows.find((r) => /^[1-9](\s|$)/.test(r)) || '';
  const patRow = rows.find((r) => /^[DUx-]([\s]|$)/i.test(r)) || rows[rows.length - 1] || '';
  const div = /\b[ea]\b/.test(countRow) ? 4 : 2;
  const slots = patRow.split(/\s+/).filter(Boolean)
    .map((t) => {
      const c = t[0] === 'X' ? 'x' : t[0];
      return STRUM_MARKS.includes(c) ? c : '-';
    });
  if (!slots.length) return newStrum(label);
  // Keep whole beats, so the counting row underneath always lines up.
  while (slots.length % div) slots.push('-');
  return { id: newId(), label: label || 'Strum', div, slots };
}

// The pattern as it appears in the chart and on paper.
function renderStrums(s) {
  const strums = (s && s.strums) || [];
  el.strumPanels.innerHTML = strums.map((st) => {
    const cells = st.slots.map((c, i) => {
      const mark = c === 'D' ? '↓' : c === 'U' ? '↑' : c === 'x' ? '×' : '';
      const cls = 'sp-cell' + (c === '-' ? ' sp-skip' : '') + (i % st.div === 0 ? ' sp-beat' : '');
      return `<div class="${cls}"><span class="sp-mark">${mark}</span>` +
        `<span class="sp-count">${escapeHtml(strumCount(i, st.div))}</span></div>`;
    }).join('');
    return `<section class="strum-block"><div class="strum-title">${escapeHtml(st.label || 'Strum')}` +
      `<span class="strum-div">${st.div === 4 ? 'sixteenths' : 'eighths'}</span></div>` +
      `<div class="strum-row">${cells}</div></section>`;
  }).join('');
}

// The authoring grid (below the editor): click a slot to cycle D → U → x → skip.
function renderStrumEditor(s) {
  const cont = el.strumEditors;
  if (!s) { cont.innerHTML = ''; return; }
  const strums = s.strums || (s.strums = []);
  if (!strums.length) {
    cont.innerHTML = '<div class="riff-empty">No strumming patterns yet — “+ Pattern” starts one that prints with the chart.</div>';
    return;
  }
  // Folded by default; a re-render (every click) keeps it how the user left it.
  const hintWas = cont.querySelector('.riff-hint');
  const hint = `<details class="riff-hint"${hintWas && hintWas.open ? ' open' : ''}><summary>How patterns work</summary>` +
    'Click a slot to cycle it: ' +
    '<b>↓</b> down · <b>↑</b> up · <b>×</b> muted chuck · blank for a slot you pass through. ' +
    'Keep the hand moving through the blanks — that is what keeps the time.</details>';
  cont.innerHTML = hint + strums.map((st, si) => {
    const cells = st.slots.map((c, i) => {
      const mark = c === 'D' ? '↓' : c === 'U' ? '↑' : c === 'x' ? '×' : '';
      const cls = 'sg-cell' + (c === '-' ? ' sg-skip' : '') + (i % st.div === 0 ? ' sg-beat' : '');
      return `<button class="${cls}" data-si="${si}" data-i="${i}" ` +
        `title="${escapeHtml(strumCount(i, st.div))} — click to change">` +
        `<span class="sg-mark">${mark}</span>` +
        `<span class="sg-count">${escapeHtml(strumCount(i, st.div))}</span></button>`;
    }).join('');
    return `<div class="riff-edit">` +
      `<div class="riff-edit-head">` +
        `<input class="strum-label" data-si="${si}" value="${escapeHtml(st.label || '')}" placeholder="Pattern name" title="Pattern name (prints as the heading)" />` +
        `<span class="riff-tools">` +
          `<button class="inline-btn sg-div" data-si="${si}" title="Switch between eighth and sixteenth notes">${st.div === 4 ? '16ths' : '8ths'}</button>` +
          `<button class="inline-btn sg-addbeat" data-si="${si}" title="Add a beat">+ beat</button>` +
          `<button class="inline-btn sg-delbeat" data-si="${si}" title="Remove the last beat">&minus; beat</button>` +
          `<button class="inline-btn sg-del" data-si="${si}" title="Delete this pattern">Delete</button>` +
        `</span>` +
      `</div><div class="strum-grid">${cells}</div></div>`;
  }).join('');
  wireStrumEditor(s);
}

function wireStrumEditor(s) {
  const cont = el.strumEditors;
  const touched = () => { s.updated = Date.now(); schedulePersist(); };
  cont.querySelectorAll('.sg-cell').forEach((b) => b.addEventListener('click', () => {
    const st = s.strums[+b.dataset.si];
    const i = +b.dataset.i;
    st.slots[i] = STRUM_MARKS[(STRUM_MARKS.indexOf(st.slots[i]) + 1) % STRUM_MARKS.length];
    touched();
    renderStrumEditor(s);
    renderStrums(s);
  }));
  cont.querySelectorAll('.strum-label').forEach((inp) => inp.addEventListener('input', () => {
    s.strums[+inp.dataset.si].label = inp.value;
    touched();
    renderStrums(s); // don't rebuild the grid — it would take the caret with it
  }));
  cont.querySelectorAll('.sg-div').forEach((b) => b.addEventListener('click', () => {
    const st = s.strums[+b.dataset.si];
    const beats = st.slots.length / st.div;
    const was = st.slots;
    const wasDiv = st.div;
    st.div = st.div === 2 ? 4 : 2;
    // Keep the beats you already wrote: the notes that land on a beat (and, going
    // down to eighths, the offbeats) stay put rather than the pattern resetting.
    st.slots = new Array(beats * st.div).fill('-');
    for (let i = 0; i < was.length; i++) {
      const at = Math.round((i / wasDiv) * st.div);
      if (at < st.slots.length && was[i] !== '-') st.slots[at] = was[i];
    }
    touched();
    renderStrumEditor(s);
    renderStrums(s);
  }));
  cont.querySelectorAll('.sg-addbeat').forEach((b) => b.addEventListener('click', () => {
    const st = s.strums[+b.dataset.si];
    for (let i = 0; i < st.div; i++) st.slots.push('-');
    touched();
    renderStrumEditor(s);
    renderStrums(s);
  }));
  cont.querySelectorAll('.sg-delbeat').forEach((b) => b.addEventListener('click', () => {
    const st = s.strums[+b.dataset.si];
    if (st.slots.length > st.div) st.slots.length -= st.div;
    touched();
    renderStrumEditor(s);
    renderStrums(s);
  }));
  cont.querySelectorAll('.sg-del').forEach((b) => b.addEventListener('click', () => {
    if (!confirm('Delete this strumming pattern?')) return;
    s.strums.splice(+b.dataset.si, 1);
    touched();
    renderStrumEditor(s);
    renderStrums(s);
  }));
}

// A riff is { id, label, cols }: cols is an array of steps, each step a 6-cell
// array [high-e … low-E], each cell '' or a fret number. It serializes to a
// standard ChordPro {start_of_tab: label} … {end_of_tab} block so it round-trips
// through .cho files. The ASCII uses a fixed 3-char field per step (dash + a
// two-char fret) so grid ↔ text is lossless.
const RIFF_STRINGS = ['e', 'B', 'G', 'D', 'A', 'E']; // top (high e) → bottom (low E)
const RIFF_DEFAULT_STEPS = 8;

function newRiff(label) {
  const cols = [];
  for (let c = 0; c < RIFF_DEFAULT_STEPS; c++) cols.push(['', '', '', '', '', '']);
  return { id: newId(), label: label || 'Riff', cols };
}

// A cell is a fret plus an optional trailing technique that links it to the next
// step on the same string: h hammer, p pull-off, b bend, / slide up, \ slide down.
const RIFF_TECHS = 'hpb/\\';
function cellFret(cell) { const m = String(cell || '').match(/\d{1,2}/); return m ? m[0] : ''; }
function cellTech(cell) { const m = String(cell || '').match(/[hpb/\\]$/); return m ? m[0] : ''; }

// Each step is a fixed 3-char field: [link][fret padded to 2, left-aligned],
// where `link` is the PREVIOUS cell's technique (so "5h" then "7" → "-5-h7-",
// read 5·h7). Fixed width keeps grid ↔ text lossless, techniques included.
function riffRowAscii(riff, r) {
  let out = RIFF_STRINGS[r] + '|';
  for (let c = 0; c < riff.cols.length; c++) {
    const link = c > 0 ? cellTech(riff.cols[c - 1][r]) : '';
    const f = cellFret(riff.cols[c][r]);
    out += (link || '-') + (f ? f.padEnd(2, '-') : '--');
  }
  return out + '|';
}
function riffToLines(riff) { return RIFF_STRINGS.map((_, r) => riffRowAscii(riff, r)); }
function riffToBlock(riff) {
  return `{start_of_tab: ${riff.label}}\n` + riffToLines(riff).join('\n') + '\n{end_of_tab}';
}

// Parse fixed-width tab lines back into columns (best-effort for hand edits).
function riffFromBlock(label, lines) {
  const byLetter = {};
  for (const ln of lines) {
    const m = ln.match(/^([eBGDAE])\|(.*)$/);
    if (m) byLetter[m[1]] = m[2].replace(/\|\s*$/, '');
  }
  let steps = 0;
  for (const L of RIFF_STRINGS) if (byLetter[L] != null) steps = Math.max(steps, Math.floor(byLetter[L].length / 3));
  const cols = [];
  for (let c = 0; c < steps; c++) cols.push(['', '', '', '', '', '']);
  for (let r = 0; r < 6; r++) {
    const content = byLetter[RIFF_STRINGS[r]] || '';
    for (let c = 0; c < steps; c++) {
      const chunk = content.substr(c * 3, 3);
      cols[c][r] = chunk.slice(1).replace(/[^0-9]/g, '').slice(0, 2); // fret at pos 1–2
      const link = chunk[0];                                          // technique into this step
      if (c > 0 && link && RIFF_TECHS.includes(link)) cols[c - 1][r] += link;
    }
  }
  if (!cols.length) cols.push(['', '', '', '', '', '']);
  return { id: newId(), label: label || 'Riff', cols };
}

// `notes: false` leaves the song's notes out: a share link carries the chart alone.
function songToCho(s, { notes = true } = {}) {
  let out = '';
  if (s.title) out += `{title: ${s.title}}\n`;
  if (s.artist) out += `{artist: ${s.artist}}\n`;
  if (s.key !== null && s.key !== undefined) out += `{key: ${HARP_NAMES[s.key]}}\n`;
  if (s.transpose) out += `{transpose: ${s.transpose}}\n`;
  if (s.capo) out += `{capo: ${s.capo}}\n`;
  if (s.tempo) out += `{tempo: ${s.tempo}}\n`;
  if (s.time) out += `{time: ${s.time}}\n`;
  if (s.tuning && s.tuning !== 'standard') out += `{tuning: ${s.tuning}}\n`;
  if (s.palette && s.palette.length) out += `{palette: ${s.palette.join(' ')}}\n`;
  if (out) out += '\n';
  if (notes && (s.notes || '').trim()) out += `{start_of_notes}\n${s.notes.trimEnd()}\n{end_of_notes}\n\n`;
  out += s.body;
  if (s.strums && s.strums.length) {
    out += (out.endsWith('\n') ? '\n' : '\n\n') + s.strums.map(strumToBlock).join('\n\n') + '\n';
  }
  if (s.riffs && s.riffs.length) {
    out += (out.endsWith('\n') ? '\n' : '\n\n') + s.riffs.map(riffToBlock).join('\n\n') + '\n';
  }
  return out;
}

// Parse .cho text into a fresh (unattached) song object.
function parseCho(text, fallbackTitle) {
  const s = blankSong();
  const lines = text.split('\n');
  const body = [];
  let sawDirective = false;
  let tabLabel = null, tabLines = null; // inside a {start_of_tab}…{end_of_tab}
  let strumLabel = null, strumLines = null; // inside a {start_of_strum}…{end_of_strum}
  let noteLines = null, afterNotes = false; // inside {start_of_notes}…{end_of_notes}; the blank line after it
  const notes = [];
  for (const line of lines) {
    if (noteLines) {
      if (/^\{end_of_notes\}\s*$/i.test(line)) { notes.push(noteLines.join('\n')); noteLines = null; afterNotes = true; }
      else noteLines.push(line);
      continue;
    }
    if (afterNotes) { afterNotes = false; if (line.trim() === '') continue; }
    if (/^\{start_of_notes\}\s*$/i.test(line)) { sawDirective = true; noteLines = []; continue; }
    if (tabLines) {
      if (/^\{(end_of_tab|eot)\}\s*$/i.test(line)) {
        s.riffs.push(riffFromBlock(tabLabel, tabLines));
        tabLines = null; tabLabel = null;
      } else {
        tabLines.push(line);
      }
      continue;
    }
    if (strumLines) {
      if (/^\{end_of_strum\}\s*$/i.test(line)) {
        s.strums.push(strumFromBlock(strumLabel, strumLines));
        strumLines = null; strumLabel = null;
      } else {
        strumLines.push(line);
      }
      continue;
    }
    const sot = directiveParts(line, /^\{(start_of_tab|sot)/i, false);
    if (sot) { sawDirective = true; tabLabel = sot[2].trim() || 'Riff'; tabLines = []; continue; }
    const sos = directiveParts(line, /^\{(start_of_strum)/i, false);
    if (sos) { sawDirective = true; strumLabel = sos[2].trim() || 'Strum'; strumLines = []; continue; }
    const t = directiveParts(line, /^\{(title|artist|transpose|capo|key|tempo|time|tuning|palette)/i, true);
    if (t) {
      sawDirective = true;
      const key = t[1].toLowerCase();
      if (key === 'title') s.title = t[2].trim();
      else if (key === 'artist') s.artist = t[2].trim();
      else if (key === 'transpose') s.transpose = Number.parseInt(t[2], 10) || 0;
      else if (key === 'capo') s.capo = Math.max(0, Math.min(11, Number.parseInt(t[2], 10) || 0));
      else if (key === 'key') s.key = noteToPc(t[2]);
      else if (key === 'time') s.time = normTime(t[2]);
      else if (key === 'tempo') s.tempo = Math.max(20, Math.min(400, Number.parseInt(t[2], 10))) || null;
      else if (key === 'tuning') { const v = t[2].trim(); s.tuning = isSongTuning(v) ? v : null; }
      else if (key === 'palette') s.palette = t[2].trim().split(/\s+/).map(normalizeChordInput).filter(isChord);
    } else {
      body.push(line);
    }
  }
  if (tabLines) s.riffs.push(riffFromBlock(tabLabel, tabLines));       // unterminated block
  if (strumLines) s.strums.push(strumFromBlock(strumLabel, strumLines));
  if (sawDirective && body[0] === '') body.shift(); // drop blank after directives
  // Drop trailing blank lines left where riff blocks were lifted out of the body.
  while (body.length && body[body.length - 1] === '') body.pop();
  s.body = body.join('\n');
  if (noteLines) notes.push(noteLines.join('\n')); // unterminated block
  s.notes = notes.join('\n\n');
  liftNotes(s); // an older file: {Notes} at the top of the chart
  if (!s.title) s.title = fallbackTitle || '';
  return s;
}

function exportSong() {
  const s = currentSong();
  if (!s) return;
  const blob = new Blob([songToCho(s)], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = (s.title || 'song').replace(/[^\w\-]+/g, '_') + '.cho';
  a.click();
  URL.revokeObjectURL(url);
}

// Filenames (lowercased basenames) already living directly in a library's
// subfolder — for de-duplicating a new file's name within that folder.
function usedNamesIn(lib, subpath) {
  const prefix = subpath ? subpath + '/' : '';
  const set = new Set();
  for (const x of songs) {
    if (x.libId !== lib.id) continue;
    const p = x.path || '';
    if (!p.startsWith(prefix)) continue;
    const rest = p.slice(prefix.length);
    if (rest.indexOf('/') === -1) set.add(rest.toLowerCase());
  }
  return set;
}

async function importText(text, fallbackTitle) {
  const s = parseCho(text, fallbackTitle);
  if (mode === 'folder') {
    const lib = activeLib();
    if (!lib) { alert('Open a folder first.'); return; }
    const fname = slugFilename(s.title || fallbackTitle, usedNamesIn(lib, activeSubpath));
    let handle;
    try {
      const dir = await resolveDir(lib, activeSubpath, true);
      handle = await dir.getFileHandle(fname, { create: true });
    } catch { alert('Could not create the file.'); return; }
    s.path = joinPath(activeSubpath, fname);
    s.libId = lib.id;
    fileHandles[s.id] = handle;
    songs.push(s);
    let wrote = true;
    try { await writeSong(s); } catch { wrote = false; }
    selectSong(s.id);
    if (!wrote) { el.status.textContent = 'Save failed'; renderBreadcrumb('Save failed'); }
    return;
  }
  if (mode === 'cloud') s.group = activeGroup;
  songs.push(s);
  saveSongs(songs);
  selectSong(s.id);
}

// Open converted/imported text as an unsaved DRAFT: nothing is written to disk
// until the user reviews it and hits Save. In folder mode the draft is tagged
// with the active folder (so it shows in the sidebar and Save knows where to
// write it) but gets no file handle, so autosave's writeSong stays a no-op.
function importDraft(text, fallbackTitle) {
  const s = parseCho(text, fallbackTitle);
  if (mode !== 'folder') {
    // Local mode has no "disk" — localStorage IS the store, so it's saved now.
    if (mode === 'cloud') s.group = activeGroup;
    songs.push(s);
    saveSongs(songs);
    selectSong(s.id);
    return;
  }
  s.draft = true;
  const lib = activeLib();
  s.libId = lib ? lib.id : null;
  s.subpath = activeSubpath;   // remember where Save should write it
  songs.push(s);
  selectSong(s.id);
  renderList();
}

// ---- Wire up ---------------------------------------------------------------

// If the user starts typing with nothing selected, create a song to hold it.
// Not in folder mode, which needs an explicit + New so the file gets named.
function ensureSongForTyping() {
  if (currentSong() || mode === 'folder') return;
  const s = blankSong();
  if (mode === 'cloud') s.group = activeGroup;
  songs.push(s);
  currentId = s.id;
  renderList();
}

let auxTimer = null;
el.editor.addEventListener('input', () => {
  ensureSongForTyping();
  const s = currentSong();
  if (s) el.previewBody.innerHTML = chartHtml(el.editor.value, inlineShift(s), numberKeyFor(s)); // instant lyric preview
  renderPalette();
  commit();
  // Refresh diagrams / harmonica / scale shortly after typing stops so newly
  // added (or removed) chords show up there too.
  clearTimeout(auxTimer);
  auxTimer = setTimeout(() => { if (currentSong()) renderPreview(); }, 250);
  if (chordPopup) renderChordPopup(); // re-filter as you type inside [ … ]
  if (wordPopup) closeWordPopup();       // the word it was opened on may be gone
  highlightCaretLine(); // the instant re-render above wiped the caret echo
});

// Keep the preview's caret echo tracking the editor caret. selectionchange
// covers held-down arrow keys and drags; click/keyup are the belt to its
// braces on engines where it doesn't fire for textareas. The blur clear is
// delayed so a palette-chip click (which refocuses the editor) doesn't blink.
let caretEchoTimer = null;
document.addEventListener('selectionchange', () => {
  if (document.activeElement !== el.editor) return;
  clearTimeout(caretEchoTimer);
  caretEchoTimer = setTimeout(highlightCaretLine, 40);
});
el.editor.addEventListener('click', highlightCaretLine);
el.editor.addEventListener('keyup', highlightCaretLine);
el.editor.addEventListener('focus', highlightCaretLine);
el.editor.addEventListener('blur', () => setTimeout(highlightCaretLine, 120));
el.title.addEventListener('input', () => updatePrintHeader({ title: el.title.value, artist: el.artist.value }));
el.artist.addEventListener('input', () => updatePrintHeader({ title: el.title.value, artist: el.artist.value }));
el.title.addEventListener('input', commit);
el.artist.addEventListener('input', commit);

document.getElementById('new-btn').addEventListener('click', createSong);
document.getElementById('tr-up').addEventListener('click', () => setTranspose(1));
document.getElementById('tr-down').addEventListener('click', () => setTranspose(-1));
document.getElementById('capo-up').addEventListener('click', () => setCapo(1));
document.getElementById('capo-down').addEventListener('click', () => setCapo(-1));
el.shapeGoal.addEventListener('change', () => {
  const pc = Number.parseInt(el.shapeGoal.value, 10);
  if (!Number.isNaN(pc)) applyShapeGoal(pc);
});
document.getElementById('tempo-up').addEventListener('click', () => bumpTempo(5));
document.getElementById('tempo-down').addEventListener('click', () => bumpTempo(-5));
document.getElementById('count-in-btn').addEventListener('click', () => { countIn(); });
el.songTuning.addEventListener('change', () => {
  const s = currentSong();
  if (!s) return;
  s.tuning = el.songTuning.value === 'standard' ? null : el.songTuning.value;
  s.updated = Date.now();
  schedulePersist();
  renderTuningBanner(s);
});
document.getElementById('song-time').addEventListener('change', (e) => setTime(e.target.value));
el.tempoInput.addEventListener('change', () => {
  const v = Number.parseInt(el.tempoInput.value, 10);
  setTempo(Number.isFinite(v) && v > 0 ? v : null);
});

function savePrefs() { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); }

// The right column's two tabs in split view: the chart you read, and the
// reference. The Preview view shows both side by side and hides the tabs;
// the phone's own Chart / Charts tabs do the same job there.
let dictTa = el.editor; // where dictation types (see the notes box below)
function setRightTab(tab) {
  tab = ['ref', 'notes'].includes(tab) ? tab : 'chart';
  prefs.rightTab = tab;
  savePrefs();
  document.body.classList.toggle('rtab-chart', tab === 'chart');
  document.body.classList.toggle('rtab-ref', tab === 'ref');
  document.body.classList.toggle('rtab-notes', tab === 'notes');
  if (tab !== 'notes') dictTa = el.editor; // dictation follows the box on view
  document.querySelectorAll('.pane-tabs .rtab').forEach((b) => b.setAttribute('aria-selected', b.dataset.rtab === tab ? 'true' : 'false'));
  if (currentSong()) renderPreview(); // a freshly shown column lays out at its width
}
document.querySelectorAll('.pane-tabs .rtab').forEach((b) => b.addEventListener('click', () => setRightTab(b.dataset.rtab)));
setRightTab(prefs.rightTab);

// The song's notes: prose about it (the outline, decisions, reminders), kept
// apart from the chart on their own tab. The tab carries a dot when there are any.
function markNotesTab() {
  const tab = document.querySelector('.rtab[data-rtab="notes"]');
  if (tab) tab.classList.toggle('has-notes', !!el.notes.value.trim());
}
// Where dictation types: the notes box once you've put the cursor in it, the
// chord editor otherwise.
el.notes.addEventListener('focus', () => { dictTa = el.notes; });
el.editor.addEventListener('focus', () => { dictTa = el.editor; });
el.notes.addEventListener('input', () => {
  ensureSongForTyping();
  commit();
  markNotesTab();
});
// Paper gets the notes only when asked (Print menu), on a sheet of their own.
function renderNotesPrint() {
  const s = currentSong();
  const on = !!(prefs.printNotes && s && (s.notes || '').trim());
  el.preview.classList.toggle('print-notes', on);
  document.getElementById('notes-print').innerHTML = on
    ? '<div class="section">Notes</div>' + s.notes.trimEnd().split('\n').map((l) => noteLineHtml(l)).join('')
    : '';
}
const printNotesBox = document.getElementById('print-notes');
printNotesBox.checked = !!prefs.printNotes;
printNotesBox.addEventListener('change', () => { prefs.printNotes = printNotesBox.checked; savePrefs(); });

// Every reference section — Theory, Harmonica, each instrument — folds from its
// heading. The fold is screen-only and remembered; paper always gets the whole
// section. One delegated listener, since the panels are rebuilt on every render.
function onFoldClick(e) {
  const btn = e.target.closest('.fold');
  if (!btn) return false;
  const id = btn.dataset.fold;
  const panel = btn.closest('.inst-panel, .theory-panel, .harmonica-panel');
  const folded = !prefs.folded[id];
  if (folded) prefs.folded[id] = true; else delete prefs.folded[id];
  if (panel) panel.classList.toggle('collapsed', folded);
  btn.setAttribute('aria-expanded', folded ? 'false' : 'true');
  savePrefs();
  return true;
}
el.preview.addEventListener('click', onFoldClick);
// Desktop layout: side-by-side panes, or a single column showing one pane at
// a time. Phones ignore this and always stack (the switch is hidden there).
function applyLayout() {
  const mode = prefs.layout || 'split';
  document.body.classList.toggle('view-editor', mode === 'editor');
  document.body.classList.toggle('view-preview', mode === 'preview');
  document.querySelectorAll('#view-switch .vs-btn').forEach((b) => {
    b.setAttribute('aria-pressed', b.dataset.view === mode ? 'true' : 'false');
  });
  // The Preview view's reference column can be put away, leaving the chart the
  // whole width; its heading says which it is showing.
  const ref = prefs.previewRef !== false;
  document.body.classList.toggle('preview-noref', !ref);
  document.getElementById('toggle-preview-ref').checked = ref;
  document.querySelector('.pane-both-label').textContent = ref ? 'Chart & reference' : 'Chart';
}
document.getElementById('toggle-preview-ref').addEventListener('change', (e) => {
  prefs.previewRef = e.target.checked;
  savePrefs();
  applyLayout();
  if (currentSong()) renderPreview(); // the chart lays out at its new width
});
document.querySelectorAll('#view-switch .vs-btn').forEach((b) => {
  b.addEventListener('click', () => {
    prefs.layout = b.dataset.view;
    savePrefs();
    applyLayout();
    // The preview measures itself for print column sizing; re-render so a
    // freshly revealed pane lays out at its new width.
    renderPreview();
  });
});

// Phone: the app is five places — Songs, Edit, Chart, Charts, Tools — shown
// one at a time from the bottom tab bar. Desktop CSS ignores the classes.
const PHONE_TABS = ['songs', 'edit', 'chart', 'charts', 'tools'];
function setPhoneTab(tab) {
  if (!PHONE_TABS.includes(tab)) tab = 'edit';
  prefs.phoneTab = tab;
  savePrefs();
  PHONE_TABS.forEach((t) => document.body.classList.toggle('tab-' + t, t === tab));
  document.body.classList.remove('strip-open');
  document.querySelectorAll('#phone-tabs .ptab').forEach((b) => {
    b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false');
  });
  // A freshly shown pane lays out at its own width (print sizing, wrapping).
  if (window.matchMedia('(max-width: 760px)').matches && currentSong()) renderPreview();
}
document.querySelectorAll('#phone-tabs .ptab').forEach((b) => b.addEventListener('click', () => setPhoneTab(b.dataset.tab)));
setPhoneTab(prefs.phoneTab || 'edit');
// The folded song strip on the chart tabs opens the key/tempo/tuning cards.
document.getElementById('song-summary').addEventListener('click', (e) => {
  const open = document.body.classList.toggle('strip-open');
  e.currentTarget.setAttribute('aria-expanded', open ? 'true' : 'false');
});
document.getElementById('mbar-perform').addEventListener('click', () => openPerform());

el.toggleNumbers.addEventListener('change', () => {
  prefs.nashville = el.toggleNumbers.checked;
  savePrefs();
  renderPreview();
});
document.getElementById('song-search').addEventListener('input', (e) => {
  songFilter = e.target.value.trim().toLowerCase();
  renderList();
});
document.getElementById('export-btn').addEventListener('click', exportSong);

// ---- Share a song as a link ------------------------------------------------
// The whole .cho is gzipped and base64url-packed into the URL hash — no server,
// nothing leaves the device until the link is sent. Opening such a link imports
// the song locally.
function b64urlEncode(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/={1,2}$/, '');
}
function b64urlDecode(str) {
  str = str.replace(/-/g, '+').replace(/_/g, '/');
  while (str.length % 4) str += '=';
  const bin = atob(str), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
async function gzipToB64(text) {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return b64urlEncode(new Uint8Array(await new Response(stream).arrayBuffer()));
}
async function b64ToText(b64) {
  const stream = new Blob([b64urlDecode(b64)]).stream().pipeThrough(new DecompressionStream('gzip'));
  return await new Response(stream).text();
}

async function shareSong() {
  const s = currentSong();
  if (!s) { alert('Select a song to share first.'); return; }
  let url;
  try {
    const packed = await gzipToB64(songToCho(s, { notes: false }));
    url = location.origin + location.pathname + '#song=' + packed;
  } catch { alert('Could not build a share link in this browser.'); return; }
  const input = document.getElementById('share-url');
  input.value = url;
  renderShareQr(url);
  document.getElementById('share-modal').hidden = false;
  input.focus(); input.select();
}

// Draw a scannable QR of the share link, or a note if the song is too big to fit one.
function renderShareQr(url) {
  const box = document.getElementById('share-qr');
  if (!box) return;
  let svg = null;
  try { svg = window.QR && window.QR.svg(url); } catch { svg = null; }
  if (svg) {
    box.innerHTML = svg;
    box.classList.remove('share-qr-empty');
  } else {
    // Over ~2.9KB the link exceeds QR byte-mode capacity — the copyable link still works.
    box.innerHTML = 'This song is too detailed for a scannable code — use the link below.';
    box.classList.add('share-qr-empty');
  }
}

// On load, import a song carried in the URL hash (#song=…), then clean the URL.
async function importSharedSong() {
  const m = location.hash.match(/^#song=(.+)$/);
  if (!m) return;
  try {
    const s = parseCho(await b64ToText(m[1]), 'Shared song');
    s.id = newId();
    if (mode === 'folder') s.libId = null; // a received chart lives outside folders
    songs.push(s);
    if (mode !== 'folder') saveSongs(songs);
    selectSong(s.id);
  } catch { /* malformed link — ignore */ }
  history.replaceState(null, '', location.pathname + location.search);
}
document.getElementById('share-btn').addEventListener('click', shareSong);
document.getElementById('share-close').addEventListener('click', () => { document.getElementById('share-modal').hidden = true; });
document.getElementById('share-copy').addEventListener('click', async () => {
  const input = document.getElementById('share-url');
  try { await navigator.clipboard.writeText(input.value); document.getElementById('share-copy').textContent = 'Copied ✓'; }
  catch { input.select(); document.execCommand('copy'); document.getElementById('share-copy').textContent = 'Copied ✓'; }
  setTimeout(() => { document.getElementById('share-copy').textContent = 'Copy link'; }, 1500);
});
// Collapsible header menu (phones): the ☰ button toggles the action list.
(function wireHeaderMenu() {
  const header = document.querySelector('header');
  const toggle = document.getElementById('menu-toggle');
  const actions = document.getElementById('header-actions');
  if (!header || !toggle || !actions) return;
  const setOpen = (open) => {
    header.classList.toggle('menu-open', open);
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  };
  toggle.addEventListener('click', (e) => { e.stopPropagation(); setOpen(!header.classList.contains('menu-open')); });
  // Picking any action collapses the menu again.
  actions.addEventListener('click', (e) => { if (e.target.closest('button')) setOpen(false); });
  // Tapping outside the header closes it.
  document.addEventListener('click', (e) => { if (!header.contains(e.target)) setOpen(false); });
})();

// Phone: picking a song from the Songs tab goes straight to its chart.
(function wireSongPick() {
  const list = document.getElementById('song-list');
  if (!list) return;
  list.addEventListener('click', (e) => {
    if (window.matchMedia('(max-width: 760px)').matches && e.target.closest('li.song-item')) setPhoneTab('chart');
  });
})();

// Desktop: the strip on the song list's right edge drags its width, which is
// kept as a CSS variable (not an inline style) so the phone drawer's
// width: 100% still applies untouched. Double-click resets to the default.
(function wireSidebarResize() {
  const rz = document.getElementById('sidebar-resizer');
  const sb = document.getElementById('sidebar');
  if (!rz || !sb) return;
  const MIN = 170, MAX = 560;
  const apply = (w) => {
    w = Math.round(Math.max(MIN, Math.min(MAX, w)));
    document.documentElement.style.setProperty('--sidebar-w', w + 'px');
    return w;
  };
  if (prefs.sidebarWidth) apply(prefs.sidebarWidth);
  let startX = 0, startW = 0;
  rz.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    startX = e.clientX;
    startW = sb.getBoundingClientRect().width;
    rz.classList.add('dragging');
    rz.setPointerCapture(e.pointerId);
  });
  rz.addEventListener('pointermove', (e) => {
    if (!rz.classList.contains('dragging')) return;
    prefs.sidebarWidth = apply(startW + e.clientX - startX);
  });
  rz.addEventListener('pointerup', (e) => {
    rz.classList.remove('dragging');
    rz.releasePointerCapture(e.pointerId);
    savePrefs();
  });
  rz.addEventListener('dblclick', () => {
    document.documentElement.style.removeProperty('--sidebar-w');
    prefs.sidebarWidth = null;
    savePrefs();
  });
})();

// Desktop split view: the strip between the editor and the chart drags the
// editor's share of the width, kept as a percentage so the split survives a
// window resize. Double-click resets to half and half. The chart re-renders
// when the drag ends because print sizing measures the preview's width.
(function wirePaneResize() {
  const rz = document.getElementById('pane-resizer');
  const panes = document.querySelector('.panes');
  if (!rz || !panes) return;
  const MIN = 25, MAX = 75;
  const apply = (pct) => {
    pct = Math.round(Math.max(MIN, Math.min(MAX, pct)) * 10) / 10;
    document.documentElement.style.setProperty('--editor-w', pct + '%');
    return pct;
  };
  if (prefs.editorWidth) apply(prefs.editorWidth);
  rz.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    rz.classList.add('dragging');
    rz.setPointerCapture(e.pointerId);
  });
  rz.addEventListener('pointermove', (e) => {
    if (!rz.classList.contains('dragging')) return;
    const box = panes.getBoundingClientRect();
    prefs.editorWidth = apply(((e.clientX - box.left) / box.width) * 100);
  });
  rz.addEventListener('pointerup', (e) => {
    rz.classList.remove('dragging');
    rz.releasePointerCapture(e.pointerId);
    savePrefs();
    renderPreview();
  });
  rz.addEventListener('dblclick', () => {
    document.documentElement.style.removeProperty('--editor-w');
    prefs.editorWidth = null;
    savePrefs();
    renderPreview();
  });
})();

document.getElementById('add-strum-btn').addEventListener('click', () => {
  ensureSongForTyping();
  const cur = currentSong();
  if (!cur) { alert('Start or open a song first, then add a pattern.'); return; }
  if (!cur.strums) cur.strums = [];
  cur.strums.push(newStrum(cur.strums.length ? 'Pattern ' + (cur.strums.length + 1) : 'Strum'));
  cur.updated = Date.now();
  schedulePersist();
  renderStrumEditor(cur);
  renderStrums(cur);
});

document.getElementById('add-riff-btn').addEventListener('click', () => {
  ensureSongForTyping(); // create a local song to hold it if none is selected
  const cur = currentSong();
  if (!cur) { alert('Start or open a song first, then add a riff.'); return; }
  if (!cur.riffs) cur.riffs = [];
  cur.riffs.push(newRiff('Riff ' + (cur.riffs.length + 1)));
  cur.updated = Date.now();
  schedulePersist();
  renderRiffEditor(cur);
  renderRiffs(cur);
});
// The print menu: the paper-only options (columns) and the print action, folded
// behind one button so they never read as settings for the preview.
function setPrintMenu(open) {
  const menu = document.getElementById('print-menu');
  const btn = document.getElementById('print-menu-btn');
  if (!menu || !btn) return;
  menu.hidden = !open;
  btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  btn.classList.toggle('is-open', open);
}
document.getElementById('print-menu-btn').addEventListener('click', (e) => {
  e.stopPropagation();
  setPrintMenu(document.getElementById('print-menu').hidden);
});
document.getElementById('print-menu').addEventListener('click', (e) => e.stopPropagation());
document.addEventListener('click', () => setPrintMenu(false));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !document.getElementById('print-menu').hidden) setPrintMenu(false);
});
document.getElementById('print-btn').addEventListener('click', () => {
  setPrintMenu(false);
  // Swap to the aligned chart first: computePrintFont measures line widths,
  // and the phone's wrapped lines would give it the wrong answer.
  if (window.matchMedia('(max-width: 760px)').matches) { forceAlignedChart = true; renderPreview(); }
  computePrintFont();      // size the font to the column width before printing
  window.print();
});

// Paper always gets the space-aligned chart, even when the phone screen is
// showing wrapped lines. Covers Cmd+P as well as the Print button.
window.addEventListener('beforeprint', () => {
  renderNotesPrint();
  if (window.matchMedia('(max-width: 760px)').matches) {
    forceAlignedChart = true;
    renderPreview();
  }
  // Size the type to the column here too, not just in the Print button: that
  // button now lives in the Preview pane header, so in Editor-only view Cmd+P
  // is the only way to print and it must land the same page.
  computePrintFont();
});
window.addEventListener('afterprint', () => {
  if (!forceAlignedChart) return;
  forceAlignedChart = false;
  renderPreview();
});

// Rotating the phone (or crossing the breakpoint on a desktop resize) switches
// which renderer the chart needs.
window.matchMedia('(max-width: 760px)').addEventListener('change', () => renderPreview());

// Print column count (applied only in @media print via the --print-cols var).
const printColsSel = document.getElementById('print-cols');
function applyPrintCols() {
  el.preview.classList.toggle('print-2col', prefs.printCols === 2);
  printColsSel.value = String(prefs.printCols);
}
printColsSel.addEventListener('change', () => {
  prefs.printCols = Number.parseInt(printColsSel.value, 10) || 1;
  savePrefs();
  applyPrintCols();
  computePrintFont();
});

// The widest rendered chart line, in px, at the current on-screen font. Chart
// lines are white-space:pre, but they're block elements, so scrollWidth floors
// at the container width — it measured the preview pane rather than the text,
// which made the print size depend on how wide the browser window was (a wide
// monitor shrank the type). A Range over the contents gives the text's own
// extent, chord rows included since those are positioned with spaces.
function widestBodyLinePx() {
  let m = 1;
  const range = document.createRange();
  document.querySelectorAll('#preview-body .line, #riff-panels .line').forEach((l) => {
    range.selectNodeContents(l);
    const w = range.getBoundingClientRect().width;
    if (w > m) m = w;
  });
  return m;
}

// Chart lines can't wrap without misaligning chords, so in a narrow print
// column a long line would overflow and clip. Shrink the print font so the
// widest line fits the column. We measure the actual line width at the current
// font (accurate for the real monospace advance) and scale. Assumes US Letter
// portrait with ~0.5in margins; conservative so it rarely clips.
function computePrintFont() {
  const cols = prefs.printCols || 1;
  // Lyrics get 0.5in side margins in print (see #preview-body padding), so the
  // usable text width is the page width minus those margins.
  const usablePt = 528 - 72;     // ~6.3in, in points
  const gapPt = 22;              // ~30px column gap
  const colPt = (usablePt - (cols - 1) * gapPt) / cols;
  const screenFontPx = Number.parseFloat(getComputedStyle(el.previewBody).fontSize) || 14;
  const widest = widestBodyLinePx();
  // Editor-only view hides the preview, so every line measures zero and the fit
  // maths would happily settle on the 14pt ceiling and clip a wide chart. Keep
  // whatever was last measured instead of trusting an unmeasurable pane.
  if (widest <= 1) return;
  const ratio = widest / screenFontPx;             // line width per unit font
  const SAFETY = 0.94;           // leave headroom so the last char never clips
  let fit = (colPt * SAFETY) / ratio;
  fit = Math.min(14, Math.max(6, fit)); // 6–14pt; wide songs still shrink to fit
  document.documentElement.style.setProperty('--print-font', fit.toFixed(1) + 'pt');
}

// Folder mode controls.
const reopenBtn = document.getElementById('reopen-btn');
document.getElementById('save-btn').addEventListener('click', saveCurrentNow);

// The sidebar's source picker: where the song list comes from, as one control.
// Its first option is the current state; the rest are the ways to change it.
// Picking one runs the action and the picker snaps back to the real state,
// since a folder dialog can be cancelled.
function renderSourcePicker() {
  const sel = document.getElementById('source-select');
  const dot = document.getElementById('source-dot');
  if (!sel || !dot) return;
  const opts = [];
  if (mode === 'cloud') {
    const who = cloud && cloud.userEmail();
    opts.push(['state', who ? 'Shared library · ' + who : 'Shared library — signed out']);
    if (!who) opts.push(['signin', 'Sign in…']);
    if (who && cloudReady && window.showDirectoryPicker) {
      // The way back down to a repo: the folder + New points at, or everything.
      if (activeGroup) opts.push(['pull-group', `Save \u201C${activeGroup.split('/').pop()}\u201D to a folder\u2026`]);
      opts.push(['pull-all', 'Save the whole library to a folder\u2026']);
    }
    opts.push(['browser', 'Back to this browser\u2019s songs']);
    if (who) opts.push(['signout', 'Sign out']);
    sel.title = 'Songs are in the shared library, synced for everyone on its list';
  } else if (mode === 'folder') {
    const col = libraries.filter((l) => l.kind === 'collection');
    const ext = libraries.filter((l) => l.kind !== 'collection');
    const parts = [];
    if (col.length) parts.push('Collection');
    if (ext.length === 1) parts.push(ext[0].name);
    else if (ext.length) parts.push(`${ext.length} folders`);
    opts.push(['state', 'Saved in ' + (parts.join(' + ') || 'folders')]);
    if (!col.length) opts.push(['collection', 'Set up a Collection…']);
    opts.push(['folder', 'Add a folder…']);
    if (cloudUnlocked()) opts.push(['cloud', 'Open the shared library…']);
    sel.title = 'Songs are .cho files in the folders listed below';
  } else {
    opts.push(['state', 'Saved in this browser']);
    opts.push(['collection', 'Set up a Collection folder…']);
    opts.push(['folder', 'Open a folder of .cho files…']);
    if (cloudUnlocked()) opts.push(['cloud', 'Open the shared library…']);
    sel.title = 'Songs are saved in this browser — pick a Collection or a folder to keep them as files on disk';
  }
  sel.innerHTML = opts.map(([v, label]) => `<option value="${v}">${escapeHtml(label)}</option>`).join('');
  sel.value = 'state';
  dot.style.background = systemInfo().color;
}
document.getElementById('source-select').addEventListener('change', (e) => {
  const pick = e.target.value;
  renderSourcePicker();
  if (pick === 'collection') void setupCollection();
  else if (pick === 'folder') void openFolder();
  else if (pick === 'cloud' || pick === 'signin') void openCloud();
  else if (pick === 'pull-group') void pullToFolder(activeGroup);
  else if (pick === 'pull-all') void pullToFolder('');
  else if (pick === 'browser') void leaveCloud(false);
  else if (pick === 'signout') void leaveCloud(true);
});
// Fetch Firebase as the picker opens, so a sign-in popup that follows the
// pick still counts as part of the click (browsers block late popups).
document.getElementById('source-select').addEventListener('pointerdown', () => {
  if (cloudUnlocked()) loadCloud().catch(() => {});
});
// Filled at boot as well as on every mode change: in plain browser mode
// nothing else would ever call updateModeUI.
renderSourcePicker();

async function saveCurrentNow() {
  const s = currentSong();
  if (!s) return;
  if (mode === 'folder') {
    // A PDF/import draft has no file yet — create one in the active folder on
    // first Save (the moment anything actually touches disk).
    if (s.draft && !fileHandles[s.id]) {
      const ok = await materializeDraft(s);
      if (!ok) return;
    }
    try { await writeSong(s); s.draft = false; el.status.textContent = 'Saved · ' + (s.path || 'file'); renderList(); renderBreadcrumb('Saved ✓'); }
    catch { el.status.textContent = 'Save failed'; renderBreadcrumb('Save failed'); }
  } else {
    s.draft = false;
    saveSongs(songs);
    el.status.textContent = 'Saved';
    renderBreadcrumb('Saved ✓');
  }
}

// Give a folder-mode draft a real file handle + name in its target library,
// so Save can write it. Returns false if there's no folder to write into.
async function materializeDraft(s) {
  commit(); // fold the latest title/body edits into s before choosing a filename
  const lib = libraries.find((l) => l.id === s.libId) || activeLib();
  if (!lib) { alert('Open a folder first, then Save.'); return false; }
  const subpath = s.subpath || '';
  const fname = slugFilename(s.title || 'untitled', usedNamesIn(lib, subpath));
  let handle;
  try {
    const dir = await resolveDir(lib, subpath, true);
    handle = await dir.getFileHandle(fname, { create: true });
  } catch { alert('Could not create the file in this folder.'); return false; }
  s.path = joinPath(subpath, fname);
  s.libId = lib.id;
  delete s.subpath;
  fileHandles[s.id] = handle;
  return true;
}

function updateModeUI() {
  const folder = mode === 'folder';
  document.getElementById('save-btn').hidden = !folder;
  document.getElementById('help-band-tour').hidden = !(mode === 'cloud' && bandAlbum());
  renderSourcePicker();
  renderTargetBar();
  renderList();
  renderBreadcrumb();
}

// Cmd/Ctrl+S saves the current chart immediately.
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    void saveCurrentNow();
  }
  // Cmd/Ctrl+Alt+1/2/3 switch the desktop layout (Split / Editor / Preview).
  // Alt is included so this doesn't collide with the browser's own Cmd/Ctrl+
  // number tab-switching. e.code stays Digit1-3 even when Alt remaps e.key.
  if ((e.metaKey || e.ctrlKey) && e.altKey && !e.shiftKey && /^Digit[123]$/.test(e.code)
      && window.matchMedia('(min-width: 761px)').matches) {
    e.preventDefault();
    const view = { Digit1: 'split', Digit2: 'editor', Digit3: 'preview' }[e.code];
    prefs.layout = view;
    savePrefs();
    applyLayout();
    renderPreview();
  }
});

document.getElementById('pagebreak-btn').addEventListener('click', () => {
  const start = el.editor.selectionStart;
  const val = el.editor.value;
  // Put the marker on its own line, with blank spacing around it.
  const before = val.slice(0, start);
  const after = val.slice(start);
  const pre = before && !before.endsWith('\n') ? '\n' : '';
  const insert = pre + '{page}\n';
  el.editor.value = before + insert + after;
  const caret = start + insert.length;
  el.editor.selectionStart = el.editor.selectionEnd = caret;
  el.editor.focus();
  el.editor.dispatchEvent(new Event('input'));
});

// Drop trailing spaces and tabs. A loop, not /[ \t]+$/, which rescans from
// every run of blanks on a long line.
function trimEndBlanks(str) {
  let end = str.length;
  while (end && (str[end - 1] === ' ' || str[end - 1] === '\t')) end--;
  return str.slice(0, end);
}

// Strip every [chord] token from the text, keeping lyrics, section labels
// ({Verse}, or a lone bracketed word like [Chorus]), and {page} markers. Only
// tokens that actually parse as chords are removed. Trailing whitespace left
// behind by a removed chord is trimmed per line.
function stripChords(text) {
  return text.split('\n').map((line) =>
    trimEndBlanks(line.replace(/\[([^\[\]]*)\]/g, (m, inner) => (isChord(inner) ? '' : m)))
  ).join('\n');
}

// A short-lived note beside the editor tools, for actions whose result is
// otherwise invisible ("nothing to encode" looks identical to "button broken").
let edNoteTimer = null;
function editorNote(msg) {
  const n = document.getElementById('editor-note');
  if (!n) return;
  n.textContent = msg;
  n.hidden = false;
  clearTimeout(edNoteTimer);
  edNoteTimer = setTimeout(() => { n.hidden = true; n.textContent = ''; }, 5000);
}

// Which {directives} a chart's text actually declares. parseCho fills in every
// field with a default whether or not the text said anything, so a reprocess has
// to know what was really there — otherwise re-running would quietly zero the
// transpose of a chart whose text never mentioned it.
const DIRECTIVE_NAME = /^\{(title|artist|transpose|capo|key|tempo|time|tuning)/i;
function declaredDirectives(text) {
  const found = new Set();
  for (const line of text.split('\n')) {
    const d = directiveParts(line, DIRECTIVE_NAME, true);
    if (d) found.add(d[1].toLowerCase());
  }
  return found;
}

// Split a "{name: value}" line into [line, name, value], or null when it isn't
// one. `opener` matches "{name"; the colon may be left out unless needColon.
// Taken apart by hand: one pattern for the whole line backtracks badly on a
// long line that never closes its brace.
function directiveParts(line, opener, needColon) {
  const whole = line.trimEnd();
  const head = opener.exec(whole);
  if (!head || !whole.endsWith('}')) return null;
  let rest = whole.slice(head[0].length, -1).trimStart();
  if (rest.startsWith(':')) rest = rest.slice(1).trimStart();
  else if (needColon) return null;
  return [line, head[1], rest];
}

// Run this chart through the import processing again.
//
// Import gets one pass at a file and then the processing is out of reach, so a
// chart that arrived with its syntax mangled stays that way. This points the same
// steps at the chart in front of you: the text-level pass (plain chord rows
// folded into the lyrics, OCR echo junk dropped, whitespace tidied) plus the half
// that parseCho does on the way in — lifting {title:}/{artist:}/{capo:}… into the
// song's own fields and {start_of_tab} blocks into riff grids. Fix the syntax by
// hand, run it again, repeat: every step is idempotent.
//
// With a selection, only the text-level pass runs, over whole lines — directives
// and tab blocks belong to the chart, not to a fragment of it.
function reprocessChart() {
  const s = currentSong();
  if (!s) return;
  if (!window.PdfToCho || !window.PdfToCho.reprocessText) {
    editorNote('Reprocessing is unavailable (pdf2cho.js failed to load).');
    return;
  }
  const ta = el.editor;
  const whole = ta.value;
  const hasSel = ta.selectionEnd > ta.selectionStart;
  // A chord row and the lyric row under it are one unit, so a partial selection
  // is grown to whole lines before anything is read.
  let from = 0, to = whole.length;
  if (hasSel) {
    from = whole.lastIndexOf('\n', ta.selectionStart - 1) + 1;
    const nl = whole.indexOf('\n', ta.selectionEnd);
    to = nl === -1 ? whole.length : nl;
  }

  const res = window.PdfToCho.reprocessText(whole.slice(from, to));
  let body = res.text;
  const bits = [];
  if (res.merged) bits.push(`${res.merged} chord line${res.merged === 1 ? '' : 's'} folded into the lyrics`);
  if (res.bracketed) bits.push(`${res.bracketed} instrumental row${res.bracketed === 1 ? '' : 's'} bracketed`);
  if (res.dropped) bits.push(`${res.dropped} junk line${res.dropped === 1 ? '' : 's'} dropped`);

  // The parseCho half: only on a whole-chart run, and only when the text really
  // holds something to lift.
  let liftedFields = false, liftedRiffs = 0, liftedNotes = false;
  if (!hasSel) {
    const declared = declaredDirectives(body);
    const hasTab = /^\{(?:start_of_tab|sot)\b/im.test(body);
    // Notes typed or pasted into the chart: a notes block, or {Notes} up top.
    const hasNotes = /^\{start_of_notes\}/im.test(body) || liftNotes({ body });
    if (declared.size || hasTab || hasNotes) {
      const parsed = parseCho(body, s.title);
      for (const key of declared) {
        if (key === 'title') el.title.value = parsed.title;
        else if (key === 'artist') el.artist.value = parsed.artist;
        else if (key === 'tempo') el.tempoInput.value = parsed.tempo || '';
        else if (key === 'tuning') el.songTuning.value = parsed.tuning || 'standard';
        s[key] = parsed[key];
        liftedFields = true;
      }
      // A tab block sat in the body as text; lifting it makes it a real riff, so
      // it joins the ones already there rather than replacing them.
      if (parsed.riffs.length) {
        s.riffs = (s.riffs || []).concat(parsed.riffs);
        liftedRiffs = parsed.riffs.length;
      }
      // parseCho takes the notes out of the chart; they go to the Notes tab,
      // under any already there, never dropped.
      if ((parsed.notes || '').trim()) {
        el.notes.value = mergeNotes(el.notes.value, parsed.notes);
        markNotesTab();
        liftedNotes = true;
        bits.push('notes moved to the Notes tab');
      }
      body = parsed.body;
      if (liftedFields) bits.push(`${[...declared].sort((a, b) => a.localeCompare(b)).join(', ')} lifted out of the text`);
      if (liftedRiffs) bits.push(`${liftedRiffs} tab block${liftedRiffs === 1 ? '' : 's'} lifted into riffs`);
    }
  }

  const next = whole.slice(0, from) + body + whole.slice(to);
  if (next === whole && !bits.length) {
    editorNote(hasSel
      ? 'Nothing to reprocess in the selection — it already looks right.'
      : 'Nothing to reprocess — this chart is already clean.');
    return;
  }
  if (!bits.length) bits.push('whitespace tidied');

  const scrollTop = ta.scrollTop;
  if (next !== whole) replaceEditorText(next);
  ta.scrollTop = scrollTop;
  // Field/riff lifts live on the song object, not in the editor text, so they
  // need their own commit + redraw (replaceEditorText only covers the text).
  if (liftedFields || liftedRiffs || liftedNotes) {
    el.trAmount.textContent = (s.transpose > 0 ? '+' : '') + s.transpose;
    el.capoAmount.textContent = s.capo || 0;
    commit();
    renderPreview();
    renderRiffEditor(s);
    renderList();
  }
  editorNote('Reprocessed: ' + bits.join(', ') + '. Cmd/Ctrl+Z undoes the text.');
}
document.getElementById('reprocess-btn').addEventListener('click', reprocessChart);

document.getElementById('clear-chords-btn').addEventListener('click', () => {
  const s = currentSong();
  if (!s) return;
  const text = el.editor.value;
  const tokens = text.match(/\[([^\[\]]*)\]/g) || [];
  const count = tokens.filter((t) => isChord(t.slice(1, -1))).length;
  if (count === 0) { alert('No chords to clear in this chart.'); return; }
  if (!confirm(`Remove all ${count} chord${count === 1 ? '' : 's'} from this chart?\n\nLyrics and section labels are kept. You can undo with Cmd/Ctrl+Z.`)) return;
  const cleared = stripChords(text);
  // Replace via execCommand where supported so the browser's own undo works;
  // fall back to a direct assignment otherwise.
  el.editor.focus();
  el.editor.select();
  let ok = false;
  try { ok = document.execCommand('insertText', false, cleared); } catch { ok = false; }
  if (!ok) el.editor.value = cleared;
  el.editor.selectionStart = el.editor.selectionEnd = 0;
  el.editor.dispatchEvent(new Event('input'));
});

// One transpose, not two: the Key card's stepper shifts the display, and this
// bakes that shift into the written chords and puts the stepper back to 0.
document.getElementById('apply-transpose-btn').addEventListener('click', () => {
  const s = currentSong();
  if (!s || !s.transpose) return;
  const semi = s.transpose;
  transposeEditorText(semi); // fires input: the text, palette and preview refresh
  s.transpose = 0;
  el.trAmount.textContent = '0';
  s.updated = Date.now();
  schedulePersist();
  renderPreview();
});
document.getElementById('replace-toggle').addEventListener('click', () => setReplaceOpen(true));
document.getElementById('replace-close').addEventListener('click', () => setReplaceOpen(false));
// Esc folds the replacer from anywhere, not only from inside its text box.
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !document.getElementById('replace-tools').hidden) setReplaceOpen(false);
});
document.getElementById('replace-go').addEventListener('click', replaceChordAll);
document.getElementById('replace-to').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); replaceChordAll(); }
  if (e.key === 'Escape') { e.preventDefault(); setReplaceOpen(false); }
});

const importInput = document.getElementById('import-input');
document.getElementById('import-btn').addEventListener('click', () => importInput.click());
importInput.addEventListener('change', () => {
  const file = importInput.files[0];
  if (!file) return;
  importInput.value = '';
  if (isPdf(file)) { void convertPdfFile(file); return; }
  const reader = new FileReader();
  reader.onload = () => {
    const name = file.name.replace(/\.[^.]+$/, '');
    void importText(String(reader.result), name);
  };
  reader.readAsText(file);
});

function isPdf(file) {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
}

// ---- PDF -> .cho conversion ------------------------------------------------
// OCR (or the text layer, when present) turns a chart PDF into an editable
// draft. The heavy libraries load from a CDN on first use only; the parser
// lives in pdf2cho.js and is a verified port of tools/pdf2cho.py.

const pdfOverlay = document.getElementById('pdf-overlay');
const pdfMsg = document.getElementById('pdf-msg');
const pdfSub = document.getElementById('pdf-sub');
const pdfSpinner = document.getElementById('pdf-spinner');

function showPdfOverlay(state, msg, sub) {
  pdfOverlay.hidden = false;
  pdfOverlay.classList.toggle('dragging', state === 'drag');
  pdfOverlay.classList.toggle('busy', state === 'busy');
  pdfSpinner.hidden = state !== 'busy';
  if (msg !== undefined) pdfMsg.textContent = msg;
  if (sub !== undefined) pdfSub.textContent = sub;
}

function hidePdfOverlay() {
  pdfOverlay.hidden = true;
  pdfOverlay.classList.remove('dragging', 'busy');
}

let converting = false;
let lastProgress = '';

// Rendering a PDF page stalls while the tab is in the background (the browser
// throttles canvas work), so conversion pauses if the user switches away. Nudge
// them to keep it visible; restore the real progress line when they return.
document.addEventListener('visibilitychange', () => {
  if (!converting) return;
  pdfSub.textContent = document.hidden
    ? 'Paused — keep this tab visible to finish converting'
    : lastProgress;
});

async function convertPdfFile(file) {
  if (converting) return;
  if (!window.PdfToCho) { alert('PDF conversion is unavailable (pdf2cho.js failed to load).'); return; }
  converting = true;
  lastProgress = 'Starting…';
  showPdfOverlay('busy', 'Converting ' + file.name, lastProgress);
  try {
    const { cho, usedOcr } = await window.PdfToCho.pdfToCho(file, (m) => {
      lastProgress = m;
      if (!document.hidden) pdfSub.textContent = m;
    });
    const name = file.name.replace(/\.[^.]+$/, '');
    hidePdfOverlay();
    importDraft(cho, name);
    const how = usedOcr ? 'Converted by OCR' : 'Converted from PDF text';
    el.status.textContent = mode === 'folder'
      ? how + ' — review, then Save to the folder'
      : how + ' — review the chords';
  } catch (err) {
    hidePdfOverlay();
    console.error(err);
    alert('Could not convert this PDF.\n\n' + (err && err.message ? err.message : err) +
      '\n\nTip: only chords-over-lyrics charts convert — pure tablature can’t.');
  } finally {
    converting = false;
  }
}

// Drag a PDF anywhere over the window to convert it. dragenter/leave can fire
// per element, so count depth and only hide the hint when the drag truly leaves.
let dragDepth = 0;
function dragHasFiles(e) {
  return !!(e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files'));
}
window.addEventListener('dragenter', (e) => {
  if (converting || !dragHasFiles(e)) return;
  e.preventDefault();
  dragDepth++;
  showPdfOverlay('drag', 'Drop a PDF chart to convert it',
    'Chords-over-lyrics PDFs become an editable draft');
});
window.addEventListener('dragover', (e) => {
  if (dragHasFiles(e) && !converting) e.preventDefault();
});
window.addEventListener('dragleave', (e) => {
  if (converting || !dragHasFiles(e)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) hidePdfOverlay();
});
window.addEventListener('drop', (e) => {
  if (!dragHasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  if (converting) return;
  const file = Array.from(e.dataTransfer.files).find(isPdf);
  if (!file) { hidePdfOverlay(); return; }
  void convertPdfFile(file);
});

// Replace a range of the editor text (undo-friendly), then fire input.
function replaceRange(ta, from, to, text) {
  ta.focus();
  ta.setSelectionRange(from, to);
  let ok = false;
  try { ok = document.execCommand('insertText', false, text); } catch { ok = false; }
  if (!ok) {
    ta.value = ta.value.slice(0, from) + text + ta.value.slice(to);
    ta.dispatchEvent(new Event('input'));
  }
}

// Move the current line (or every line the selection touches) up/down, like
// VSCode's Alt+Up / Alt+Down. Keeps the selection on the moved block.
function moveEditorLines(dir) {
  const ta = el.editor;
  const val = ta.value;
  const selStart = ta.selectionStart, selEnd = ta.selectionEnd;
  const lineStart = val.lastIndexOf('\n', selStart - 1) + 1;
  let lineEnd = val.indexOf('\n', selEnd);
  if (lineEnd === -1) lineEnd = val.length;
  const block = val.slice(lineStart, lineEnd);
  if (dir === -1) {
    if (lineStart === 0) return; // already the top line
    const prevStart = val.lastIndexOf('\n', lineStart - 2) + 1;
    const prevLine = val.slice(prevStart, lineStart - 1);
    replaceRange(ta, prevStart, lineEnd, block + '\n' + prevLine);
    const delta = lineStart - prevStart;
    ta.setSelectionRange(selStart - delta, selEnd - delta);
  } else {
    if (lineEnd >= val.length) return; // already the bottom line
    const nextEnd = val.indexOf('\n', lineEnd + 1);
    const realNextEnd = nextEnd === -1 ? val.length : nextEnd;
    const nextLine = val.slice(lineEnd + 1, realNextEnd);
    replaceRange(ta, lineStart, realNextEnd, nextLine + '\n' + block);
    const delta = nextLine.length + 1;
    ta.setSelectionRange(selStart + delta, selEnd + delta);
  }
}

// Duplicate the current line (or the selected block). dir 1 = put the caret on
// the lower copy (Shift+Alt+Down), -1 = keep it on the upper copy (Shift+Alt+Up).
function duplicateEditorLines(dir) {
  const ta = el.editor;
  const val = ta.value;
  const selStart = ta.selectionStart, selEnd = ta.selectionEnd;
  const lineStart = val.lastIndexOf('\n', selStart - 1) + 1;
  let lineEnd = val.indexOf('\n', selEnd);
  if (lineEnd === -1) lineEnd = val.length;
  const block = val.slice(lineStart, lineEnd);
  replaceRange(ta, lineStart, lineEnd, block + '\n' + block);
  if (dir === 1) { const d = block.length + 1; ta.setSelectionRange(selStart + d, selEnd + d); }
  else ta.setSelectionRange(selStart, selEnd);
}

// Keyboard chord placement + Tab-inserts-spaces.
el.editor.addEventListener('keydown', (e) => {
  // VSCode-style line ops on Alt/Option + ↑/↓ — Shift duplicates, else moves.
  if (e.altKey && !e.metaKey && !e.ctrlKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    e.preventDefault();
    if (chordPopup) closeChordPopup();
    if (e.shiftKey) duplicateEditorLines(e.key === 'ArrowDown' ? 1 : -1);
    else moveEditorLines(e.key === 'ArrowUp' ? -1 : 1);
    return;
  }
  // While the chord popup is open, it owns the arrow / enter / tab / escape keys.
  if (chordPopup) {
    if (e.key === 'ArrowDown') { e.preventDefault(); moveChordActive(1); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); moveChordActive(-1); return; }
    if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); acceptActiveChord(); return; }
    if (e.key === 'Escape') { e.preventDefault(); cancelChordPopup(); return; }
    // other keys fall through; keyup/input re-filter the list
  }
  // The words popup owns the arrows, enter, tab and escape; typing closes it.
  if (wordPopup) {
    if (e.key === 'ArrowDown') { e.preventDefault(); moveWordActive(1); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); moveWordActive(-1); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); setWordTab(wordPopup.tab + 1); return; }
    if (e.key === 'ArrowLeft') { e.preventDefault(); setWordTab(wordPopup.tab - 1); return; }
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      const d = wordPopup.items[wordPopup.active];
      if (d) applyWord(d.w); else closeWordPopup();
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); closeWordPopup(); return; }
    if (!['Shift', 'Alt', 'Meta', 'Control'].includes(e.key)) closeWordPopup();
  }
  // Alt/Option + W : synonyms and rhymes for the word at the caret. e.code, as
  // Option remaps the character on Mac.
  if (e.altKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyW') {
    e.preventDefault(); openWordPopup(); return;
  }
  // Alt/Option + 1–9 : drop the Nth palette chord at the caret. Use e.code so the
  // digit is layout-independent (Alt often remaps the character on Mac).
  if (e.altKey && !e.metaKey && !e.ctrlKey && /^Digit[1-9]$/.test(e.code)) {
    const n = +e.code.slice(5) - 1;
    if (paletteChords[n]) {
      e.preventDefault();
      if (chordPopup) closeChordPopup();
      insertAtCursor('[' + paletteChords[n] + ']');
    }
    return;
  }
  // Cmd/Ctrl+K : open the chord search popup at the caret.
  if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') {
    e.preventDefault(); triggerChordPopup(); return;
  }
  // "[" always starts a chord, so open the search popup instead of a bare bracket.
  if (e.key === '[' && !e.metaKey && !e.ctrlKey && !e.altKey) {
    e.preventDefault(); triggerChordPopup(); return;
  }
  // Tab : two spaces (only reached when the popup is closed).
  if (e.key === 'Tab') {
    e.preventDefault();
    const start = el.editor.selectionStart, end = el.editor.selectionEnd;
    el.editor.value = el.editor.value.slice(0, start) + '  ' + el.editor.value.slice(end);
    el.editor.selectionStart = el.editor.selectionEnd = start + 2;
    el.editor.dispatchEvent(new Event('input'));
  }
});

// Keep the popup in sync as the caret moves (arrows, clicks) or focus leaves.
el.editor.addEventListener('keyup', () => { if (chordPopup) renderChordPopup(); });
el.editor.addEventListener('click', () => { if (chordPopup) renderChordPopup(); closeWordPopup(); });
el.editor.addEventListener('blur', () => {
  if (chordPopup) setTimeout(closeChordPopup, 120);
  if (wordPopup) setTimeout(() => { if (document.activeElement !== el.editor) closeWordPopup(); }, 150);
});

const wordsBtn = document.getElementById('words-btn');
wordsBtn.title = `Synonyms and rhymes for the word at the cursor (${ALT_LABEL}W)`;
wordsBtn.addEventListener('mousedown', (e) => e.preventDefault());   // keep the caret where it is
wordsBtn.addEventListener('click', openWordPopup);

// Right-click on a lyric word opens Words in place of the system menu (which on
// a Mac has its own Look Up). Shift+right-click, a second right-click, or one
// off a word still gets the system menu; touch long-press is left alone.
el.editor.addEventListener('contextmenu', (e) => {
  if (e.shiftKey || !matchMedia('(pointer: fine)').matches) return;
  if (wordPopup) { closeWordPopup(); return; }
  if (!currentSong() || !wordAtCaret(el.editor)) return;
  e.preventDefault();
  openWordPopup();
});

// ---- Performance mode ------------------------------------------------------
// A full-screen overlay that lays the current song's chords-over-lyrics out in
// N newspaper columns (whole song visible when it fits), with horizontal paging
// for longer songs, toggleable diagram/scale/harmonica panels, and page-turner
// (arrow / PageUp-Down / Space) navigation that flows into the next song.

// One Perform panel: the reference, in the order the Reference tab shows it.
// The harmonica is an instrument like the rest — the roster chip decides
// whether it is there — so it shares the group rather than having a switch.
const PERF_PANELS = { instruments: ['harmonica-panel', 'instrument-panels'] };
const PERF_LABELS = { instruments: 'Instruments' };
const PERF_PADX = 28; // must match .perform-cols left/right padding in CSS
const PERF_GAP = 36;  // gap between columns, in px

const PF_FONT_MIN = 10, PF_FONT_MAX = 60;
const PF_FIT_MAX_COLS = 8; // most columns auto-fit will consider

// `bodyVer` bumps whenever the chart HTML changes, so cached measurements know
// they're stale.
const perf = { open: false, page: 0, pages: 1, bodyVer: 0, orig: {}, idleTimer: null, auto: false, autoTimer: null, setlist: null };
const pf = {
  overlay: document.getElementById('perform-overlay'),
  bar: document.getElementById('perform-bar'),
  song: document.getElementById('pf-song'),
  cols: document.getElementById('perform-cols'),
  viewport: document.getElementById('perform-viewport'),
  panels: document.getElementById('perform-panels'),
  colNum: document.getElementById('pf-cols'),
  fontNum: document.getElementById('pf-font'),
  pageLabel: document.getElementById('pf-page'),
};

// ---- Setlists --------------------------------------------------------------
// Named, ordered lists of songs to perform through. Entries reference songs
// stably (folder: libId+path, local: id) so a set survives reloads.
const SETLIST_KEY = 'gtw.setlists';
let setlists = loadSetlists();
let editingSetId = null; // which setlist the modal is showing

// In cloud mode the setlists are the shared library's (they arrive in bootCloud).
function loadSetlists() {
  if (mode === 'cloud') return [];
  try { return JSON.parse(localStorage.getItem(SETLIST_KEY) || '[]'); } catch { return []; }
}
function saveSetlists() {
  if (mode === 'cloud') { if (cloud) cloud.syncSetlists(setlists).catch(cloudFailed); return; }
  localStorage.setItem(SETLIST_KEY, JSON.stringify(setlists));
}
function songKey(s) { return s.libId ? 'lib:' + s.libId + '|' + (s.path || '') : 'local:' + s.id; }
function resolveKey(key) {
  if (key.startsWith('lib:')) {
    const [libId, path] = key.slice(4).split('|');
    return songs.find((s) => s.libId === libId && (s.path || '') === path);
  }
  return songs.find((s) => s.id === key.slice(6));
}

// Per-song picker: every song row carries a small setlist button that opens
// this popup, so a set can be built straight from the list without opening the
// builder modal. Clicking a set adds the song (again, if need be — sets may
// repeat a tune); ✓ marks sets that already hold it.
let setPop = null; // the open picker element, if any

function closeSetlistPicker() {
  if (!setPop) return;
  setPop.remove(); setPop = null;
  document.removeEventListener('mousedown', onSetPopDismiss, true);
  document.removeEventListener('keydown', onSetPopKey, true);
  document.removeEventListener('scroll', onSetPopScroll, true);
}
function onSetPopDismiss(e) {
  if (setPop && !setPop.contains(e.target) && !setPop.anchor.contains(e.target)) closeSetlistPicker();
}
function onSetPopKey(e) { if (e.key === 'Escape') { e.stopPropagation(); closeSetlistPicker(); } }
function onSetPopScroll(e) { if (setPop && !setPop.contains(e.target)) closeSetlistPicker(); }

function openSetlistPicker(song, anchor) {
  if (setPop && setPop.anchor === anchor) { closeSetlistPicker(); return; } // same button toggles
  closeSetlistPicker();
  const pop = document.createElement('div');
  pop.className = 'setlist-pop';
  pop.anchor = anchor;
  pop.innerHTML = setlists.map((sl) => {
    const has = sl.items.some((it) => it.key === songKey(song));
    return `<div class="setlist-pop-item" data-id="${sl.id}">${has ? '<span class="sp-check">✓</span>' : ''}` +
      `${escapeHtml(sl.name)}<span class="sl-count">${sl.items.length}</span></div>`;
  }).join('') + '<div class="setlist-pop-item setlist-pop-new">+ New setlist…</div>';
  document.body.appendChild(pop);
  // Anchor beside the button; flip above when the viewport bottom would clip it.
  const r = anchor.getBoundingClientRect();
  pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - pop.offsetWidth - 8)) + 'px';
  pop.style.top = (r.bottom + 4 + pop.offsetHeight > window.innerHeight - 8
    ? Math.max(8, r.top - pop.offsetHeight - 4) : r.bottom + 4) + 'px';
  setPop = pop;

  const addTo = (rowEl, sl) => {
    sl.items.push({ key: songKey(song), title: song.title || 'Untitled' });
    saveSetlists();
    if (!document.getElementById('setlist-modal').hidden) renderSetlistModal();
    rowEl.textContent = 'Added ✓'; // flash confirmation in place, then close
    rowEl.classList.add('done');
    setTimeout(() => { if (setPop === pop) closeSetlistPicker(); }, 500);
  };
  pop.querySelectorAll('.setlist-pop-item[data-id]').forEach((it) =>
    it.addEventListener('click', () => addTo(it, setlists.find((x) => x.id === it.dataset.id))));
  pop.querySelector('.setlist-pop-new').addEventListener('click', function () {
    const name = prompt('New setlist name:', 'Set ' + (setlists.length + 1));
    if (name === null) { closeSetlistPicker(); return; }
    const sl = { id: newId(), name: name.trim() || 'Set ' + (setlists.length + 1), items: [] };
    setlists.push(sl); editingSetId = sl.id;
    addTo(this, sl);
  });
  document.addEventListener('mousedown', onSetPopDismiss, true);
  document.addEventListener('keydown', onSetPopKey, true);
  document.addEventListener('scroll', onSetPopScroll, true);
}

function openSetlistModal() {
  if (!setlists.find((x) => x.id === editingSetId)) editingSetId = setlists[0] ? setlists[0].id : null;
  document.getElementById('setlist-modal').hidden = false;
  renderSetlistModal();
}
function renderSetlistModal() {
  const listEl = document.getElementById('setlist-list');
  listEl.innerHTML = setlists.map((sl) =>
    `<li class="sl-item${sl.id === editingSetId ? ' active' : ''}" data-id="${sl.id}">${escapeHtml(sl.name)}<span class="sl-count">${sl.items.length}</span></li>`).join('')
    || '<li class="sl-empty">No setlists yet.</li>';
  listEl.querySelectorAll('.sl-item').forEach((li) => li.addEventListener('click', () => { editingSetId = li.dataset.id; renderSetlistModal(); }));

  const detail = document.getElementById('setlist-detail');
  const sl = setlists.find((x) => x.id === editingSetId);
  if (!sl) { detail.innerHTML = '<div class="sl-hint">Create a setlist to start.</div>'; return; }
  const rows = sl.items.map((it, i) => {
    const found = resolveKey(it.key);
    const missing = found ? '' : ' <span class="sl-missing">(not open)</span>';
    return `<li class="sl-row"><span class="sl-song">${i + 1}. ${escapeHtml(it.title || (found && found.title) || 'Untitled')}${missing}</span>` +
      `<span class="sl-tools"><button class="sl-up" data-i="${i}" title="Move up">&#8593;</button>` +
      `<button class="sl-down" data-i="${i}" title="Move down">&#8595;</button>` +
      `<button class="sl-rm" data-i="${i}" title="Remove">&#10005;</button></span></li>`;
  }).join('');
  detail.innerHTML =
    `<div class="sl-detail-head"><b>${escapeHtml(sl.name)}</b>` +
    `<span class="sl-detail-tools"><button class="inline-btn" id="sl-rename">Rename</button>` +
    `<button class="inline-btn" id="sl-delete">Delete</button></span></div>` +
    `<ul class="sl-rows">${rows || '<li class="sl-hint">Empty — add the current song below.</li>'}</ul>` +
    `<div class="sl-actions"><button class="inline-btn" id="sl-add-current">+ Add current song</button>` +
    `<button class="tool-start" id="sl-perform"${sl.items.length ? '' : ' disabled'}>Perform set &#9654;</button></div>`;
  wireSetlistDetail(sl);
}
function wireSetlistDetail(sl) {
  const d = document.getElementById('setlist-detail');
  d.querySelector('#sl-rename').onclick = () => { const n = prompt('Setlist name:', sl.name); if (n && n.trim()) { sl.name = n.trim(); saveSetlists(); renderSetlistModal(); } };
  d.querySelector('#sl-delete').onclick = () => { if (confirm('Delete this setlist?')) { setlists = setlists.filter((x) => x.id !== sl.id); editingSetId = setlists[0] ? setlists[0].id : null; saveSetlists(); renderSetlistModal(); } };
  d.querySelector('#sl-add-current').onclick = () => {
    const cur = currentSong();
    if (!cur) { alert('Select a song first.'); return; }
    sl.items.push({ key: songKey(cur), title: cur.title || 'Untitled' });
    saveSetlists(); renderSetlistModal();
  };
  const perfBtn = d.querySelector('#sl-perform');
  if (perfBtn && !perfBtn.disabled) perfBtn.onclick = () => performSetlist(sl);
  d.querySelectorAll('.sl-up').forEach((b) => (b.onclick = () => { const i = +b.dataset.i; if (i > 0) { [sl.items[i - 1], sl.items[i]] = [sl.items[i], sl.items[i - 1]]; saveSetlists(); renderSetlistModal(); } }));
  d.querySelectorAll('.sl-down').forEach((b) => (b.onclick = () => { const i = +b.dataset.i; if (i < sl.items.length - 1) { [sl.items[i + 1], sl.items[i]] = [sl.items[i], sl.items[i + 1]]; saveSetlists(); renderSetlistModal(); } }));
  d.querySelectorAll('.sl-rm').forEach((b) => (b.onclick = () => { sl.items.splice(+b.dataset.i, 1); saveSetlists(); renderSetlistModal(); }));
}
function performSetlist(sl) {
  const first = sl.items.map((it) => resolveKey(it.key)).find(Boolean);
  if (!first) { alert('None of this set’s songs are open right now — open their folder first.'); return; }
  document.getElementById('setlist-modal').hidden = true;
  perf.setlist = sl;
  selectSong(first.id);
  openPerform();
}

// ---- Learn: music theory charts --------------------------------------------
// The charts are drawn by learn.js out of the same engine as the chord panels.
// This side owns the overlay, the topic you last looked at, and the lens — the
// song descriptor that lets a chart be worked in your key instead of C.

const learn = { open: false };

// What the charts need to know about the open song. Null when nothing is open,
// which also disables the lens.
function learnSongCtx() {
  const s = currentSong();
  if (!s) return null;
  // The key the chords are written in (shapes, not sounding): the lens teaches
  // the chart in front of you, and that's what your fingers are doing.
  const pc = s.key !== null && s.key !== undefined
    ? s.key
    : (firstChordPc(s.body) === null ? null : (((firstChordPc(s.body) + s.transpose) % 12) + 12) % 12);
  return {
    title: s.title,
    keyName: pc === null ? null : HARP_NAMES[pc],
    keyPc: pc,
    chords: uniqueShapes(s),
    tempo: s.tempo || null,
    riffCount: (s.riffs || []).length,
    strumCount: (s.strums || []).length,
    sections: songSections(s.body),
  };
}

function renderLearn() {
  if (!window.Learn) return;
  const song = learnSongCtx();
  const canLens = !!(song && song.keyName);
  const lens = !!prefs.learn.lens && canLens;

  document.getElementById('learn-tabs').innerHTML = window.Learn.TOPICS.map((t) =>
    `<button class="learn-tab${t.id === prefs.learn.topic ? ' on' : ''}" data-topic="${t.id}"` +
    ` role="tab" aria-selected="${t.id === prefs.learn.topic}" title="${escapeHtml(t.blurb)}">${escapeHtml(t.title)}</button>`
  ).join('');

  const ctl = document.getElementById('learn-lens-ctl');
  const box = document.getElementById('learn-lens');
  box.checked = lens;
  box.disabled = !canLens;
  ctl.classList.toggle('is-off', !canLens);
  ctl.title = canLens
    ? 'Work the charts through the key and chords of the song you have open'
    : 'Open a song with at least one chord to work the charts through it';

  const body = document.getElementById('learn-body');
  body.innerHTML = window.Learn.render(prefs.learn.topic, { lens, song });
  body.scrollTop = 0;
  wireLearnBody(body);
}

// Controls that live inside a rendered topic: the vocabulary filter, and the
// "see …" links that jump to the topic where a word is shown properly.
function wireLearnBody(body) {
  body.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => {
    prefs.learn.topic = b.dataset.goto;
    savePrefs();
    renderLearn();
  }));

  const find = body.querySelector('#lrn-find');
  if (!find) return;
  const none = body.querySelector('#lrn-find-none');
  const defs = [...body.querySelectorAll('.lrn-def')];
  const groups = [...body.querySelectorAll('.lrn-group')];
  find.addEventListener('input', () => {
    const q = find.value.trim().toLowerCase();
    let shown = 0;
    for (const d of defs) {
      const hit = !q || d.dataset.term.includes(q);
      d.hidden = !hit;
      if (hit) shown++;
    }
    // A group with nothing left in it is just a heading over empty space.
    for (const g of groups) {
      g.hidden = !g.querySelector('.lrn-def:not([hidden])');
    }
    none.hidden = shown > 0;
  });
}

function openLearn() {
  if (learn.open) return;
  // Performance mode is a stage view; a theory overlay on top of it is nobody's
  // idea of a good time mid-song.
  if (typeof perf !== 'undefined' && perf.open) return;
  learn.open = true;
  document.body.classList.add('learning');
  document.getElementById('learn-overlay').hidden = false;
  renderLearn();
  document.getElementById('learn-body').focus();
}

function closeLearn() {
  if (!learn.open) return;
  learn.open = false;
  document.body.classList.remove('learning');
  document.getElementById('learn-overlay').hidden = true;
}

document.getElementById('learn-btn').addEventListener('click', openLearn);
document.getElementById('learn-close').addEventListener('click', closeLearn);
document.getElementById('learn-tabs').addEventListener('click', (e) => {
  const b = e.target.closest('.learn-tab');
  if (!b) return;
  prefs.learn.topic = b.dataset.topic;
  savePrefs();
  renderLearn();
});
document.getElementById('learn-lens').addEventListener('change', (e) => {
  prefs.learn.lens = e.target.checked;
  savePrefs();
  renderLearn();
});
document.getElementById('learn-print').addEventListener('click', () => window.print());
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && learn.open) { e.preventDefault(); closeLearn(); }
});

// ---- Keyboard shortcuts cheatsheet -----------------------------------------
function renderHelp() {
  const A = ALT_LABEL, C = IS_MAC ? '⌘' : 'Ctrl+', S = IS_MAC ? '⇧' : 'Shift+';
  const groups = [
    ['Editor', [
      [['[', C + 'K'], 'Search & insert a chord'],
      [[A + '1–9'], 'Insert the numbered palette chord'],
      [[A + 'W', 'Right-click'], 'Synonyms & rhymes for the word at the cursor'],
      [[A + '↑', A + '↓'], 'Move line(s) up / down'],
      [[S + A + '↑', S + A + '↓'], 'Duplicate line(s) up / down'],
      [['Tab'], 'Insert two spaces'],
      [[C + 'S'], 'Save to file (folder mode)'],
    ]],
    ['Preview', [
      [['Drag a chord'], 'Slide it along the line, or drop it on another line'],
      [[C + 'Z'], 'Undo a chord you dragged'],
    ]],
    ['Learn', [
      [['Esc'], 'Close the theory charts'],
    ]],
    ['Chord search popup', [
      [['↑', '↓'], 'Move selection'],
      [['Enter', 'Tab'], 'Insert chord'],
      [['Esc'], 'Cancel'],
    ]],
    ['Words popup', [
      [['↑', '↓'], 'Move selection'],
      [['←', '→'], 'Similar / Rhymes / Near rhymes'],
      [['Enter', 'Tab'], 'Swap the word in'],
      [['Esc'], 'Close'],
      [[S + 'Right-click'], 'The system menu instead'],
    ]],
    ['Layout', [
      [[C + A + '1'], 'Split view'],
      [[C + A + '2'], 'Editor only'],
      [[C + A + '3'], 'Preview only'],
    ]],
    ['Performance mode', [
      [['→', '↓', 'Space', 'PgDn'], 'Next page / song'],
      [['←', '↑', 'PgUp'], 'Previous page / song'],
      [['Esc'], 'Exit'],
    ]],
    ['Recording & dictation', [
      [['R'], 'Start / stop a take (works anywhere, including performance mode)'],
      [['P'], 'Performance mode: play / pause the chosen track or take (Home goes back to its start)'],
      [['D'], 'Start dictating lyrics'],
      [['Esc'], 'Stop dictating'],
    ]],
  ];
  document.getElementById('help-body').innerHTML = groups.map(([title, rows]) =>
    `<div class="help-group"><div class="help-group-title">${title}</div>` +
    rows.map(([keys, desc]) =>
      `<div class="help-row"><span class="help-keys">${keys.map((k) => `<kbd>${escapeHtml(k)}</kbd>`).join('<span class="help-or">or</span>')}</span>` +
      `<span class="help-desc">${escapeHtml(desc)}</span></div>`).join('') + '</div>').join('');
}
function openHelp() {
  renderHelp();
  document.getElementById('help-intro').checked = prefs.showIntro !== false;
  document.getElementById('help-modal').hidden = false;
}
function closeHelp() { document.getElementById('help-modal').hidden = true; }
document.getElementById('help-btn').addEventListener('click', openHelp);
document.getElementById('help-close').addEventListener('click', closeHelp);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !document.getElementById('help-modal').hidden) { closeHelp(); return; }
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '');
  // "?" opens the cheatsheet — but not while typing in a field.
  if (e.key === '?' && !typing) { e.preventDefault(); openHelp(); }
  // "R" starts and stops a take from anywhere, performance mode included, so an
  // idea can be caught without leaving the chart. Bare key only: Cmd/Ctrl+R is
  // reload, and a modifier means you meant something else.
  if ((e.key === 'r' || e.key === 'R') && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
    e.preventDefault();
    // In performance mode R is the dock's Record button, track and count-in included.
    void (perf.open ? pfRecord() : captureToggle());
  }
  // "D" starts dictation. Only a start: once it's running your caret is in the
  // editor, so stopping goes through Esc or the button instead of a bare letter.
  // Unlike R, it's a writing tool, so it stays out of performance mode.
  if ((e.key === 'd' || e.key === 'D') && !typing && !dict.on && !perf.open && !learn.open
      && !e.metaKey && !e.ctrlKey && !e.altKey) {
    e.preventDefault();
    dictStart();
  }
  // Esc stops dictation from anywhere, the editor included.
  if (e.key === 'Escape' && (dict.on || dict.showInstall)) {
    e.preventDefault();
    dictStop();
    dict.showInstall = false;
    dictSetStatus('');
    dictPaint();
  }
});

document.getElementById('setlist-btn').addEventListener('click', openSetlistModal);
document.getElementById('setlist-close').addEventListener('click', () => { document.getElementById('setlist-modal').hidden = true; });
document.getElementById('setlist-new').addEventListener('click', () => {
  const name = prompt('New setlist name:', 'Set ' + (setlists.length + 1));
  if (name === null) return;
  const sl = { id: newId(), name: name.trim() || 'Set ' + (setlists.length + 1), items: [] };
  setlists.push(sl); editingSetId = sl.id; saveSetlists(); renderSetlistModal();
});

// The ordered list the page-turner flows through: a chosen setlist if we're
// performing one, else the current folder's charts (by path), else local songs.
function perfSetlist() {
  if (perf.setlist) {
    const out = perf.setlist.items.map((it) => resolveKey(it.key)).filter(Boolean);
    if (out.length) return out;
  }
  if (mode === 'folder') {
    const cur = currentSong();
    const libId = cur && cur.libId;
    return songs.filter((s) => s.libId === libId).sort((a, b) => (a.path || '').localeCompare(b.path || ''));
  }
  return [...songs].sort((a, b) => b.updated - a.updated);
}

// Force every panel to render regardless of the app's own view toggles, so the
// performance toggles control them independently.
function perfRenderPanels(s) {
  renderInstruments(s);
  if (prefs.ensemble.harmonica) renderHarmonica(s);
  else el.harmonica.innerHTML = '';
}

function openPerform() {
  const s = currentSong();
  if (!s || perf.open) return;
  renderPreview();
  perfRenderPanels(s);
  // Relocate the live panel nodes into the overlay (keeps them interactive).
  for (const [key, ids] of Object.entries(PERF_PANELS)) {
    const wrap = document.createElement('div');
    wrap.className = 'pf-panel';
    wrap.dataset.panel = key;
    wrap.innerHTML = `<div class="pf-panel-h"><span>${PERF_LABELS[key]}</span>` +
      `<button class="pf-panel-hide" data-hide="${key}" title="Hide — bring it back with Show in the top bar">Hide &#10005;</button></div>`;
    for (const id of ids) {
      const node = document.getElementById(id);
      if (!node) continue;
      if (!perf.orig[id]) perf.orig[id] = { parent: node.parentNode, next: node.nextSibling };
      wrap.appendChild(node);
    }
    pf.panels.appendChild(wrap);
  }
  // Anything still listening would type into a chart you can no longer see.
  if (typeof dict !== 'undefined' && dict.on) dictStop();
  perf.open = true;
  void pfPlayRefresh();
  pfStatus('');
  pf.overlay.hidden = false;
  document.body.classList.add('performing');
  pf.colNum.textContent = prefs.perform.cols;
  pf.fontNum.textContent = prefs.perform.font;
  document.getElementById('pf-auto-secs').textContent = prefs.perform.autoSecs || 25;
  document.getElementById('pf-scroll-speed').textContent = prefs.perform.scrollSpeed || 30;
  stopAuto();
  stopPfScroll();
  syncPerfToggles();
  renderPerformBody();
  // Panels first: they eat vertical room, which the fit has to size around.
  applyPerfPanels();
  // Auto-fit sizes text to the screen; meaningless for the phone's single
  // wrapped column, where the reader picks the size instead.
  if (pfPhone()) { prefs.perform.font = Math.max(16, prefs.perform.font); pf.fontNum.textContent = prefs.perform.font; applyPerfLayout(); }
  else if (prefs.perform.autoFit) perfAutoFit();
  else perfAutoFont();
  document.addEventListener('keydown', perfKeydown, true);
  pf.overlay.addEventListener('mousemove', perfActivity);
  pf.overlay.addEventListener('pointerdown', perfActivity);
  perfActivity();
  if (pf.overlay.requestFullscreen) pf.overlay.requestFullscreen().catch(() => {});
}

function closePerform() {
  if (!perf.open) return;
  stopAuto();
  stopPfScroll();
  pfPlay.audio.pause();
  pfPlay.back.pause();
  perf.setlist = null;
  perf.open = false;
  document.removeEventListener('keydown', perfKeydown, true);
  pf.overlay.removeEventListener('mousemove', perfActivity);
  pf.overlay.removeEventListener('pointerdown', perfActivity);
  clearTimeout(perf.idleTimer);
  // Return the panel nodes to their original places in the preview.
  // Back in reverse so each node's remembered next-sibling is already home.
  for (const id of Object.values(PERF_PANELS).flat().reverse()) {
    const node = document.getElementById(id);
    const o = perf.orig[id];
    if (o && node) o.parent.insertBefore(node, o.next);
  }
  pf.panels.innerHTML = '';
  pf.overlay.classList.remove('immersive');
  pf.overlay.hidden = true;
  document.body.classList.remove('performing');
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  renderPreview();
}

function renderPerformBody() {
  const s = currentSong();
  if (!s) return;
  pf.song.textContent = (s.title || 'Untitled') + (s.artist ? ' · ' + s.artist : '');
  // Phone: wrapped lines in one scrolling column. Desktop: the paged chart.
  const phone = pfPhone();
  pf.cols.innerHTML = phone
    ? renderWrapped(s.body, inlineShift(s), numberKeyFor(s))
    : render(s.body, inlineShift(s), numberKeyFor(s));
  pf.cols.classList.toggle('pf-scroll', phone);
  if (phone) pf.viewport.scrollTop = 0;
  perf.page = 0;
  perf.bodyVer++;
  applyPerfLayout();
}

// The width one column needs to hold the target number of columns across.
function targetColW(cols, vw) {
  return (vw - PERF_PADX * 2 - (cols - 1) * PERF_GAP) / cols;
}

// The widest chord/lyric line at a given font. Chart lines are white-space:pre
// (never wrap — wrapping would misalign chords over syllables), so a column can
// be no narrower than this without lines overlapping the next column. Measured
// in an offscreen shrink-to-fit clone so multicol/{page} don't skew the result.
// The auto-fit search asks for many fonts in a row, so the clone is only re-filled
// when the chart itself changed and each font's width is remembered.
let pfMeasure = null;
let pfMeasureVer = -1;
const pfWidthCache = new Map();
function widestLinePx(font) {
  if (!pfMeasure) {
    pfMeasure = document.createElement('div');
    pfMeasure.className = 'preview';
    pfMeasure.style.cssText =
      'position:absolute; left:-99999px; top:0; visibility:hidden; display:inline-block; white-space:pre; padding:0; overflow:visible;';
    document.body.appendChild(pfMeasure);
  }
  if (pfMeasureVer !== perf.bodyVer) {
    pfMeasure.innerHTML = pf.cols.innerHTML;
    pfMeasureVer = perf.bodyVer;
    pfWidthCache.clear();
  }
  if (pfWidthCache.has(font)) return pfWidthCache.get(font);
  pfMeasure.style.fontSize = font + 'px';
  const w = pfMeasure.scrollWidth;
  pfWidthCache.set(font, w);
  return w;
}

// Largest font at which `cols` columns of the widest line still fit the screen.
function fontForCols(cols) {
  const vw = pf.viewport.clientWidth;
  const ref = 40;
  const wref = widestLinePx(ref);
  if (wref <= 0) return prefs.perform.font;
  const f = Math.floor(targetColW(cols, vw) * ref / wref);
  return Math.max(PF_FONT_MIN, Math.min(PF_FONT_MAX, f));
}

// Lay out columns. A column is never narrower than the widest line, so lines
// never overlap; if the chosen font makes them too wide for `cols` per screen,
// columns widen and the extra ones page horizontally instead. Returns metrics.
function perfLayoutCore(cols = prefs.perform.cols, font = prefs.perform.font) {
  const vw = pf.viewport.clientWidth;
  const wline = widestLinePx(font);
  const colW = Math.max(80, Math.floor(Math.max(targetColW(cols, vw), wline)));
  pf.cols.style.setProperty('--pf-font', font + 'px');
  pf.cols.style.columnGap = PERF_GAP + 'px';
  pf.cols.style.columnWidth = colW + 'px';
  return { vw, total: pf.cols.scrollWidth }; // reading scrollWidth forces reflow
}

// Auto-size the font so the current column count fits without overlap.
function perfAutoFont() {
  prefs.perform.font = fontForCols(prefs.perform.cols);
  pf.fontNum.textContent = prefs.perform.font;
  savePrefs();
  applyPerfLayout();
}

// ---- Auto-fit --------------------------------------------------------------
// Sizes each song to exactly one screen, as large as it will go, so a set can be
// pedalled through without anyone stopping to fiddle with the ± steppers.

// Biggest font in [lo, hi] whose layout still lands on one screen; 0 if even
// `lo` spills over. Taller text needs more columns and so a wider total, and
// within this range a column is exactly one screen-share wide, so "fits" only
// flips once as the font grows — safe to bisect.
function largestFittingFont(cols, lo, hi) {
  let best = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const { vw, total } = perfLayoutCore(cols, mid);
    if (total <= vw + 2) { best = mid; lo = mid + 1; }
    else hi = mid - 1;
  }
  return best;
}

// Pick the column count and font that show the whole song on one screen at the
// biggest readable size. Fewer columns are wider, so lines can carry a bigger
// font before they'd clip; more columns buy vertical room. Which wins depends on
// the song's shape, so try each count and keep the roomiest result.
function perfBestFit() {
  if (pf.viewport.clientWidth <= 0) return null;
  let best = null;
  for (let cols = 1; cols <= PF_FIT_MAX_COLS; cols++) {
    // The widest line caps the font for this count, and that cap only shrinks as
    // columns narrow — once it can't beat the incumbent, no later count can.
    const cap = fontForCols(cols);
    if (best && cap <= best.font) break;
    const f = largestFittingFont(cols, best ? best.font + 1 : PF_FONT_MIN, cap);
    if (f) best = { cols, font: f };
  }
  return best;
}

// Fit the current song to the screen. A song too long to fit at even the
// smallest font falls back to the old width-only sizing, and pages sideways.
function perfAutoFit() {
  if (!perf.open || pfPhone()) return;
  const best = perfBestFit();
  if (!best) { perfAutoFont(); return; }
  prefs.perform.cols = best.cols;
  prefs.perform.font = best.font;
  pf.colNum.textContent = best.cols;
  pf.fontNum.textContent = best.font;
  savePrefs();
  applyPerfLayout();
}

function setPerfAutoFit(on) {
  prefs.perform.autoFit = on;
  savePrefs();
  document.getElementById('pf-fit').classList.toggle('on', on);
  if (on) perfAutoFit();
}

// On a phone performance mode is a single scrolling column of wrapped lines
// rather than horizontally paged sheet-music columns.
function pfPhone() { return window.matchMedia('(max-width: 760px)').matches; }

function applyPerfLayout() {
  if (!perf.open) return;
  if (pfPhone()) {
    // One column, no paging: just set the font and let the viewport scroll.
    pf.cols.style.transform = '';
    pf.cols.style.columnWidth = 'auto';
    pf.cols.style.setProperty('--pf-font', prefs.perform.font + 'px');
    perf.pages = 1;
    pf.pageLabel.textContent = '';
    return;
  }
  const { vw, total } = perfLayoutCore();
  perf.pages = Math.max(1, Math.round(total / vw));
  if (perf.page > perf.pages - 1) perf.page = perf.pages - 1;
  goPerfPage(perf.page);
}

function goPerfPage(p) {
  perf.page = Math.max(0, Math.min(perf.pages - 1, p));
  const vw = pf.viewport.clientWidth;
  pf.cols.style.transform = `translateX(${-perf.page * vw}px)`;
  pf.pageLabel.textContent = perf.pages > 1 ? `Page ${perf.page + 1}/${perf.pages}` : '';
}

function perfForward() {
  if (perf.page < perf.pages - 1) goPerfPage(perf.page + 1);
  else perfChangeSong(1);
}
function perfBack() {
  if (perf.page > 0) goPerfPage(perf.page - 1);
  else perfChangeSong(-1);
}

function perfChangeSong(dir) {
  const list = perfSetlist();
  const i = list.findIndex((x) => x.id === currentId);
  const j = i + dir;
  if (j < 0 || j >= list.length) return; // at the ends of the set
  selectSong(list[j].id);
  perfRenderPanels(currentSong());
  renderPerformBody();
  void pfPlayRefresh();
  if (prefs.perform.autoFit) perfAutoFit(); // every song gets its own best size
}

// ---- Auto-advance (hands-free) ---------------------------------------------
function perfAtEnd() {
  if (perf.page < perf.pages - 1) return false;
  const list = perfSetlist();
  return list.findIndex((x) => x.id === currentId) >= list.length - 1;
}
function updateAutoBtn() {
  const b = document.getElementById('pf-auto');
  if (b) b.innerHTML = perf.auto ? '&#10074;&#10074;' : '&#9654;'; // pause : play
}
function startAuto() {
  clearInterval(perf.autoTimer);
  perf.auto = true;
  updateAutoBtn();
  perf.autoTimer = setInterval(() => {
    if (perfAtEnd()) { stopAuto(); return; }
    perfForward();
  }, (prefs.perform.autoSecs || 25) * 1000);
}
function stopAuto() {
  perf.auto = false;
  clearInterval(perf.autoTimer);
  updateAutoBtn();
}
function setAutoSecs(delta) {
  prefs.perform.autoSecs = Math.max(5, Math.min(120, (prefs.perform.autoSecs || 25) + delta));
  savePrefs();
  const el2 = document.getElementById('pf-auto-secs');
  if (el2) el2.textContent = prefs.perform.autoSecs;
  if (perf.auto) startAuto(); // restart with the new interval
}

function perfKeydown(e) {
  if (!perf.open) return;
  switch (e.key) {
    case 'Escape': e.preventDefault(); closePerform(); break;
    case 'ArrowRight': case 'ArrowDown': case 'PageDown': case ' ': case 'Spacebar':
      e.preventDefault(); perfForward(); break;
    case 'ArrowLeft': case 'ArrowUp': case 'PageUp':
      e.preventDefault(); perfBack(); break;
    case 'p': case 'P':
      if (e.metaKey || e.ctrlKey || e.altKey) break;
      e.preventDefault(); pfPlayToggle(); break;
    case 'Home': e.preventDefault(); pfPlayRestart(); break;
    default: break;
  }
}

function perfActivity() {
  pf.overlay.classList.remove('immersive');
  clearTimeout(perf.idleTimer);
  perf.idleTimer = setTimeout(() => { if (perf.open) pf.overlay.classList.add('immersive'); }, 3500);
}

function syncPerfToggles() {
  pf.bar.querySelectorAll('.pf-toggle[data-panel]').forEach((b) => {
    b.classList.toggle('on', !!prefs.perform.panels[b.dataset.panel]);
  });
  document.getElementById('pf-fit').classList.toggle('on', !!prefs.perform.autoFit);
}

function applyPerfPanels() {
  let any = false;
  pf.panels.querySelectorAll('.pf-panel').forEach((w) => {
    const on = !!prefs.perform.panels[w.dataset.panel];
    w.hidden = !on;
    if (on) any = true;
  });
  pf.panels.classList.toggle('hidden', !any);
  applyPerfLayout(); // panels change the body height → re-measure pages
}

// Reaching for a stepper is an explicit override, so it drops out of auto-fit
// rather than having the next song silently undo the adjustment.
function setPerfCols(d) {
  if (prefs.perform.autoFit) setPerfAutoFit(false);
  prefs.perform.cols = Math.max(1, Math.min(10, prefs.perform.cols + d));
  pf.colNum.textContent = prefs.perform.cols;
  perfAutoFont(); // size the text to the new column count (also saves + re-lays)
}
function setPerfFont(d) {
  if (prefs.perform.autoFit) setPerfAutoFit(false);
  prefs.perform.font = Math.max(PF_FONT_MIN, Math.min(80, prefs.perform.font + d));
  pf.fontNum.textContent = prefs.perform.font;
  savePrefs();
  applyPerfLayout();
}

document.getElementById('perform-btn').addEventListener('click', () => { perf.setlist = null; openPerform(); });
// ---- Performance playback --------------------------------------------------
// Practise against a demo, a stem or the take you just made without leaving the
// chart: pick any audio filed under the open song, play it, loop it, scrub it.
// One <audio> element, so Record can roll alongside it untouched.
const pfPlay = { audio: new Audio(), list: [], id: null, url: null, key: null, dragging: false };
pfPlay.audio.preload = 'metadata';
const pfPlayEl = (id) => document.getElementById('pf-play-' + id);

function pfPlayTrack() { return pfPlay.list.find((t) => t.id === pfPlay.id) || null; }

// The dock asks one question — what do you want to do? — and each answer is a
// mode that shows only its own controls:
//   practice  play a track and play along; nothing records
//   with      record the microphone while a track plays in the headphones
//   alone     record the microphone with nothing playing
//   listen    play back takes, against the track they were recorded to
const PF_MODES = ['practice', 'with', 'alone', 'listen'];
function pfMode() { return PF_MODES.includes(prefs.perform.mode) ? prefs.perform.mode : 'practice'; }

// What the picker offers in this mode: takes when listening back; otherwise the
// tracks to play to — everything that isn't a take, or the takes themselves
// when a song has nothing else yet.
function pfModeList(mode = pfMode()) {
  const takes = pfPlay.list.filter((t) => takeKind(t) === 'take');
  if (mode === 'listen') return takes;
  const tracks = pfPlay.list.filter((t) => takeKind(t) !== 'take');
  return tracks.length ? tracks : takes;
}

// Reload the open song's audio and rebuild the picker for the current mode. A
// track that's still on offer keeps playing; anything else stops.
async function pfPlayRefresh(preferId) {
  const s = currentSong();
  const key = s ? songKey(s) : null;
  let all = await takesAll();
  if (mode === 'cloud') all = mergeCloudTakes(all);
  const mine = all.filter((t) => t.songKey && t.songKey === key).sort((a, b) => b.ts - a.ts);
  const nums = capNumberTakes(mine);
  pfPlay.list = mine;
  pfPlay.key = key;
  pfPlay.names = new Map(mine.map((t) =>
    [t.id, t.label || `${TAKE_KINDS.find(([k]) => k === takeKind(t))[2]} ${nums.get(t.id) || 1}`]));
  const m = pfMode();
  const offer = pfModeList(m);
  const sel = pfPlayEl('track');
  const opt = (t) => `<option value="${capAttr(t.id)}">${escapeHtml(pfPlay.names.get(t.id))} · ${capFmtTime(t.durMs || 0)}</option>`;
  let html = '';
  if (m === 'listen') html = offer.map(opt).join('');
  else {
    for (const [k, many] of TAKE_KINDS) {
      const group = offer.filter((t) => takeKind(t) === k);
      if (group.length) html += `<optgroup label="${capAttr(many)}">${group.map(opt).join('')}</optgroup>`;
    }
  }
  sel.innerHTML = html || `<option value="">${m === 'listen' ? 'No takes yet — record one' : 'No tracks for this song yet'}</option>`;
  sel.disabled = !offer.length;
  sel.title = m === 'listen' ? 'Which take to hear' : 'Which track to play';
  if (!prefs.perform.tracks) prefs.perform.tracks = {};
  // Asked for; else what's loaded; else this song's usual track; else the first
  // on offer, which is the newest of the most finished kind.
  const want = [preferId, pfPlay.id, m !== 'listen' && key && prefs.perform.tracks[key]]
    .find((id) => id && offer.some((t) => t.id === id));
  await pfPlayLoad(want || (offer[0] ? offer[0].id : null), false);
}

async function pfSetMode(m, preferId) {
  if (cap.on || !PF_MODES.includes(m)) return;
  pfPlay.audio.pause();
  prefs.perform.mode = m;
  if (m === 'with' || m === 'alone') prefs.perform.recMode = m;
  savePrefs();
  pfModePaint();
  await pfPlayRefresh(preferId);
  pfPlay.audio.currentTime = 0;
  pfPlayPaint();
}
function pfModePaint() {
  const m = pfMode();
  capEl('pf-rec').dataset.mode = m;
  document.querySelectorAll('#pf-rec .pf-mode').forEach((b) => {
    b.setAttribute('aria-pressed', b.dataset.mode === m ? 'true' : 'false');
    b.disabled = cap.on;
  });
}

async function pfPlayLoad(id, remember = true) {
  const sel = pfPlayEl('track');
  if (id !== pfPlay.id || !id) {
    pfPlay.audio.pause();
    pfPlay.audio.removeAttribute('src');
    if (pfPlay.url) { URL.revokeObjectURL(pfPlay.url); pfPlay.url = null; }
    pfPlay.id = id;
    const t = pfPlayTrack();
    if (t) {
      let url = '';
      if (t.blob) { url = URL.createObjectURL(t.blob); pfPlay.url = url; }
      else if (t.remote) url = await cachedTakeUrl(t);
      if (pfPlay.id !== id) return; // a newer choice landed while this one resolved
      if (url) pfPlay.audio.src = url;
    }
    pfPlay.audio.load();
    await pfBackLoad();
  }
  if (id) sel.value = id;
  if (remember && id && pfPlay.key && pfMode() !== 'listen') { prefs.perform.tracks[pfPlay.key] = id; savePrefs(); }
  pfPlayPaint();
}

function pfPlayDuration() {
  const d = pfPlay.audio.duration;
  if (Number.isFinite(d) && d > 0) return d;
  const t = pfPlayTrack();
  return t && t.durMs ? t.durMs / 1000 : 0; // WAVs straight off the recorder report late
}

function pfPlayPaint() {
  const a = pfPlay.audio, has = !!pfPlayTrack();
  const playing = has && !a.paused && !a.ended;
  const b = pfPlayEl('toggle');
  b.innerHTML = playing ? '&#10074;&#10074;' : '&#9654;';
  b.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  b.classList.toggle('on', playing);
  for (const id of ['toggle', 'restart', 'seek']) pfPlayEl(id).disabled = !has;
  const dur = pfPlayDuration(), cur = has ? a.currentTime : 0;
  if (!pfPlay.dragging) pfPlayEl('seek').value = dur ? Math.round(cur / dur * 1000) : 0;
  pfPlayEl('time').textContent = `${capFmtTime(cur * 1000)} / ${capFmtTime(dur * 1000)}`;
  capEl('pf-play-with-wrap').hidden = !pfPlay.backInfo;
  pfPlayEl('with').checked = pfPlay.review;
  if (pfPlay.backInfo) pfPlayEl('with-label').textContent = 'with ' + (pfTrackName(pfPlay.backInfo.id) || 'its track');
  // Nothing to record to without a track; and the job doesn't change mid-take.
  capEl('pf-rec-toggle').disabled = pfMode() === 'with' && !has && !cap.on;
  pfPlayEl('count').disabled = cap.on;
  pfPlayEl('in').disabled = cap.on; // a take keeps the microphone it started on
  pfPlayEl('track').disabled = cap.on || !pfModeList().length;
  pfModePaint();
  const loop = pfPlayEl('loop');
  loop.classList.toggle('on', a.loop);
  loop.setAttribute('aria-pressed', a.loop ? 'true' : 'false');
}

function pfPlayToggle() {
  const a = pfPlay.audio;
  if (!pfPlayTrack()) return;
  if (a.paused || a.ended) {
    if (a.ended) a.currentTime = 0;
    a.play().catch(() => capSetStatus('That track wouldn’t play — it may be offline or in a format this browser can’t read.'));
  } else a.pause();
}
function pfPlayRestart() {
  if (!pfPlayTrack()) return;
  pfPlay.audio.currentTime = 0;
  pfPlayPaint();
}

for (const ev of ['play', 'pause', 'ended', 'timeupdate', 'loadedmetadata', 'durationchange', 'emptied']) {
  pfPlay.audio.addEventListener(ev, pfPlayPaint);
}

// ---- Recording to a track, and hearing the take back against it ------------
// The track goes to headphones while the microphone records only the player,
// so takes stay dry. Each take remembers which track it was played to and the
// moment the two met (`backing`: track id, track seconds, take seconds), which
// is enough to line them up again afterwards without baking anything in.
pfPlay.back = new Audio();
pfPlay.back.preload = 'auto';
pfPlay.backInfo = null;   // { id, pos, at } of the loaded take, when its track is still here
pfPlay.backUrl = null;
pfPlay.review = prefs.perform.review !== false;
pfPlay.master = typeof prefs.perform.vol === 'number' ? Math.max(0, Math.min(1, prefs.perform.vol)) : 1;

function pfStampBacking() {
  if (!cap.on || cap.backing) return;
  const a = pfPlay.audio, t = pfPlayTrack();
  if (!t || a.paused || a.ended) return;
  cap.backing = { id: t.id, pos: a.currentTime, at: (performance.now() - cap.startedPerf) / 1000 };
}
pfPlay.audio.addEventListener('playing', pfStampBacking);

// The name a track or take goes by in the picker, without its length.
function pfTrackName(id) { return (pfPlay.names && pfPlay.names.get(id)) || ''; }

// The line above the dock. `hearId` adds a button that plays that take.
function pfStatus(msg, hearId) {
  const box = capEl('pf-rec-status');
  capEl('pf-rec-status-text').textContent = msg || '';
  pfPlay.hearId = hearId || null;
  capEl('pf-rec-hear').hidden = !hearId;
  box.hidden = !msg;
  capEl('pf-rec').classList.toggle('has-status', !!msg); // a message is never shown dimmed
  clearTimeout(pfPlay.statusTimer);
  // It describes a moment; once that has passed it only gets in the way.
  if (msg && !cap.on) pfPlay.statusTimer = setTimeout(() => { if (!cap.on) pfStatus(''); }, hearId ? 15000 : 8000);
}

// The Record button, and R. In a recording mode it does what that mode says;
// pressed from Practice or Listen, R goes to the recording mode last used.
async function pfRecord() {
  if (cap.on) { await captureStop(); return; }
  let m = pfMode();
  if (m !== 'with' && m !== 'alone') {
    m = prefs.perform.recMode === 'alone' || !pfModeList('with').length ? 'alone' : 'with';
    await pfSetMode(m);
  }
  if (m === 'with') {
    if (!pfPlayTrack()) { capSetStatus('This song has no track to record with yet. Choose “Record alone”, or add audio to the song first.'); return; }
    pfPlay.audio.currentTime = 0; // a take with a track always starts at its top
    await pfRecWithTrack();
    return;
  }
  pfPlay.audio.pause();
  await captureStart();
  if (cap.on) capSetStatus('Recording your microphone. Nothing is playing.');
}

async function pfRecWithTrack() {
  if (cap.on) { await captureStop(); return; }
  const a = pfPlay.audio;
  if (!pfPlayTrack()) { capSetStatus('Choose a track to record to first.'); return; }
  a.pause();
  // Listening to a take with its track? The next take goes to that same track,
  // from the top, not to the take.
  if (pfPlay.backInfo) { await pfPlayLoad(pfPlay.backInfo.id); a.currentTime = 0; }
  const t = pfPlayTrack();
  if (a.ended) a.currentTime = 0;
  cap.withTrack = true;
  await captureStart();
  if (!cap.on) { cap.withTrack = false; return; }
  capPaintTransport();
  // The take is already rolling through the count, so a pickup is caught; the
  // stamp records where the track joined, which keeps the two lined up later.
  if (prefs.perform.countIn !== false) {
    const ms = countIn();
    if (ms) {
      capSetStatus('Counting in…');
      await new Promise((resolve) => { cap.countTimer = setTimeout(resolve, ms); cap.countSkip = resolve; });
      cap.countTimer = cap.countSkip = null;
      if (!cap.on || !cap.withTrack) return; // stopped during the count
    }
  }
  try { await a.play(); }
  catch { capSetStatus('Recording, but the track wouldn’t play.'); return; }
  const warn = pfOutputWarning();
  capSetStatus(warn || `Recording your microphone. “${pfTrackName(t.id)}” is playing for you to hear and is not in the take.`);
}

// The take's track, loaded on a second player and kept in step with the take.
async function pfBackLoad() {
  const k = pfPlay.back;
  k.pause();
  k.removeAttribute('src');
  if (pfPlay.backUrl) { URL.revokeObjectURL(pfPlay.backUrl); pfPlay.backUrl = null; }
  pfPlay.backInfo = null;
  const t = pfPlayTrack();
  const b = t && t.backing ? pfPlay.list.find((x) => x.id === t.backing.id) : null;
  if (b) {
    let url = '';
    if (b.blob) { url = URL.createObjectURL(b.blob); pfPlay.backUrl = url; }
    else if (b.remote) url = await cachedTakeUrl(b);
    if (url && pfPlayTrack() === t) { k.src = url; pfPlay.backInfo = t.backing; }
  }
  k.load();
  pfApplyVol();
}

function pfBackSync(force) {
  const info = pfPlay.backInfo, a = pfPlay.audio, k = pfPlay.back;
  if (!info || !pfPlay.review) { if (!k.paused) k.pause(); return; }
  // The take runs late by the trip out to the headphones and back in.
  const want = info.pos + (a.currentTime - info.at) - (prefs.perform.trimMs || 0) / 1000;
  const inRange = want >= 0 && !(Number.isFinite(k.duration) && want >= k.duration);
  if (a.paused || a.ended || !inRange) { if (!k.paused) k.pause(); return; }
  if (force || k.paused || Math.abs(k.currentTime - want) > 0.08) k.currentTime = want;
  if (k.paused) k.play().catch(() => { /* the take still plays on its own */ });
}
for (const ev of ['play', 'playing', 'pause', 'ended', 'seeked']) pfPlay.audio.addEventListener(ev, () => pfBackSync(true));
pfPlay.audio.addEventListener('timeupdate', () => pfBackSync(false));

function pfApplyVol() {
  const bal = typeof prefs.perform.balance === 'number' ? prefs.perform.balance : 0.5;
  const mixing = !!pfPlay.backInfo && pfPlay.review;
  pfPlay.audio.volume = pfPlay.master * (mixing ? Math.min(1, 2 * (1 - bal)) : 1);
  pfPlay.back.volume = pfPlay.master * Math.min(1, 2 * bal);
}

// Output routing: Chrome and Edge can send the track to a chosen device. Where
// that isn't offered the track follows the system output and the picker says so.
const PF_CAN_ROUTE = typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;
function pfOutputWarning() {
  const label = prefs.perform.outId ? (prefs.perform.outLabel || '') : '';
  if (/bluetooth|airpods|buds|beats|bose|jabra|wh-|wf-/i.test(label)) {
    return 'Bluetooth delays the track, so takes land late. Wired headphones keep them in time.';
  }
  if (/speaker/i.test(label)) return 'Speakers bleed into the microphone. Use wired headphones for a clean take.';
  return '';
}
function pfPaintAdvice() {
  const base = 'Use wired headphones: speakers bleed into the take, and Bluetooth adds a delay you’ll hear in its timing.';
  const note = PF_CAN_ROUTE ? '' : ' This browser plays the track through the system output, so choose your headphones there.';
  const warn = pfOutputWarning();
  const box = pfPlayEl('advice');
  box.textContent = (warn || base) + note;
  box.classList.toggle('warn', !!warn);
}
async function pfApplySink() {
  if (!PF_CAN_ROUTE) return;
  const id = prefs.perform.outId || '';
  try { await Promise.all([pfPlay.audio.setSinkId(id), pfPlay.back.setSinkId(id)]); }
  catch {
    if (id) capSetStatus(`${prefs.perform.outLabel || 'The saved output'} isn’t connected — the track is on the system output.`);
  }
}
async function pfLoadOutputs() {
  const sel = pfPlayEl('out');
  sel.disabled = !PF_CAN_ROUTE;
  let outs = [];
  try {
    outs = (await navigator.mediaDevices.enumerateDevices())
      .filter((d) => d.kind === 'audiooutput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications');
  } catch { /* no device list here */ }
  const want = prefs.perform.outId || '';
  let html = '<option value="">System default</option>';
  outs.forEach((d, i) => { html += `<option value="${capAttr(d.deviceId)}">${escapeHtml(d.label || 'Output ' + (i + 1))}</option>`; });
  if (want && !outs.some((d) => d.deviceId === want)) {
    html += `<option value="${capAttr(want)}">${escapeHtml(prefs.perform.outLabel || 'Saved output')} (not connected)</option>`;
  }
  sel.innerHTML = html;
  sel.value = want;
  pfPaintAdvice();
}
if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
  navigator.mediaDevices.addEventListener('devicechange', () => { if (perf.open) { void pfLoadOutputs(); void pfApplySink(); void capLoadDevices(); } });
}

document.querySelectorAll('#pf-rec .pf-mode').forEach((b) => b.addEventListener('click', (e) => {
  void pfSetMode(b.dataset.mode);
  e.currentTarget.blur();
}));
capEl('pf-rec').dataset.mode = pfMode(); // painted in full when performance mode opens
capEl('pf-rec-hear').addEventListener('click', async () => {
  const id = pfPlay.hearId;
  pfStatus('');
  if (!id || cap.on) return;
  await pfSetMode('listen', id);
  pfPlayToggle();
});
pfPlayEl('with').addEventListener('change', (e) => {
  pfPlay.review = e.target.checked;
  prefs.perform.review = pfPlay.review;
  savePrefs();
  pfApplyVol();
  pfBackSync(true);
  pfPlayPaint();
  e.target.blur();
});
// The dock wraps to two rows on a narrow screen; the chart leaves it that much
// room, so tell it how tall the dock is and re-fit when that changes.
if (typeof ResizeObserver !== 'undefined') {
  let dockH = 0;
  new ResizeObserver(() => {
    const h = Math.round(capEl('pf-rec').getBoundingClientRect().height);
    if (!h || h === dockH) return;
    dockH = h;
    pf.overlay.style.setProperty('--pf-dock-h', h + 'px');
    if (!perf.open) return;
    applyPerfLayout();
    if (prefs.perform.autoFit) perfAutoFit();
  }).observe(capEl('pf-rec'));
}
pfPlayEl('setup-btn').addEventListener('click', (e) => {
  const box = capEl('pf-play-setup');
  box.hidden = !box.hidden;
  e.currentTarget.setAttribute('aria-expanded', box.hidden ? 'false' : 'true');
  e.currentTarget.classList.toggle('on', !box.hidden);
  capEl('pf-rec').classList.toggle('setup-open', !box.hidden); // an open panel never dims
  if (!box.hidden) { void pfLoadOutputs(); void capLoadDevices(); }
  e.currentTarget.blur();
});
pfPlayEl('out').addEventListener('change', (e) => {
  prefs.perform.outId = e.target.value || null;
  prefs.perform.outLabel = e.target.value && e.target.selectedOptions[0] ? e.target.selectedOptions[0].textContent : '';
  savePrefs();
  void pfApplySink();
  pfPaintAdvice();
  e.target.blur();
});
pfPlayEl('balance').value = Math.round((typeof prefs.perform.balance === 'number' ? prefs.perform.balance : 0.5) * 100);
pfPlayEl('balance').addEventListener('input', (e) => { prefs.perform.balance = e.target.value / 100; pfApplyVol(); });
pfPlayEl('balance').addEventListener('change', (e) => { savePrefs(); e.target.blur(); });
pfPlayEl('count').checked = prefs.perform.countIn !== false;
pfPlayEl('count').addEventListener('change', (e) => { prefs.perform.countIn = e.target.checked; savePrefs(); e.target.blur(); });
const pfTrimPaint = () => { pfPlayEl('trim-num').textContent = `${prefs.perform.trimMs || 0} ms earlier`; };
pfPlayEl('trim').value = prefs.perform.trimMs || 0;
pfTrimPaint();
pfPlayEl('trim').addEventListener('input', (e) => { prefs.perform.trimMs = Number(e.target.value); pfTrimPaint(); pfBackSync(true); });
pfPlayEl('trim').addEventListener('change', (e) => { savePrefs(); e.target.blur(); });

pfPlay.audio.loop = !!prefs.perform.loop;
pfApplyVol();
void pfApplySink();
pfPlayEl('vol').value = Math.round(pfPlay.master * 100);
// Arrow keys and Space turn pages here, so nothing in the strip keeps focus.
pfPlayEl('track').addEventListener('change', (e) => { void pfPlayLoad(e.target.value || null); e.target.blur(); });
pfPlayEl('toggle').addEventListener('click', (e) => { pfPlayToggle(); e.currentTarget.blur(); });
pfPlayEl('restart').addEventListener('click', (e) => { pfPlayRestart(); e.currentTarget.blur(); });
pfPlayEl('loop').addEventListener('click', (e) => {
  pfPlay.audio.loop = !pfPlay.audio.loop;
  prefs.perform.loop = pfPlay.audio.loop;
  savePrefs();
  pfPlayPaint();
  e.currentTarget.blur();
});
pfPlayEl('seek').addEventListener('input', (e) => {
  pfPlay.dragging = true;
  const dur = pfPlayDuration();
  pfPlayEl('time').textContent = `${capFmtTime(e.target.value / 1000 * dur * 1000)} / ${capFmtTime(dur * 1000)}`;
});
pfPlayEl('seek').addEventListener('change', (e) => {
  const dur = pfPlayDuration();
  if (dur) pfPlay.audio.currentTime = e.target.value / 1000 * dur;
  pfPlay.dragging = false;
  pfPlayPaint();
  e.target.blur();
});
pfPlayEl('vol').addEventListener('input', (e) => { pfPlay.master = e.target.value / 100; pfApplyVol(); });
pfPlayEl('vol').addEventListener('change', (e) => {
  prefs.perform.vol = e.target.value / 100;
  savePrefs();
  e.target.blur();
});

// ---- Phone performance auto-scroll ----------------------------------------
// Scrolls the lyric column at a steady px/second so hands stay on the guitar.
// Fractional pixels are accumulated so slow speeds still move smoothly.
const pfScroll = { on: false, raf: null, last: 0, carry: 0 };

function paintScrollBtn() {
  const b = document.getElementById('pf-scroll-play');
  if (b) b.innerHTML = pfScroll.on ? '&#10074;&#10074;' : '&#9654;'; // pause : play
}

function stopPfScroll() {
  pfScroll.on = false;
  if (pfScroll.raf) cancelAnimationFrame(pfScroll.raf);
  pfScroll.raf = null;
  paintScrollBtn();
}

function startPfScroll() {
  if (pfScroll.on) return;
  pfScroll.on = true;
  pfScroll.last = performance.now();
  pfScroll.carry = 0;
  paintScrollBtn();
  const step = (now) => {
    if (!pfScroll.on) return;
    const dt = (now - pfScroll.last) / 1000;
    pfScroll.last = now;
    pfScroll.carry += (prefs.perform.scrollSpeed || 30) * dt;
    const whole = Math.floor(pfScroll.carry);
    if (whole > 0) {
      pfScroll.carry -= whole;
      const v = pf.viewport;
      v.scrollTop += whole;
      if (v.scrollTop + v.clientHeight >= v.scrollHeight - 1) { stopPfScroll(); return; } // hit the end
    }
    pfScroll.raf = requestAnimationFrame(step);
  };
  pfScroll.raf = requestAnimationFrame(step);
}

function setScrollSpeed(d) {
  const cur = prefs.perform.scrollSpeed || 30;
  prefs.perform.scrollSpeed = Math.max(5, Math.min(200, cur + d));
  document.getElementById('pf-scroll-speed').textContent = prefs.perform.scrollSpeed;
  savePrefs();
}

document.getElementById('pf-scroll-play').addEventListener('click', () => (pfScroll.on ? stopPfScroll() : startPfScroll()));
document.getElementById('pf-scroll-slower').addEventListener('click', () => setScrollSpeed(-5));
document.getElementById('pf-scroll-faster').addEventListener('click', () => setScrollSpeed(5));

document.getElementById('pf-exit').addEventListener('click', closePerform);
document.getElementById('pf-auto').addEventListener('click', () => (perf.auto ? stopAuto() : startAuto()));
document.getElementById('pf-auto-slower').addEventListener('click', () => setAutoSecs(5));
document.getElementById('pf-auto-faster').addEventListener('click', () => setAutoSecs(-5));
document.getElementById('pf-col-up').addEventListener('click', () => setPerfCols(1));
document.getElementById('pf-col-down').addEventListener('click', () => setPerfCols(-1));
document.getElementById('pf-font-up').addEventListener('click', () => setPerfFont(1));
document.getElementById('pf-font-down').addEventListener('click', () => setPerfFont(-1));
document.getElementById('pf-fit').addEventListener('click', () => setPerfAutoFit(!prefs.perform.autoFit));
document.getElementById('pf-prev-song').addEventListener('click', () => perfChangeSong(-1));
document.getElementById('pf-next-song').addEventListener('click', () => perfChangeSong(1));
function setPerfPanel(k, on) {
  prefs.perform.panels[k] = on;
  savePrefs();
  syncPerfToggles();
  applyPerfPanels();
  if (prefs.perform.autoFit) perfAutoFit(); // panels changed the room to fit into
}
pf.bar.querySelectorAll('.pf-toggle[data-panel]').forEach((b) => b.addEventListener('click', () => {
  setPerfPanel(b.dataset.panel, !prefs.perform.panels[b.dataset.panel]);
}));
// The panels are lifted out of the preview while performing, so its fold
// listener no longer sees them; the strip handles its own folds and Hide.
pf.panels.addEventListener('click', (e) => {
  const hide = e.target.closest('.pf-panel-hide');
  if (hide) { setPerfPanel(hide.dataset.hide, false); return; }
  if (!onFoldClick(e)) return;
  applyPerfLayout(); // a fold changes the height left for the chart
  if (prefs.perform.autoFit) perfAutoFit();
});
// Re-fitting is a burst of measurements, so let a drag settle before redoing it.
let pfResizeTimer = null;
window.addEventListener('resize', () => {
  if (!perf.open) return;
  applyPerfLayout();
  if (!prefs.perform.autoFit || pfPhone()) return;
  clearTimeout(pfResizeTimer);
  pfResizeTimer = setTimeout(() => { if (perf.open) perfAutoFit(); }, 150);
});

// ---- Metronome -------------------------------------------------------------
// Clicks are scheduled a little ahead on the Web Audio clock so the tempo stays
// steady regardless of JS timer jitter.
// A 16th-note step sequencer: each step is a 16th note, so `steps` = beats × 4
// (16 = one 4/4 bar). Any step count works, for odd meters (e.g. 14 = 7/8).
const DRUMS = [
  { id: 'kick', label: 'Kick' },
  { id: 'snare', label: 'Snare' },
  { id: 'hihat', label: 'Hi-hat' },
  { id: 'tom', label: 'Tom' },
  { id: 'crash', label: 'Crash' },
];
const metro = {
  ctx: null, on: false, bpm: 100, steps: 16, clickEvery: 4, step: 0, next: 0, timer: null, taps: [],
  click: true, noiseBuf: null, pattern: null,
};

function newPattern(steps) { return DRUMS.map(() => new Array(steps).fill(false)); }

// A basic starter beat: kick on beats 1 & 3, snare on 2 & 4, hats on eighths.
function defaultGroove(steps) {
  const p = newPattern(steps);
  for (let s = 0; s < steps; s++) {
    if (s % 8 === 0) p[0][s] = true;      // kick
    if (s % 8 === 4) p[1][s] = true;      // snare
    if (s % 2 === 0) p[2][s] = true;      // hi-hat
  }
  return p;
}

function saveMetro() {
  prefs.metro = { bpm: metro.bpm, steps: metro.steps, click: metro.click, pattern: metro.pattern };
  savePrefs();
}

// ---- Synthesized drum voices (Web Audio) ----
function noiseSource() {
  const ctx = metro.ctx;
  if (!metro.noiseBuf) {
    const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    metro.noiseBuf = buf;
  }
  const src = ctx.createBufferSource();
  src.buffer = metro.noiseBuf;
  return src;
}
function drumEnv(t, peak, decay) {
  const g = metro.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  return g;
}
function drumKick(t) {
  const ctx = metro.ctx, o = ctx.createOscillator();
  o.frequency.setValueAtTime(160, t);
  o.frequency.exponentialRampToValueAtTime(50, t + 0.11);
  const g = drumEnv(t, 1.0, 0.18);
  o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + 0.2);
}
function drumSnare(t) {
  const ctx = metro.ctx;
  const n = noiseSource(), nf = ctx.createBiquadFilter();
  nf.type = 'highpass'; nf.frequency.value = 1200;
  const ng = drumEnv(t, 0.7, 0.14);
  n.connect(nf); nf.connect(ng); ng.connect(ctx.destination);
  const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 190;
  const og = drumEnv(t, 0.5, 0.1);
  o.connect(og); og.connect(ctx.destination);
  n.start(t); n.stop(t + 0.15); o.start(t); o.stop(t + 0.11);
}
function drumHihat(t) {
  const ctx = metro.ctx;
  const n = noiseSource(), nf = ctx.createBiquadFilter();
  nf.type = 'highpass'; nf.frequency.value = 7000;
  const ng = drumEnv(t, 0.35, 0.05);
  n.connect(nf); nf.connect(ng); ng.connect(ctx.destination);
  n.start(t); n.stop(t + 0.07);
}
function drumTom(t) {
  const ctx = metro.ctx, o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(180, t);
  o.frequency.exponentialRampToValueAtTime(90, t + 0.18);
  const g = drumEnv(t, 0.8, 0.25);
  o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + 0.3);
}
function drumCrash(t) {
  const ctx = metro.ctx;
  const n = noiseSource(), nf = ctx.createBiquadFilter();
  nf.type = 'highpass'; nf.frequency.value = 5000;
  const ng = drumEnv(t, 0.5, 0.8);
  n.connect(nf); nf.connect(ng); ng.connect(ctx.destination);
  n.start(t); n.stop(t + 1.0);
}
const DRUM_FN = { kick: drumKick, snare: drumSnare, hihat: drumHihat, tom: drumTom, crash: drumCrash };

// A soft click on the beat (every 4 steps) when Click is on.
function metroClick(t, accent) {
  const ctx = metro.ctx, osc = ctx.createOscillator(), g = ctx.createGain();
  osc.frequency.value = accent ? 1600 : 1000;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(accent ? 0.35 : 0.2, t + 0.001);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
  osc.connect(g); g.connect(ctx.destination); osc.start(t); osc.stop(t + 0.05);
}

function metroHighlight(step) {
  if (!metro.on) return;
  document.querySelectorAll('#dm-grid .dm-cells').forEach((lane) => {
    lane.querySelectorAll('.dm-cell').forEach((c, i) => c.classList.toggle('playing', i === step));
  });
}

function metroSchedule() {
  const ctx = metro.ctx;
  const stepDur = 15 / metro.bpm; // 16th note = (60/bpm)/4
  while (metro.next < ctx.currentTime + 0.12) {
    const step = metro.step, when = metro.next;
    DRUMS.forEach((d, r) => { if (metro.pattern[r][step]) DRUM_FN[d.id](when); });
    if (metro.click && step % metro.clickEvery === 0) metroClick(when, step === 0);
    setTimeout(() => metroHighlight(step), Math.max(0, (when - ctx.currentTime) * 1000));
    metro.step = (step + 1) % metro.steps;
    metro.next += stepDur;
  }
  metro.timer = setTimeout(metroSchedule, 20);
}

function renderDrumGrid() {
  const grid = document.getElementById('dm-grid');
  grid.innerHTML = DRUMS.map((d, r) => {
    let cells = '';
    for (let s = 0; s < metro.steps; s++) {
      cells += `<button class="dm-cell${metro.pattern[r][s] ? ' on' : ''}${s % metro.clickEvery === 0 ? ' beat' : ''}" data-r="${r}" data-s="${s}"></button>`;
    }
    return `<div class="dm-lane"><span class="dm-lane-label">${d.label}</span><div class="dm-cells">${cells}</div></div>`;
  }).join('');
  grid.querySelectorAll('.dm-cell').forEach((c) => c.addEventListener('click', () => {
    const r = +c.dataset.r, s = +c.dataset.s;
    metro.pattern[r][s] = !metro.pattern[r][s];
    c.classList.toggle('on', metro.pattern[r][s]);
    saveMetro();
  }));
}

function setSteps(n) {
  n = Math.max(4, Math.min(32, n));
  metro.pattern = metro.pattern.map((lane) => {
    const nl = new Array(n).fill(false);
    for (let i = 0; i < Math.min(n, lane.length); i++) nl[i] = lane[i];
    return nl;
  });
  metro.steps = n;
  if (metro.step >= n) metro.step = 0;
  document.getElementById('dm-steps').textContent = n;
  renderDrumGrid();
  saveMetro();
}

function metroStart() {
  if (metro.on) return;
  if (!metro.ctx) metro.ctx = new (window.AudioContext || window.webkitAudioContext)();
  metro.ctx.resume();
  metro.on = true;
  metro.step = 0;
  metro.next = metro.ctx.currentTime + 0.06;
  const b = document.getElementById('metro-toggle');
  b.textContent = 'Stop'; b.classList.add('on');
  metroSchedule();
}
function metroStop() {
  metro.on = false;
  clearTimeout(metro.timer);
  const b = document.getElementById('metro-toggle');
  b.textContent = 'Start'; b.classList.remove('on');
  document.querySelectorAll('#dm-grid .dm-cell.playing').forEach((c) => c.classList.remove('playing'));
}
function setBpm(v) {
  metro.bpm = Math.max(40, Math.min(240, Math.round(v)));
  document.getElementById('metro-bpm').textContent = metro.bpm;
  document.getElementById('metro-slider').value = metro.bpm;
  saveMetro();
}

// ---- Tuner (microphone + autocorrelation) ----------------------------------
// Readings are measured against the strings of the chosen tuning, not against
// the nearest chromatic note: half a semitone flat on the low E is "tighten the
// 6th string", not "you played a D#, which is nicely in tune".
const tuner = {
  ctx: null, stream: null, analyser: null, buf: null, raf: null, on: false, preset: 'standard',
  decim: 1,        // sample thinning for the current tuning (see tunerAnalysisFor)
  pinned: null,    // string index the user picked by hand, or null to auto-pick
  hist: [],        // recent cent readings, for the median smoother
  lastTarget: null,// which string those readings belong to
  done: new Set(), // strings brought in tune since Start, for the ✓ marks
  lastHeard: 0,    // timestamp of the last usable pitch
};

// The green band on the meter covers exactly this, so "needle in the green" and
// the words underneath always agree.
const TUNE_IN_CENTS = 5;
const CENTS_WINDOW = 5;      // frames in the median smoother
const IDLE_MS = 1500;        // silence before the readout dims and asks for a note
// Locking to a string is a statement of intent, so it's honoured a long way
// out: a slack new string can sit a couple of tones flat, and on a ukulele —
// whose g and A are only 200¢ apart — a flat g lands right on top of the E.
// Refusing to read it there leaves you with no way to tune that string at all.
// Past a fifth it really is a different string, so the tuner says so.
const PIN_GIVE_UP_CENTS = 700;
// Past half a semitone the note you're on has a different name from the one
// you're aiming at, and naming it turns a big number into a landmark: it's the
// difference between "500¢ sharp" and "you're on the A string".
const LANDMARK_CENTS = 60;
// The meter spans a full semitone either way, so a string that's badly out looks
// badly out instead of pegging at the end of a ±50¢ scale.
const METER_RANGE = 100;

// Tuning presets: each is a list of target strings in string order — thickest
// (highest-numbered) first — as [note+octave, cent offset]. That's also low →
// high everywhere except a re-entrant ukulele, whose 4th string sits on top.
// The offset sweetens the target away from equal temperament (0 = standard
// pitch). `inst` groups them in the picker; only guitar tunings are offered as
// a song's tuning, since that's the instrument a chart's shapes are written for.
const TUNER_PRESETS = {
  standard: { name: 'Standard (EADGBE)', inst: 'Guitar', strings: [['E2', 0], ['A2', 0], ['D3', 0], ['G3', 0], ['B3', 0], ['E4', 0]] },
  dropD: { name: 'Drop D (DADGBE)', inst: 'Guitar', strings: [['D2', 0], ['A2', 0], ['D3', 0], ['G3', 0], ['B3', 0], ['E4', 0]] },
  dadgad: { name: 'DADGAD', inst: 'Guitar', strings: [['D2', 0], ['A2', 0], ['D3', 0], ['G3', 0], ['A3', 0], ['D4', 0]] },
  jamesTaylor: { name: 'James Taylor (sweetened)', inst: 'Guitar', strings: [['E2', -12], ['A2', -10], ['D3', -8], ['G3', -4], ['B3', -6], ['E4', -3]] },
  bass: { name: 'Standard (EADG)', inst: 'Bass', strings: [['E1', 0], ['A1', 0], ['D2', 0], ['G2', 0]] },
  bass5: { name: '5-string (BEADG)', inst: 'Bass', strings: [['B0', 0], ['E1', 0], ['A1', 0], ['D2', 0], ['G2', 0]] },
  bassDropD: { name: 'Drop D (DADG)', inst: 'Bass', strings: [['D1', 0], ['A1', 0], ['D2', 0], ['G2', 0]] },
  mandolin: { name: 'Standard (GDAE)', inst: 'Mandolin', strings: [['G3', 0], ['D4', 0], ['A4', 0], ['E5', 0]] },
  mandolinCrossG: { name: 'Cross G (GDGD)', inst: 'Mandolin', strings: [['G3', 0], ['D4', 0], ['G4', 0], ['D5', 0]] },
  ukeC: { name: 'Standard C (gCEA, re-entrant)', inst: 'Ukulele', strings: [['G4', 0], ['C4', 0], ['E4', 0], ['A4', 0]] },
  ukeLowG: { name: 'Low G (GCEA)', inst: 'Ukulele', strings: [['G3', 0], ['C4', 0], ['E4', 0], ['A4', 0]] },
  ukeBaritone: { name: 'Baritone (DGBE)', inst: 'Ukulele', strings: [['D3', 0], ['G3', 0], ['B3', 0], ['E4', 0]] },
  // Lap steel: these are also the tunings its chord charts and fret map offer.
  // `bars` names the chords a straight bar gives at the nut, which the fret
  // map carries up the neck.
  lapC6: { name: 'C6 (C E G A C E)', inst: 'Lap steel', bars: ['C', 'Am'], strings: [['C3', 0], ['E3', 0], ['G3', 0], ['A3', 0], ['C4', 0], ['E4', 0]] },
  lapA6: { name: 'A6 (C# E F# A C# E)', inst: 'Lap steel', bars: ['A', 'F#m'], strings: [['C#3', 0], ['E3', 0], ['F#3', 0], ['A3', 0], ['C#4', 0], ['E4', 0]] },
  lapOpenG: { name: 'Open G, Dobro (G B D G B D)', inst: 'Lap steel', bars: ['G'], strings: [['G2', 0], ['B2', 0], ['D3', 0], ['G3', 0], ['B3', 0], ['D4', 0]] },
  lapOpenGLow: { name: 'Open G, low bass (D G D G B D)', inst: 'Lap steel', bars: ['G'], strings: [['D2', 0], ['G2', 0], ['D3', 0], ['G3', 0], ['B3', 0], ['D4', 0]] },
  lapOpenD: { name: 'Open D (D A D F# A D)', inst: 'Lap steel', bars: ['D'], strings: [['D2', 0], ['A2', 0], ['D3', 0], ['F#3', 0], ['A3', 0], ['D4', 0]] },
  lapOpenE: { name: 'Open E (E B E G# B E)', inst: 'Lap steel', bars: ['E'], strings: [['E2', 0], ['B2', 0], ['E3', 0], ['G#3', 0], ['B3', 0], ['E4', 0]] },
  lapE7: { name: 'E7 (B D E G# B E)', inst: 'Lap steel', bars: ['E7'], strings: [['B2', 0], ['D3', 0], ['E3', 0], ['G#3', 0], ['B3', 0], ['E4', 0]] },
  lapE13: { name: 'E13 (B D E G# C# E)', inst: 'Lap steel', bars: ['E7', 'C#m'], strings: [['B2', 0], ['D3', 0], ['E3', 0], ['G#3', 0], ['C#4', 0], ['E4', 0]] },
};

// Autocorrelation pitch detector. Returns frequency in Hz, or -1 if unclear.
// `decim` averages groups of samples first: a low string needs a long window to
// hold two periods (a 41 Hz bass E needs 50 ms for one), but autocorrelation
// costs O(n²), so the long window is thinned back to a workable length before
// the search. Averaging also rolls off the highs, which a bass note doesn't need.
function detectPitch(input, rate, decim = 1) {
  let buf = input, sampleRate = rate;
  if (decim > 1) {
    const out = new Float32Array(Math.floor(input.length / decim));
    for (let i = 0; i < out.length; i++) {
      let sum = 0;
      for (let j = 0; j < decim; j++) sum += input[i * decim + j];
      out[i] = sum / decim;
    }
    buf = out;
    sampleRate = rate / decim;
  }
  const SIZE = buf.length;
  let rms = 0;
  for (let i = 0; i < SIZE; i++) rms += buf[i] * buf[i];
  if (Math.sqrt(rms / SIZE) < 0.01) return -1; // too quiet
  let r1 = 0, r2 = SIZE - 1;
  const thres = 0.2;
  for (let i = 0; i < SIZE / 2; i++) if (Math.abs(buf[i]) < thres) { r1 = i; break; }
  for (let i = 1; i < SIZE / 2; i++) if (Math.abs(buf[SIZE - i]) < thres) { r2 = SIZE - i; break; }
  const b = buf.slice(r1, r2);
  const n = b.length;
  if (n < 2) return -1;
  const c = new Array(n).fill(0);
  for (let lag = 0; lag < n; lag++) for (let i = 0; i < n - lag; i++) c[lag] += b[i] * b[i + lag];
  let d = 0; while (d < n - 1 && c[d] > c[d + 1]) d++;
  let maxval = -1, maxpos = -1;
  for (let i = d; i < n; i++) if (c[i] > maxval) { maxval = c[i]; maxpos = i; }
  let T0 = maxpos;
  if (T0 <= 0) return -1;
  const x1 = c[T0 - 1] || 0, x2 = c[T0], x3 = c[T0 + 1] || 0;
  const a = (x1 + x3 - 2 * x2) / 2, bb = (x3 - x1) / 2;
  if (a) T0 = T0 - bb / (2 * a);
  return sampleRate / T0;
}

const NOTE_NAMES_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
function freqToNote(freq) {
  const midi = 69 + 12 * Math.log2(freq / 440);
  const rounded = Math.round(midi);
  return {
    name: NOTE_NAMES_SHARP[((rounded % 12) + 12) % 12],
    octave: Math.floor(rounded / 12) - 1,
    cents: Math.round((midi - rounded) * 100),
  };
}

// "E2" → 40 (MIDI note number), or null if it doesn't parse.
function noteToMidi(spec) {
  const m = /^([A-G]#?)(-?\d+)$/.exec(spec);
  return m ? NOTE_NAMES_SHARP.indexOf(m[1]) + 12 * (Number(m[2]) + 1) : null;
}

// "E2" → 82.41 Hz.
function noteToFreq(spec) {
  const midi = noteToMidi(spec);
  return midi === null ? 0 : 440 * Math.pow(2, (midi - 69) / 12);
}

// How much signal this tuning needs. Bass fundamentals are too slow for the
// window a guitar gets by with, so those presets listen four times as long and
// decimate to keep the search the same size. Everything from a guitar upwards
// keeps the short window, which stays responsive.
function tunerAnalysisFor(preset) {
  const lowest = Math.min(...TUNER_PRESETS[preset].strings.map(([note]) => noteToFreq(note)));
  return lowest < 70 ? { fftSize: 8192, decim: 4 } : { fftSize: 2048, decim: 1 };
}

// The current tuning's target pitches in string order, with any sweetening
// applied. Strings are numbered the way a player counts them: the thickest
// string is the 6th on a guitar, the 4th on a bass, mandolin or ukulele.
let tunerTargetCache = { preset: null, list: [] };
function tunerTargets() {
  if (tunerTargetCache.preset !== tuner.preset) {
    const strings = TUNER_PRESETS[tuner.preset].strings;
    tunerTargetCache = {
      preset: tuner.preset,
      list: strings.map(([note, offset], i) => ({
        i,
        note,
        label: note.replace(/[0-9]/g, ''),
        number: strings.length - i,
        offset,
        hz: noteToFreq(note) * Math.pow(2, offset / 1200),
      })),
    };
  }
  return tunerTargetCache.list;
}

function centsFrom(freq, targetHz) { return 1200 * Math.log2(freq / targetHz); }

// A plucked string's fundamental can be weaker than the harmonics above it —
// badly so for a bass through a laptop mic, which barely reproduces 41 Hz at
// all. The detector then reports an octave or a twelfth up, and measuring that
// against the nearest target lands on the wrong string entirely. So every
// target is also compared against the reading divided by 2, 3 and 4.
const MAX_HARMONIC = 4;
// A harmonic only counts if it lands near the target: a D string is a whole
// tone off the E string's octave, and calling that "the E string, 200¢ flat"
// would send you to the wrong peg. Out past this it stays a wrong-string reading.
const HARMONIC_LOCK = 120;
// Cents of doubt added per harmonic step, to break ties in favour of the
// fundamental — a plain E4 is the 1st string, not the 6th string's 4th harmonic.
const HARMONIC_PENALTY = 15;

// How far this reading is from one target, allowing for the detector having
// locked onto a harmonic. `score` ranks candidates; `cents` is what's shown.
function centsToTarget(freq, target) {
  const cents = centsFrom(freq, target.hz);
  let best = { cents, score: Math.abs(cents) };
  for (let h = 2; h <= MAX_HARMONIC; h++) {
    const c = centsFrom(freq / h, target.hz);
    if (Math.abs(c) > HARMONIC_LOCK) continue;
    const score = Math.abs(c) + (h - 1) * HARMONIC_PENALTY;
    if (score < best.score) best = { cents: c, score };
  }
  return best;
}

// The string this reading is measured against: the pinned one if you've picked
// one, else whichever target is closest right now. Re-read every frame, so the
// tuner always follows whatever you're actually playing.
function tunerTargetFor(freq) {
  const list = tunerTargets();
  if (tuner.pinned != null && list[tuner.pinned]) {
    const t = list[tuner.pinned];
    return { t, ...centsToTarget(freq, t) };
  }
  let best = null;
  for (const t of list) {
    const m = centsToTarget(freq, t);
    if (!best || m.score < best.score) best = { t, ...m };
  }
  return best;
}

// Where a reading sits on the meter, as a percentage across it.
function meterPos(cents) {
  return 50 + Math.max(-METER_RANGE, Math.min(METER_RANGE, cents)) / METER_RANGE * 50;
}

// Forget the current reading, so the next note heard starts a fresh average.
function resetTunerReading() {
  tuner.hist.length = 0;
  tuner.lastTarget = null;
}

// A median over the last few frames: one bad autocorrelation frame can't yank
// the reading, and the number stops flickering between neighbouring values.
function smoothCents(c) {
  tuner.hist.push(c);
  if (tuner.hist.length > CENTS_WINDOW) tuner.hist.shift();
  return [...tuner.hist].sort((a, b) => a - b)[tuner.hist.length >> 1];
}

// The single source of the verdict: the number, the flat/sharp word and the
// instruction all come from here, so they can never contradict each other.
function tuneAdvice(cents) {
  const off = Math.round(cents);
  if (Math.abs(off) <= TUNE_IN_CENTS) return { inTune: true, text: 'In tune — hold it' };
  const flat = off < 0;
  const amount = Math.abs(off);
  const how = amount > 40 ? ' a lot' : amount > 15 ? '' : ' a touch';
  return {
    inTune: false,
    text: `${flat ? 'Tighten' : 'Loosen'}${how} — ${amount}¢ ${flat ? 'flat' : 'sharp'}`,
  };
}

async function tunerStart() {
  const adviceEl = document.getElementById('tuner-advice');
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    adviceEl.textContent = 'Microphone not available in this browser.';
    return;
  }
  // The permission prompt can sit there for a while; say what we're waiting on
  // rather than leaving the last reading up as if it were live.
  adviceEl.textContent = 'Waiting for the microphone…';
  adviceEl.className = 'tuner-advice';
  try {
    tuner.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  } catch {
    adviceEl.textContent = 'Microphone access was denied.';
    return;
  }
  tuner.ctx = new (window.AudioContext || window.webkitAudioContext)();
  const src = tuner.ctx.createMediaStreamSource(tuner.stream);
  tuner.analyser = tuner.ctx.createAnalyser();
  applyTunerAnalysis();
  src.connect(tuner.analyser);
  tuner.on = true;
  resetTunerReading();
  tuner.done.clear();
  tuner.lastHeard = 0;
  const b = document.getElementById('tuner-toggle');
  b.textContent = 'Stop'; b.classList.add('on');
  adviceEl.textContent = 'Play one string';
  adviceEl.className = 'tuner-advice';
  paintTunerStrings();
  tunerLoop();
}
// Point the analyser at what the current tuning needs. Safe to call while
// running, so switching to a bass mid-session widens the window straight away.
function applyTunerAnalysis() {
  const a = tunerAnalysisFor(tuner.preset);
  tuner.decim = a.decim;
  if (!tuner.analyser) return;
  tuner.analyser.fftSize = a.fftSize;
  tuner.buf = new Float32Array(a.fftSize);
}
function tunerLoop() {
  if (!tuner.on) return;
  tuner.analyser.getFloatTimeDomainData(tuner.buf);
  updateTuner(detectPitch(tuner.buf, tuner.ctx.sampleRate, tuner.decim));
  tuner.raf = requestAnimationFrame(tunerLoop);
}
function updateTuner(freq) {
  const noteEl = document.getElementById('tuner-note');
  const freqEl = document.getElementById('tuner-freq');
  const adviceEl = document.getElementById('tuner-advice');
  const readout = document.getElementById('tuner-readout');
  const needle = document.getElementById('tuner-needle');

  if (freq < 25 || freq > 5000) {
    // Notes decay, so hold the last reading for a moment — you need to look at
    // the peg, not the screen — then fall back to the prompt.
    if (performance.now() - tuner.lastHeard > IDLE_MS) {
      readout.classList.add('idle');
      resetTunerReading();
      adviceEl.textContent = tuner.pinned != null
        ? `Play the ${tunerTargets()[tuner.pinned].number}${ordSuffix(tunerTargets()[tuner.pinned].number)} string`
        : 'Play one string';
      adviceEl.className = 'tuner-advice';
      setMeterOffscale(0);
    }
    return;
  }

  tuner.lastHeard = performance.now();
  readout.classList.remove('idle');
  const { t, cents } = tunerTargetFor(freq);
  // A new string starts a new average — otherwise the old string's readings drag
  // the first frames of the new one.
  if (tuner.lastTarget !== t.i) { tuner.hist.length = 0; tuner.lastTarget = t.i; }
  const smoothed = smoothCents(cents);
  // Pinned to one string and hearing something a fifth away: that's a different
  // string, not a mistuned one. Name the string to play instead. Anything short
  // of that is read as the pinned string, however far out it is — see
  // PIN_GIVE_UP_CENTS.
  const wrongString = tuner.pinned != null && Math.abs(smoothed) > PIN_GIVE_UP_CENTS;
  const advice = wrongString
    ? { inTune: false, text: `Play the ${t.number}${ordSuffix(t.number)} string` }
    : tuneAdvice(smoothed);
  if (advice.inTune) tuner.done.add(t.i);

  // Where you are now, named, once you're far enough out that it isn't the note
  // you're aiming at. Suppressed near the target, where it would just repeat the
  // target's own name, and when a harmonic was matched, where the note heard is
  // an octave up from the string that's actually in tune.
  const heard = freqToNote(freq);
  const landmark = Math.abs(smoothed) > LANDMARK_CENTS && `${heard.name}${heard.octave}` !== t.note
    ? ` <span class="tf-heard">(${heard.name}${heard.octave})</span>` : '';

  noteEl.textContent = t.label + ' · ' + t.number + ordSuffix(t.number);
  freqEl.innerHTML = `${freq.toFixed(1)} Hz${landmark} <span class="tf-arrow">→</span> <b>${t.hz.toFixed(2)} Hz</b>` +
    (t.offset ? ` <span class="tf-sweet">(${t.offset > 0 ? '+' : ''}${t.offset}¢ sweetened)</span>` : '');
  adviceEl.textContent = advice.text;
  adviceEl.className = 'tuner-advice ' +
    (wrongString ? '' : advice.inTune ? 'is-in-tune' : smoothed < 0 ? 'is-flat' : 'is-sharp');
  needle.style.left = meterPos(smoothed) + '%';
  needle.classList.toggle('in-tune', advice.inTune);
  noteEl.classList.toggle('in-tune', advice.inTune);
  // Further out than the meter can draw: point the way rather than just pegging.
  setMeterOffscale(Math.abs(smoothed) > METER_RANGE ? Math.sign(smoothed) : 0);
  paintTunerStrings(t.i, advice.inTune);
}

// -1 = off the flat end, +1 = off the sharp end, 0 = on the scale.
function setMeterOffscale(dir) {
  document.getElementById('tuner-off-flat').classList.toggle('show', dir < 0);
  document.getElementById('tuner-off-sharp').classList.toggle('show', dir > 0);
}

function ordSuffix(n) { return n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'; }
function tunerStop() {
  tuner.on = false;
  if (tuner.raf) cancelAnimationFrame(tuner.raf);
  if (tuner.stream) tuner.stream.getTracks().forEach((t) => t.stop());
  if (tuner.ctx) tuner.ctx.close();
  tuner.ctx = null;
  const b = document.getElementById('tuner-toggle');
  b.textContent = 'Start'; b.classList.remove('on');
  resetTunerReading();
  tuner.done.clear();
  const noteEl = document.getElementById('tuner-note');
  noteEl.textContent = '—';
  noteEl.classList.remove('in-tune');
  document.getElementById('tuner-freq').textContent = 'Play one string';
  document.getElementById('tuner-readout').classList.remove('idle');
  const adviceEl = document.getElementById('tuner-advice');
  adviceEl.textContent = 'Press Start, then play one string.';
  adviceEl.className = 'tuner-advice';
  document.getElementById('tuner-needle').style.left = '50%';
  document.getElementById('tuner-needle').classList.remove('in-tune');
  setMeterOffscale(0);
  paintTunerStrings();
}

// ---- Capture (record takes from an audio interface) ------------------------
// A jam throws off ideas faster than anyone writes them down, so recording has
// to be one key away and must never stop to ask a question. Takes land on the
// song that's open; with nothing open they go to an unfiled bin to sort later.

// Takes live in their own database rather than the `gtw` kv store, so adding
// this can't disturb the schema that holds the folder handles.
const TAKES_IDB = { name: 'gtw-takes', store: 'takes' };
function takesReq(fn) {
  return new Promise((resolve) => {
    const open = indexedDB.open(TAKES_IDB.name, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(TAKES_IDB.store, { keyPath: 'id' });
    open.onerror = () => resolve(null);
    open.onsuccess = () => { try { fn(open.result, resolve); } catch { resolve(null); } };
  });
}
function takesPut(rec) {
  return takesReq((db, resolve) => {
    const tx = db.transaction(TAKES_IDB.store, 'readwrite');
    tx.objectStore(TAKES_IDB.store).put(rec);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => resolve(false);
  });
}
function takesAll() {
  return takesReq((db, resolve) => {
    const r = db.transaction(TAKES_IDB.store).objectStore(TAKES_IDB.store).getAll();
    r.onsuccess = () => resolve(r.result || []);
    r.onerror = () => resolve([]);
  });
}
function takesDelete(id) {
  return takesReq((db, resolve) => {
    const tx = db.transaction(TAKES_IDB.store, 'readwrite');
    tx.objectStore(TAKES_IDB.store).delete(id);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => resolve(false);
  });
}

// The recorder runs off an AudioWorklet rather than MediaRecorder for WAV,
// because MediaRecorder has no uncompressed format. The worklet just hands
// every block to the main thread — the input buffers are recycled the moment
// process() returns, so they have to be copied.
const CAPTURE_WORKLET_SRC = `
class CaptureProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0];
    if (input && input.length) {
      const copy = [];
      for (let c = 0; c < input.length; c++) copy.push(new Float32Array(input[c]));
      this.port.postMessage(copy);
    }
    return true;
  }
}
registerProcessor('capture-processor', CaptureProcessor);
`;

const cap = {
  on: false, stream: null, ctx: null, src: null, node: null, analyser: null,
  recorder: null, chunks: [], pcm: [], frames: 0, channels: 2, rate: 48000,
  startedAt: 0, timer: null, levelRaf: null, songKey: null, songTitle: '',
  workletUrl: null, devicesLoaded: false,
};

function capEl(id) { return document.getElementById(id); }

// Interleave to 16-bit as blocks arrive: half the memory of keeping float32,
// and the conversion has to happen anyway.
function capPushPcm(chans) {
  const n = chans[0].length, ch = chans.length;
  const out = new Int16Array(n * ch);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++) {
      let v = chans[c][i];
      v = v < -1 ? -1 : v > 1 ? 1 : v;
      out[i * ch + c] = v < 0 ? v * 0x8000 : v * 0x7fff;
    }
  }
  cap.pcm.push(out);
  cap.frames += n;
}

// Standard 44-byte canonical WAV header, then the interleaved PCM.
function encodeWav(chunks, frames, channels, sampleRate) {
  const dataBytes = frames * channels * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);
  const str = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
  str(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  view.setUint32(16, 16, true);        // PCM fmt chunk size
  view.setUint16(20, 1, true);         // format = PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * 2, true); // byte rate
  view.setUint16(32, channels * 2, true);              // block align
  view.setUint16(34, 16, true);        // bits per sample
  str(36, 'data');
  view.setUint32(40, dataBytes, true);
  let off = 44;
  for (const c of chunks) {
    new Int16Array(buf, off, c.length).set(c);
    off += c.length * 2;
  }
  return new Blob([buf], { type: 'audio/wav' });
}

// Decode a compressed take and re-wrap it as WAV. The browser that just
// recorded the blob can always decode it, so this only fails on truly
// broken data — in which case the caller keeps the original.
async function capBlobToWav(blob) {
  let ctx = null;
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
    const ch = audio.numberOfChannels, n = audio.length;
    const chans = [];
    for (let c = 0; c < ch; c++) chans.push(audio.getChannelData(c));
    const out = new Int16Array(n * ch);
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < ch; c++) {
        let v = chans[c][i];
        v = v < -1 ? -1 : v > 1 ? 1 : v;
        out[i * ch + c] = v < 0 ? v * 0x8000 : v * 0x7fff;
      }
    }
    return encodeWav([out], n, ch, audio.sampleRate);
  } catch {
    return null;
  } finally {
    if (ctx) { try { ctx.close(); } catch { /* already closed */ } }
  }
}

// Device labels stay blank until mic permission has been granted once, so the
// list is only meaningful after the first successful getUserMedia.
// The same list fills both pickers: the Record panel's and the one in
// performance mode's Sound panel. They set one shared choice.
const CAP_DEVICE_PICKERS = ['cap-device', 'pf-play-in'];
async function capLoadDevices() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
  let devs = [];
  try { devs = await navigator.mediaDevices.enumerateDevices(); } catch { return; }
  const inputs = devs.filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications');
  const named = inputs.some((d) => d.label);
  cap.devicesLoaded = named;
  const want = prefs.capture.deviceId || '';
  const here = want && inputs.some((d) => d.deviceId === want);
  let html = '<option value="">Default input</option>' + inputs.map((d, i) =>
    `<option value="${escapeHtml(d.deviceId)}">${escapeHtml(d.label || 'Input ' + (i + 1))}</option>`).join('');
  // A remembered interface that's unplugged stays in the list, marked, so the
  // choice isn't silently forgotten; recording falls back to the default.
  if (want && !here) html += `<option value="${escapeHtml(want)}">${escapeHtml(prefs.capture.deviceLabel || 'Saved input')} (not connected)</option>`;
  for (const id of CAP_DEVICE_PICKERS) {
    const sel = capEl(id);
    if (!sel) continue;
    sel.innerHTML = html;
    sel.value = want;
  }
  const note = capEl('pf-play-in-note');
  if (note) note.hidden = named || !inputs.length;
  if (want && !here) capSetStatus(`${prefs.capture.deviceLabel || 'Saved input'} isn't connected — using the default.`);
  if (!named) capSetStatus('Allow microphone access once and your interfaces will be listed by name.');
}

function capSetStatus(msg) {
  const el2 = capEl('cap-status');
  if (el2) el2.textContent = msg;
  // Performance mode has its own transport; say there what just happened.
  if (typeof perf !== 'undefined' && perf.open) pfStatus(msg);
}

function capFmtTime(ms) {
  const s = Math.floor(ms / 1000);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

async function captureStart() {
  if (cap.on) return;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    capSetStatus('This browser can’t record audio.');
    return;
  }
  const audio = {
    // An instrument is not a voice: every "helpful" processing stage would
    // wreck the take. Same reasoning as the tuner.
    echoCancellation: false, noiseSuppression: false, autoGainControl: false,
    channelCount: 2,
  };
  const wanted = prefs.capture.deviceId;
  try {
    cap.stream = await navigator.mediaDevices.getUserMedia({
      audio: wanted ? Object.assign({ deviceId: { exact: wanted } }, audio) : audio,
    });
  } catch (e) {
    // An unplugged interface makes the exact-deviceId request fail outright;
    // fall back to the default input rather than dropping the take.
    if (wanted) {
      try { cap.stream = await navigator.mediaDevices.getUserMedia({ audio }); }
      catch { capSetStatus('Couldn’t open an input — check the interface and permissions.'); return; }
      capSetStatus('Saved input unavailable — recording from the default input.');
    } else {
      capSetStatus('Microphone access was denied.');
      return;
    }
  }

  const track = cap.stream.getAudioTracks()[0];
  const settings = track ? track.getSettings() : {};
  cap.ctx = new (window.AudioContext || window.webkitAudioContext)();
  cap.rate = cap.ctx.sampleRate;
  cap.channels = Math.max(1, Math.min(2, settings.channelCount || 2));
  cap.src = cap.ctx.createMediaStreamSource(cap.stream);
  cap.analyser = cap.ctx.createAnalyser();
  cap.analyser.fftSize = 1024;
  cap.src.connect(cap.analyser);

  cap.pcm = [];
  cap.chunks = [];
  cap.frames = 0;

  // Session-local: a worklet failure downgrades this take, never the saved
  // preference. Persisting the fallback once left the selector saying WAV
  // while every take quietly came out webm.
  let fmt = prefs.capture.format;
  if (fmt === 'wav') {
    try {
      if (!cap.workletUrl) {
        cap.workletUrl = URL.createObjectURL(new Blob([CAPTURE_WORKLET_SRC], { type: 'application/javascript' }));
      }
      await cap.ctx.audioWorklet.addModule(cap.workletUrl);
      cap.node = new AudioWorkletNode(cap.ctx, 'capture-processor', { numberOfInputs: 1, numberOfOutputs: 0 });
      cap.node.port.onmessage = (e) => { if (cap.on) capPushPcm(e.data); };
      cap.src.connect(cap.node);
    } catch {
      capSetStatus('Uncompressed capture isn’t available here — recording compressed for this take.');
      fmt = 'opus';
    }
  }
  if (fmt === 'opus') {
    // M4A/AAC opens everywhere — Messages, Logic, QuickTime. WebM is the
    // last resort, and captureStop rewraps it as WAV so it never ships.
    const mime = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported(t));
    cap.recorder = new MediaRecorder(cap.stream, mime ? { mimeType: mime } : undefined);
    cap.recorder.ondataavailable = (e) => { if (e.data && e.data.size) cap.chunks.push(e.data); };
    cap.recorder.start(1000);
  }

  // Which song this belongs to is fixed at the downbeat, so switching songs
  // while it rolls can't re-file the take underneath you.
  const s = currentSong();
  cap.songKey = s ? songKey(s) : null;
  cap.songTitle = s ? (s.title || 'Untitled') : '';
  cap.on = true;
  cap.startedAt = Date.now();
  cap.startedPerf = performance.now();
  cap.backing = null;
  pfStampBacking(); // a track already playing is what this take is played to
  capPaintTransport();
  capSetStatus(s ? `Recording to “${cap.songTitle}”…` : 'Recording — this take will be unfiled.');
  cap.timer = setInterval(capTick, 200);
  capLevelLoop();
  // Names only appear once permission exists; the first take unlocks the list.
  if (!cap.devicesLoaded) void capLoadDevices();
}

function capTick() {
  if (!cap.on) return;
  const t = capFmtTime(Date.now() - cap.startedAt);
  for (const id of ['cap-time', 'cap-indicator-time', 'pf-rec-time']) {
    const n = capEl(id);
    if (n) n.textContent = t;
  }
}

function capLevelLoop() {
  if (!cap.analyser) return;
  const buf = new Float32Array(cap.analyser.fftSize);
  const step = () => {
    if (!cap.analyser) return;
    cap.analyser.getFloatTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
    const rms = Math.sqrt(sum / buf.length);
    // Roughly -60dB..0dB across the bar, so quiet playing still moves it.
    const pct = Math.max(0, Math.min(100, (20 * Math.log10(rms || 1e-8) + 60) / 60 * 100));
    for (const id of ['cap-meter-fill', 'pf-rec-meter-fill']) {
      const fill = capEl(id);
      if (fill) fill.style.width = pct.toFixed(1) + '%';
    }
    cap.levelRaf = requestAnimationFrame(step);
  };
  step();
}

async function captureStop() {
  if (!cap.on) return;
  cap.on = false;
  clearInterval(cap.timer);
  if (cap.levelRaf) cancelAnimationFrame(cap.levelRaf);
  const durMs = Date.now() - cap.startedAt;

  let blob = null, ext = 'wav';
  if (cap.recorder) {
    const rec = cap.recorder;
    blob = await new Promise((resolve) => {
      rec.onstop = () => resolve(new Blob(cap.chunks, { type: rec.mimeType || 'audio/webm' }));
      rec.stop();
    });
    ext = (rec.mimeType || '').includes('mp4') ? 'm4a' : 'webm';
    if (ext === 'webm') {
      // WebM is the one container the rest of the world bounces — Messages,
      // Logic, QuickTime. Decode it and re-wrap as WAV so it never leaves.
      const wav = await capBlobToWav(blob);
      if (wav) { blob = wav; ext = 'wav'; }
    }
  } else {
    blob = encodeWav(cap.pcm, cap.frames, cap.channels, cap.rate);
    ext = 'wav';
  }

  const songKeyAtStart = cap.songKey, songTitleAtStart = cap.songTitle;
  const backing = cap.backing;
  const midCount = !!cap.countTimer;
  if (midCount) { // stopped mid count-in: no track ever started
    clearTimeout(cap.countTimer);
    if (countIn.cancel) countIn.cancel();
    if (cap.countSkip) cap.countSkip();
  }
  if (cap.withTrack) pfPlay.audio.pause(); // started together, stopped together
  cap.withTrack = false;
  cap.backing = null;
  capTeardown();
  capPaintTransport();

  // Nothing but the count was captured; don't litter the song with it.
  if (midCount) { capSetStatus('Count-in stopped — nothing saved.'); return; }
  if (!blob || blob.size < 1024) { capSetStatus('Nothing was captured — check the input level.'); return; }

  const take = {
    id: 't' + Date.now().toString(36) + Math.floor(performance.now() % 1000).toString(36),
    songKey: songKeyAtStart,
    songTitle: songTitleAtStart,
    ts: Date.now(),
    durMs,
    ext,
    mime: blob.type,
    name: capTakeName(songTitleAtStart, ext),
    blob,
  };
  if (backing) take.backing = backing;
  await takesPut(take);
  void uploadPendingTakes();
  const wrote = await capWriteToDisk(take);
  capSetStatus(wrote
    ? `Saved ${take.name} — filed in the takes folder beside the chart.`
    : `Saved ${take.name}.`);
  void renderTakes();
  // The take just made is the next thing worth hearing: name it as the Listen
  // list does, say what's in it, and offer it without changing what's selected.
  if (typeof perf !== 'undefined' && perf.open) {
    void pfPlayRefresh().then(() => {
      pfStatus(`Saved as ${pfTrackName(take.id) || take.name} — your microphone only. Find it under “Listen to takes”.`, take.id);
    });
  }
}

function capTeardown() {
  if (cap.node) { try { cap.node.port.onmessage = null; cap.node.disconnect(); } catch { /* gone */ } }
  if (cap.src) { try { cap.src.disconnect(); } catch { /* gone */ } }
  if (cap.stream) cap.stream.getTracks().forEach((t) => t.stop());
  if (cap.ctx) { try { cap.ctx.close(); } catch { /* already closed */ } }
  cap.node = cap.src = cap.analyser = cap.ctx = cap.stream = cap.recorder = null;
  cap.pcm = []; cap.chunks = []; cap.frames = 0;
  for (const id of ['cap-meter-fill', 'pf-rec-meter-fill']) {
    const fill = capEl(id);
    if (fill) fill.style.width = '0%';
  }
}

function capTakeName(title, ext) {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  const base = (title || 'unfiled').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'take';
  return `${base}-${stamp}.${ext}`;
}

// In folder mode the take is also written to disk, so it's a real file in the
// same folder you already sync or commit — no export step to remember. It goes
// into a takes/ subfolder beside the chart rather than loose among the charts.
async function capWriteToDisk(take) {
  try {
    const dir = await capTakesDir(take, true);
    if (!dir) return false;
    const name = await capFreeName(dir, take.name);
    if (name !== take.name) { take.name = name; await takesPut(take); }
    const fh = await dir.getFileHandle(take.name, { create: true });
    const w = await fh.createWritable();
    await w.write(take.blob);
    await w.close();
    return true;
  } catch {
    return false; // permission lapsed or the folder moved — the app copy stands
  }
}

// Fullscreen paints only the fullscreen element's own subtree, so while
// performance mode is up the indicator has to live inside the overlay or it
// isn't drawn at all — z-index can't reach across that boundary.
function capReparentIndicator() {
  const ind = capEl('cap-indicator');
  if (!ind) return;
  const host = document.fullscreenElement || document.body;
  if (ind.parentElement !== host) host.appendChild(ind);
}
document.addEventListener('fullscreenchange', capReparentIndicator);

function capPaintTransport() {
  capReparentIndicator();
  for (const id of ['cap-toggle', 'pf-rec-toggle']) {
    const b = capEl(id);
    if (!b) continue;
    b.innerHTML = cap.on ? '&#9632; Stop' : '&#9679; Record';
    b.classList.toggle('on', cap.on);
  }
  const pfRec = capEl('pf-rec');
  if (pfRec) pfRec.classList.toggle('rolling', cap.on);
  if (typeof pfPlayPaint === 'function') pfPlayPaint(); // the dock's options lock while rolling
  const ind = capEl('cap-indicator');
  if (ind) ind.hidden = !cap.on;
  const btn = document.getElementById('capture-btn');
  if (btn) btn.classList.toggle('recording', cap.on);
  if (!cap.on) {
    for (const id of ['cap-time', 'pf-rec-time']) {
      const t = capEl(id);
      if (t) t.textContent = '0:00';
    }
  }
}

function captureToggle() { return cap.on ? captureStop() : captureStart(); }

// ---- Takes list ------------------------------------------------------------
let takeUrls = [];   // object URLs to revoke on the next render
let capUnfiledOpen = false; // unfiled takes are folded away while a song is open
let capTagFilter = '';      // show only takes with this tag ('' = all)
let capRenderPending = false; // a render held back while a name or tag is being typed

const CAP_TAG_DEFAULTS = ['keeper', 'rough', 'idea'];
const capAttr = (s) => escapeHtml(String(s)).replace(/"/g, '&quot;');
const capSlug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// "Today 14:32", "Yesterday 09:10", "Tue 18:05", "Oct 22 14:32" — enough to
// tell a run of near-identical takes apart without reading a timestamp.
function capWhen(ts) {
  const d = new Date(ts), now = new Date();
  const clock = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / 86400000);
  if (days === 0) return 'Today ' + clock;
  if (days === 1) return 'Yesterday ' + clock;
  if (days > 1 && days < 7) return d.toLocaleDateString(undefined, { weekday: 'short' }) + ' ' + clock;
  const opts = { month: 'short', day: 'numeric' };
  if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
  return d.toLocaleDateString(undefined, opts) + ' ' + clock;
}

// Each kind is counted oldest-first within its song, so "Take 3" is always the
// third one recorded, whatever's filtered out or renamed around it.
function capNumberTakes(list) {
  const nums = new Map();
  const counts = {};
  for (const t of [...list].sort((a, b) => a.ts - b.ts)) {
    const k = takeKind(t);
    counts[k] = (counts[k] || 0) + 1;
    nums.set(t.id, counts[k]);
  }
  return nums;
}

function capLibStatus(msg) {
  const el2 = capEl('cap-lib-status');
  if (!el2) return;
  el2.textContent = msg || '';
  el2.hidden = !msg;
}

// Name, tags or kind changed: shared takes change for everyone, then this
// device's copy follows.
async function capSaveTakeMeta(t, fields) {
  if (mode === 'cloud' && (t.shared || t.remote)) {
    try { await cloud.setTakeMeta(t.id, fields); }
    catch { alert('Couldn’t update it in the shared library — check your connection.'); return false; }
    const m = cloudTakes.get(t.id);
    if (m) Object.assign(m, fields);
  }
  const local = (await takesAll()).find((x) => x.id === t.id);
  if (local) { Object.assign(local, fields); await takesPut(local); }
  return true;
}

async function capRenameTake(t, label) {
  label = label.trim();
  if (label === (t.label || '')) return;
  const fields = { label };
  // A name you chose is a better file name than a timestamp: the file follows,
  // on disk too, so the takes folder reads the same as the list.
  if (label) {
    const base = capSlug(t.songTitle) || 'unfiled';
    const want = `${base}-${capSlug(label) || 'take'}.${t.ext || 'wav'}`;
    if (want !== t.name) fields.name = (await capRenameOnDisk(t, want)) || t.name;
  }
  await capSaveTakeMeta(t, fields);
}

// The takes/ folder beside a filed take's chart, in folder mode; else null.
async function capTakesDir(take, create) {
  if (mode !== 'folder' || !take.songKey || !take.songKey.startsWith('lib:')) return null;
  const s = resolveKey(take.songKey);
  if (!s || !s.libId) return null;
  const lib = libraries.find((l) => l.id === s.libId);
  if (!lib || !lib.handle) return null;
  const sub = (s.path || '').split('/').slice(0, -1).join('/');
  return resolveDir(lib, joinPath(sub, TAKES_DIR), create);
}

// The takes folder is shared by every chart beside it: never write over a file.
async function capFreeName(dir, name) {
  const exists = async (n) => { try { await dir.getFileHandle(n); return true; } catch { return false; } };
  if (!(await exists(name))) return name;
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
  let i = 2;
  while (await exists(`${stem}-${i}${ext}`)) i++;
  return `${stem}-${i}${ext}`;
}

// Renames the take's file in its takes/ folder and returns the name it ended
// up with — the wanted one when the take isn't on disk at all, null on failure.
async function capRenameOnDisk(take, want) {
  let dir;
  try { dir = await capTakesDir(take, false); } catch { return null; }
  if (!dir) return want;
  let fh;
  try { fh = await dir.getFileHandle(take.name); } catch { return want; } // never written
  try {
    const name = await capFreeName(dir, want);
    if (fh.move) { await fh.move(name); return name; }
    const nh = await dir.getFileHandle(name, { create: true });
    const w = await nh.createWritable();
    await w.write(await fh.getFile());
    await w.close();
    await dir.removeEntry(take.name);
    return name;
  } catch {
    return null; // permission lapsed — keep the old name rather than lose track of the file
  }
}

async function renderTakes() {
  const box = capEl('cap-takes');
  if (!box) return;
  // Re-rendering mid-edit would throw away what's being typed; catch up after.
  const ae = document.activeElement;
  if (ae && ae.tagName === 'INPUT' && box.contains(ae)) { capRenderPending = true; return; }
  capRenderPending = false;
  takeUrls.forEach((u) => URL.revokeObjectURL(u));
  takeUrls = [];
  let all = await takesAll();
  if (mode === 'cloud') all = mergeCloudTakes(all);
  all.sort((a, b) => b.ts - a.ts);
  const cur = currentSong();
  const curKey = cur ? songKey(cur) : null;
  const mine = all.filter((t) => t.songKey && t.songKey === curKey);
  // Takes recorded elsewhere play straight from the shared library.
  await Promise.all(mine.filter((t) => t.remote).map(async (t) => { t.url = await cachedTakeUrl(t); }));
  const shown = new Map(all.map((t) => [t.id, t]));
  const unfiled = all.filter((t) => !t.songKey);
  const nums = new Map([...capNumberTakes(mine), ...capNumberTakes(unfiled)]);
  const latestId = mine.length ? mine[0].id : null;

  const title = capEl('cap-lib-title');
  if (title) title.textContent = cur ? (cur.title || 'Untitled') : 'Audio';
  const countEl = capEl('cap-takes-count');
  if (countEl) countEl.textContent = mine.length ? String(mine.length) : '';
  const addBtn = capEl('cap-upload');
  if (addBtn) {
    addBtn.disabled = !cur;
    addBtn.title = cur ? 'Add audio files made elsewhere to this song' : 'Open a song first — added files are filed under it';
  }

  // Every tag in use anywhere, plus a few starters, for the tag box to offer.
  const allTags = [...new Set([...CAP_TAG_DEFAULTS, ...all.flatMap((t) => t.tags || [])])].sort((a, b) => a.localeCompare(b));
  const dl = capEl('cap-tag-list');
  if (dl) dl.innerHTML = allTags.map((g) => `<option value="${capAttr(g)}"></option>`).join('');

  // The open song's tags become a filter row; one tag at a time.
  const songTags = [...new Set(mine.flatMap((t) => t.tags || []))].sort((a, b) => a.localeCompare(b));
  if (capTagFilter && !songTags.includes(capTagFilter)) capTagFilter = '';
  const filt = capEl('cap-tag-filter');
  if (filt) {
    filt.hidden = !songTags.length;
    filt.innerHTML = songTags.length ? '<span class="cap-filter-label">Show</span>' +
      [['', 'All'], ...songTags.map((g) => [g, g])].map(([g, text]) =>
        `<button class="cap-filter${capTagFilter === g ? ' on' : ''}" data-tag="${capAttr(g)}" aria-pressed="${capTagFilter === g}">${escapeHtml(text)}</button>`).join('') : '';
  }

  const me = mode === 'cloud' && cloud ? cloud.userEmail() : null;
  const kindPick = (t) => `<select class="cap-kind" data-id="${t.id}" title="What this is" aria-label="What this is">` +
    TAKE_KINDS.map(([k, , one]) => `<option value="${k}"${takeKind(t) === k ? ' selected' : ''}>${one}</option>`).join('') + '</select>';
  const row = (t) => {
    let url = t.url || '';
    if (t.blob) { url = URL.createObjectURL(t.blob); takeUrls.push(url); }
    const size = t.blob ? t.blob.size : (t.size || 0);
    let extra = '';
    if (t.pending) extra = takesUploading.has(t.id) ? 'uploading…' : 'not uploaded yet';
    else if (t.by && t.by !== me) extra = t.by.split('@')[0];
    const one = TAKE_KINDS.find(([k]) => k === takeKind(t))[2];
    const n = nums.get(t.id) || 1;
    const name = t.label || `${one} ${n}`;
    const tags = (t.tags || []).map((g) =>
      `<span class="cap-tag">${escapeHtml(g)}<button class="cap-tag-x" data-id="${t.id}" data-tag="${capAttr(g)}" title="Remove tag" aria-label="Remove tag ${capAttr(g)}">&#10005;</button></span>`).join('');
    // A link to another origin can't force a download, so a shared take opens in a tab.
    const dlAttr = t.blob ? `download="${capAttr(t.name)}"` : 'target="_blank" rel="noopener"';
    const latest = t.id === latestId && mine.length > 1;
    return `<div class="cap-take${latest ? ' cap-take-latest' : ''}" data-id="${t.id}">` +
      `<div class="cap-take-top"><span class="cap-take-num" title="${capAttr(one)} ${n} of this song, oldest first">${n}</span>` +
      `<button class="cap-take-name" data-id="${t.id}" title="${capAttr(t.name)} — click to rename">${escapeHtml(name)}</button>` +
      (latest ? '<span class="cap-latest">latest</span>' : '') +
      `<span class="cap-take-sub" title="${(size / 1048576).toFixed(1)} MB">${capWhen(t.ts)} · ${capFmtTime(t.durMs)}${extra ? ' · ' + escapeHtml(extra) : ''}</span></div>` +
      `<audio controls preload="none" src="${url}"></audio>` +
      `<div class="cap-take-tools"><span class="cap-tags">${tags}<button class="cap-tag-add" data-id="${t.id}" title="Tag this take">+ tag</button></span>` +
      (t.songKey ? kindPick(t) : `<button class="cap-file" data-id="${t.id}" title="File this take under the current song"${cur ? '' : ' disabled'}>File</button>`) +
      `<a class="cap-dl" href="${url}" ${dlAttr} title="Download ${capAttr(t.name)}">&#8595;</a>` +
      `<button class="cap-del" data-id="${t.id}" title="Delete this take">&#10005;</button></div></div>`;
  };

  // Only the open song's takes — the list is a view on the song, not a bin of
  // everything ever recorded. The unfiled group stays so a stray take can be
  // filed here (that's the only place the File button lives).
  let html = '';
  if (cur) {
    const visible = capTagFilter ? mine.filter((t) => (t.tags || []).includes(capTagFilter)) : mine;
    if (!mine.length) html += '<div class="cap-empty">No audio for this song yet. Hit Record, or add files.</div>';
    // Grouped by what each file is, in a fixed order; a lone group needs no heading.
    const kinds = TAKE_KINDS.filter(([k]) => visible.some((t) => takeKind(t) === k));
    for (const [k, many] of kinds) {
      const list = visible.filter((t) => takeKind(t) === k);
      if (kinds.length > 1) html += `<div class="cap-kind-head">${many} <span class="cap-count">${list.length}</span></div>`;
      html += list.map(row).join('');
    }
  }
  // Unfiled takes (recorded with no song open) stay out of the way behind a
  // one-line toggle — they must remain reachable, since this is the only
  // place a stray take can be filed under a song.
  if (unfiled.length) {
    const open = cur ? capUnfiledOpen : true;
    html += `<div class="cap-group cap-unfiled-toggle" title="${open ? 'Hide' : 'Show'} unfiled takes">` +
      `${open ? '&#9662;' : '&#9656;'} ${unfiled.length} unfiled take${unfiled.length === 1 ? '' : 's'}</div>`;
    if (open) html += unfiled.map(row).join('');
  }
  if (!html) html = '<div class="cap-empty">No takes yet. Hit Record.</div>';
  box.innerHTML = html;

  const tog = box.querySelector('.cap-unfiled-toggle');
  if (tog && cur) tog.addEventListener('click', () => { capUnfiledOpen = !capUnfiledOpen; void renderTakes(); });
  if (filt) filt.querySelectorAll('.cap-filter').forEach((b) => b.addEventListener('click', () => {
    capTagFilter = b.dataset.tag;
    void renderTakes();
  }));

  // Swap a control for a one-line text box; Enter keeps, Esc or leaving cancels
  // (leaving keeps a rename — clicking away is how most people finish one).
  const editInline = (anchor, cls, value, onDone, keepOnBlur) => {
    const inp = document.createElement('input');
    inp.className = cls;
    inp.value = value;
    if (cls === 'cap-tag-input') { inp.setAttribute('list', 'cap-tag-list'); inp.placeholder = 'tag'; }
    inp.setAttribute('aria-label', cls === 'cap-tag-input' ? 'New tag' : 'Take name');
    anchor.replaceWith(inp);
    inp.focus();
    inp.select();
    let done = false;
    const finish = async (keep) => {
      if (done) return;
      done = true;
      inp.blur();
      if (keep) await onDone(inp.value);
      void renderTakes();
    };
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation(); // R, ? and friends are letters here
      if (e.key === 'Enter') { e.preventDefault(); void finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); void finish(false); }
    });
    inp.addEventListener('blur', () => { void finish(keepOnBlur && inp.value.trim() !== ''); });
  };

  box.querySelectorAll('.cap-take-name').forEach((b) => b.addEventListener('click', () => {
    const t = shown.get(b.dataset.id);
    if (t) editInline(b, 'cap-name-input', b.textContent, (v) => capRenameTake(t, v), true);
  }));
  box.querySelectorAll('.cap-tag-add').forEach((b) => b.addEventListener('click', () => {
    const t = shown.get(b.dataset.id);
    if (!t) return;
    editInline(b, 'cap-tag-input', '', async (v) => {
      const add = v.split(',').map((g) => g.trim().toLowerCase()).filter(Boolean);
      const tags = [...new Set([...(t.tags || []), ...add])];
      if (tags.length !== (t.tags || []).length) await capSaveTakeMeta(t, { tags });
    }, true);
  }));
  box.querySelectorAll('.cap-tag-x').forEach((b) => b.addEventListener('click', async () => {
    const t = shown.get(b.dataset.id);
    if (!t) return;
    await capSaveTakeMeta(t, { tags: (t.tags || []).filter((g) => g !== b.dataset.tag) });
    void renderTakes();
  }));
  box.querySelectorAll('.cap-del').forEach((b) => b.addEventListener('click', async () => {
    const t = shown.get(b.dataset.id);
    if (t && mode === 'cloud' && (t.shared || t.remote)) {
      if (!confirm(`Delete "${t.label || t.name}" from the shared library? It goes for everyone.`)) return;
      try { await cloud.deleteTake(t); }
      catch { alert('Couldn’t delete it from the shared library — check your connection.'); return; }
      cloudTakes.delete(t.id);
    }
    await takesDelete(b.dataset.id);
    void renderTakes();
  }));
  box.querySelectorAll('.cap-kind').forEach((sel) => sel.addEventListener('change', async () => {
    const t = shown.get(sel.dataset.id);
    if (t) await capSaveTakeMeta(t, { kind: sel.value });
    void renderTakes();
  }));
  box.querySelectorAll('.cap-file').forEach((b) => b.addEventListener('click', async () => {
    const s = currentSong();
    if (!s) return;
    const all2 = await takesAll();
    const t = all2.find((x) => x.id === b.dataset.id);
    if (!t) return;
    t.songKey = songKey(s);
    t.songTitle = s.title || 'Untitled';
    await takesPut(t);
    await capWriteToDisk(t);
    void uploadPendingTakes();
    void renderTakes();
  }));
}

// ---- Uploading audio to a song ---------------------------------------------
// Demos, works in progress and stems made elsewhere are takes too: kept in this
// browser, written into the takes/ folder beside the chart in folder mode, and
// shared like a recorded take in the shared library. `kind` files them.
const TAKE_KINDS = [ // [kind, group heading, one]
  ['mix', 'Album mix', 'Album mix'],
  ['demo', 'Demos', 'Demo'],
  ['wip', 'Works in progress', 'Work in progress'],
  ['stem', 'Stems', 'Stem'],
  ['take', 'Takes', 'Take'],
];
// Recorded takes carry no kind; the album recordings copied in are `rec-` ids.
function takeKind(t) {
  if (t.kind && TAKE_KINDS.some(([k]) => k === t.kind)) return t.kind;
  return String(t.id).startsWith('rec-') ? 'mix' : 'take';
}
const AUDIO_EXT_MIME = {
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', aif: 'audio/aiff',
  aiff: 'audio/aiff', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg', webm: 'audio/webm',
};
const UPLOAD_MAX = 500 * 1024 * 1024; // the shared library's limit per file (storage.rules)

async function uploadAudioFiles(files, kind) {
  const s = currentSong();
  if (!s) { capLibStatus('Open a song first — added files are filed under it.'); return; }
  const base = (s.title || 'untitled').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'song';
  const skipped = [];
  let added = 0;
  for (const f of files) {
    const ext = (f.name.includes('.') ? f.name.split('.').pop() : '').toLowerCase();
    const mime = f.type && f.type.startsWith('audio/') ? f.type : AUDIO_EXT_MIME[ext];
    if (!mime) { skipped.push(`${f.name} (not audio)`); continue; }
    if (f.size >= UPLOAD_MAX) { skipped.push(`${f.name} (over 500 MB)`); continue; }
    capLibStatus(`Adding ${f.name}…`);
    const take = {
      id: 't' + Date.now().toString(36) + crypto.getRandomValues(new Uint32Array(1))[0].toString(36),
      songKey: songKey(s),
      songTitle: s.title || 'Untitled',
      ts: f.lastModified || Date.now(),
      durMs: await audioDurationMs(f),
      ext: ext || 'audio',
      mime,
      // The song's name first, like a recorded take, so files sort by song on disk.
      name: f.name.toLowerCase().startsWith(base) ? f.name : `${base}-${f.name}`,
      kind,
      // Its own file name says what it is better than "Demo 2" would.
      label: f.name.replace(/\.[^.]+$/, ''),
      blob: f,
    };
    await takesPut(take);
    await capWriteToDisk(take);
    added++;
  }
  void uploadPendingTakes();
  const what = TAKE_KINDS.find(([k]) => k === kind)[2].toLowerCase();
  capLibStatus((added ? `Added ${added} ${what} file${added === 1 ? '' : 's'} to ${s.title || 'this song'}` +
    (mode === 'cloud' ? ' — uploading to the shared library.' : '.') : 'Nothing added.') +
    (skipped.length ? ` Skipped ${skipped.join(', ')}.` : ''));
  void renderTakes();
}

// ---- Dictation (speak lyrics into the editor) ------------------------------
// Strictly on-device: processLocally is never relaxed, so audio doesn't leave
// the machine and this keeps the app's "everything runs locally" promise. The
// cost is that the feature only exists where the local model does.
// Note the API offers no input selection at all — no deviceId, no stream — so
// it always listens to the system default input, not the Record panel's choice.

const SRec = window.SpeechRecognition || window.webkitSpeechRecognition;

const dict = {
  on: false, rec: null, lang: 'en-US', modelState: 'unknown',
  installing: false, showInstall: false, installStarted: 0, watchTimer: null,
};

// Whole-utterance commands only. "chorus" on its own is a section marker; "the
// chorus of angels" is a lyric, and matching on substrings would wreck it.
const DICT_SECTIONS = [
  [/^(new |next )?verse$/, 'verse'],
  [/^(new )?chorus$/, 'Chorus'],
  [/^(new )?bridge$/, 'Bridge'],
  [/^(new )?intro$/, 'Intro'],
  [/^(new )?outro$/, 'Outro'],
  [/^(new )?(pre.?chorus)$/, 'Pre-Chorus'],
  [/^(new )?solo$/, 'Solo'],
  [/^(new )?refrain$/, 'Refrain'],
];
const DICT_BREAKS = [
  [/^(new line|line break|next line)$/, '\n'],
  [/^(new paragraph|blank line|new section)$/, '\n\n'],
];

function dictNormalize(s) {
  return s.toLowerCase().replace(/[.,!?;:"'’]/g, '').replace(/\s+/g, ' ').trim();
}

// Verses number themselves off what's already written, so "new verse" three
// times running gives 1, 2, 3 rather than three identical labels.
function dictNextVerse() {
  const body = el.editor.value;
  let max = 0;
  for (const m of body.matchAll(/[{[]\s*verse\s*(\d+)\s*[}\]]/gi)) max = Math.max(max, +m[1]);
  return max + 1;
}

function dictCommandFor(text) {
  const n = dictNormalize(text);
  for (const [re, label] of DICT_SECTIONS) {
    if (re.test(n)) return { kind: 'section', text: label === 'verse' ? `{Verse ${dictNextVerse()}}` : `{${label}}` };
  }
  for (const [re, out] of DICT_BREAKS) if (re.test(n)) return { kind: 'break', text: out };
  return null;
}

// execCommand keeps the textarea's native undo stack alive, so Cmd+Z still
// steps back through dictated text like anything else typed.
function dictInsert(text) {
  const ta = dictTa;
  ta.focus();
  let ok = false;
  try { ok = document.execCommand('insertText', false, text); } catch { ok = false; }
  if (!ok) {
    const a = ta.selectionStart, b = ta.selectionEnd;
    ta.value = ta.value.slice(0, a) + text + ta.value.slice(b);
    ta.selectionStart = ta.selectionEnd = a + text.length;
  }
  ta.dispatchEvent(new Event('input', { bubbles: true }));
}

// A spoken line becomes its own lyric line; sections get a blank line above.
function dictCommit(raw) {
  let cmd = dictCommandFor(raw);
  const ta = dictTa;
  // Notes are prose: "new line" still breaks, but "chorus" is just a word.
  if (ta === el.notes && cmd && cmd.kind !== 'break') cmd = null;
  const before = ta.value.slice(0, ta.selectionStart);
  const atLineStart = before === '' || before.endsWith('\n');
  if (cmd) {
    if (cmd.kind === 'break') { dictInsert(cmd.text); return; }
    let pre = '';
    if (!atLineStart) pre = '\n';
    if (!/\n\n$/.test(before + pre) && before !== '') pre += '\n';
    dictInsert(pre + cmd.text + '\n');
    return;
  }
  const words = raw.trim();
  if (!words) return;
  dictInsert((atLineStart ? '' : '\n') + words);
}

// Bias the recognizer toward this song's own vocabulary — names and coinages
// are exactly what a general model gets wrong, and they're already on screen.
function dictPhrases() {
  const s = currentSong();
  if (!s) return [];
  const seen = new Set(), out = [];
  const add = (t, boost) => {
    const k = t.toLowerCase();
    if (!t || k.length < 3 || seen.has(k) || out.length >= 60) return;
    seen.add(k);
    try { out.push(new SpeechRecognitionPhrase(t, boost)); } catch { /* older build */ }
  };
  if (s.title) { add(s.title, 3.0); s.title.split(/\s+/).forEach((w) => add(w, 2.0)); }
  if (s.artist) s.artist.split(/\s+/).forEach((w) => add(w, 2.0));
  // Uncommon words already in the lyrics: capitalised or simply rare-looking.
  const body = s.body.replace(/\[[^\[\]]*\]/g, ' ').replace(/\{[^{}]*\}/g, ' ');
  for (const w of body.match(/\b[A-Z][a-z']{2,}\b/g) || []) add(w, 2.0);
  return out;
}

async function dictRefreshModel() {
  if (!SRec || !SRec.available) { dict.modelState = 'unsupported'; dictPaint(); return; }
  try {
    dict.modelState = await SRec.available({ langs: [dict.lang], processLocally: true });
  } catch { dict.modelState = 'unavailable'; }
  dictPaint();
}

async function dictInstallModel() {
  if (dict.installing || !SRec || !SRec.install) return;
  dict.installing = true;
  dict.installStarted = Date.now();
  dictPaint();
  dictWatchInstall();
  try {
    await SRec.install({ langs: [dict.lang], processLocally: true });
  } catch { /* surfaced by the state below */ }
  dict.installing = false;
  dictStopWatch();
  await dictRefreshModel();
  if (dict.modelState === 'available') dictSetStatus('Voice model ready — press D or hit Dictate.');
}

// The install exposes no byte progress: it takes no monitor callback and emits
// no downloadprogress events (checked against a language that genuinely needed
// downloading). The only observable is the coarse state, so poll that and pair
// an indeterminate bar with elapsed time — enough to show it's alive without
// inventing a percentage that would be a lie.
function dictWatchInstall() {
  dictStopWatch();
  dict.watchTimer = setInterval(async () => {
    try {
      dict.modelState = await SRec.available({ langs: [dict.lang], processLocally: true });
    } catch { /* keep the last known state */ }
    if (dict.modelState === 'available') { dict.installing = false; dictStopWatch(); void dictRefreshModel(); return; }
    dictPaintProgress();
  }, 1000);
  dictPaintProgress();
}
function dictStopWatch() {
  if (dict.watchTimer) clearInterval(dict.watchTimer);
  dict.watchTimer = null;
}

function dictPaintProgress() {
  const wrap = document.getElementById('dict-progress');
  const label = document.getElementById('dict-progress-label');
  if (!wrap) return;
  const busy = dict.installing || dict.modelState === 'downloading';
  wrap.hidden = !busy;
  if (!busy || !label) return;
  const secs = Math.floor((Date.now() - (dict.installStarted || Date.now())) / 1000);
  label.textContent = Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0');
}

function dictStart() {
  if (dict.on || !SRec) return;
  // Dictation writes at the caret in the editor, which isn't on screen during
  // performance mode — starting there would quietly edit the song you're playing
  // from, with no visible sign of it.
  if (typeof perf !== 'undefined' && perf.open) return;
  // Not installed yet: reveal the offer rather than silently doing nothing. The
  // prompt only appears once you've asked for dictation, so it isn't clutter
  // for anyone who never uses it.
  if (dict.modelState !== 'available') {
    dict.showInstall = true;
    dictPaint();
    void dictRefreshModel();
    return;
  }
  dict.showInstall = false;
  const rec = new SRec();
  rec.lang = dict.lang;
  rec.continuous = true;
  rec.interimResults = true;
  try { rec.processLocally = true; } catch { /* older build: dictStart is gated above */ }
  try { rec.phrases = dictPhrases(); } catch { /* biasing is a bonus, not required */ }

  rec.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) dictCommit(r[0].transcript);
      else interim += r[0].transcript;
    }
    dictSetInterim(interim);
  };
  rec.onerror = (e) => {
    // "no-speech" just means a quiet stretch; keep listening.
    if (e.error === 'no-speech' || e.error === 'aborted') return;
    dictSetStatus(e.error === 'not-allowed' ? 'Microphone access was denied.' : 'Dictation error: ' + e.error);
    dictStop();
  };
  // continuous still ends on long silence in some builds — restart while armed.
  rec.onend = () => { if (dict.on) { try { rec.start(); } catch { dictStop(); } } };

  dict.rec = rec;
  dict.on = true;
  try { rec.start(); } catch { dict.on = false; dict.rec = null; }
  dictPaint();
  dictSetStatus('Listening — speak a line, pause, then the next.');
}

function dictStop() {
  if (!dict.on) return;
  dict.on = false;
  const rec = dict.rec;
  dict.rec = null;
  if (rec) { rec.onend = null; try { rec.stop(); } catch { /* already gone */ } }
  dictSetInterim('');
  dictPaint();
}

function dictToggle() { return dict.on ? dictStop() : dictStart(); }

function dictSetInterim(text) {
  const box = document.getElementById('dict-interim');
  if (!box) return;
  box.textContent = text;
  box.classList.toggle('has-text', !!text);
}
function dictSetStatus(msg) {
  const s = document.getElementById('dict-status');
  if (s) s.textContent = msg || '';
}

function dictPaint() {
  const btn = document.getElementById('dictate-btn');
  const bar = document.getElementById('dict-bar');
  const install = document.getElementById('dict-install');
  if (!btn) return;
  // 'unknown' is the pre-probe state — keep the button up rather than flashing
  // it away and back while availability resolves.
  const supported = !!SRec && dict.modelState !== 'unsupported' && dict.modelState !== 'unavailable';
  btn.hidden = !supported;
  if (!supported) { if (bar) bar.hidden = true; return; }
  btn.classList.toggle('on', dict.on);
  btn.textContent = dict.on ? '● Listening' : '🎤 Dictate';
  const ready = dict.modelState === 'available';
  const busy = dict.installing || dict.modelState === 'downloading';
  if (bar) bar.hidden = !dict.on && !dict.showInstall;
  if (install) {
    install.hidden = ready;
    install.disabled = busy;
    install.textContent = busy ? 'Installing…' : 'Install voice model';
  }
  const live = bar && bar.querySelector('.dict-live');
  if (live) live.hidden = !dict.on;
  dictPaintProgress();
  if (!ready && dict.showInstall) {
    dictSetStatus(busy
      ? 'Downloading the voice model — once only, then dictation works offline.'
      : 'Dictation runs entirely on your machine. Install the voice model once to use it.');
  }
}

// ---- Tool panel wiring ----
function toggleTool(name) {
  const panel = document.getElementById(name + '-panel');
  panel.hidden = !panel.hidden;
  // Closing the panel must never drop a take in progress — recording is deliberately
  // independent of whether you're looking at it.
  if (panel.hidden) { if (name === 'metro') metroStop(); if (name === 'tuner') tunerStop(); }
  if (name === 'capture' && !panel.hidden) { void capLoadDevices(); void renderTakes(); }
  // These three show as icons in the header, so the button itself has to say
  // which tool you left open — there's no label to read.
  const btn = document.getElementById(name + '-btn');
  if (btn) {
    btn.classList.toggle('is-open', !panel.hidden);
    btn.setAttribute('aria-pressed', panel.hidden ? 'false' : 'true');
  }
}
document.getElementById('metro-btn').addEventListener('click', () => toggleTool('metro'));
document.getElementById('tuner-btn').addEventListener('click', () => toggleTool('tuner'));
document.getElementById('capture-btn').addEventListener('click', () => toggleTool('capture'));
document.getElementById('dictate-btn').addEventListener('click', dictToggle);
document.getElementById('dict-install').addEventListener('click', dictInstallModel);
// Ask once at startup whether the local model is here, so the button can hide
// itself entirely where dictation can't run.
void dictRefreshModel();
document.getElementById('cap-toggle').addEventListener('click', captureToggle);
document.getElementById('pf-rec-toggle').addEventListener('click', (e) => { void pfRecord(); e.currentTarget.blur(); });
// Adding files is its own job, away from the record button: pick what they
// are, then pick the files.
let capUploadKind = 'demo';
function capAddMenu(open) {
  const menu = document.getElementById('cap-add-menu');
  menu.hidden = !open;
  document.getElementById('cap-upload').setAttribute('aria-expanded', String(open));
}
document.getElementById('cap-upload').addEventListener('click', (e) => {
  e.stopPropagation();
  capAddMenu(document.getElementById('cap-add-menu').hidden);
});
document.querySelectorAll('#cap-add-menu [data-kind]').forEach((b) => b.addEventListener('click', () => {
  capUploadKind = b.dataset.kind;
  capAddMenu(false);
  document.getElementById('cap-upload-file').click();
}));
document.addEventListener('click', (e) => {
  if (!e.target.closest || !e.target.closest('.cap-add')) capAddMenu(false);
});
document.getElementById('cap-add-menu').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.stopPropagation(); capAddMenu(false); document.getElementById('cap-upload').focus(); }
});
document.getElementById('cap-upload-file').addEventListener('change', (e) => {
  const files = [...e.target.files];
  e.target.value = ''; // the same file can be picked again
  if (files.length) void uploadAudioFiles(files, capUploadKind);
});
// A roomier panel for sorting through a session's takes.
function capPaintExpand() {
  const on = !!prefs.capture.expanded;
  document.getElementById('capture-panel').classList.toggle('cap-expanded', on);
  const b = document.getElementById('cap-expand');
  b.setAttribute('aria-pressed', String(on));
  b.title = on ? 'Smaller panel' : 'Bigger panel';
}
capPaintExpand();
document.getElementById('cap-expand').addEventListener('click', () => {
  prefs.capture.expanded = !prefs.capture.expanded;
  savePrefs();
  capPaintExpand();
});
for (const id of CAP_DEVICE_PICKERS) {
  document.getElementById(id).addEventListener('change', (e) => {
    prefs.capture.deviceId = e.target.value || null;
    prefs.capture.deviceLabel = e.target.value && e.target.selectedOptions[0]
      ? e.target.selectedOptions[0].textContent.replace(/ \(not connected\)$/, '') : '';
    savePrefs();
    for (const other of CAP_DEVICE_PICKERS) capEl(other).value = e.target.value; // keep the two in step
    capSetStatus(prefs.capture.deviceId ? `Microphone: ${prefs.capture.deviceLabel}` : 'Microphone: default input');
    if (id === 'pf-play-in') e.target.blur();
  });
}
// Device names are withheld until the page has been allowed a microphone, so
// offer that up front instead of making someone record a throwaway take.
document.getElementById('pf-play-in-allow').addEventListener('click', async (e) => {
  e.preventDefault();
  try {
    const st = await navigator.mediaDevices.getUserMedia({ audio: true });
    st.getTracks().forEach((t) => t.stop());
  } catch { capSetStatus('Microphone access was denied. Allow it in the browser’s site settings to record.'); return; }
  await capLoadDevices();
  if (typeof pfLoadOutputs === 'function') void pfLoadOutputs(); // output names unlock with it
});
// Show the format that will actually be recorded — the selector used to sit
// on its HTML default while the saved preference said otherwise.
document.getElementById('cap-format').value = prefs.capture.format === 'opus' ? 'opus' : 'wav';
document.getElementById('cap-format').addEventListener('change', (e) => {
  prefs.capture.format = e.target.value === 'opus' ? 'opus' : 'wav';
  savePrefs();
});
// Inputs come and go — the interface gets plugged in after the app is open.
if (navigator.mediaDevices && 'ondevicechange' in navigator.mediaDevices) {
  navigator.mediaDevices.addEventListener('devicechange', () => capLoadDevices());
}
document.querySelectorAll('.tool-close[data-tool]').forEach((b) => b.addEventListener('click', () => toggleTool(b.dataset.tool)));
document.getElementById('metro-up').addEventListener('click', () => setBpm(metro.bpm + 1));
document.getElementById('metro-down').addEventListener('click', () => setBpm(metro.bpm - 1));
document.getElementById('metro-slider').addEventListener('input', (e) => setBpm(+e.target.value));
document.getElementById('dm-steps-down').addEventListener('click', () => setSteps(metro.steps - 1));
document.getElementById('dm-steps-up').addEventListener('click', () => setSteps(metro.steps + 1));
document.getElementById('dm-click').addEventListener('change', (e) => { metro.click = e.target.checked; saveMetro(); });
document.getElementById('dm-clear').addEventListener('click', () => {
  metro.pattern = newPattern(metro.steps); renderDrumGrid(); saveMetro();
});
document.getElementById('metro-tap').addEventListener('click', () => {
  const now = performance.now();
  metro.taps = metro.taps.filter((t) => now - t < 2000);
  metro.taps.push(now);
  if (metro.taps.length >= 2) {
    let sum = 0;
    for (let i = 1; i < metro.taps.length; i++) sum += metro.taps[i] - metro.taps[i - 1];
    setBpm(60000 / (sum / (metro.taps.length - 1)));
  }
});
document.getElementById('metro-toggle').addEventListener('click', () => (metro.on ? metroStop() : metroStart()));
document.getElementById('tuner-toggle').addEventListener('click', () => (tuner.on ? tunerStop() : tunerStart()));
// The current tuning's targets, low → high: note name over the pitch you're
// aiming at. The one being tuned lights up; each string keeps a ✓ once you've
// brought it in. Clicking one locks the tuner to it.
function renderTunerStrings() {
  const box = document.getElementById('tuner-strings');
  box.innerHTML = tunerTargets().map((t) =>
    `<button class="tstr" data-i="${t.i}" title="Lock the tuner to the ${t.number}${ordSuffix(t.number)} string (${t.hz.toFixed(2)} Hz)">` +
    `<span class="tstr-name">${t.label}</span><span class="tstr-hz">${t.hz.toFixed(1)}</span></button>`).join('');
  box.querySelectorAll('.tstr').forEach((b) => b.addEventListener('click', () => {
    const i = +b.dataset.i;
    tuner.pinned = tuner.pinned === i ? null : i;
    resetTunerReading();
    paintTunerStrings();
  }));
  paintTunerStrings();
}

// `active` is the string currently being read; the pinned one always shows.
function paintTunerStrings(active, inTune) {
  document.querySelectorAll('#tuner-strings .tstr').forEach((b) => {
    const i = +b.dataset.i;
    b.classList.toggle('pinned', tuner.pinned === i);
    b.classList.toggle('active', active === i);
    b.classList.toggle('is-in-tune', active === i && !!inTune);
    b.classList.toggle('done', tuner.done.has(i));
  });
  // Say which state the lock is in, rather than leaving it to be inferred from
  // an outlined chip.
  const lock = document.getElementById('tuner-lock');
  const pinned = tuner.pinned != null && tunerTargets()[tuner.pinned];
  lock.textContent = pinned
    ? `Locked to the ${pinned.number}${ordSuffix(pinned.number)} string — tap it again to unlock`
    : 'Tap a string to lock the tuner to it';
  lock.classList.toggle('is-locked', !!pinned);
}
(function initTunerPreset() {
  const tp = document.getElementById('tuner-preset');
  // Grouped by instrument, straight from the presets, so adding a tuning in one
  // place puts it in the picker.
  const groups = new Map();
  for (const [id, t] of Object.entries(TUNER_PRESETS)) {
    if (!groups.has(t.inst)) groups.set(t.inst, []);
    groups.get(t.inst).push(`<option value="${id}">${escapeHtml(t.name)}</option>`);
  }
  tp.innerHTML = [...groups].map(([inst, opts]) =>
    `<optgroup label="${escapeHtml(inst)}">${opts.join('')}</optgroup>`).join('');
  tuner.preset = TUNER_PRESETS[prefs.tunerPreset] ? prefs.tunerPreset : 'standard';
  tp.value = tuner.preset;
  applyTunerAnalysis();
  renderTunerStrings();
  tp.addEventListener('change', () => {
    tuner.preset = tp.value;
    prefs.tunerPreset = tp.value;
    savePrefs();
    // New targets: nothing carried over from the old tuning is still true.
    tuner.pinned = null;
    tuner.done.clear();
    resetTunerReading();
    applyTunerAnalysis();
    renderTunerStrings();
  });
})();

// Restore saved metronome/drum settings, then draw the grid.
(function initMetro() {
  const m = prefs.metro;
  metro.bpm = m.bpm; metro.steps = m.steps; metro.click = m.click;
  metro.pattern = (Array.isArray(m.pattern) && m.pattern.length === DRUMS.length &&
    m.pattern.every((l) => Array.isArray(l) && l.length === m.steps))
    ? m.pattern.map((l) => l.slice()) : defaultGroove(m.steps);
  document.getElementById('metro-bpm').textContent = metro.bpm;
  document.getElementById('metro-slider').value = metro.bpm;
  document.getElementById('dm-steps').textContent = metro.steps;
  document.getElementById('dm-click').checked = metro.click;
  renderDrumGrid();
})();

// ---- Boot ------------------------------------------------------------------

function boot() {
  initSectionBar();
  initTuningSelect();
  el.toggleNumbers.checked = prefs.nashville;
  applyLayout();
  applyPrintCols();
  // A first visit gets the example song once the folders have had their say,
  // and everyone the welcome screen unless they've turned it off (both in
  // tour.js); otherwise open the last song.
  if (songs.length) {
    const last = lsGet(LAST_KEY);
    const startId = songs.some((s) => s.id === last)
      ? last
      : [...songs].sort((a, b) => b.updated - a.updated)[0].id;
    selectSong(startId);
  } else {
    showEmptyState();
  }

  // Reconnect any remembered folders (some may need a permission click) and
  // import a shared song if the URL carries one; only then, with both settled,
  // offer a first-time visitor the example song.
  // In cloud mode a shared link is imported once the library has loaded, so it
  // lands in the list the server sends rather than being replaced by it.
  const sources = mode === 'cloud'
    ? bootCloud().then(importSharedSong)
    : Promise.allSettled([bootFolders(), importSharedSong()]);
  void sources.then(() => maybeSeedExample()).finally(() => maybeShowIntro());
}

// Nothing selected: blank the workspace and invite the user to create a song.
// Typing in the editor (in local mode) creates one on the first keystroke.
function showEmptyState() {
  currentId = null;
  el.title.value = '';
  el.artist.value = '';
  el.editor.value = '';
  el.trAmount.textContent = '0';
  el.capoAmount.textContent = '0';
  el.previewBody.innerHTML = render('', 0); // the "nothing yet" hint
  el.instBar.innerHTML = '';
  el.instPanels.innerHTML = '';
  el.roadmap.innerHTML = '';
  el.riffPanels.innerHTML = '';
  el.riffEditors.innerHTML = '';
  el.harmonica.innerHTML = '';
  el.tuningBanner.innerHTML = '';
  el.songTuning.value = 'standard';
  el.capoBanner.innerHTML = '';
  updatePrintHeader({ title: '', artist: '' });
  renderPalette(); // show the [ ] insert button even before a song exists
  renderList();
}

// Restore remembered libraries: load the ones already permitted, and surface a
// one-click "Reconnect" button for any that need a fresh permission grant
// (browsers can't silently re-grant folder access on a cold start).
async function bootFolders() {
  let saved = await idbGet('libraries');
  if (!saved) {
    const legacy = await idbGet('dirHandle'); // migrate the old single-folder key
    if (legacy) saved = [{ id: newLibId(), name: legacy.name, handle: legacy }];
  }
  if (!saved || !saved.length) return;
  const ready = [], need = [];
  for (const entry of saved) {
    let perm;
    try { perm = await entry.handle.queryPermission({ mode: 'readwrite' }); }
    catch { perm = 'denied'; }
    (perm === 'granted' ? ready : need).push(entry);
  }
  if (ready.length) await reconnectLibraries(ready);
  if (need.length) showReconnect(need);
}

async function reconnectLibraries(entries) {
  const missing = [];
  for (const entry of entries) {
    if (libraries.some((l) => l.id === entry.id)) continue;
    // Legacy saved folders predate kind/colour — treat them as external and
    // give them a palette colour.
    const kind = entry.kind || 'external';
    const lib = {
      id: entry.id || newLibId(),
      name: entry.name,
      handle: entry.handle,
      kind,
      color: entry.color || (kind === 'collection' ? COLLECTION_COLOR : nextExternalColor()),
    };
    let loaded;
    // The folder may have been moved or deleted since last session — scanning it
    // then throws NotFoundError. Skip it rather than wedging the whole app.
    try { loaded = await loadLibrarySongs(lib); }
    catch { missing.push(entry); continue; }
    if (mode === 'local') { mode = 'folder'; songs = []; currentId = null; } // only once a real folder loads
    libraries.push(lib);
    songs.push(...loaded);
  }

  // Drop vanished folders from the saved list so they stop erroring next boot.
  // Non-blocking (no alert on startup): logged, and shown briefly in the status.
  if (missing.length) {
    const goneIds = new Set(missing.map((m) => m.id));
    const saved = (await idbGet('libraries')) || [];
    await idbSet('libraries', saved.filter((e) => !goneIds.has(e.id)));
    const names = missing.map((e) => e.name).join(', ');
    console.warn('Saved folder(s) not found on disk (moved or deleted), removed:', names);
    if (el.status) el.status.textContent = `Folder not found, removed: ${names}`;
  }

  if (libraries.length) await persistLibraries();
  if (mode === 'folder' && !libraries.length && !document.querySelector('#reopen-btn:not([hidden])')) {
    returnToLocal(); // nothing reconnected and nothing awaiting a permission grant
    return;
  }
  updateModeUI();
  if (!songs.some((s) => s.id === currentId)) {
    const want = await idbGet('lastPath');
    const match = want && songs.find((s) => s.path === want);
    if (match) selectSong(match.id);
    else if (songs.length) selectSong(songs[0].id);
    else renderList();
  } else {
    renderList();
  }
}

function showReconnect(need) {
  reopenBtn.hidden = false;
  setBtnLabel(reopenBtn, need.length > 1 ? `Reconnect folders (${need.length})` : 'Reconnect folder');
  reopenBtn.onclick = async () => {
    const granted = [];
    for (const entry of need) {
      let perm;
      try {
        perm = await entry.handle.queryPermission({ mode: 'readwrite' });
        if (perm !== 'granted') perm = await entry.handle.requestPermission({ mode: 'readwrite' });
      } catch { perm = 'denied'; }
      if (perm === 'granted') granted.push(entry);
    }
    if (granted.length) await reconnectLibraries(granted);
    const stillNeed = need.filter((e) => !granted.includes(e));
    if (stillNeed.length) showReconnect(stillNeed);
    else reopenBtn.hidden = true;
  };
}

boot();
