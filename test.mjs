// Run: node test.mjs
import assert from 'node:assert/strict';
import * as m from './music.js';

const chord = (s) => m.parseChord(s);
const move = (s, shift, key) => m.transpose(chord(s), shift, m.parseKey(key));
const song = (text) => m.chordsIn(m.parseSong(text));
const names = (text) => song(text).map((c) => c.raw);

// Chord names
for (const s of ['G', 'F#m7', 'Bbmaj7', 'D/F#', 'C6/9', 'Am7(b5)', 'Gadd9', 'E7#9', 'Dsus4', 'B°']) assert.ok(chord(s), s);
for (const s of ['Hello', 'Bad', 'Add', 'I', 'Face', 'am', 'Dim']) assert.equal(chord(s), null, s);

// Transposition and spelling
assert.equal(move('G', 2, 'A'), 'A');
assert.equal(move('F#m7', 1, 'Eb'), 'Gm7');
assert.equal(move('D/F#', 3, 'F'), 'F/A');
assert.equal(move('A', 1, 'Eb'), 'Bb');
assert.equal(move('E', 2, 'B'), 'F#');
assert.equal(move('F', 5, 'G'), 'Bb'); // borrowed chord stays flat in a sharp key
assert.equal(move('F#m7', 12, 'A'), 'F#m7');
assert.equal(move('C', -1, 'B'), 'B'); // down works the same as up
assert.equal(move('D/F#', -3, 'E'), 'B/D#');
assert.equal(m.keyName({ pc: 1, minor: true }), 'C#m');
assert.equal(m.keyName({ pc: 10, minor: false }), 'Bb');

// Chord lines against lyric lines
assert.deepEqual(names('G   D/F#  Em\nA lyric line'), ['G', 'D/F#', 'Em']);
assert.deepEqual(names('Intro: | G - D | Em C | x2'), ['G', 'D', 'Em', 'C']);
assert.deepEqual(names('[Verse 1]\n(Am) [F]\nAm I here'), ['Am', 'F']);
assert.deepEqual(names('A day goes by\nE|-----0--|\nE|--------|'), []);

// Each chord stays on its syllable, and no lyric text is lost
const [line] = m.parseSong('G     C\nHello world  x').filter((b) => b.type === 'line');
assert.equal(line.words.flat().map((p) => p.text).join(''), 'Hello world  x');
assert.equal(line.words.flat().find((p) => p.piece?.text === 'C').text, 'world  ');
const [mid] = m.parseSong('   D\nHello').filter((b) => b.type === 'line');
assert.equal(mid.words.length, 1); // a chord inside a word does not split the word
assert.deepEqual(mid.words[0].map((p) => p.text), ['Hel', 'lo']);

const [near] = m.parseSong('G    C\nHello world').filter((b) => b.type === 'line');
assert.equal(near.words.flat().find((p) => p.piece?.text === 'C').text, 'world'); // chord over the space joins the word
const [tight] = m.parseSong('G    C D\nHello  world').filter((b) => b.type === 'line');
assert.deepEqual(tight.words.flat().flatMap((p) => p.piece?.text ?? []), ['G', 'C', 'D']); // no chord is lost

// Chords in brackets
const flat = (text) => m.parseSong(text).filter((b) => b.type === 'line')
  .map((b) => b.words.flat().map((p) => (p.piece ? `<${p.piece.chord?.raw ?? p.piece.text}>` : '') + p.text).join(''));
assert.deepEqual(flat('[C]Hello [G/B]wor[Am7]ld'), ['<C>Hello <G/B>wor<Am7>ld']);
assert.deepEqual(names('[C][G]Hello [F] [Em] you [D]'), ['C', 'G', 'F', 'Em', 'D']);
assert.deepEqual(names('[C][G]\n[Am]  [F]\nHello world'), ['C', 'G', 'Am', 'F']);
assert.deepEqual(flat('[C]   [G]\nHello world'), ['<C>Hello <G>world']);
assert.deepEqual(flat('[C]One line\n[G]Next line'), ['<C>One line', '<G>Next line']);
assert.deepEqual(names('[Chorus]\n[Verse 1] [C] [G]'), ['C', 'G']);
assert.equal(m.parseSong('[Chorus]')[0].type, 'section');

