// Editing on the song page and in the print preview. Tap a line and it opens as two rows of text:
// chord names with spaces between them, and the words below. Each node of a row has its `row` from readRows.
// Only the row that you change gets new text.
// `toShown` and `toStored` change a chord between the key on the screen and the key of the text.
import { changeChords, chordPieces, followLyric, parseChord, writeRow } from './music.js';

const pen = document.createElement('canvas').getContext('2d');
const ruler = (node) => {
  const { fontWeight, fontSize, fontFamily } = getComputedStyle(node);
  return (text) => {
    pen.font = `${fontWeight} ${fontSize} ${fontFamily}`;
    return pen.measureText(text).width;
  };
};
// The number of letters whose end is closest to `x`.
function lettersAt(width, text, x) {
  let n = 0;
  while (n < text.length && (width(text.slice(0, n)) + width(text.slice(0, n + 1))) / 2 < x) n++;
  return n;
}

export function createSheet({ root, rows, el, say, onChange, toShown, toStored }) {
  const all = [...root.querySelectorAll('.line, .text, .section, .tab, .gap')].filter((n) => n.row);
  const boxOf = (node) => { // a chord has no width of its own, so measure its letters
    const range = node.ownerDocument.createRange();
    range.selectNodeContents(node);
    return range.getBoundingClientRect();
  };
  const isBare = (node) => node.classList.contains('bare');

  // ---------- Where did the tap land? ----------

  // Returns what to open. Call it when the press starts, because closing another line moves the page.
  function aim(x, y) {
    const hit = (n, room) => { const b = n.getBoundingClientRect(); return x >= b.left && x <= b.right && y >= b.top - room && y <= b.bottom; };
    const holds = (n) => n.matches('.line, .text');
    const node = all.find((n) => hit(n, 0) && holds(n)) ?? all.find((n) => holds(n) && hit(n, 18)) ?? all.find((n) => hit(n, 0)); // the space above a row is for its chords
    if (!node) return null;
    const at = rows.indexOf(node.row);
    if (!holds(node) || isBare(node)) return { at, x: x - boxOf(node).left };
    const chord = [...node.querySelectorAll('.chord')].findIndex((c) => { const b = boxOf(c); return x >= b.left - 6 && x <= b.right + 6 && y >= b.top - 3 && y <= b.bottom; });
    if (chord >= 0) {
      const b = boxOf(node.querySelectorAll('.chord')[chord]);
      return { at, chord, after: x > (b.left + b.right) / 2 };
    }
    // The closest letter. A row of words also owns the chords above it.
    const above = node.querySelector('.chord')?.offsetHeight ?? 0;
    const words = node.querySelectorAll('.lyric');
    let best = null;
    for (const word of words.length ? words : [node]) {
      const letters = word.firstChild;
      for (let i = 0; i <= (letters?.length ?? -1); i++) {
        const range = node.ownerDocument.createRange();
        range.setStart(letters, Math.min(i, Math.max(0, letters.length - 1)));
        range.setEnd(letters, Math.min(i + 1, letters.length));
        const b = range.getBoundingClientRect();
        const left = i === letters.length ? b.right : b.left;
        const far = Math.abs(x - left) + 4 * Math.max(b.top - above - y, y - b.bottom, 0);
        if (!best || far < best.far) best = { far, col: (word.col ?? 0) + i, left, top: b.top + (above ? 0 : b.height * 0.2) };
      }
    }
    return best && { at, col: best.col, inChords: y < best.top, extra: x - best.left };
  }

  // ---------- The open row ----------

  // `how`: { col } letter in the words, { inChords, extra } the same place in the chords, { chord, after } a chord,
  // { x } px in a row of one kind, { fresh } a new row below row `at`, which exists only after you type.
  function openRow({ at: i, fresh, ...how }) {
    const row = rows[i];
    if (!row) return;
    const node = fresh ? null : all.find((n) => n.row === row);
    const bare = !fresh && row.type === 'line' && !row.lyric;
    const two = fresh || (!bare && !['section', 'tab'].includes(row.type)); // chords and words
    const own = fresh ? i + 1 : i;
    const shownBare = () => writeRow({ ...row, pieces: row.pieces.map((p) => (p.chord ? { ...p, text: p.text.replace(p.chord.raw, () => toShown(p.chord)) } : p)) });
    const before = fresh ? '' : bare ? shownBare() : row.lyric ?? row.text;
    let lyric = before;
    // One token for each name in the chord row. `col` is its letter in the words, `start` its place in the row.
    let tokens = two && !fresh ? (row.pieces ?? []).map((piece) => ({ name: piece.chord ? toShown(piece.chord) : piece.text, col: piece.col, piece })) : [];
    let line = ''; // the text of the chord row
    let touched = false;
    let open = true;
    const undos = [];

    const field = (className, label) => el('input', { className, 'aria-label': label, spellcheck: false, autocomplete: 'off', autocapitalize: 'off' });
    const words = field(bare ? 'chords-row' : 'words-row', bare ? 'Chords' : 'Words');
    const chords = two && field('chords-row', 'Chords');
    const box = el('div', { className: `line-edit ${fresh ? 'text' : `${row.type}-edit`}` }, chords, words);
    words.value = before;
    if (node) node.replaceWith(box);
    else {
      const near = all.findLast((n) => rows.indexOf(n.row) <= i);
      if (near) near.after(box); else root.prepend(box);
    }
    const wordWidth = ruler(words), chordWidth = two && ruler(chords);
    const space = two && chordWidth(' ');
    const leftOf = (col) => wordWidth(lyric.padEnd(col).slice(0, col));

    // Writes the chord row again, from token `from`. The text before it stays as typed.
    function layOut(from = 0, text = '') {
      tokens.forEach((t, k) => {
        if (k && t.col <= tokens[k - 1].col) t.col = tokens[k - 1].col + 1;
        if (k < from) return;
        const count = Math.round((leftOf(t.col) - chordWidth(text)) / space);
        text += ' '.repeat(Math.max(text.trim() ? 1 : 0, count));
        t.start = text.length;
        t.off = chordWidth(text) - leftOf(t.col); // a name can sit a little beside its letter
        text += t.name;
      });
      // Spaces up to the end, so a click anywhere above the words puts the caret there.
      const size = Math.max(wordWidth(lyric), chordWidth(text.trimEnd())) + 8 * space;
      line = text.trimEnd().padEnd(text.length);
      while (chordWidth(line) < Math.max(size, box.clientWidth - 2 * space)) line += ' ';
      const caret = chords.selectionStart;
      chords.value = line;
      chords.setSelectionRange(caret, caret);
      chords.style.width = words.style.width = `max(100%, ${Math.ceil(chordWidth(line)) + 2}px)`;
    }

    // A chord moves alone: the names after it stay above their words while there is room.
    if (chords) chords.oninput = () => {
      const now = chords.value, caret = chords.selectionStart;
      const tail = now.length - caret;
      let same = 0;
      while (same < Math.min(caret, line.length - tail) && line[same] === now[same]) same++;
      const removed = line.slice(same, line.length - tail);
      const onlySpaces = !(now.slice(same, caret) + removed).trim();
      if (onlySpaces && removed && /\S\S/.test(now.slice(Math.max(0, caret - 1), caret + 1))) { // the last space between two chords stays
        chords.value = line;
        chords.setSelectionRange(caret + removed.length, caret + removed.length);
        return;
      }
      undos.push({ tokens: tokens.map((t) => ({ ...t })), line, caret: same + removed.length });
      touched = true;
      const found = [...now.matchAll(/\S+/g)].map((m) => ({ name: m[0], start: m.index, end: m.index + m[0].length }));
      const active = found.findIndex((t) => (onlySpaces ? t.start >= caret : t.start <= caret && t.end >= caret));
      const next = found.findIndex((t) => t.start >= caret);
      const rest = active >= 0 ? active + 1 : next >= 0 ? next : found.length; // from here on, names stay in place
      const old = tokens;
      tokens = found.map((t, k) => {
        const fromEnd = old[old.length - (found.length - k)];
        if (k >= rest && fromEnd) return fromEnd;
        const match = k === active && onlySpaces ? fromEnd : old.find((o) => o.start === t.start);
        const kept = match?.name === t.name ? match : null;
        const x = chordWidth(now.slice(0, t.start));
        if (k === active && onlySpaces) return { ...t, piece: kept?.piece, off: kept?.off ?? 0, col: columnAt(x - (kept?.off ?? 0)) };
        return kept ?? { ...t, off: match?.off ?? 0, col: match?.col ?? columnAt(x) };
      });
      layOut(rest, now.slice(0, active >= 0 ? found[active].end : caret));
      chords.setSelectionRange(caret, caret);
    };
    function columnAt(x) {
      let col = 0;
      while (col < lyric.length + 80 && Math.abs(leftOf(col + 1) - x) < Math.abs(leftOf(col) - x)) col++;
      return col;
    }
    words.oninput = () => {
      if (!two) return;
      const now = words.value;
      tokens = followLyric(tokens, lyric, now);
      lyric = now;
      // A typed [G] goes up to the chord row.
      const typed = [...now.matchAll(/\[([^[\]\s]+)\]/g)].find((m) => parseChord(m[1]));
      if (typed) {
        lyric = now.slice(0, typed.index) + now.slice(typed.index + typed[0].length);
        tokens = [...followLyric(tokens, now, lyric), { name: typed[1], col: typed.index }].sort((a, b) => a.col - b.col);
        words.value = lyric;
        words.setSelectionRange(typed.index, typed.index);
        touched = true;
      }
      layOut();
    };

    // ---------- Back to song text ----------

    function result() {
      const pieces = [];
      const wrong = [];
      tokens.forEach((t, k) => {
        const col = lyric.trim() ? t.col : t.start; // a row without words keeps its spaces
        if (t.piece) return pieces.push({ ...t.piece, col });
        const name = t.name.replace(/^\(?[a-g]/, (c) => c.toUpperCase());
        if (k === 0 && /^\[.+\]$|:$/.test(name)) return pieces.push({ col, text: name, label: true });
        const parts = chordPieces(`C ${name}`)?.slice(1);
        if (!parts) return wrong.push(t.name);
        parts.forEach((p) => pieces.push(p.chord
          ? { col: col + p.col - 2, text: p.text.replace(p.chord.raw, () => toStored(p.chord)), chord: p.chord }
          : { col: col + p.col - 2, text: p.text }));
      });
      if (wrong.length) say(`"${wrong.join(' ')}" is not a chord`);
      // A first chord follows the style of the song: names above the words, or [G] in the words.
      return { pieces, lyric: tokens.length ? lyric : changeChords(lyric, toStored), inline: (!fresh && row.inline) ?? rows.some((r) => r.inline) };
    }
    const source = () => (two ? writeRow(result()) : bare ? changeChords(words.value, toStored) : words.value);
    const leave = () => { open = false; if (node) box.replaceWith(node); else box.remove(); };
    // Puts `sources` in place of `count` rows from row `from`. Then opens the row at `next`.
    function put(from, count, sources, next, how = {}) {
      open = false;
      const out = rows.map((r) => r.source);
      out.splice(from, count, ...sources);
      const then = next && { ...next, line: out.slice(0, next.at + 1).join('\n').split('\n').length - 1 };
      onChange(out.join('\n'), { ...how, then });
    }
    function keep(next, how) {
      if (touched || words.value !== before) return put(own, fresh ? 0 : 1, [source()], next, how);
      leave();
      if (next) openRow(next);
    }
    box.addEventListener('focusout', (e) => { if (open && !box.contains(e.relatedTarget)) keep(null, { later: true }); });

    // ---------- Keys ----------

    const focusAt = (input, at) => { input.focus({ preventScroll: !fresh }); input.setSelectionRange(at, at); reveal(); };
    function reveal() { // a long row scrolls sideways inside its box
      const input = box.ownerDocument.activeElement;
      if (!box.contains(input)) return;
      const x = (input === chords ? chordWidth : wordWidth)(input.value.slice(0, input.selectionStart));
      if (x < box.scrollLeft + 20 || x > box.scrollLeft + box.clientWidth - 40) box.scrollLeft = x - box.clientWidth / 2;
    }
    box.addEventListener('input', reveal);
    box.addEventListener('keyup', reveal);
    const canType = (r) => r.type !== 'gap';
    const goUp = (col) => { const at = rows.findLastIndex((r, n) => n < own && canType(r)); if (at >= 0) keep({ at, col }); };
    const goDown = (col) => {
      const at = rows.findIndex((r, n) => n > i && canType(r));
      if (at >= 0) keep({ at: fresh && (touched || words.value) ? at + 1 : at, col });
    };

    if (chords) chords.onkeydown = (e) => {
      if (e.isComposing) return;
      const x = () => chordWidth(line.slice(0, chords.selectionStart));
      if (e.key === 'Escape') leave();
      else if (e.key === 'Enter') keep();
      else if (e.key === 'ArrowDown' && !e.metaKey && !e.ctrlKey) focusAt(words, lettersAt(wordWidth, lyric, x()));
      else if (e.key === 'ArrowUp' && !e.metaKey && !e.ctrlKey) goUp(lettersAt(wordWidth, lyric, x()));
      else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        const last = undos.pop();
        if (last) {
          ({ tokens, line } = last);
          chords.value = line;
          chords.setSelectionRange(last.caret, last.caret);
        }
      } else return;
      e.preventDefault();
      e.stopPropagation();
    };

    words.onkeydown = (e) => {
      if (e.isComposing) return;
      if (e.key === 'Enter' && words.selectionStart !== words.selectionEnd) {
        words.setRangeText('');
        words.oninput();
      }
      const { value, selectionStart: at, selectionEnd: to } = words;
      const empty = !value && !tokens.length;
      const above = rows[own - 1];
      if (e.key === 'Escape') leave();
      else if (e.key === 'Enter') {
        if (fresh && empty) put(own, 0, [''], { at: own, fresh: true });
        else if (at === value.length) keep({ at: own, fresh: true });
        else if (!two) put(own, 1, [value.slice(0, at), value.slice(at)].map((v) => (bare ? changeChords(v, toStored) : v)), { at: own + 1, col: 0 });
        else {
          const { pieces, inline } = result();
          put(own, fresh ? 0 : 1, [
            writeRow({ inline, pieces: pieces.filter((p) => p.col < at), lyric: lyric.slice(0, at) }),
            writeRow({ inline, pieces: pieces.filter((p) => p.col >= at).map((p) => ({ ...p, col: p.col - at })), lyric: lyric.slice(at) }),
          ], { at: own + 1, col: 0 });
        }
      } else if (e.key === 'ArrowUp' && !e.metaKey && !e.ctrlKey) {
        if (two) focusAt(chords, lettersAt(chordWidth, line, wordWidth(value.slice(0, at)))); else goUp(at);
      } else if (e.key === 'ArrowDown' && !e.metaKey && !e.ctrlKey) goDown(at);
      else if (e.key === 'Backspace' && at === 0 && to === 0 && above) {
        const count = fresh ? 0 : 1;
        const isWords = above.type === 'text' || (above.type === 'line' && above.lyric);
        if (above.type === 'gap') put(own - 1, 1 + count, [source()], { at: own - 1, col: 0, ...(fresh && empty && { at: Math.max(0, own - 2), col: -1 }) });
        else if (empty) {
          if (fresh) { leave(); openRow({ at: own - 1, col: -1 }); } else put(own - 1, 2, [above.source], { at: own - 1, col: -1 });
        } else if (two && isWords) {
          let start = above.lyric ?? above.text;
          if (value && !/\s$/.test(start) && !/^\s/.test(value)) start += ' '; // a line end has no space of its own
          const now = result();
          put(own - 1, 1 + count, [writeRow({
            pieces: [...(above.pieces ?? []).filter((p) => p.col < start.length || !now.pieces.length), ...now.pieces.map((p) => ({ ...p, col: p.col + start.length }))],
            lyric: start + now.lyric, inline: above.inline || now.inline,
          })], { at: own - 1, col: start.length });
        } else return;
      } else return;
      e.preventDefault();
      e.stopPropagation();
    };

    // ---------- First caret ----------

    if (two) layOut();
    touched = false;
    if (two && how.chord >= 0 && tokens[how.chord]) {
      const t = tokens[how.chord];
      focusAt(chords, t.start + (how.after ? t.name.length : 0));
    } else if (two && how.inChords) focusAt(chords, lettersAt(chordWidth, line, leftOf(how.col) + (how.extra ?? 0)));
    else if (how.x !== undefined) focusAt(words, lettersAt(wordWidth, before, how.x));
    else focusAt(words, how.col < 0 ? before.length : Math.min(how.col ?? 0, before.length));
  }

  // The rows are new after a change, so the target comes as a line number of the song text.
  function openLine({ line, ...how }) {
    let end = -1;
    const at = rows.findIndex((r) => { end += r.source.split('\n').length; return end >= line; });
    if (at >= 0) openRow({ ...how, at });
  }

  return { aim, openRow, openLine };
}
