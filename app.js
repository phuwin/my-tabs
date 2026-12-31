import {
  readRows, toBlock, parseSong, chordsIn, guessKey, parseKey, keyName, shiftKey, transpose,
  changeChords, findSongs, firstWords, markMatches, readBackup, readSets, readLook, mergeSongs, shareFile, lacksNotes, songToText,
} from './music.js';
import { createSheet } from './sheet.js';

const app = document.getElementById('app');
const statusBox = document.getElementById('status');

// ponytail: localStorage holds about 5 MB, over a thousand songs. Move to IndexedDB if that fills up.
const SONGS = 'my-tab-songs', ZOOM = 'my-tab-zoom', NOTES = 'my-tab-notes-open', DARK = 'my-tab-dark', NO_BAR = 'my-tab-hide-controls', PAPER = 'my-tab-paper';
let { songs, sets } = load();

function load() {
  const raw = localStorage.getItem(SONGS);
  if (!raw) return { songs: [], sets: [] };
  try {
    return { songs: readBackup(raw), sets: readSets(raw) };
  } catch {
    localStorage.setItem(`${SONGS}-damaged-${Date.now()}`, raw); // keep it, do not overwrite it
    setTimeout(() => say('Could not read saved songs. A copy is kept in browser storage.', true));
    return { songs: [], sets: [] };
  }
}

function store(next, nextSets = sets) {
  try {
    localStorage.setItem(SONGS, toFile(next, nextSets));
  } catch {
    alert('This device has no space left for songs. The change is not saved. Back up now.');
    return false;
  }
  songs = next;
  sets = nextSets;
  return true;
}

const toFile = (songs, sets) => JSON.stringify({ app: 'my-tab', songs, sets }, null, 1);
const find = (id) => songs.find((s) => s.id === id && !s.deleted);
const saveSong = (song) =>
  store([...songs.filter((s) => s.id !== song.id), { ...song, updatedAt: Date.now() }]);
const findSet = (id) => sets.find((s) => s.id === id && !s.deleted);
const saveSet = (set) => store(songs, [...sets.filter((s) => s.id !== set.id), { ...set, updatedAt: Date.now() }]);
const songsIn = (set) => set.songs.map(find).filter(Boolean); // without the songs that you deleted
const shiftIn = (song, set) => set?.shifts[song.id] ?? song.shift; // a set list can have its own key for a song
const setName = (set) => set.name.trim() || 'Set list';

// ---------- Small helpers ----------

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k in node && !k.startsWith('aria')) node[k] = v;
    else node.setAttribute(k, v);
  }
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

let statusTimer;
// Shows a message over the dimmed page. A tap, OK or Escape closes it. With `stay`, it does not close alone.
// The focus does not move, so you can continue to type.
function say(text, stay = false) {
  const [first, ...rest] = text.split(/\. (?=[A-Z])/), time = Math.max(4000, text.length * 80);
  const more = rest.join('. ');
  statusBox.replaceChildren(el('div', { className: 'toast' },
    el('strong', {}, first.replace(/\.$/, '')), more && el('span', {}, more),
    el('button', { className: 'main' }, 'OK'),
    !stay && el('i', { style: `animation-duration: ${time}ms` })));
  clearTimeout(statusTimer);
  if (!stay) statusTimer = setTimeout(hush, time);
}
function hush() {
  clearTimeout(statusTimer);
  statusBox.replaceChildren();
}
statusBox.addEventListener('mousedown', (e) => e.preventDefault()); // keeps the focus
statusBox.addEventListener('click', hush);
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !statusBox.firstChild) return;
  e.preventDefault();
  e.stopImmediatePropagation(); // only the message closes
  hush();
}, true);

// On a wide screen the song scrolls beside the controls, so its scrollbar is left of them. See style.css.
const scroller = () => (getComputedStyle(document.documentElement).overflowY === 'hidden' ? document.body : document.documentElement);

// Text size. Each song keeps its own. The song list and the edit page share one. Paper: see fitToPage.
let zoom = 1, chordZoom = 1;
let menuOpen = false; // on a phone. A wide screen keeps its choice in NO_BAR
const usedInMenu = new Set(); // the groups with a button that worked at some time while the menu was open

// The menu on a phone leaves out the buttons that do nothing now. A button that stops working while the menu is open stays, so the rows do not jump.
function hideUnused() {
  for (const names of [['undo', 'redo'], ['save-key']]) { // Undo and Redo come and go together
    const group = names.map((name) => app.querySelector(`.side [data-focus=${name}]`)).filter(Boolean);
    if (group.some((b) => !b.disabled)) usedInMenu.add(names[0]);
    for (const b of group) b.classList.toggle('unused', !usedInMenu.has(names[0]));
  }
}
let sizing = 'both'; // what − and + change on the song page: both, text or chords
const limit = (value, min) => Math.min(2.5, Math.max(min, Math.round((value || 1) * 100) / 100));
function useSizes(text, chords = text) {
  zoom = limit(text, 0.6);
  chordZoom = limit(chords, 0.4);
  document.documentElement.style.setProperty('--zoom', zoom);
  document.documentElement.style.setProperty('--chords', chordZoom / zoom); // a change of text leaves the chords alone
}
function setSizes(text, chords) {
  finishTyping();
  const page = scroller();
  const place = page.scrollTop / page.scrollHeight;
  useSizes(text, chords);
  if (current) current.saveLook({ zoom, chords: chordZoom });
  else localStorage.setItem(ZOOM, zoom);
  fitToScreen();
  page.scrollTop = place * page.scrollHeight; // stay near the same line
}

// Two fingers on the song change the text and the chords together. The line between the fingers stays in its place.
let pinch = null;
const apart = ([a, b]) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
app.addEventListener('touchstart', (e) => {
  if (!current || e.touches.length !== 2 || [...e.touches].some((t) => t.target.closest('.side, .corner, .notes'))) return;
  const [a, b] = e.touches;
  const x = (a.clientX + b.clientX) / 2, y = (a.clientY + b.clientY) / 2, lines = '.line, .text, .section, .tab';
  const line = document.elementFromPoint(x, y)?.closest(lines) ?? [...app.querySelectorAll(lines)].find((l) => l.getBoundingClientRect().bottom > y);
  pinch = { apart: apart(e.touches), zoom, chordZoom, line, top: line?.getBoundingClientRect().top };
}, { passive: true });
app.addEventListener('touchmove', (e) => {
  if (!pinch || e.touches.length !== 2) return;
  e.preventDefault(); // replaces the browser zoom, which would also grow the buttons
  // Both stop when one of them is at its limit, so chords and text keep their balance.
  const least = Math.max(0.6 / pinch.zoom, 0.4 / pinch.chordZoom), most = 2.5 / Math.max(pinch.zoom, pinch.chordZoom);
  const scale = Math.min(most, Math.max(least, apart(e.touches) / pinch.apart));
  useSizes(pinch.zoom * scale, pinch.chordZoom * scale);
  if (!app.querySelector('.line-edit')) fitToScreen();
  if (pinch.line) scroller().scrollTop += pinch.line.getBoundingClientRect().top - pinch.top;
}, { passive: false });
for (const end of ['touchend', 'touchcancel']) app.addEventListener(end, () => {
  if (pinch) current?.saveLook({ zoom, chords: chordZoom });
  pinch = null;
});

// Dark mode. applyTheme and systemDark are in index.html, which needs them before the first paint.
const isDark = () => 'dark' in document.documentElement.dataset;
const MOON = '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z"/>';
const SUN = '<circle cx="12" cy="12" r="4.5"/><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3M4.6 4.6l2.1 2.1M17.3 17.3l2.1 2.1M4.6 19.4l2.1-2.1M17.3 6.7l2.1-2.1"/>';
const SAVE = '<path d="M12 3v11M7 9.5l5 5 5-5M3.5 16v4.5h17V16" fill="none"/>';
const OPEN = '<path d="M12 15V4M7 8.5l5-5 5 5M3.5 16v4.5h17V16" fill="none"/>';
const REMOVE = '<path d="M4 6.5h16M9 6.5V4h6v2.5M6 6.5L7 20h10l1-13.5M10.2 10.5v5.5M13.8 10.5v5.5" fill="none"/>';
const UNDO = '<path d="M8.5 4.5L4 9l4.5 4.5M4.5 9H14a5.5 5.5 0 0 1 0 11H9" fill="none"/>', REDO = '<path d="M15.5 4.5L20 9l-4.5 4.5M19.5 9H10a5.5 5.5 0 0 0 0 11h5" fill="none"/>';
const LEFT = '<path d="M15 5l-7 7 7 7" fill="none"/>', RIGHT = '<path d="M9 5l7 7-7 7" fill="none"/>';
const PLAY = '<path d="M8 5v14l11-7z"/>', PAUSE = '<path d="M8.5 6v12M15.5 6v12" stroke-width="4"/>';
const meter = (needle) => `<path d="M2.5 17.5a9.5 9.5 0 0 1 19 0M12 17.5l${needle}" fill="none"/><circle cx="12" cy="17.5" r=".8"/>`;
const SLOWER = meter('-3.6-3.6'), FASTER = meter('3.6-3.6'); // a speedometer, with the needle left or right
const PASTE_HELP = `Paste chords above the lyrics:

G       G7
Amazing grace how sweet

Or in the lyrics, in brackets:

[G]Amazing [G7]grace how sweet`;
const DOTS = '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>';
const CONTROLS = '<g class="as-sidebar" fill="none"><rect x="2" y="3.5" width="20" height="17" rx="4"/><path d="M12.8 3.5v17"/><path d="M16.6 8.4h1.8M16.6 12h1.8" stroke-width="2"/></g>' // a wide screen has a sidebar
  + `<g class="as-menu">${DOTS}</g>`;