// Rows for the visual editor. Untouched rows give back the exact text.
const mixed = '[Verse 1]\r\nG     C\nHello world\n\n[C]In [G]line\n[C]  [G]\nE|---0---|\nplain words  ';
assert.equal(m.readRows(mixed).map((r) => r.source).join('\n'), mixed.replace('\r', ''));
const again = (text) => m.readRows(text).map((r) => (r.pieces ? m.writeRow(r) : r.source)).join('\n');
for (const text of ['G     C\nHello world', '[C]Hello [G/B]wor[Am7]ld', '[C] Me [G] too', '| G - D |\nLa la la la', 'G  D  Em', '   D\nHello', 'G         D\nHello']) {
  assert.deepEqual(m.parseSong(again(text)), m.parseSong(text), text);
}
const pieces = (...list) => list.map(([col, text]) => ({ col, text, chord: chord(text) }));
assert.equal(m.writeRow({ lyric: 'Hello', pieces: pieces([3, 'D'], [0, 'G']) }), 'G  D\nHello');
assert.equal(m.writeRow({ lyric: 'Hello', pieces: pieces([0, 'F#m7'], [2, 'G']) }), '[F#m7]He[G]llo'); // no room above
assert.equal(m.writeRow({ lyric: 'Hi', inline: true, pieces: pieces([5, 'G']) }), 'Hi   [G]');
const cols = (before, after, ...at) => m.followLyric(at.map((col) => ({ col })), before, after).map((p) => p.col);
assert.deepEqual(cols('one two', 'one big two', 0, 4), [0, 8]);
assert.deepEqual(cols('one big two', 'one two', 0, 4, 8), [0, 4, 5]); // no two chords on one letter
assert.deepEqual(cols('two', 'my two', 0), [3]);

// One space where a bracket chord stood between two words
assert.deepEqual(flat('Minä [D] ja sinä'), ['Minä <D>ja sinä']);
assert.deepEqual(flat('[C] Me  [G]too[D] now [A]'), ['<C>Me  <G>too <D>now <A>']);
assert.equal(m.writeRow({ lyric: '', inline: false, pieces: pieces([0, 'G'], [-0.5, 'Am'], [2, 'C']) }), 'Am G C');

// The Edit page shows the text in the key on the screen
const up = (text, n) => m.changeChords(text, (c) => m.transpose(c, n, m.parseKey('C')));
assert.equal(up('G     C  (Am)\nA hello world', 1), 'Ab    C# (Bbm)\nA hello world');
assert.equal(up('C#  G#\nHello', -1), 'C   G\nHello');
assert.equal(up('[Intro] | G - D | x2\n[C]Hi [Chorus] [G]you', 5), '[Intro] | C - G | x2\n[F]Hi [Chorus] [C]you');

// Section names
const types = (text) => m.parseSong(text).map((b) => b.type).join(' ');
assert.equal(types('[Intro]\n[Verse 1]\nChorus 2:\nKertosäe:'), 'section section section section');
assert.equal(types('And then he said:'), 'text'); // lyrics must not disappear with the sections
assert.equal(m.parseSong('[Intro] G D')[0].words[0][0].piece.label, true);

// Key guess
const guess = (text) => m.keyName(m.guessKey(song(text)));
assert.equal(guess('G D Em C'), 'G');
assert.equal(guess('Am F C G Am'), 'Am');
assert.equal(guess('Am Dm E7 Am'), 'Am');
assert.equal(guess('D G A D'), 'D');

