// Chord parsing, transposition and backup merging. No DOM here, so test.mjs can run it in Node.

const PITCH = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const FLAT_KEYS = [1, 3, 5, 8, 10]; // Db Eb F Ab Bb major, and their relative minors

const mod = (n) => ((n % 12) + 12) % 12;

const EXT = '(?:maj|min|dim|aug|sus|add|omit|no|m|M|°|ø|Δ|\\+|[#b♯♭]?\\d)';
const CHORD = new RegExp(`^([A-G])([#b♯♭]?)((?:${EXT}|/9|\\(${EXT}+\\))*)(?:/([A-G])([#b♯♭]?))?$`);
const FILLER = /^(?:[|\-–,.*%:/]+|\(?(?:x\d+|\d+x)\)?|N\.?C\.?)$/i;

const pitch = (letter, accidental) =>
  mod(PITCH[letter] + (/[#♯]/.test(accidental) ? 1 : /[b♭]/.test(accidental) ? -1 : 0));

export function parseChord(raw) {
  const m = CHORD.exec(raw);
  if (!m) return null;
  return { raw, root: pitch(m[1], m[2]), quality: m[3], bass: m[4] ? pitch(m[4], m[5]) : null };
}

// ---------- Song text ----------

const isTab = (line) => /^\s*[A-Ga-g][#b]?\s*[|:]?.*-{3,}/.test(line) && !/[h-z]{3,}/i.test(line);

// Returns [{ col, text, chord? }], or null when the line is not a chord line.
export function chordPieces(line) {
  const pieces = [];
  let start = 0;
  const label = /^\s*(?:\[([^\]]+)\]|[A-Za-z][\w -]*:)/.exec(line);
  if (label && !parseChord(label[1] ?? '')) {
    pieces.push({ col: 0, text: label[0].trim(), label: true });
    start = label[0].length;
  }
  let found = false;
  for (const m of line.slice(start).matchAll(/[|\-–,]+|[^\s|\-–,]+/g)) {
    const col = start + m.index;
    const bare = m[0].replace(/^[([]|[\])]$/g, '');
    const chord = parseChord(m[0]) ?? parseChord(bare);
    if (chord) found = true;
    else if (!FILLER.test(m[0])) return null;
    pieces.push({ col, text: m[0], ...(chord && { chord }) });
  }
  return found ? pieces : null;
}

// Finds [C] style chords. Section names such as [Chorus] do not match.
const bracketChords = (line) =>
  [...line.matchAll(/\[\s*([^\[\]\s]+)\s*\]/g)].filter((m) => parseChord(m[1]));

// "[C]  [G]" or "[C][G]" is a chord line: drop the brackets and keep each chord at the column of its [.
function openBrackets(line) {
  let out = line;
  for (const m of bracketChords(line)) {
    out = out.slice(0, m.index) + m[1].padEnd(m[0].length) + out.slice(m.index + m[0].length);
  }
  return out !== line && chordPieces(out) ? out : line;
}

// "[C]Hello [G]world" has chords inside the lyric. Returns { pieces, lyric }, or null.
function inlineChords(line) {
  const found = bracketChords(line);
  if (!found.length) return null;
  const pieces = [];
  let lyric = '', from = 0;
  // "one [C] two" has a space on each side of the chord. The lyric needs only one.
  const add = (text) => { lyric += /(^|\s)$/.test(lyric) && pieces.length ? text.trimStart() : text; };
  for (const m of found) {
    add(line.slice(from, m.index));
    if (pieces.at(-1)?.col === lyric.length) lyric += ' '; // two chords in a row need two columns
    pieces.push({ col: lyric.length, text: m[1], chord: parseChord(m[1]) });
    from = m.index + m[0].length;
  }
  add(line.slice(from));
  return { pieces, lyric };
}

// A chord just before a word belongs to that word. Without this, the chord opens a gap in the lyric.
function snapToWords(pieces, lyric) {
  const taken = new Set(pieces.map((p) => p.col));
  return pieces.map((p) => {
    const space = /^\s{1,2}(?=\S)/.exec(lyric.slice(p.col))?.[0].length ?? 0;
    const free = !taken.has(p.col + 1) && !taken.has(p.col + space);
    return space && free ? { ...p, col: p.col + space } : p;
  });
}

// Cuts a chord line and its lyric into words, so the page can wrap without
// separating a chord from its syllable. Each word is a list of { piece?, text }.
function toWords(pieces, lyric) {
  const at = new Map(pieces.map((p) => [p.col, p]));
  const wordStarts = new Set([...lyric.matchAll(/\S+/g)].map((m) => m.index));
  const cuts = [...new Set([0, ...at.keys(), ...wordStarts])].sort((a, b) => a - b);
  const words = [];
  cuts.forEach((col, i) => {
    const part = { col, piece: at.get(col), text: lyric.slice(col, cuts[i + 1] ?? undefined) };
    if (!part.piece && !part.text) return;
    const midWord = col > 0 && /\S/.test(lyric[col - 1] ?? '') && /\S/.test(lyric[col] ?? '');
    if (midWord && words.length) words.at(-1).push(part);
    else words.push([part]);
  });
  return words;
}

const openTabs = (line) => line.replace(/\u00a0/g, ' ').replace(/[^\t]*\t/g, (s) => s.slice(0, -1).padEnd(Math.ceil(s.length / 8) * 8));

// Reads the text into rows. `source` is the untouched text of the row, one or two lines.
export function readRows(text) {
  const source = text.replace(/\r\n?/g, '\n').split('\n');
  const lines = source
    .map((l) => openTabs(l).trimEnd())
    .map(openBrackets);
  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const add = (row, count = 1) => rows.push({ ...row, source: source.slice(i, i + count).join('\n') });
    if (!line.trim()) { add({ type: 'gap', text: '' }); continue; }
    if (isTab(line)) { add({ type: 'tab', text: line }); continue; }
    const inline = inlineChords(line);
    const pieces = chordPieces(line);
    if (inline && !pieces) add({ type: 'line', ...inline, inline: true });
    else if (pieces) {
      const next = lines[i + 1] ?? '';
      const hasLyric = next.trim() && !isTab(next) && !isSection(next) && !chordPieces(next) && !inlineChords(next);
      add({ type: 'line', pieces, lyric: hasLyric ? next : '', inline: false }, hasLyric ? 2 : 1);
      if (hasLyric) i++;
    } else add({ type: isSection(line) ? 'section' : 'text', text: line });
  }
  return rows.map((r) => (r.pieces ? { ...r, pieces: snapToWords(r.pieces, r.lyric) } : r));
}

export const toBlock = (r) => (r.type === 'line' ? { type: 'line', words: toWords(r.pieces, r.lyric) } : { type: r.type, text: r.text });
export const parseSong = (text) => readRows(text).map(toBlock);

// Changes every chord name in a song text. Each chord keeps its column when there is room.
export const changeChords = (text, change) => text.split('\n').map((source) => {
  const line = openTabs(source);
  if (isTab(line)) return source;
  if (bracketChords(line).length) {
    return line.replace(/\[\s*([^[\]\s]+)\s*\]/g, (all, name) => (parseChord(name) ? `[${change(parseChord(name))}]` : all));
  }
  const pieces = chordPieces(line)?.filter((p) => p.chord);
  if (!pieces) return source;
  let out = '', from = 0;
  for (const p of pieces) {
    const between = line.slice(from, p.col), words = between.trimEnd();
    const spaces = between.length - words.length;
    out += words;
    out += ' '.repeat(spaces && Math.max(out ? 1 : 0, p.col - out.length));
    out += p.text.replace(p.chord.raw, () => change(p.chord));
    from = p.col + p.text.length;
  }
  return out + line.slice(from);
}).join('\n');

// The reverse of readRows for one line with chords. Returns its text.
export function writeRow({ pieces, lyric, inline }) {
  const sorted = [...pieces].sort((a, b) => a.col - b.col);
  if (!sorted.length) return lyric;
  const asInline = () => sorted.reduceRight(
    (out, p) => `${out.slice(0, p.col).padEnd(p.col)}[${p.text}]${out.slice(p.col)}`, lyric);
  if (inline) return asInline();
  const isBar = (text) => /^[|\-–,]+$/.test(text); // "G-D" and "|G" need no spaces
  let line = '', before = '';
  for (const p of sorted) {
    const space = line && !isBar(before) && !isBar(p.text) ? 1 : 0;
    // Long names close together have no room above the words. Brackets keep the exact place.
    if (lyric && line.length + space > p.col && sorted.every((x) => x.chord)) return asInline();
    line = line.padEnd(Math.max(p.col, line.length + space)) + p.text;
    before = p.text;
  }
  return lyric ? `${line}\n${lyric}` : line;
}

// Keeps each chord on its letter while the lyric changes from `before` to `after`.
export function followLyric(pieces, before, after) {
  let start = 0, end = 0;
  const most = Math.min(before.length, after.length);
  while (start < most && before[start] === after[start]) start++;
  while (end < most - start && before.at(-1 - end) === after.at(-1 - end)) end++;
  const changedTo = before.length - end;
  const taken = new Set();
  return pieces.map((p) => {
    let col = p.col >= changedTo ? p.col + after.length - before.length : Math.min(p.col, Math.max(start, after.length - end));
    while (taken.has(col)) col++;
    taken.add(col);
    return { ...p, col };
  });
}

// [Anything in brackets], or a known name with a colon. Other lines with a colon may be lyrics.
const SECTION_NAMES = 'intro|verse|pre-?chorus|chorus|bridge|solo|outro|interlude|instrumental|refrain|hook|coda|ending'
  + '|säkeistö|kertosäe|kerto|väliosa|välisoitto|alkusoitto|loppusoitto|soolo';
const SECTION = new RegExp(`^\\s*(?:\\[[^\\]]+\\]|(?:\\d+\\.? ?)?(?:${SECTION_NAMES})(?: \\d+)?\\s*:)\\s*$`, 'i');
const isSection = (line) => SECTION.test(line);

export const chordsIn = (blocks) =>
  blocks.flatMap((b) => (b.words ?? []).flat().map((p) => p.piece?.chord).filter(Boolean));

// ---------- Keys ----------

const isMinor = (quality) => /^(?:m(?!aj)|min)/.test(quality);
const spell = (pc, flat) => (flat ? FLATS : SHARPS)[mod(pc)];
const relativeMajor = (key) => mod(key.minor ? key.pc + 3 : key.pc);

export const keyName = (key) =>
  spell(key.pc, FLAT_KEYS.includes(relativeMajor(key))) + (key.minor ? 'm' : '');

export function parseKey(name) {
  const m = /^([A-G])([#b]?)(m?)$/.exec(name ?? '');
  return m ? { pc: pitch(m[1], m[2]), minor: !!m[3] } : null;
}

export const shiftKey = (key, shift) => ({ ...key, pc: mod(key.pc + shift) });

// ponytail: counts chords that belong to each key, with a bonus for first and last chord.
// Songs that change key can fool it. The edit page lets the user set the key by hand.
export function guessKey(chords) {
  if (!chords.length) return { pc: 0, minor: false };
  const DEGREES = { 0: false, 2: true, 4: true, 5: false, 7: false, 9: true };
  let best = null;
  for (const minor of [false, true]) {
    for (let pc = 0; pc < 12; pc++) {
      const rel = relativeMajor({ pc, minor });
      const isTonic = (c) => c.root === pc && isMinor(c.quality) === minor;
      let score = (isTonic(chords[0]) ? 1 : 0) + (isTonic(chords.at(-1)) ? 1 : 0);
      for (const c of chords) {
        const degree = mod(c.root - rel);
        if (DEGREES[degree] === isMinor(c.quality)) score += 1;
        else if (minor && c.root === mod(pc + 7)) score += 1; // E major in A minor
        if (isTonic(c)) score += 0.1;
      }
      if (!best || score > best.score) best = { pc, minor, score };
    }
  }
  return { pc: best.pc, minor: best.minor };
}

// `key` is the key after the shift. It decides between sharps and flats.
function spellNote(pc, key, isRoot) {
  const rel = relativeMajor(key);
  const borrowed = isRoot && [3, 8, 10].includes(mod(pc - rel)); // Bb in C, not A#
  return spell(pc, borrowed || FLAT_KEYS.includes(rel));
}

export function transpose(chord, shift, key) {
  if (mod(shift) === 0) return chord.raw;
  const bass = chord.bass === null ? '' : '/' + spellNote(chord.bass + shift, key, false);
  return spellNote(chord.root + shift, key, true) + chord.quality + bass;
}

// ---------- Text file ----------

// The song as plain text in the key of the song, with each chord in brackets before its word: "Minä [C]ja sinä".
export function songToText(song, withNotes = false) {
  const rows = readRows(song.text);
  const key = shiftKey(parseKey(song.key) ?? guessKey(chordsIn(rows.map(toBlock))), song.shift);
  const name = (p) => (p.chord ? `[${transpose(p.chord, song.shift, key)}]` : p.text);
  const lines = rows.map(({ pieces, lyric, text }) => {
    if (!pieces) return text;
    const sorted = [...pieces].sort((a, b) => a.col - b.col);
    const alone = sorted.map(name).join(' ');
    if (!lyric.trim()) return alone;
    if (!sorted.every((p) => p.chord)) return `${alone}\n${lyric}`; // bars and section names have no place in the words
    const line = sorted.reduceRight((out, p) => out.slice(0, p.col).padEnd(p.col) + name(p) + out.slice(p.col), lyric);
    return line.replace(/ {2,}/g, ' ').trim(); // wide gaps only made room for the chords
  });
  const head = [song.title, song.artist, withNotes && song.notes.trim() && `\n${song.notes.trim()}`].filter(Boolean);
  return `${[...head, '', ...lines].join('\n').trimEnd()}\n`;
}

// ---------- Search ----------

// Capitals, accents and punctuation make no difference: "dont" finds "Don't", and "mina" finds "Minä".
const plain = (text) => text.normalize('NFD').replace(/[\p{M}'’]/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const lyrics = new WeakMap(); // song: its text and lines, so a new letter in the search does not read every song again
function lyricLines(song) {
  let known = lyrics.get(song);
  if (known?.text !== song.text) {
    const rows = readRows(song.text).filter((row) => ['line', 'text'].includes(toBlock(row).type)); // no section names or tabs
    const lines = rows.map((row) => ({ line: (row.pieces ? row.lyric : row.source).trim(), sung: !!row.pieces })).map((l) => ({ ...l, plain: plain(l.line) })).filter((l) => l.plain);
    known = { text: song.text, lines, all: lines.map((l) => l.plain).join(' ') };
    lyrics.set(song, known);
  }
  return known;
}

// The first five words that you sing. A line with chords goes before a line such as "Capo 2".
export function firstWords(song) {
  const { lines } = lyricLines(song);
  const words = (lines.find((l) => l.sung) ?? lines[0])?.line.split(/\s+/) ?? [];
  return words.slice(0, 5).join(' ') + (words.length > 5 ? '…' : '');
}

// Returns [{ song, line }]. First the songs with all the words in the title and the artist, then the songs
// with the phrase in the lyrics. `line` is the lyric line where the phrase starts. No query returns all songs.
export function findSongs(songs, query) {
  const phrase = plain(query);
  if (!phrase) return songs.map((song) => ({ song }));
  const words = phrase.split(' '), named = [], sung = [];
  for (const song of songs) {
    const name = plain(`${song.title} ${song.artist}`);
    if (words.every((w) => name.includes(w))) { named.push({ song }); continue; }
    const { lines, all } = lyricLines(song);
    let at = all.indexOf(phrase);
    if (at >= 0) sung.push({ song, line: lines.find((l) => (at -= l.plain.length + 1) < 0).line });
  }
  return [...named, ...sung];
}

// Cuts `text` into [part, isMatch]. A name matches each word of the query. A lyric line matches the phrase,
// or its first part if the phrase continues on the next line.
export function markMatches(text, query, isLine) {
  const phrase = plain(query);
  if (!phrase) return [[text, false]];
  let letters = ''; // the same as plain(text), and `from` has the place of each letter in `text`
  const from = [];
  let at = 0;
  for (const char of text) {
    const add = plain(char) || (/[\p{M}'’]/u.test(char) || !letters || letters.endsWith(' ') ? '' : ' ');
    for (let i = 0; i < add.length; i++) from.push(at);
    letters += add;
    at += char.length;
  }
  let finds = isLine ? [phrase] : phrase.split(' ');
  if (isLine && !letters.includes(phrase)) {
    const end = letters.trimEnd();
    let n = Math.min(phrase.length, end.length);
    while (n && !end.endsWith(phrase.slice(0, n).trimEnd())) n--;
    finds = n ? [phrase.slice(0, n).trimEnd()] : [];
  }
  const hit = new Set();
  for (const find of finds) {
    for (let i = letters.indexOf(find); i >= 0; i = letters.indexOf(find, i + find.length)) {
      const stop = from[i + find.length] ?? text.length;
      for (let k = from[i]; k < stop; k++) hit.add(k);
    }
  }
  const parts = [];
  for (let i = 0; i < text.length; i++) {
    if (parts.length && parts.at(-1)[1] === hit.has(i)) parts.at(-1)[0] += text[i];
    else parts.push([text[i], hit.has(i)]);
  }
  return parts;
}

// ---------- Backup ----------

// How one song looks on screen and on paper. Unknown or damaged values become the defaults.
export function readLook(look) {
  const { columns, sections, zoom, chords, print } = look ?? {};
  const between = (n, min, max, other) => (n >= min && n <= max ? n : other);
  return {
    columns: columns !== false,
    sections: sections !== false,
    zoom: between(zoom, 0.6, 2.5, 1),
    chords: between(chords, 0.4, 2.5, between(zoom, 0.6, 2.5, 1)), // older songs had one size for both
    print: {
      columns: [1, 2].includes(print?.columns) ? print.columns : 'auto',
      landscape: print?.landscape === true,
      onePage: print?.onePage !== false,
      wholeSections: print?.wholeSections !== false,
      chordSize: between(print?.chordSize, 0.4, 2, 1),
      textSize: between(print?.textSize, 7, 40, null), // pt. null is the largest size that fits
    },
  };
}

export function readBackup(json) {
  const data = JSON.parse(json);
  if (data?.app !== 'my-tab' || !Array.isArray(data.songs)) throw new Error('Not a My Tab backup');
  return data.songs.map((s) => {
    if (typeof s?.id !== 'string' || typeof s.title !== 'string' || typeof s.text !== 'string' || !Number.isFinite(s.updatedAt)) {
      throw new Error('Backup has a damaged song');
    }
    return {
      id: s.id, title: s.title, artist: typeof s.artist === 'string' ? s.artist : '', text: s.text,
      notes: typeof s.notes === 'string' ? s.notes : '', updatedAt: s.updatedAt,
      key: parseKey(s.key) ? s.key : '',
      shift: Number.isInteger(s.shift) ? s.shift % 12 : 0,
      speed: Number.isFinite(s.speed) ? Math.min(80, Math.max(4, s.speed)) : 18,
      look: readLook(s.look),
      ...(s.deleted === true && { deleted: true }),
    };
  });
}

// Set lists: { id, name, songs: [song id], shifts: { [song id]: semitones }, updatedAt }. A song without a shift follows its own key. A damaged one is left out, so it cannot block the songs.
export function readSets(json) {
  const { sets } = JSON.parse(json);
  if (!Array.isArray(sets)) return []; // a backup from before set lists
  return sets.filter((s) => typeof s?.id === 'string' && Array.isArray(s.songs) && Number.isFinite(s.updatedAt)).map((s) => {
    const songs = [...new Set(s.songs.filter((id) => typeof id === 'string'))];
    return {
      id: s.id, name: typeof s.name === 'string' ? s.name : '', updatedAt: s.updatedAt, songs,
      shifts: Object.fromEntries(songs.filter((id) => Number.isInteger(s.shifts?.[id])).map((id) => [id, s.shifts[id] % 12])),
      ...(s.deleted === true && { deleted: true }),
    };
  });
}

// A file with some songs for another person. `noNotes` tells mergeSongs that the notes were left out, not deleted.
export const shareFile = (songs, withNotes) => JSON.stringify(withNotes
  ? { app: 'my-tab', songs }
  : { app: 'my-tab', noNotes: true, songs: songs.map(({ notes, ...song }) => song) }, null, 1);
export const lacksNotes = (json) => JSON.parse(json).noNotes === true;

// Also merges set lists. Newest version of each song wins.
// With `noNotes`, a song keeps the notes of this device.
export function mergeSongs(local, incoming, noNotes = false) {
  const byId = new Map(local.map((s) => [s.id, s]));
  let changed = 0;
  for (const s of incoming) {
    const mine = byId.get(s.id);
    if (mine && mine.updatedAt >= s.updatedAt) continue;
    if (mine || !s.deleted) changed++;
    byId.set(s.id, noNotes && mine && !s.deleted ? { ...s, notes: mine.notes } : s);
  }
  return { songs: [...byId.values()], changed };
}