const setIcon = (node, icon, name) => {
  node.querySelector('svg')?.remove();
  node.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>`);
  node.ariaLabel = node.title = name;
  return node;
};
function themeButton() {
  const b = el('button', {
    className: 'icon theme',
    onclick: () => {
      const dark = !isDark();
      if (dark === systemDark.matches) localStorage.removeItem(DARK); // follows the system again
      else localStorage.setItem(DARK, dark ? '1' : '0');
      drawTheme();
    },
  });
  return themeIcon(b);
}
const themeIcon = (b) => setIcon(b, isDark() ? SUN : MOON, isDark() ? 'Light mode' : 'Dark mode'); // shows what a press gives
function drawTheme() {
  applyTheme();
  document.querySelectorAll('.theme').forEach(themeIcon);
}
systemDark.addEventListener('change', drawTheme);

const go = (hash) => { location.hash = hash; };
const originalKey = (song, chords) => parseKey(song.key) ?? guessKey(chords);

// ---------- All songs ----------

let listQuery = ''; // stays while you look at a song, so Back returns to the same results

function searchField(value, onSearch) {
  const field = el('input', {
    type: 'search', value, placeholder: 'Find by title, artist or lyrics', 'aria-label': 'Find songs', autocomplete: 'off', enterKeyHint: 'search',
    oninput: () => onSearch(field.value),
    onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) field.blur(); }, // closes the keyboard of a phone
  });
  return el('div', { className: 'search' }, field);
}

function showList() {
  document.title = 'My Tab';
  const list = songs.filter((s) => !s.deleted).sort((a, b) => a.title.localeCompare(b.title));
  const picker = el('input', { type: 'file', multiple: true, 'aria-label': 'Restore', onchange: () => restore([...picker.files]) });
  const results = el('div', {});
  const draw = () => {
    const found = findSongs(list, listQuery);
    results.replaceChildren(found.length
      ? el('ul', { className: 'songs library' }, ...found.map(({ song, line }) => el('li', {}, songLink(song, `#/song/${song.id}`, { query: listQuery, line }))))
      : el('p', { className: 'none', role: 'status' }, 'No songs found'));
  };
  if (list.length) draw();
  // A wide screen shows all of these in one row. On a phone, `quick` and the menu button are at the bottom, and `more` is the menu.
  const more = el('div', { className: 'more', popover: 'auto' },
    el('button', { onclick: () => go('/share'), disabled: !list.length }, 'Share songs'),
    el('div', { className: 'joined' },
      setIcon(el('button', { className: 'icon', onclick: () => { more.hidePopover?.(); backUp(); }, disabled: !songs.length }, el('span', { className: 'as-menu' }, 'Back up')), SAVE, 'Back up'),
      setIcon(el('label', { className: 'file icon' }, el('span', { className: 'as-menu' }, 'Restore or import'), picker), OPEN, 'Restore or import')));
  app.replaceChildren(
    el('div', { className: 'bar home-bar' },
      el('div', { className: 'quick' },
        el('button', { className: 'main', onclick: () => go('/edit/new') }, 'Add song'),
        el('button', { onclick: () => go('/sets') }, 'Set lists')),
      more,
      setIcon(el('button', { className: 'icon dots', popoverTargetElement: more }), DOTS, 'More'),
      themeButton(),
      list.length > 0 && searchField(listQuery, (text) => { listQuery = text; draw(); })),
    ...(list.length ? [results]
      : [el('div', { className: 'empty' },
        el('h1', {}, 'No songs on this device'),
        el('p', {}, 'Copy a song with chords above the lyrics, then paste it here. If you have a backup file, use Restore.'),
        el('button', { className: 'main', onclick: () => go('/edit/new') }, 'Paste a song'))]));
}

// The title, the artist and the lyric line that the search found, with the matches marked.
// A set list also gives `inSet`, for the key and the notes after the title.
function songNames(s, query = '', line, inSet) {
  const marked = (text, isLine) => markMatches(text, query, isLine).map(([part, hit]) => (hit ? el('mark', {}, part) : part));
  const name = (text) => (line ? [text] : marked(text)); // with a line, the match is only in the lyrics
  const opening = !s.artist && !line && firstWords(s);
  const note = inSet && s.notes.trim().replace(/\s*\n\s*/g, ' · ');
  const title = !inSet ? name(s.title) : [el('span', { className: 'headline' },
    el('span', {}, ...name(s.title), inSet.key && el('b', { className: 'in-key', 'aria-label': `in ${inSet.key}` }, inSet.key)),
    note && el('small', { className: 'set-note', title: s.notes.trim() }, note))];
  return [...title, s.artist && el('small', {}, ...name(s.artist)), opening && el('small', { className: 'opening' }, opening), line && el('small', { className: 'found' }, ...marked(line, true))];
}

// `shift` shows the key and the notes after the title, for a set list.
function songLink(s, href, { query, line, shift } = {}) {
  if (shift === undefined) return el('a', { href }, el('span', {}, ...songNames(s, query, line)));
  const chords = chordsIn(parseSong(s.text));
  const key = chords.length > 0 && keyName(shiftKey(originalKey(s, chords), shift));
  return el('a', { href }, el('span', {}, ...songNames(s, query, line, { key })));
}

// Chrome on Android does not share .json files, and canShare() does not tell. It does share text files.
// Only Chrome and its relatives have userAgentData. An iPhone shares .json.
const asShareable = (file) => (navigator.userAgentData && file.name.endsWith('.json') ? new File([file], `${file.name}.txt`, { type: 'text/plain' }) : file);

// Asks where the files go. Returns false if the person cancelled, or if it failed.
async function sendFiles(files) {
  try {
    // Phones and tablets get the share sheet, which offers Google Drive.
    const allowed = files.map(asShareable);
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: allowed })) await navigator.share({ files: allowed });
    else if (files.length === 1 && window.showSaveFilePicker) {
      const [file] = files;
      const type = { accept: { [file.type]: [file.name.slice(file.name.lastIndexOf('.'))] } };
      await writeFile(await showSaveFilePicker({ suggestedName: file.name, types: [type] }), file);
    } else if (files.length > 1 && window.showDirectoryPicker) {
      const folder = await showDirectoryPicker({ mode: 'readwrite' }); // one question for all files
      for (const file of files) await writeFile(await newFile(folder, file.name), file);
    } else await download(files);
    return true;
  } catch (e) {
    if (e.name === 'NotAllowedError' || e.name === 'SecurityError') { await download(files); return true; } // the browser refused, so save the usual way
    if (e.name !== 'AbortError') say('This failed. Not all files were saved or sent.', true);
    return false;
  }
}

async function writeFile(handle, file) {
  const out = await handle.createWritable();
  await out.write(file);
  await out.close();
}

// The folder picker does not warn about a file with the same name, so this never writes over one.
async function newFile(folder, name) {
  const dot = name.lastIndexOf('.');
  for (let n = 1; ; n++) {
    const free = n === 1 ? name : `${name.slice(0, dot)} (${n})${name.slice(dot)}`;
    try {
      await folder.getFileHandle(free);
    } catch (e) {
      if (e.name === 'NotFoundError') return folder.getFileHandle(free, { create: true });
      if (e.name !== 'TypeMismatchError') throw e; // that is a folder with this name
    }
  }
}