// Backup
const s = (id, updatedAt, extra) => ({ id, title: id, text: '', key: '', shift: 0, speed: 18, updatedAt, ...extra });
const file = (songs) => m.readBackup(JSON.stringify({ app: 'my-tab', songs }));
const merged = m.mergeSongs([s('a', 5), s('b', 1), s('mine', 1)], file([s('a', 3), s('b', 2, { deleted: true }), s('new', 1)]));
assert.deepEqual(merged.songs.map((x) => [x.id, x.updatedAt, !!x.deleted]),
  [['a', 5, false], ['b', 2, true], ['mine', 1, false], ['new', 1, false]]);
assert.equal(merged.changed, 2);
assert.equal(file([s('a', 1)])[0].artist, ''); // backup from before the artist field
assert.equal(file([s('a', 1, { artist: 'Trad.' })])[0].artist, 'Trad.');
assert.equal(file([s('a', 1)])[0].notes, '');
const defaults = { columns: true, sections: true, zoom: 1, chords: 1, print: { columns: 'auto', landscape: false, onePage: true, wholeSections: true, chordSize: 1, textSize: null } };
assert.deepEqual(file([s('a', 1)])[0].look, defaults); // a backup from before this setting
assert.deepEqual(file([s('a', 1, { look: { columns: 'x', zoom: 99, print: { columns: 7, chordSize: null } } })])[0].look, defaults);
const own = { columns: false, sections: false, zoom: 1.4, chords: 0.7, print: { columns: 2, landscape: true, onePage: false, wholeSections: false, chordSize: 0.6, textSize: 18 } };
assert.deepEqual(file([s('a', 1, { look: own })])[0].look, own);
assert.equal(m.readLook({ zoom: 1.4 }).chords, 1.4);
assert.equal(file([s('a', 1, { notes: 'Capo 2' })])[0].notes, 'Capo 2');
// Text files
const txt = (text, extra) => m.songToText({ title: 'T', artist: '', notes: '', key: 'C', shift: 0, text, ...extra });
assert.equal(txt('Minä [C]ja sinä'), 'T\n\nMinä [C]ja sinä\n');
assert.equal(txt('     C\nMinä ja sinä'), 'T\n\nMinä [C]ja sinä\n'); // chords above the words
assert.equal(txt('C       G\nHello world', { shift: 2 }), 'T\n\n[D]Hello wo[A]rld\n'); // the key on the screen
assert.equal(txt('C    G\nHi'), 'T\n\n[C]Hi [G]\n'); // after the last word
assert.equal(txt('[C]Hi[G]'), 'T\n\n[C]Hi[G]\n');
assert.equal(txt('[Chorus]\nC  G - Am\n\nla la'), 'T\n\n[Chorus]\n[C] [G] - [Am]\n\nla la\n');
assert.equal(txt('| C - G |\nLa la'), 'T\n\n| [C] - [G] |\nLa la\n');
assert.equal(txt('Hi', { artist: 'Me', notes: 'Capo 2' }), 'T\nMe\n\nHi\n');
assert.equal(m.songToText({ title: 'T', artist: 'Me', notes: 'Capo 2', key: '', shift: 0, text: 'Hi' }, true), 'T\nMe\n\nCapo 2\n\nHi\n');
for (const text of ['G     C\nHello world', '[C]Hello [G/B]wor[Am7]ld', 'G  D  Em', '| G - D |\nLa la']) { // My Tab reads it back
  const names = (t) => m.chordsIn(m.parseSong(t)).map((c) => c.raw).join(' ');
  assert.equal(names(txt(text)), names(text), text);
}