// Safari and Firefox cannot open a save window from a page. Their own settings decide where a download goes.
async function download(files) {
  for (const [i, file] of files.entries()) {
    if (i) await new Promise((done) => setTimeout(done, 300)); // a browser can drop downloads that start together
    const url = URL.createObjectURL(file);
    el('a', { href: url, download: file.name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
}

const jsonFile = (text, name) => new File([text], `${name}.json`, { type: 'application/json' });

async function backUp() {
  if (!await sendFiles([jsonFile(toFile(songs, sets), 'my-tab-songs')])) return;
  say('Backup file created. Keep it in Google Drive.');
}

async function restore(files) {
  if (!files.length) return;
  const read = [], bad = [];
  for (const file of files) {
    try {
      const text = await file.text();
      read.push({ songs: readBackup(text), sets: readSets(text), noNotes: lacksNotes(text) });
    } catch {
      bad.push(file.name);
    }
  }
  const problem = bad.length > 0 && `Not a My Tab file: ${bad.join(', ')}`;
  if (!read.length) {
    showList();
    say(`${problem}. Nothing changed.`, true);
    return;
  }
  read.sort((a, b) => a.noNotes - b.noNotes); // for the same version of a song, the file with notes wins
  let nextSongs = songs, nextSets = sets;
  for (const file of read) {
    nextSongs = mergeSongs(nextSongs, file.songs, file.noNotes).songs;
    nextSets = mergeSongs(nextSets, file.sets).songs;
  }
  const songCount = mergeSongs(songs, nextSongs).changed, setCount = mergeSongs(sets, nextSets).changed;
  if (!store(nextSongs, nextSets)) return;
  showList();
  const changes = [songCount && `Songs changed: ${songCount}`, setCount && `Set lists changed: ${setCount}`].filter(Boolean);
  say([changes.join('. ') || 'You already have the newest songs', problem].filter(Boolean).join('. '), !!problem);
}

// ---------- Share songs ----------

function showShare() {
  document.title = 'Share songs';
  const list = songs.filter((s) => !s.deleted).sort((a, b) => a.title.localeCompare(b.title));
  if (!list.length) return location.replace('#/');
  const picked = new Set(); // song ids. A search hides songs, but they stay picked
  let query = '';
  const results = el('div', {});
  const share = el('button', { className: 'main push', onclick: async () => {
    const chosen = list.filter((s) => picked.has(s.id));
    if (asText.checked) {
      const used = new Map(); // two songs can have the same title
      const files = chosen.map((s) => {
        const name = fileName(s), n = (used.get(name.toLowerCase()) ?? 0) + 1;
        used.set(name.toLowerCase(), n);
        // The mark at the start tells old text apps that this is UTF-8, so "ä" and "ồ" stay correct.
        return new File(['\uFEFF', songToText(s, notes.checked)], `${name}${n > 1 ? ` (${n})` : ''}.txt`, { type: 'text/plain' });
      });
      if (await sendFiles(files)) say(`Text files created: ${files.length}`);
      return;
    }
    const name = chosen.length === 1 ? fileName(chosen[0]) : `my-tab-${chosen.length}-songs`;
    if (await sendFiles([jsonFile(shareFile(chosen, notes.checked), name)])) say('File created. Your friend opens it with Restore.');
  } });
  const fileName = (s) => s.title.replace(/[^\p{L}\p{M}\p{N} -]/gu, '').replace(/ +/g, ' ').trim().slice(0, 60) || 'song';
  const asText = el('input', { type: 'radio', name: 'format' });
  const all = el('button', { onclick: () => {
    const found = findSongs(list, query), clear = found.every(({ song }) => picked.has(song.id));
    for (const { song } of found) if (clear) picked.delete(song.id); else picked.add(song.id);
    draw();
  } });
  const notes = el('input', { type: 'checkbox' });
  const count = () => {
    const found = findSongs(list, query);
    share.textContent = `Share ${picked.size} ${picked.size === 1 ? 'song' : 'songs'}`;
    share.disabled = !picked.size;
    all.textContent = found.length && found.every(({ song }) => picked.has(song.id)) ? 'Select none' : 'Select all';
    all.disabled = !found.length;
  };
  const draw = () => {
    const found = findSongs(list, query);
    results.replaceChildren(found.length
      ? el('ul', { className: 'songs library pick' }, ...found.map(({ song, line }) => {
        const box = el('input', { type: 'checkbox', checked: picked.has(song.id), onchange: () => {
          if (box.checked) picked.add(song.id); else picked.delete(song.id);
          count();
        } });
        return el('li', {}, el('label', {}, box, el('span', {}, ...songNames(song, query, line))));
      }))
      : el('p', { className: 'none', role: 'status' }, 'No songs found'));
    count();
  };
  draw();
  app.replaceChildren(
    el('div', { className: 'bar' }, el('button', { onclick: () => go('/') }, 'All songs'), share),
    searchField(query, (text) => { query = text; draw(); }),
    el('div', { className: 'pick-options' }, all, el('label', { className: 'check' }, notes, 'Include my notes'),
      el('div', { className: 'formats', role: 'radiogroup', 'aria-label': 'File type' },
        el('label', { className: 'check' }, el('input', { type: 'radio', name: 'format', checked: true }), 'My Tab file'),
        el('label', { className: 'check' }, asText, 'Text files (.txt)'))),
    results);
}

// ---------- Set lists ----------

function showSets() {
  document.title = 'Set lists';
  const list = sets.filter((s) => !s.deleted).sort((a, b) => setName(a).localeCompare(setName(b)));
  app.replaceChildren(
    el('div', { className: 'bar' },
      el('button', { onclick: () => go('/') }, 'All songs'),
      el('button', { className: 'main', onclick: () => go('/set/new') }, 'New set list')),
    list.length
      ? el('ul', { className: 'songs library' }, ...list.map((s) => el('li', {}, el('a', { href: `#/set/${s.id}` },
        setName(s), el('small', {}, songsIn(s).length === 1 ? '1 song' : `${songsIn(s).length} songs`)))))
      : el('div', { className: 'empty' },
        el('h1', {}, 'No set lists'),
        el('p', {}, 'A set list keeps songs in the order that you play them.')));
}

// Makes a row of a list movable. A mouse has to move a little, and a finger
// has to stay for a moment, so a click still opens the song and a swipe still scrolls.
function makeMovable(row, drop) {
  const start = (e) => {
    dragRow(e, row, (dropped) => {
      const stopClick = (click) => { click.preventDefault(); click.stopPropagation(); };
      addEventListener('click', stopClick, { capture: true, once: true }); // the end of a drag is not a click
      setTimeout(() => removeEventListener('click', stopClick, true), 300);
      drop(dropped);
    });
  };
  row.addEventListener('pointerdown', (e) => {
    if (e.button || !e.isPrimary || e.target.closest('button')) return;
    const wait = new AbortController(), on = { signal: wait.signal };
    const go = () => { wait.abort(); if (row.isConnected) start(e); };
    const hold = e.pointerType === 'mouse' ? 0 : setTimeout(go, 300);
    wait.signal.addEventListener('abort', () => clearTimeout(hold));
    addEventListener('pointermove', (move) => {
      if (Math.hypot(move.clientX - e.clientX, move.clientY - e.clientY) < 7) return;
      if (hold) wait.abort(); else go();
    }, on);
    for (const end of ['pointerup', 'pointercancel']) addEventListener(end, () => wait.abort(), on);
  });
  row.addEventListener('touchmove', (e) => { if (row.matches('.dragged')) e.preventDefault(); }, { passive: false }); // no scroll during a drag
  row.addEventListener('contextmenu', (e) => { if (row.matches('.dragged')) e.preventDefault(); }); // Android opens a menu for a held link
  row.querySelector('a').draggable = false; // the browser drags links by itself
}

// Drags a row of a list. The other rows move out of the way. `drop` gets true, or false if the drag was stopped.
function dragRow(e, row, drop) {
  const box = scroller();
  const grab = e.clientY - row.getBoundingClientRect().top;
  let y = e.clientY, shift = 0, frame;
  const place = () => {
    const natural = row.getBoundingClientRect().top - shift;
    shift = y - grab - natural;
    // Move the neighbor and not this row. A row that leaves the page for a moment loses the finger.
    for (let next; (next = row.nextElementSibling) && shift > next.offsetHeight / 2;) { shift -= next.offsetHeight; row.before(next); }
    for (let prev; (prev = row.previousElementSibling) && shift < -prev.offsetHeight / 2;) { shift += prev.offsetHeight; row.after(prev); }
    row.style.transform = `translateY(${shift}px)`;
    [...row.parentNode.children].forEach((li, i) => { li.querySelector('a').dataset.place = i + 1; });
  };
  const tick = () => { // scrolls while the row is near the top or the bottom of the screen
    const by = y < 70 ? y - 70 : y > innerHeight - 70 ? y - innerHeight + 70 : 0;
    if (by) { box.scrollTop += Math.max(-12, Math.min(12, by / 5)); place(); }
    frame = requestAnimationFrame(tick);
  };
  const done = new AbortController(), on = { signal: done.signal };
  const end = (dropped) => { done.abort(); cancelAnimationFrame(frame); drop(dropped); };
  row.setPointerCapture(e.pointerId);
  row.addEventListener('pointermove', (e) => { y = e.clientY; place(); }, on);
  row.addEventListener('pointerup', () => end(true), on);
  row.addEventListener('lostpointercapture', () => end(false), on); // a call, or a change in another window
  addEventListener('keydown', (e) => { if (e.key === 'Escape') end(false); }, on);
  row.classList.add('dragged');
  tick();
}

function showSet(id) {
  // A new set list is saved with its first name or song, so an empty one leaves nothing behind.
  const set = findSet(id) ?? (id === 'new' && { id: crypto.randomUUID(), name: '', songs: [], shifts: {} });
  if (!set) return location.replace('#/sets');
  let adding = !songsIn(set).length;
  let query = '';
  const save = (change) => {
    if (!saveSet({ ...set, ...change })) return false;
    Object.assign(set, change);
    if (location.hash === '#/set/new') {
      history.replaceState(null, '', `#/set/${set.id}`);
      shown = location.hash;
    }
    document.title = setName(set);
    return true;
  };
  const results = el('div', {});
  const draw = (focus) => {
    const y = scroller().scrollTop;
    document.title = setName(set);
    const list = songsIn(set);
    const ids = list.map((s) => s.id);
    const change = (next, ...focus) => {
      const shifts = Object.fromEntries(Object.entries(set.shifts).filter(([id]) => next.includes(id))); // a removed song loses its key here
      if (save({ songs: next, shifts })) draw(focus);
    };
    const move = (i, by) => {
      if (!ids[i + by]) return;
      const next = [...ids];
      [next[i], next[i + by]] = [next[i + by], next[i]];
      change(next, `song-${ids[i]}`);
    };
    const button = (name, icon, label, props) => {
      const b = setIcon(el('button', { className: 'icon', ...props }), icon, label);
      b.dataset.focus = name;
      return b;
    };
    const others = songs.filter((s) => !s.deleted && !ids.includes(s.id)).sort((a, b) => a.title.localeCompare(b.title));
    const searching = !!query.trim();
    const found = findSongs(list, query), foundOthers = findSongs(others, query);
    const name = el('input', { value: set.name, placeholder: 'Name, such as Friday gig', 'aria-label': 'Name of the set list', oninput: () => save({ name: name.value }) });
    const add = el('details', { className: 'add', open: adding || searching, ontoggle: () => { if (!searching) adding = add.open; } },
      el('summary', { 'data-focus': 'add' }, 'Add songs'),
      foundOthers.length
        ? el('ul', { className: 'songs library' }, ...foundOthers.map(({ song: s, line }) => el('li', {}, el('button', { onclick: () => change([...ids, s.id], 'add') },
          el('span', {}, '+'), el('span', {}, ...songNames(s, query, line))))))
        : others.length ? el('p', { className: 'note' }, 'No other songs found.') : el('p', { className: 'note' }, songs.some((s) => !s.deleted) ? 'All your songs are in this set list.' : 'You have no songs yet. Add a song first.'));
    results.replaceChildren(
      add,
      el('ol', { className: 'songs set' }, ...found.map(({ song: s, line }) => {
        const i = ids.indexOf(s.id);
        const link = songLink(s, `#/song/${s.id}/${set.id}`, { query, line, shift: shiftIn(s, set) });
        link.dataset.place = i + 1;
        link.dataset.focus = `song-${s.id}`;
        const row = el('li', {}, link, button(`remove-${s.id}`, REMOVE, `Remove ${s.title} from the set list`, { onclick: () => change(ids.filter((x) => x !== s.id), 'add') }));
        row.dataset.id = s.id;
        if (searching || ids.length < 2) return row; // the songs between two results are hidden, so a move would look wrong
        makeMovable(row, (dropped) => {
          if (dropped) save({ songs: [...row.parentNode.children].map((li) => li.dataset.id) });
          if (row.isConnected) draw([]);
        });
        link.setAttribute('aria-keyshortcuts', 'Alt+ArrowUp Alt+ArrowDown'); // the same without a mouse
        link.onkeydown = (e) => {
          const by = e.altKey && { ArrowUp: -1, ArrowDown: 1 }[e.key];
          if (by) { e.preventDefault(); move(i, by); }
        };
        return row;
      })),
      searching && !found.length ? el('p', { className: 'none' }, 'No songs found in this set list') : '');
    if (focus !== 'search') app.replaceChildren(
      el('div', { className: 'bar' },
        el('button', { onclick: () => go('/sets') }, 'Set lists'),
        findSet(set.id) && el('button', { className: 'push', onclick: () => {
          if (!confirm(`Delete "${setName(set)}"? The songs stay. You cannot undo this.`)) return;
          // Keep an empty marker, so an older backup does not bring the set list back.
          if (saveSet({ ...set, name: '', songs: [], shifts: {}, deleted: true })) location.replace('#/sets');
        } }, 'Delete')),
      el('div', { className: 'set-name' }, name),
      songs.some((s) => !s.deleted) && searchField(query, (text) => { query = text; draw('search'); }), // keeps this field, and draws only the results
      results);
    if (Array.isArray(focus)) {
      const nodes = [...app.querySelectorAll('[data-focus]')];
      focus.map((f) => nodes.find((n) => n.dataset.focus === f && !n.disabled)).find(Boolean)?.focus({ preventScroll: true });
      scroller().scrollTop = y;
    }
  };
  draw();
}

// ---------- Song ----------

const pen = document.createElement('canvas').getContext('2d');
// The app measures letters, so the fonts must be there first. One letter for each font file.
const loadFonts = (doc) => Promise.all(["1000 1em 'Nunito Sans'", "700 1em 'Nunito Sans Narrow'"].map((font) => doc.fonts.load(font, 'ašồ'))).catch(() => {});
function emWidth(text, weight) {
  pen.font = `${weight} 100px 'Nunito Sans', Roboto, sans-serif`; // the same as --font in style.css
  return pen.measureText(text).width / 100;
}

// Draws the rows of a song, for the song page and for a new song. `nameOf` gives the name of a chord in the key on the screen.
const startsSection = (b) => b.type === 'section' || !!b.words?.flat().some((p) => p.piece?.label);
function drawSong(blocks, nameOf) {
  const chordNode = (piece) => {
    const node = el('span', { className: piece.chord ? 'chord' : piece.label ? 'chord mark label' : 'chord mark' }, nameOf(piece));
    return node;
  };
  const lineNode = ({ words, row }) => {
    const bare = !words.flat().some((p) => p.text.trim());
    const line = el('div', { className: bare ? 'line bare' : 'line' }, ...(bare ? words : spaceChords(words)).map((parts) =>
      el('span', { className: 'word' }, ...parts.map((p) => {
        const lyric = el('span', { className: 'lyric' }, p.text);
        lyric.col = p.col;
        const node = el('span', { className: 'part' }, p.piece && chordNode(p.piece), lyric);
        if (bare) { // the spaces that you typed between two chords
          const next = row.pieces[row.pieces.findIndex((x) => x.col === p.col) + 1];
          if (next) node.append(el('span', { className: 'chord' }, ' '.repeat(Math.max(0, next.col - p.col - p.piece.text.length))));
        }
        if (p.need) { node.style.setProperty('--need', p.need); node.style.setProperty('--have', p.have); }
        return node;
      }))));
    line.row = row;
    return line;
  };
  // A chord hangs over the words after it, so the words keep one space. The last part before the
  // next chord gets the widths of the chord and of the words below it. CSS adds space if they are too short.
  function spaceChords(words) {
    const out = [];
    let need = 0, have = 0, last = null;
    const close = () => { if (last && need) Object.assign(last, { need, have }); };
    for (const parts of words) {
      const covered = !need || have >= need * 1.12 + 0.45;
      const word = parts.map((p) => ({ ...p }));
      // Words under one chord stay on one line, or the chord could stick out at the right edge.
      if (covered || word[0].piece) out.push(word); else out.at(-1).push(...word);
      for (const p of word) {
        if (p.piece) { close(); need = emWidth(nameOf(p.piece), 1000); have = 0; }
        have += emWidth(p.text, 600);
        last = p;
      }
    }
    close();
    return out;
  }

  // Groups that paper keeps whole: one paragraph each. A name stays with the paragraph below it.
  const groups = [];
  for (const b of blocks) {
    const last = groups.at(-1);
    const onlyName = last?.every((x) => x.type === 'section' || x.type === 'gap');
    if (!last || (startsSection(b) && !onlyName) || (b.type !== 'gap' && last.at(-1).type === 'gap' && !onlyName)) groups.push([]);
    groups.at(-1).push(b);
  }
  const blockNode = (b) => {
    if (b.type === 'line') return lineNode(b);
    const node = el('div', { className: b.type }, b.text ?? '');
    node.row = b.row;
    return node;
  };
  const groupNode = (group) => {
    let end = group.length;
    while (end > 1 && group[end - 1].type === 'gap') end--;
    const node = el('div', { className: 'group' }, ...group.slice(0, end).map(blockNode));
    node.style.setProperty('--gap', group.length - end); // empty lines below. A margin disappears at the top of a new column or page
    return node;
  };
  return groups.map(groupNode);
}

let sheet = null; // editing for the song on the screen
let undos = [], redos = []; // older versions of the open song, and the versions that Undo took away
const version = ({ title, artist, text }) => ({ title, artist, text });
let aimed = null; // what a press on the song points at

// ---------- Paper text ----------

// The print preview has its own text for a song that you edit there: { [id]: { text, from } }. It stays in
// this browser, outside the songs and the backup. `from` is the song text at that time.
let onPaper = false; // true while the page shows the paper text, for the preview and the printer
let paperView = null; // the window of the preview page
const papers = () => { try { return JSON.parse(localStorage.getItem(PAPER)) ?? {}; } catch { return {}; } };
function savePaper(song, text) {
  const all = papers();
  if (text === null || text === song.text) delete all[song.id];
  else all[song.id] = { text, from: all[song.id]?.from ?? song.text };
  try { localStorage.setItem(PAPER, JSON.stringify(all)); } catch { alert('This device has no space left. The print change is not saved.'); }
}
function showPaper(on) {
  if (onPaper === on) return;
  onPaper = on;
  if (current && papers()[current.id]) showSong(current.id);
}
addEventListener('afterprint', () => showPaper(printPanel.open));

// A new chord name can change the whole page. The click that closed its box must reach its button first.
let waiting = null;
function redraw() {
  const { draw, timer } = waiting ?? {};
  if (!draw) return;
  waiting = null;
  clearTimeout(timer);
  for (const view of [window, paperView]) view?.removeEventListener('click', redraw, true);
  draw();
}
function redrawAfterClick(draw) {
  waiting = { draw, timer: setTimeout(redraw, 400) };
  for (const view of [window, paperView]) view?.addEventListener('click', redraw, true);
}
function finishTyping() {
  paperView?.document.activeElement?.blur();
  document.activeElement?.blur(); // saves a line that is still open
  redraw();
}
function travel(from, to) {
  finishTyping(); // a line that is still open becomes a new change, which empties redos
  if (!from.length) return;
  const song = find(current.id);
  if (!saveSong({ ...song, ...from.at(-1) })) return;
  from.pop();
  to.push(version(song));
  showSong(current.id);
}
const undo = () => travel(undos, redos);
const redo = () => travel(redos, undos);

let current = null; // { id, step(n) } while a song is open
let openSet = null; // the id of the set list that the open song came from

function showSong(id) {
  const song = find(id);
  if (!song) return location.replace('#/');
  document.title = song.title;
  const rows = readRows((onPaper && papers()[id]?.text) || song.text);
  const blocks = rows.map((row) => ({ ...toBlock(row), row }));
  const chords = chordsIn(blocks);
  const from = originalKey(song, onPaper ? chordsIn(parseSong(song.text)) : chords);
  const set = findSet(openSet);
  const order = set ? songsIn(set) : [];
  const place = order.findIndex((s) => s.id === id);
  const shift = place < 0 ? song.shift : shiftIn(song, set);
  const key = shiftKey(from, shift);

  const semitones = shift > 0 ? `+${shift}` : shift < 0 ? `−${-shift}` : '0';

  const setShift = (n) => {
    const focused = document.activeElement?.dataset?.focus;
    const saved = place < 0 ? saveSong({ ...song, shift: n % 12 }) : saveSet({ ...set, shifts: { ...set.shifts, [id]: n % 12 } });
    if (saved) showSong(id);
    if (focused) app.querySelector(`[data-focus="${focused}"]`)?.focus({ preventScroll: true });
  };
  const saveLook = (change) => saveSong(Object.assign(song, { look: { ...song.look, ...change } }));
  const setLook = (change) => {
    const focused = document.activeElement?.dataset?.focus;
    if (saveLook(change)) showSong(id);
    if (focused) app.querySelector(`[data-focus="${focused}"]`)?.focus({ preventScroll: true });
  };
  current = { id, look: () => song.look, saveLook, setLook, step: (n) => setShift(shift + n) };

  // Previous and Next take the place of this page in the history, so a swipe back goes to the set list.
  const nextSong = place < 0 ? undefined : order[place + 1];
  const visit = (s) => location.replace(`#/song/${s.id}/${set.id}`);
  const setButton = (icon, label, s) => setIcon(el('button', { disabled: !s, onclick: () => visit(s) }), icon, s ? `${label}: ${s.title}` : `${label} song`);

  const button = (name, props, ...children) => {
    const b = el('button', props, ...children);
    b.dataset.focus = name;
    return b;
  };

  const nameOf = ({ text, chord }) => (chord ? transpose(chord, shift, key) : text);
  // Text and chord size: one chord of this song above its word, drawn at the chosen sizes. − and +
  // change the lit parts. A tap picks one part. A second tap on it lights both again.
  const sizeControl = () => {
    const under = blocks.flatMap((b) => b.words ?? []).filter((w) => w[0].piece?.chord && /\p{L}{2}/u.test(w[0].text));
    const example = under.find((w) => w.length === 1 && w[0].text.trim().length <= 6) ?? under[0];
    const part = (name, label, sample) => el('button', { className: `part-size ${name}-size`, onclick: () => { sizing = sizing === name ? 'both' : name; light(); } },
      el('span', {}, label), el('b', {}, sample));
    const parts = chords.length ? {
      chords: part('chords', 'Chords', nameOf(example?.[0].piece ?? { chord: chords[0] })),
      text: part('text', 'Text', example?.[0].text.replace(/[^\p{L}\p{N}]+$/u, '') ?? 'Words'),
    } : {};
    const change = (n) => setSizes(zoom + (sizing === 'chords' ? 0 : n), chordZoom + (sizing === 'text' ? 0 : n));
    const less = el('button', { onclick: () => change(-0.1) }, '−'), more = el('button', { onclick: () => change(0.1) }, '+');
    const light = () => {
      for (const [name, node] of Object.entries(parts)) node.setAttribute('aria-pressed', sizing === 'both' || sizing === name);
      const what = !chords.length || sizing === 'text' ? 'text' : sizing === 'chords' ? 'chords' : 'text and chords';
      less.setAttribute('aria-label', `Smaller ${what}`);
      more.setAttribute('aria-label', `Larger ${what}`);
    };
    light();
    return el('div', { className: 'sizes', role: 'group', 'aria-label': 'Size' },
      ...(chords.length ? Object.values(parts) : [el('span', { className: 'size-name' }, 'Text size')]), less, more);
  };

  const play = button('play', { className: 'main play', onclick: () => (scroll.on ? stopScroll() : startScroll()) });
  const speed = el('input', {
    type: 'range', min: 4, max: 80, value: song.speed,
    oninput: () => { scroll.speed = +speed.value; scroll.draw(); },
    onchange: () => { song.speed = scroll.speed = +speed.value; scroll.draw(); saveSong(song); },
  });
  const faster = (n) => { speed.value = +speed.value + n; speed.onchange(); };

  // One button shows and hides the controls, and stays in the same place. On a phone they start hidden.
  const menuButton = setIcon(el('button', { className: 'icon menu-button', onclick: () => {
    if (innerWidth < 700) return setMenu(!menuOpen);
    const glide = wordsGlide();
    const hide = app.firstElementChild.classList.toggle('no-bar');
    localStorage.setItem(NO_BAR, hide ? '1' : '');
    if (!app.querySelector('.line-edit')) fitToScreen();
    glide();
  } }), CONTROLS, 'Show or hide the controls (⌘B)');
  // The sidebar is narrow. The menu on a phone has room for a longer name.
  const names = (short, long) => [el('span', { className: 'as-sidebar' }, short), el('span', { className: 'as-menu' }, long)];
  const setMenu = (open) => {
    menuOpen = open;
    if (open) { usedInMenu.clear(); hideUnused(); }
    app.firstElementChild.classList.toggle('menu', open);
  };
  // These float over the song while the controls are hidden.
  const level = el('small', {}), sideLevel = el('b', {}); // the speed, from 1 to 20
  const cornerPlay = el('button', { className: 'play', onclick: () => play.click() }, level);
  const corner = el('div', { className: 'corner' },
    themeButton(),
    el('div', { className: 'joined' },
      setIcon(el('button', { onclick: () => faster(-4) }), SLOWER, 'Slower'),
      cornerPlay,
      setIcon(el('button', { onclick: () => faster(4) }), FASTER, 'Faster')),
    setIcon(el('button', { className: 'icon open-bar', onclick: () => { menuButton.focus({ preventScroll: true }); menuButton.click(); } }), CONTROLS, 'Show the controls (⌘B)'),
    menuButton);
  scroll.speed = song.speed;
  scroll.draw = () => {
    play.textContent = scroll.on ? 'Pause' : 'Scroll';
    setIcon(cornerPlay, scroll.on ? PAUSE : PLAY, play.textContent);
    level.textContent = sideLevel.textContent = Math.round(speed.value / 4);
  };
  scroll.draw();

  const notesOpen = !!localStorage.getItem(NOTES);
  const notesLabel = () => (song.notes ? 'Notes •' : 'Notes');
  const notesButton = button('notes', {
    'aria-expanded': notesOpen, 'aria-pressed': notesOpen,
    onclick: () => { menuOpen = false; localStorage.setItem(NOTES, notesOpen ? '' : '1'); showSong(id); app.querySelector('.notes')?.focus({ preventScroll: innerWidth >= 700 }); }, // on a phone, the notes are above the song
  }, notesLabel());
  const notes = notesOpen && el('textarea', {
    className: 'notes', rows: 3, value: song.notes, placeholder: 'Notes for this song', 'aria-label': 'Notes',
    oninput: () => { song.notes = notes.value; saveSong(song); notesButton.textContent = notesLabel(); },
    onkeydown: (e) => { if (e.key === 'Escape') notesButton.click(); },
  });

  useSizes(song.look.zoom, song.look.chords);
  const y = scroller().scrollTop;
  const oldFit = app.querySelector('.sheet')?.style.cssText;
  const { columns: inColumns, sections } = song.look;
  const hasSections = blocks.some(startsSection);
  // Tap the title or the artist and type. An empty artist shows its place only while you edit the title.
  const typed = { contenteditable: 'plaintext-only', spellcheck: false, enterKeyHint: 'done' };
  const title = el('h1', typed, song.title), artist = el('p', { className: 'artist', ...typed }, song.artist);
  const head = el('header', { className: 'head' }, title, artist,
    !notesOpen && song.notes.trim() && el('p', { className: 'song-note', onclick: () => notesButton.click() }, song.notes.trim()));
  let renamed = false;
  head.addEventListener('focusin', () => { stopScroll(); if (menuOpen) setMenu(false); });
  head.addEventListener('focusout', (e) => {
    const oneLine = (node) => node.textContent.replace(/\s+/g, ' ').trim();
    const next = { title: oneLine(title) || song.title, artist: oneLine(artist) }; // a song needs a title
    title.textContent = next.title;
    artist.textContent = next.artist;
    if (next.title !== song.title || next.artist !== song.artist) {
      undos.push(version(song));
      redos.length = 0;
      saveSong(Object.assign(song, next));
      renamed = true;
    }
    if (renamed && !head.contains(e.relatedTarget)) redrawAfterClick(() => { if (current?.id === id) showSong(id); });
  });
  head.addEventListener('input', (e) => { if (!e.target.textContent.trim()) e.target.textContent = ''; }); // the browser can leave a line break
  head.addEventListener('keydown', (e) => {
    if (e.isComposing || !['Enter', 'Escape'].includes(e.key) || !e.target.isContentEditable) return;
    e.preventDefault();
    if (e.key === 'Escape') e.target.textContent = e.target === title ? song.title : song.artist;
    e.target.blur();
  });
  app.replaceChildren(el('div', { className: `song ${localStorage.getItem(NO_BAR) ? 'no-bar' : ''} ${menuOpen ? 'menu' : ''} ${sections ? '' : 'no-sections'} ${inColumns ? 'columns' : ''}` },
    head,
    el('div', {
      className: 'sheet',
      onpointerdown: (e) => { aimed = menuOpen ? null : e.target.closest('.line-edit') ? null : sheet.aim(e.clientX, e.clientY); },
      onclick: (e) => {
        if (menuOpen) return setMenu(false); // a tap beside the menu only closes it
        if (scroll.on) return stopScroll();
        if (aimed && !e.target.closest('.line-edit') && getSelection().isCollapsed) sheet.openRow(aimed);
      },
    },
      shift !== 0 && blocks.some((b) => b.type === 'tab')
        && el('p', { className: 'warn' }, `Tab numbers stay in ${keyName(from)}. Only chord names change.`),
      ...drawSong(blocks, nameOf)),
    nextSong && el('button', { className: 'next-song', onclick: () => visit(nextSong) }, `Next: ${nextSong.title}`), // on a phone, below the song
    notes,
    el('aside', { className: 'side', 'aria-label': 'Controls' },
      el('div', { className: 'joined home' }, button('back', { onclick: () => go(place < 0 ? '/' : `/set/${set.id}`) }, 'Back'), themeButton()),
      place >= 0 && el('div', { className: 'set-place icon', role: 'group', 'aria-label': setName(set) },
        setButton(LEFT, 'Previous', order[place - 1]),
        el('span', {}, `${place + 1} of ${order.length}`),
        setButton(RIGHT, 'Next', nextSong)),
      chords.length > 0 && el('div', { className: 'key' },
        el('output', { className: 'now', 'aria-label': 'Key and semitones' }, keyName(key), el('small', {}, semitones)),
        el('div', { className: 'joined' },
          button('down', { 'aria-label': 'One semitone down', onclick: () => current.step(-1) }, '−'),
          button('up', { 'aria-label': 'One semitone up', onclick: () => current.step(1) }, '+'))),
      place >= 0 && chords.length > 0 && button('save-key', {
        disabled: shift === song.shift,
        onclick: () => { if (saveSong({ ...song, shift })) { showSong(id); say(`${keyName(key)} is now the key of the song`); } },
      }, 'Save key to song'),
      notesButton,
      sizeControl(),
      hasSections && button('sections', { 'aria-pressed': sections, onclick: () => setLook({ sections: !sections }) }, ...names('Sections', 'Show section title')),
      el('div', { className: 'joined' },
        setIcon(button('undo', { className: 'icon', onclick: undo, disabled: !undos.length }, ...names('Undo', 'Undo changes')), UNDO, 'Undo changes'),
        setIcon(button('redo', { className: 'icon', onclick: redo, disabled: !redos.length }, ...names('Redo', 'Redo changes')), REDO, 'Redo changes')),
      el('div', { className: 'joined' },
        button('print', { onclick: openPrint }, 'Print'),
        button('edit', { onclick: () => go(`/edit/${id}`) }, ...names('Edit', 'Edit raw texts'))),
      // Columns show the whole song, so they need no Scroll. See .auto-scroll in style.css.
      el('div', { className: 'reading' },
        el('div', { className: 'auto-scroll' }, el('label', { className: 'speed' }, 'Speed ', sideLevel, speed), play),
        button('columns', { className: 'wide-only', 'aria-pressed': inColumns, onclick: () => { stopScroll(); setLook({ columns: !inColumns }); } }, 'Columns'))),
    corner));
  if (menuOpen) hideUnused();
  const editor = {
    rows, el,
    toShown: (chord) => transpose(chord, shift, key),
    toStored: (chord) => transpose(chord, -shift, from),
  };
  current.editor = editor;
  sheet = createSheet({
    ...editor, root: app.querySelector('.sheet'), say,
    onChange: (text, { later, then }) => {
      undos.push(version(song));
      redos.length = 0;
      song.text = text;
      saveSong(song);
      const draw = () => {
        if (current?.id !== id) return;
        showSong(id);
        if (then) sheet.openLine(then);
      };
      if (later) redrawAfterClick(draw); else draw();
    },
  });
  // Behind the print panel, the page keeps its old size until the panel closes.
  if (printPanel.open) app.querySelector('.sheet').style.cssText = oldFit; else fitToScreen();
  scroller().scrollTop = y;
}

// With Columns on: the largest text, up to the normal size, that shows the whole song without scrolling.
const SMALLEST = 13, NARROWEST = 270; // px: text size, column width
// The largest value from `min` to `max` that is ok, or 0. If a value is ok, all smaller ones must be too:
// then a few tries find it. Each try is a full layout of the song, so trying every value is slow.
function largestOk(min, max, step, ok) {
  let low = -1, high = Math.floor((max - min) / step + 1e-6) + 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (ok(min + middle * step)) low = middle; else high = middle;
  }
  return low < 0 ? 0 : min + low * step;
}

// Call this before a change of the layout, and the result after it. Each word then moves from its old place and size to the new one.
function wordsGlide() {
  const sheet = app.querySelector('.sheet');
  const nodes = [...sheet.querySelectorAll('.word, .text, .section, .tab')];
  const measure = () => nodes.map((n) => n.getBoundingClientRect());
  const onScreen = (box) => box.bottom > 0 && box.top < innerHeight;
  const old = measure(); // in the middle of a motion, this is where the words are now
  return () => {
    sheet.getAnimations({ subtree: true }).forEach((motion) => motion.cancel());
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const now = measure();
    // One size for all, and words keep their lower edge, so a line stays straight on its way.
    const sample = nodes.findIndex((n, i) => n.matches('.word') && now[i].height && onScreen(now[i]));
    const size = sample < 0 ? 1 : old[sample].height / now[sample].height;
    nodes.forEach((node, i) => {
      const from = old[i], to = now[i], edge = node.matches('.word') ? 'bottom' : 'top';
      if (!onScreen(from) && !onScreen(to)) return;
      const x = from.left - to.left, y = from[edge] - to[edge];
      if (Math.abs(x) + Math.abs(y) < 0.5 && Math.abs(size - 1) < 0.002) return;
      node.animate({ transformOrigin: [`left ${edge}`, `left ${edge}`], transform: [`translate(${x}px, ${y}px) scale(${size})`, 'none'] },
        { duration: 300, easing: 'cubic-bezier(.2, .8, .2, 1)' });
    });
  };
}

function fitToScreen() {
  const sheet = app.querySelector('.columns .sheet');
  if (!sheet || innerWidth < 700) return;
  const style = sheet.style;
  style.setProperty('--room', '0px');
  style.removeProperty('--screen-size');
  style.setProperty('--chords', 1); // find the size as if both buttons were untouched
  const chosen = parseFloat(getComputedStyle(sheet).fontSize) / zoom;
  const height = innerHeight - (sheet.getBoundingClientRect().top + scroller().scrollTop) - (app.querySelector('.notes')?.offsetHeight ?? 0) - 16;
  const most = Math.max(1, Math.min(5, Math.floor(sheet.clientWidth / NARROWEST)));
  const fits = (size, count) => {
    style.setProperty('--screen-size', `${size}px`);
    style.setProperty('--screen-columns', count);
    return sheet.offsetHeight <= height;
  };
  const counts = Array.from({ length: most }, (_, i) => i + 1);
  // A very long song fits at no size. One quick look at the smallest text saves over 100 slow ones.
  if (counts.some((count) => fits(SMALLEST, count))) {
    const size = largestOk(chosen - Math.floor((chosen - SMALLEST) * 2) / 2, chosen, 0.5, (px) => counts.some((count) => fits(px, count)));
    if (size) {
      counts.some((count) => fits(size, count)); // the last try can be a different size
      // A− and A+ start from the size that fits. Larger text may need to scroll.
      style.removeProperty('--chords');
      if ((zoom !== 1 || chordZoom !== 1) && !counts.some((count) => fits(size * zoom, count))) style.setProperty('--room', '40vh');
      return;
    }
  }
  // Too long even at the smallest text: use the chosen size, and scroll.
  style.removeProperty('--screen-size');
  style.removeProperty('--chords');
  style.setProperty('--room', '40vh');
}
addEventListener('resize', () => { // a tablet keyboard also changes the height
  if (!app.querySelector('.line-edit')) fitToScreen();
});

// ---------- Auto-scroll and screen lock ----------

const scroll = { on: false, speed: 18, draw: null };

function startScroll() {
  scroll.on = true;
  scroll.draw();
  let y = scroller().scrollTop, last = performance.now();
  const frame = (now) => {
    if (!scroll.on) return;
    if (Math.abs(scroller().scrollTop - y) > 3) y = scroller().scrollTop; // the user moved the page by hand
    y += scroll.speed * Math.min(now - last, 100) / 1000;
    last = now;
    scroller().scrollTop = y;
    if (y >= scroller().scrollHeight - scroller().clientHeight) stopScroll();
    else requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

function stopScroll() {
  scroll.on = false;
  scroll.draw?.();
}

let wakeLock = null;
async function keepAwake() {
  if (!current || document.hidden || (wakeLock && !wakeLock.released)) return;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (current) wakeLock = lock;
    else lock.release();
  } catch { /* old browser or low battery: the screen follows system settings */ }
}
document.addEventListener('visibilitychange', keepAwake);

// ---------- Print ----------

const A4 = { short: 210, long: 297 }; // mm
const MARGIN = 10, SPARE = 3; // mm. MARGIN is also in print.css.
const MM = 96 / 25.4; // px in one mm
const CHORD = { min: 0.4, max: 2 }; // readLook in music.js has the same limits, also for TEXT.min and TEXT.most
const TEXT = { min: 7, max: 24, most: 40, normal: 11, wrap: 15 }; // pt. `max` is for the automatic size, `most` for the buttons. Above `wrap`, text grows only while no more lines wrap.
const MAX_SPREAD = 0.15; // em, extra space below each line. Lines stay close, even if the page end stays empty

// Settings are saved with the song.
const printOptions = () => ({ ...current.look().print });

const pageSize = ({ landscape }) =>
  (landscape ? { width: A4.long, height: A4.short } : { width: A4.short, height: A4.long });

// The automatic size for each drawn song and each set of options, so the same question is measured once.
const measured = new WeakMap();

// Finds the largest text that puts the song on one page. Returns { size, columns, onePage }.
function fitToPage() {
  if (!current) return null;
  finishTyping();
  showPaper(true);
  const options = printOptions();
  const paper = pageSize(options);
  const css = document.getElementById('print-css');
  const root = document.documentElement.style;
  const page = app.firstElementChild;
  const y = scroller().scrollTop;
  document.getElementById('print-page').textContent = `@page { size: ${paper.width}mm ${paper.height}mm; }`;
  root.setProperty('--whole', options.wholeSections ? 'avoid' : 'auto');
  root.setProperty('--chord-size', options.chordSize); // before the measuring, so larger chords still fit the page
  css.sheet.media.mediaText = 'all'; // measure with the paper styles, before the browser can draw them
  document.body.style.width = `${paper.width - 2 * MARGIN}mm`;

  const maxHeight = (paper.height - 2 * MARGIN - SPARE) * MM;
  const fits = (size, columns) => {
    root.setProperty('--size', `${size}pt`);
    root.setProperty('--columns', columns);
    return page.getBoundingClientRect().height <= maxHeight
      && [...page.querySelectorAll('.tab')].every((t) => t.scrollWidth <= t.clientWidth + 1);
  };
  const lines = [...page.querySelectorAll('.line, .text')];
  const heights = (size) => lines.map((l) => l.getBoundingClientRect().height / size); // a wrapped line is higher
  const largest = (columns) => {
    if (!fits(TEXT.min, columns)) return 0;
    fits(TEXT.wrap, columns);
    const before = heights(TEXT.wrap);
    return largestOk(TEXT.min, TEXT.max, 0.25, (size) =>
      fits(size, columns) && (size <= TEXT.wrap || heights(size).every((h, i) => h < before[i] * 1.2)));
  };
  root.setProperty('--spread', '0em');
  const best = (font) => {
    root.setProperty('--words', font);
    const sizes = { 1: options.columns === 2 ? 0 : largest(1), 2: options.columns === 1 ? 0 : largest(2) };
    // One column reads better, so on Auto, two columns must give clearly larger text.
    const columns = options.columns === 'auto' ? (Math.min(sizes[2], TEXT.wrap) > sizes[1] * 1.15 ? 2 : 1) : options.columns;
    return { font, columns, size: sizes[columns] };
  };
  // When one wide line stops the text from growing, narrow letters let the whole song grow.
  const findAuto = () => {
    const normal = best('inherit'), narrow = best('var(--narrow)');
    return narrow.size >= normal.size * 1.1 && narrow.size ? narrow : normal;
  };
  if (!measured.has(page)) measured.set(page, {});
  const known = measured.get(page);
  const auto = known[[options.landscape, options.columns, options.chordSize, options.wholeSections]] ??= findAuto();
  root.setProperty('--words', auto.font);
  let columns = !options.onePage && options.columns === 'auto' ? 1 : auto.columns;
  let size = options.onePage ? auto.size || TEXT.normal : TEXT.wrap;
  let onePage = options.onePage && auto.size > 0;
  if (options.textSize) { // the size from the buttons, unless it breaks the one-page choice
    const choices = options.columns === 'auto' && options.onePage ? [columns, 3 - columns] : [columns];
    const fitting = choices.find((c) => fits(options.textSize, c));
    if (fitting || !options.onePage) {
      size = options.textSize;
      columns = fitting ?? columns;
      onePage = !!fitting;
    }
  }
  root.setProperty('--size', `${size}pt`);
  root.setProperty('--columns', columns);
  // Space still left at the bottom goes between the lines.
  if (onePage) {
    const spread = largestOk(0.01, MAX_SPREAD, 0.02, (em) => { root.setProperty('--spread', `${em}em`); return fits(size, columns); });
    root.setProperty('--spread', `${spread}em`);
  }

  document.body.style.width = '';
  css.sheet.media.mediaText = 'print';
  scroller().scrollTop = y;
  return { size, columns, onePage };
}
addEventListener('beforeprint', fitToPage); // also covers Print in the browser menu

const printPanel = document.getElementById('print-panel');

// The song for the preview. There, the title and the artist are not for editing.
function songCopy() {
  const copy = app.firstElementChild.cloneNode(true);
  for (const n of copy.querySelectorAll('[contenteditable]')) n.removeAttribute('contenteditable');
  return copy;
}

function openPrint() {
  stopScroll();
  finishTyping();
  showPaper(true);
  const options = printOptions();
  const result = el('p', { className: 'result', role: 'status' });
  const newFrame = (title) => el('iframe', {
    title, tabIndex: -1,
    srcdoc: '<!DOCTYPE html><link rel="stylesheet" href="style.css"><link rel="stylesheet" href="print.css"><body>',
  });
  const main = newFrame('Print preview'), strip = newFrame('All pages');
  const paper = el('div', { className: 'paper' }, main);
  const stage = el('div', { className: 'stage' }, paper);
  const pageButtons = el('div', { className: 'page-buttons' });
  const gallery = el('div', { className: 'gallery' }, el('div', { className: 'strip' }, strip, pageButtons));
  const points = el('output', { className: 'percent' });
  let page = 0;
  let fit = null;

  // Lays the song out as a row of pages. Each page is one CSS column, so the browser breaks
  // the text in the same places as on paper. Returns the number of pages.
  const GAP = 8; // mm between two pages
  const layOut = (frame, { width, height }, onePage) => {
    const doc = frame.contentDocument;
    const song = doc.body.firstElementChild;
    doc.documentElement.style.cssText = document.documentElement.style.cssText;
    doc.documentElement.style.overflow = 'hidden';
    doc.documentElement.style.background = `repeating-linear-gradient(90deg, #fff 0 ${width}mm, #0d1713 ${width}mm ${width + GAP}mm)`;
    doc.body.style.cssText = `padding: ${MARGIN}mm; background: none;`;
    song.style.cssText = `width: ${width - 2 * MARGIN}mm; height: ${height - 2 * MARGIN}mm; ${onePage ? '' : `columns: 1; column-fill: auto; column-gap: ${2 * MARGIN + GAP}mm;`}`;
    if (onePage) return 1;
    return Math.max(1, Math.round((song.scrollWidth / MM + 2 * MARGIN + GAP) / (width + GAP)));
  };

  const update = () => {
    if (JSON.stringify(options) !== JSON.stringify(current.look().print)) current.saveLook({ print: { ...options } });
    fit = fitToPage();
    if (fit) points.textContent = `${fit.size} pt`;
    if (!fit || !main.contentDocument?.body?.firstElementChild || !strip.contentDocument?.body) return;
    const size = pageSize(options);
    const pages = layOut(main, size, fit.onePage);
    if (pages > 1) { // one page shows no strip
      const body = strip.contentDocument.body;
      if (!body.firstElementChild) body.append(songCopy());
      layOut(strip, size, fit.onePage);
    }
    page = Math.min(page, pages - 1);

    gallery.hidden = pages === 1;
    const small = 120 / (size.height * MM);
    const pitch = (size.width + GAP) * MM * small;
    strip.style.cssText = `width: ${pages * (size.width + GAP) - GAP}mm; height: ${size.height}mm; transform: scale(${small})`;
    strip.parentElement.style.cssText = `width: ${pages * pitch - GAP * MM * small}px; height: 120px`;
    pageButtons.replaceChildren(...Array.from({ length: pages }, (_, i) => {
      const b = el('button', {
        'aria-label': `Page ${i + 1}`, 'aria-pressed': i === page,
        onclick: () => { page = i; update(); pageButtons.children[i].focus(); },
      }, String(i + 1));
      b.style.cssText = `left: ${i * pitch}px; width: ${size.width * MM * small}px`;
      return b;
    }));

    main.contentDocument.body.style.transform = `translateX(${-page * (size.width + GAP)}mm)`;
    main.contentDocument.documentElement.style.background = '#fff';
    const scale = Math.min(stage.clientWidth / (size.width * MM), stage.clientHeight / (size.height * MM));
    paper.style.cssText = `width: ${size.width * MM * scale}px; height: ${size.height * MM * scale}px`;
    main.style.cssText = `width: ${size.width}mm; height: ${size.height}mm; transform: scale(${scale})`;
    result.textContent = pages === 1 ? 'Fits one page.'
      : `${pages} pages.${options.onePage ? ' Too long for one page at a readable size.' : ''}`;
  };
  // The browser draws the pressed button first, then does the work. The loader is in CSS: it shows
  // only if the work is slow, and it moves while the work runs.
  let jobs = [];
  const runJobs = () => {
    const now = jobs;
    jobs = [];
    now.forEach((job) => job());
    stage.classList.remove('busy');
  };
  finishPrintJobs = runJobs;
  const soon = (job) => {
    if (jobs.includes(job)) return;
    jobs.push(job);
    if (jobs.length > 1) return;
    stage.classList.add('busy');
    requestAnimationFrame(() => setTimeout(runJobs));
  };
  const copySong = () => {
    main.contentDocument.body.replaceChildren(songCopy());
    strip.contentDocument.body.replaceChildren(); // update() fills it
    const nodes = (from) => from.querySelectorAll('.line, .text, .section, .tab, .gap, .lyric');
    const copies = nodes(main.contentDocument.body);
    nodes(app.firstElementChild).forEach((node, i) => { copies[i].row = node.row; copies[i].col = node.col; });
    paperSheet = createSheet({
      ...current.editor, root: main.contentDocument.querySelector('.sheet'), say: (text) => { result.textContent = text; },
      onChange: (text, { later, then }) => {
        const song = find(current.id);
        paperUndos.push(papers()[song.id]?.text ?? null);
        paperRedos.length = 0;
        savePaper(song, text);
        const draw = () => {
          if (!printPanel.open || !printPanel.contains(main)) return;
          redrawPaper();
          if (then) paperSheet.openLine(then);
        };
        if (later) redrawAfterClick(draw); else draw();
      },
    });
    update();
    showEdits();
  };
  const redrawPaper = () => { showSong(current.id); copySong(); };

  // The page in the preview takes the same edits as the song page.
  let paperSheet = null;
  const paperUndos = [], paperRedos = [];
  const editNote = el('p', {});
  const setPaper = (text) => { savePaper(find(current.id), text); redrawPaper(); };
  const travelPaper = (from, to) => {
    finishTyping();
    if (!from.length) return;
    to.push(papers()[current.id]?.text ?? null);
    setPaper(from.pop());
  };
  const undoPaper = () => travelPaper(paperUndos, paperRedos), redoPaper = () => travelPaper(paperRedos, paperUndos);
  const undoButton = el('button', { onclick: undoPaper }, 'Undo');
  const redoButton = el('button', { onclick: redoPaper }, 'Redo');
  const resetButton = el('button', { onclick: () => {
    finishTyping();
    paperUndos.push(papers()[current.id]?.text ?? null);
    paperRedos.length = 0;
    setPaper(null);
  } }, 'Reset');
  const showEdits = () => {
    const edits = papers()[current.id];
    editNote.textContent = !edits ? 'Tap the page to edit it. The song stays the same.'
      : edits.from === find(current.id).text ? 'This page has its own text. The song stays the same.'
        : 'The song changed after you edited this page. Reset shows the new song.';
    undoButton.disabled = !paperUndos.length;
    redoButton.disabled = !paperRedos.length;
    resetButton.disabled = !edits;
  };
  const listen = () => {
    paperView = main.contentWindow;
    let target = null;
    paperView.addEventListener('pointerdown', (e) => { target = e.target.closest('.line-edit') ? null : paperSheet?.aim(e.clientX, e.clientY); });
    paperView.addEventListener('click', (e) => { if (target && !e.target.closest('.line-edit')) paperSheet.openRow(target); });
    paperView.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') printPanel.close();
      else if (!(e.metaKey || e.ctrlKey)) return;
      else if (e.key.toLowerCase() === 'p') printNow();
      else if (e.key.toLowerCase() === 'z' && !e.shiftKey && !e.target.closest('input')) undoPaper();
      else if (isRedo(e) && !e.target.closest('input')) redoPaper();
      else return;
      e.preventDefault();
    });
  };
  Promise.all([main, strip].map((frame) => new Promise((done) => { frame.onload = done; })))
    .then(() => Promise.all([main, strip].map((frame) => frame.contentDocument && loadFonts(frame.contentDocument))))
    .then(() => { if (current && printPanel.contains(main)) { listen(); copySong(); } });
  const look = (change) => soon(() => { current.setLook(change); copySong(); });

  const choice = (legend, name, values) => el('fieldset', {}, el('legend', {}, legend),
    ...values.map(([value, text]) => el('label', { className: 'check' },
      el('input', { type: 'radio', name, checked: options[name] === value, onchange: () => {
        options[name] = value;
        if (name === 'onePage') options.textSize = null; // back to the automatic size
        soon(update);
      } }), text)));

  const check = (text, checked, change) => el('label', { className: 'check' },
    el('input', { type: 'checkbox', checked, onchange: (e) => change(e.target.checked) }), text);

  const percent = el('output', { className: 'percent' });
  const setChordSize = (value) => {
    options.chordSize = Math.min(CHORD.max, Math.max(CHORD.min, Math.round(value * 10) / 10));
    percent.textContent = `${Math.round(options.chordSize * 100)}%`;
  };
  setChordSize(options.chordSize);
  const setTextSize = (size) => {
    options.textSize = Math.min(TEXT.most, Math.max(TEXT.min, size));
    update();
    if (options.onePage && fit.size !== options.textSize) { // too large for one page
      options.onePage = false;
      printPanel.querySelector('input[name=onePage]:not(:checked)').checked = true;
      update();
    }
  };
  const step = (text, label, onclick) => el('button', { className: 'step', 'aria-label': label, onclick }, text);
  const chordStep = (change) => () => { setChordSize(options.chordSize + change); soon(update); };

  // The same key as on the song page.
  const keyNow = el('output', { className: 'percent' });
  const showKey = () => { keyNow.textContent = app.querySelector('.now')?.innerText.replace(/\s+/g, ' ') ?? ''; };
  showKey();
  const keyStep = (n) => () => soon(() => { current.step(n); showKey(); copySong(); });

  printPanel.replaceChildren(
    el('div', { className: 'preview' }, stage, gallery, el('div', { className: 'paper-edit' }, editNote, undoButton, redoButton, resetButton)),
    el('div', { className: 'options' },
      el('h2', {}, 'Print'),
      app.querySelector('.now') && el('fieldset', {}, el('legend', {}, 'Key'),
        el('div', { className: 'check' }, step('−', 'Print one semitone down', keyStep(-1)), keyNow, step('+', 'Print one semitone up', keyStep(1)))),
      choice('Direction', 'landscape', [[false, 'Portrait'], [true, 'Landscape']]),
      choice('Pages', 'onePage', [[true, 'One'], [false, 'Any']]),
      choice('Columns', 'columns', [['auto', 'Auto'], [1, '1'], [2, '2']]),
      el('fieldset', {}, el('legend', {}, 'Text size'),
        el('div', { className: 'check' },
          step('−', 'Smaller print', () => soon(() => setTextSize(Math.ceil(fit.size) - 1))), points,
          step('+', 'Larger print', () => soon(() => setTextSize(Math.floor(fit.size) + 1))))),
      app.querySelector('.chord') && el('fieldset', {}, el('legend', {}, 'Chord size'),
        el('div', { className: 'check' }, step('−', 'Smaller chords', chordStep(-0.1)), percent, step('+', 'Larger chords', chordStep(0.1)))),
      el('fieldset', {}, el('legend', {}, 'Sections'),
        app.querySelector('.section, .label') && check('Show names', current.look().sections, (on) => look({ sections: on })),
        check('Keep whole', options.wholeSections, (on) => { options.wholeSections = on; soon(update); })),
      result,
      el('div', { className: 'actions' },
        el('button', { onclick: () => printPanel.close() }, 'Cancel'),
        el('button', { className: 'main', onclick: printNow }, 'Print'))));
  printPanel.showModal();
  printPanel.querySelector('.main').focus();
  onresize = () => { if (printPanel.open && !paperView?.document.querySelector('.line-edit')) update(); };
}

let finishPrintJobs = () => {}; // does the work of the last button press now
let printing = false; // the panel closes before the printer reads the page
function printNow() {
  finishPrintJobs();
  finishTyping();
  printing = true;
  printPanel.close();
  print();
}
printPanel.addEventListener('close', () => {
  finishPrintJobs();
  paperView = null;
  if (!printing) showPaper(false);
  printing = false;
  fitToScreen(); // the key can be different now
});

// ---------- Edit ----------

let unsavedEdit = () => false;

function showEdit(id) {
  const old = find(id);
  if (!old && id !== 'new') return location.replace('#/');
  const song = old ?? { id: crypto.randomUUID(), title: '', artist: '', text: '', notes: '', key: '', shift: 0, speed: 18, look: readLook() };
  document.title = old ? `Edit ${song.title}` : 'Add song';
  // Leaves no second copy of a page in the history, so one swipe back always goes one page back.
  const cameFrom = before || '#/';
  const songPage = cameFrom.startsWith(`#/song/${song.id}`) ? cameFrom : `#/song/${song.id}`; // can include a set list
  const shift = shiftIn(song, findSet(songPage.split('/')[3]));

  const title = el('input', { value: song.title, autocomplete: 'off' });
  const artist = el('input', { value: song.artist, autocomplete: 'off' });
  // The text is in the key on the screen, so a chord that you add stays what you typed.
  const from = originalKey(song, chordsIn(parseSong(song.text)));
  const change = (value, n, to) => (shift ? changeChords(value, (chord) => transpose(chord, n, to)) : value);
  const shownText = change(song.text, shift, shiftKey(from, shift));
  const stored = new Map(shownText.split('\n').map((line, i) => [line, song.text.split('\n')[i]])); // untouched lines keep their exact text
  const toSong = (value) => value.split('\n').map((line) => stored.get(line) ?? change(line, -shift, from)).join('\n');

  const text = el('textarea', { value: shownText, 'aria-label': 'Lyrics and chords', spellcheck: false, autocapitalize: 'off', placeholder: PASTE_HELP });
  const auto = el('option', { value: '' });
  const key = el('select', {}, auto, ...[false, true].flatMap((minor) =>
    Array.from({ length: 12 }, (_, pc) => keyName({ pc, minor }))).map((k) => el('option', { value: k }, k)));
  key.value = song.key;
  const keyField = el('label', { className: 'key-field' }, old ? 'Original key' : 'Key', key);
  const updateGuess = () => {
    const chords = chordsIn(parseSong(toSong(text.value)));
    auto.textContent = chords.length ? `${keyName(guessKey(chords))} (guess)` : 'No chords found';
    keyField.hidden = !old && !chords.length; // a new page starts with only the places to type
  };
  text.oninput = updateGuess;
  updateGuess();

  const leave = (to) => (cameFrom === to ? history.back() : location.replace(to));
  unsavedEdit = () => title.value !== song.title || artist.value !== song.artist || text.value !== shownText || key.value !== song.key;

  const save = () => {
    if (!text.value.trim()) { say('Paste a song first'); return old ? text.focus() : openText(); }
    if (!title.value.trim()) { say('Give the song a title'); return title.focus(); }
    if (!saveSong({ ...song, title: title.value.trim(), artist: artist.value.trim(), text: toSong(text.value), key: key.value })) return;
    unsavedEdit = () => false;
    leave(songPage);
  };
  const remove = () => {
    if (!confirm(`Delete "${song.title}"? You cannot undo this.`)) return;
    savePaper(song, null);
    // Keep an empty marker, so an older backup does not bring the song back.
    if (!store([...songs.filter((s) => s.id !== id),
      { ...song, title: '', artist: '', text: '', notes: '', key: '', deleted: true, updatedAt: Date.now() }])) return;
    unsavedEdit = () => false;
    leave('#/');
  };

  // A new song looks like the song page from the start. The text shows as the finished song, and a tap opens it.
  const drawn = el('div', { className: 'sheet', tabIndex: 0, role: 'button', 'aria-label': 'Change the lyrics and chords' });
  const openText = (at = text.value.length) => {
    text.hidden = false;
    drawn.hidden = true;
    text.focus();
    text.setSelectionRange(at, at);
  };
  const drawText = () => {
    const rows = readRows(text.value), blocks = rows.map((row) => ({ ...toBlock(row), row })), chords = chordsIn(blocks);
    const shownKey = chords.length ? originalKey({ key: key.value }, chords) : null;
    drawn.replaceChildren(...drawSong(blocks, ({ text, chord }) => (chord ? transpose(chord, 0, shownKey) : text)));
    drawn.onclick = (e) => { // the caret goes to the row under the finger
      let node = e.target;
      while (node !== drawn && !node.row) node = node.parentNode;
      const before = node.row ? rows.slice(0, rows.indexOf(node.row)) : rows;
      openText(before.reduce((n, row) => n + row.source.length + 1, 0));
    };
    text.hidden = true;
    drawn.hidden = false;
  };
  if (!old) {
    Object.assign(title, { placeholder: 'Song title', ariaLabel: 'Title', className: 'as-title', enterKeyHint: 'next' });
    Object.assign(artist, { placeholder: 'Artist', ariaLabel: 'Artist', className: 'artist', enterKeyHint: 'next' });
    drawn.hidden = true;
    drawn.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openText(); } };
    text.onblur = () => { if (text.value.trim() && document.hasFocus()) drawText(); }; // not while you copy from another app
    text.onpaste = () => { if (!text.value.trim()) setTimeout(() => text.blur()); };
    key.addEventListener('change', () => { if (text.hidden) drawText(); });
    for (const [field, next] of [[title, () => artist.focus()], [artist, () => (text.hidden ? drawn.focus() : openText())]]) {
      field.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); next(); } };
      field.onpaste = (e) => { // a whole song goes to its own place
        const pasted = e.clipboardData.getData('text/plain');
        if (!pasted.trim().includes('\n') || text.value.trim()) return;
        e.preventDefault();
        text.value = pasted;
        updateGuess();
        drawText();
      };
    }
  }

  app.replaceChildren(el('div', { className: old ? 'edit' : 'edit new' },
    el('div', { className: 'bar' },
      el('button', { onclick: () => leave(old ? songPage : '#/') }, 'Cancel'),
      old && setIcon(el('button', { className: 'icon', onclick: remove }), REMOVE, 'Delete this song'),
      el('button', { className: 'main push', onclick: save }, 'Save')),
    ...(old ? [el('div', { className: 'fields' },
      el('label', { className: 'title' }, 'Title', title),
      el('label', { className: 'title' }, 'Artist', artist),
      keyField),
    el('label', { className: 'body' }, shift ? `Lyrics and chords, in ${keyName(shiftKey(from, shift))} (${shift > 0 ? '+' : '−'}${Math.abs(shift)}), the same as on the screen` : 'Lyrics and chords', text)]
      : [el('div', { className: 'head' }, title, artist, keyField), el('div', { className: 'body' }, text), drawn])));
  if (!old) title.focus();
}

// ---------- Pages ----------

let shown = null;
let before = ''; // the page before this one
function showPage() {
  const [, page, id, set] = location.hash.split('/');
  if (page === 'song') { openSet = set; showSong(id); }
  else if (page === 'edit') showEdit(id);
  else if (page === 'share') showShare();
  else if (page === 'sets') showSets();
  else if (page === 'set') showSet(id);
  else showList();
}
function route() {
  if (location.hash === shown) return;
  if (unsavedEdit() && !confirm('Leave without saving your changes?')) {
    history.pushState(null, '', shown);
    return;
  }
  unsavedEdit = () => false;
  before = shown;
  shown = location.hash;
  finishPrintJobs(); // while the song is still open
  printPanel.close();
  stopScroll();
  document.activeElement?.blur();
  current = null;
  openSet = null;
  onPaper = false;
  sizing = 'both';
  menuOpen = false;
  undos = [];
  redos = [];
  useSizes(+localStorage.getItem(ZOOM));
  showPage();
  scroller().scrollTop = 0;
  if (current) keepAwake();
  else wakeLock?.release();
}

// Command+Shift+Z, or Control+Y on Windows. Command+Y stays with the browser.
const isRedo = (e) => ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'z') || (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === 'y');

// A tap beside the open menu of the song list only closes it. Without this, it also opens the song below the finger.
let closesMenu = false;
addEventListener('pointerdown', (e) => {
  closesMenu = 'popover' in HTMLElement.prototype && !!document.querySelector('.more:popover-open') && !e.target.closest('.more, .dots');
}, true);
addEventListener('click', (e) => {
  if (closesMenu) { e.preventDefault(); e.stopPropagation(); }
  closesMenu = false;
}, true);