// Songs for another person
const noted = [s('a', 5, { notes: 'Secret' })];
assert.ok(!m.shareFile(noted, false).includes('Secret'));
assert.equal(m.readBackup(m.shareFile(noted, true))[0].notes, 'Secret');
const shared = m.shareFile(noted, false);
const received = m.mergeSongs([s('a', 1, { notes: 'Mine' })], m.readBackup(shared), m.lacksNotes(shared));
assert.deepEqual([received.songs[0].updatedAt, received.songs[0].notes], [5, 'Mine']); // the new song, with my notes
assert.equal(m.lacksNotes(m.shareFile(noted, true)), false);

// Search
const library = [
  { id: 'lyric', title: 'First', artist: 'Someone', text: "[Chorus]\n[G]Morning came in side[D]ways\nDon't stop now" },
  { id: 'title', title: 'Morning Came', artist: 'Åke Band', text: 'G\nHello' },
];
const search = (q) => m.findSongs(library, q).map((r) => r.song.id).join(' ');
assert.equal(search(''), 'lyric title');
assert.equal(search(' ?! '), 'lyric title');
assert.equal(search('MORNING came'), 'title lyric'); // titles first
assert.equal(search('ake morning'), 'title'); // the artist and the title together, without the accent
assert.equal(search('sideways'), 'lyric'); // a chord inside the word
assert.equal(search('sideways dont'), 'lyric'); // over the end of a line
assert.equal(search('chorus'), ''); // not a lyric
assert.equal(m.findSongs(library, 'dont stop')[0].line, "Don't stop now");
assert.equal(m.findSongs(library, 'sideways dont')[0].line, 'Morning came in sideways');
assert.equal(m.firstWords(library[0]), 'Morning came in sideways');
assert.equal(m.firstWords({ text: 'Capo 2\n\nG      C\nHello  there' }), 'Hello there');
assert.equal(m.firstWords({ text: 'Only words' }), 'Only words');
assert.equal(m.firstWords({ text: '[G]One two three four five six' }), 'One two three four five…');
assert.equal(m.firstWords({ text: '[Intro]\nG C D' }), '');
library[0].text = 'New words';
assert.equal(search('new words'), 'lyric');

const marks = (...args) => m.markMatches(...args).map(([part, hit]) => (hit ? `<${part}>` : part)).join('');
assert.equal(marks('Hello', ''), 'Hello');
assert.equal(marks("Don't stop, now", 'dont STOP', true), "<Don't stop>, now");
assert.equal(marks('Åke Band', 'band ake'), '<Åke> <Band>');
assert.equal(marks('A\u030Ake', 'ak'), '<A\u030Ak>e'); // an accent as its own character
assert.equal(marks('Morning, came', 'morning came', true), '<Morning, came>');
assert.equal(marks('came in sideways', 'sideways dont stop', true), 'came in <sideways>'); // goes on in the next line
assert.equal(marks('la la la', 'la'), '<la> <la> <la>');
assert.equal(marks('🎸 Song', 'song'), '🎸 <Song>');

// Set lists in the backup
const setFile = (sets) => m.readSets(JSON.stringify({ app: 'my-tab', songs: [], sets }));
assert.deepEqual(setFile(undefined), []); // a backup from before set lists
assert.deepEqual(setFile([{ id: 'x' }, null, { id: 'gig', songs: ['b', 'a', 'b', 7], shifts: { a: 14, b: 'x', gone: 1 }, updatedAt: 1 }]), [{ id: 'gig', name: '', updatedAt: 1, songs: ['b', 'a'], shifts: { a: 2 } }]);
const gig = (updatedAt, songs, extra) => ({ id: 'gig', name: 'Gig', songs, updatedAt, ...extra });
assert.deepEqual(m.mergeSongs([gig(2, ['b', 'a'])], setFile([gig(1, ['a'])])).songs[0].songs, ['b', 'a']);
assert.equal(m.mergeSongs([gig(1, ['a'])], setFile([gig(2, [], { deleted: true })])).songs[0].deleted, true);
assert.throws(() => m.readBackup('{"songs":[]}'));
assert.throws(() => file([{ id: 'x' }]));

console.log('All checks pass');