addEventListener('hashchange', route);
addEventListener('beforeunload', (e) => { if (unsavedEdit()) e.preventDefault(); });
addEventListener('storage', (e) => { // another window changed the songs
  if (e.key !== SONGS) return;
  ({ songs, sets } = load());
  if (current) showSong(current.id);
  else if (!location.hash.startsWith('#/edit')) showPage();
});
addEventListener('keydown', (e) => {
  const size = { '+': 0.1, '=': 0.1, '-': -0.1, _: -0.1, 0: 0 }[e.key];
  if ((e.metaKey || e.ctrlKey) && !e.altKey && size !== undefined) {
    e.preventDefault(); // replaces the browser zoom, which would also grow the buttons
    if (!printPanel.open) setSizes(size ? zoom + size : 1, size ? chordZoom + size : 1);
    return;
  }
  if (!current) return;
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'p') {
    e.preventDefault();
    if (printPanel.open) printNow(); else openPrint();
  } else if (!printPanel.open && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b') {
    e.preventDefault();
    app.querySelector('.menu-button').click();
  } else if (printPanel.open || e.target.closest('textarea, [contenteditable]')) {
    return; // a space typed in a note or a title must not start the scroll
  } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !e.target.closest('input[aria-label]')) {
    e.preventDefault();
    undo();
  } else if (isRedo(e) && !e.target.closest('input[aria-label]')) {
    e.preventDefault();
    redo();
  } else if ((e.metaKey || e.ctrlKey) && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    e.preventDefault();
    current.step(e.key === 'ArrowUp' ? 1 : -1);
  } else if (e.key === ' ' && !e.target.closest('button, input')) {
    e.preventDefault();
    if (scroll.on) stopScroll(); else if ([...app.querySelectorAll('.play')].some((b) => b.getClientRects().length)) startScroll();
  } else if (scroller() === document.body && !e.metaKey && !e.ctrlKey && !e.altKey && !e.target.closest('input')) {
    // The browser sends these keys to the window, but here the song scrolls. Page pedals use them too.
    const page = document.body, screen = page.clientHeight * 0.875;
    const by = { PageDown: screen, PageUp: -screen, ArrowDown: 40, ArrowUp: -40, End: page.scrollHeight, Home: -page.scrollHeight }[e.key];
    if (!by) return;
    e.preventDefault();
    page.scrollTop += by; // no smooth motion: a second quick press would cut the first one short
  }
});
addEventListener('wheel', (e) => { // the wheel over the controls scrolls the song too
  const side = e.target.closest?.('.side');
  if (side && side.scrollHeight <= side.clientHeight && !e.ctrlKey && scroller() === document.body) document.body.scrollTop += e.deltaY;
}, { passive: true });

// A link can open a song directly. Then the song list goes before it, so a swipe back has a place to go.
if (history.length === 1 && location.hash.length > 2) {
  const { hash } = location;
  history.replaceState(null, '', '#/');
  history.pushState(null, '', hash);
}
const fonts = loadFonts(document);
const late = await Promise.race([fonts, new Promise((done) => setTimeout(done, 1000, true))]);
route();
if (late === true) fonts.then(() => { if (current && !app.querySelector('.line-edit')) showSong(current.id); }); // a slow network: measure again
navigator.storage?.persist?.();
navigator.serviceWorker?.register('sw.js');
