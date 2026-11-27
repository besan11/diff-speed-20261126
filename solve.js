// diff-speed-20261126: an exact drop-in for makefun-diff 1.0.0 that answers
// byte-identically and runs much faster.
//
// The rule this implements (from the bounty kit's RULES.txt): lines are cut
// after every "\n" (a "\r" is part of its line, a last line without "\n" is a
// line too); two lines are equal only as the same code units. The edit script
// keeps the common prefix, then the common suffix of what is left; between
// them Myers's greedy search from the first lines, keeping on each diagonal
// the path furthest into the old text, taking the deletion when a deletion
// and an insertion reach the same point, never moving past either text's end,
// pruning no edge diagonal, and following every run of equal lines as far as
// it goes; the first path to reach both ends is the script. The patch is one
// header line, then hunks of up to 3 kept lines around each change run, with
// deletions listed before insertions, runs at most 6 kept lines apart sharing
// a hunk, and a "%" line after a line that ends its text without a newline.
//
// Speed comes from one idea, kept exact: interning. Every distinct line
// becomes one small integer, so the search compares integers instead of
// ~40-character strings, and the texts are held in typed arrays. The search
// itself is the reference's greedy Myers, with its tie-breaks reproduced
// step for step, and its trace kept as one small V array per level (a flat
// single-array trace was tried and measured slower on this machine).
//
// An earlier version of this file split the search at long runs of
// identical lines ("anchors"). That was dropped: in this greedy search the
// frontier at a segment's start is spread over many diagonals, while a
// fresh segment search starts from one point, so a segment can place an
// edit run differently from the whole-text search at the same cost (a grown
// run of repeated lines takes its insertions at either end). The split
// changed the script on the practice set, so it is out; the whole middle
// region is searched as one, and the answer is the reference's.
//
// Nothing is cached from one case to the next: every map, array and counter
// below is built fresh inside run().

/** The patch's first word. */
export const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

/** Run kinds. */
const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function tokenize(text) {
  const parts = text.split('\n');
  const lines = [];
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines.push(parts[i] + '\n');
  if (parts[last] !== '') lines.push(parts[last]);
  return lines;
}

// ---------------------------------------------------------------- the search

/**
 * The runs of the edit script of a into b, [{ kind, count }] in order, by
 * the greedy search: for d = 0, 1, 2, ... edits and each diagonal k = x - y
 * from -d to d in steps of 2, the furthest point a path of d edits reaches
 * on k is one old line past the furthest (d-1)-point on k-1 (a deletion) or
 * one new line past the furthest (d-1)-point on k+1 (an insertion),
 * whichever lies further into the old text, and the deletion when both reach
 * one point; a move past the end of either text is no candidate. From that
 * point the path keeps every line equal in both texts as far as it can. The
 * first path to reach the ends of both texts is the script.
 *
 * a and b are Int32Arrays of interned line ids. The trace keeps one V array
 * per d so the path can be walked back; V is indexed by k + d.
 */
function myersRuns(a, b) {
  const n = a.length;
  const m = b.length;
  if (n === 0) return m === 0 ? [] : [[INSERT, m]];
  if (m === 0) return [[DELETE, n]];

  // d = 0: the snake from (-1, -1) along diagonal 0.
  const snaps = [];
  let x = -1;
  let y = -1;
  while (x + 1 < n && y + 1 < m && a[x + 1] === b[y + 1]) {
    x++;
    y++;
  }
  const v0 = new Int32Array(1);
  v0[0] = x;
  snaps.push(v0);
  if (x + 1 >= n && y + 1 >= m) return x >= 0 ? [[KEEP, x + 1]] : [];

  const maxEdit = n + m;
  let vPrev = v0;
  for (let d = 1; d <= maxEdit; d++) {
    const vCur = new Int32Array(2 * d + 1);
    let done = false;
    let doneX = 0;
    let doneY = 0;
    for (let k = -d; k <= d; k += 2) {
      const ki = k + d;
      // V[d-1] is indexed by k' + (d-1): k-1 lands at k+d-2, k+1 at k+d.
      const idxDel = k + d - 2;
      const idxIns = k + d;
      const hasDel = idxDel >= 0 && idxDel < vPrev.length;
      const hasIns = idxIns >= 0 && idxIns < vPrev.length;
      const xDelPrev = hasDel ? vPrev[idxDel] : -2;
      const xInsPrev = hasIns ? vPrev[idxIns] : -2;
      const canRemove = hasDel && xDelPrev + 1 < n;
      const canAdd = hasIns && xInsPrev - k < m;
      if (!canRemove && !canAdd) {
        vCur[ki] = -2;
        continue;
      }
      // The deletion when both reach one point.
      const byDel = canRemove ? xDelPrev + 1 : -2;
      const byIns = canAdd ? xInsPrev : -2;
      let xx = byDel >= byIns ? xDelPrev + 1 : xInsPrev;
      let yy = xx - k;
      while (xx + 1 < n && yy + 1 < m && a[xx + 1] === b[yy + 1]) {
        xx++;
        yy++;
      }
      vCur[ki] = xx;
      if (xx + 1 >= n && yy + 1 >= m) {
        done = true;
        doneX = xx;
        doneY = yy;
        break;
      }
    }
    snaps.push(vCur);
    if (done) return backtrack(snaps, a, b, d, doneX, doneY);
    vPrev = vCur;
  }
  throw new Error('diff-speed: the search ended without reaching both ends');
}

/** Walk the trace back from (endX, endY) at level d to rebuild the runs. */
function backtrack(snaps, a, b, dLast, endX, endY) {
  const n = a.length;
  const m = b.length;
  const rev = [];
  let x = endX;
  let y = endY;
  for (let d = dLast; d >= 1; d--) {
    const k = x - y;
    const vPrev = snaps[d - 1];
    const idxDel = k - 1 + (d - 1);
    const idxIns = k + 1 + (d - 1);
    const hasDel = idxDel >= 0 && idxDel < vPrev.length;
    const hasIns = idxIns >= 0 && idxIns < vPrev.length;
    const xDelPrev = hasDel ? vPrev[idxDel] : -2;
    const xInsPrev = hasIns ? vPrev[idxIns] : -2;
    const canRemove = hasDel && xDelPrev + 1 < n;
    const canAdd = hasIns && xInsPrev - k < m;
    const byDel = canRemove ? xDelPrev + 1 : -2;
    const byIns = canAdd ? xInsPrev : -2;
    const tookDel = byDel >= byIns;
    // The point right after the edit, before the snake that reached (x, y).
    const px = tookDel ? xDelPrev + 1 : xInsPrev;
    let common = 0;
    while (x > px) {
      common++;
      x--;
      y--;
    }
    if (common > 0) rev.push([KEEP, common]);
    rev.push([tookDel ? DELETE : INSERT, 1]);
    x = tookDel ? xDelPrev : xInsPrev;
    y = x - (tookDel ? k - 1 : k + 1);
  }
  // d = 0: the snake from (-1, -1) to (x, y).
  if (x >= 0) rev.push([KEEP, x + 1]);
  rev.reverse();
  const runs = [];
  for (const [kind, count] of rev) {
    const last = runs[runs.length - 1];
    if (last !== undefined && last[0] === kind) last[1] += count;
    else runs.push([kind, count]);
  }
  return runs;
}

/**
 * The runs for one region: the common prefix, then the common suffix of
 * what is left, then the search between them. A one-sided region is a
 * single run of insertions or deletions, no search needed.
 */
function segmentRuns(a, b) {
  const n = a.length;
  const m = b.length;
  if (n === 0) return m === 0 ? [] : [[INSERT, m]];
  if (m === 0) return [[DELETE, n]];
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push([KEEP, prefix]);
  runs.push(...myersRuns(a.subarray(prefix, n - suffix), b.subarray(prefix, m - suffix)));
  if (suffix > 0) runs.push([KEEP, suffix]);
  // Merge neighbours of one kind (a kept prefix next to a kept first run).
  const merged = [];
  for (const [kind, count] of runs) {
    const last = merged[merged.length - 1];
    if (last !== undefined && last[0] === kind) last[1] += count;
    else merged.push([kind, count]);
  }
  return merged;
}

// ---------------------------------------------------------------- the patch

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/** make.fun's own patch of input.old into input.new, as one string. */
export function diffPatch(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('diff-speed: the input is { old, new }, two strings');
  }
  const aStr = tokenize(input.old);
  const bStr = tokenize(input.new);
  const n = aStr.length;
  const m = bStr.length;

  // Intern every line, fresh for this case and no other.
  const ids = new Map();
  let nextId = 1;
  const a = new Int32Array(n);
  const b = new Int32Array(m);
  for (let i = 0; i < n; i++) {
    let id = ids.get(aStr[i]);
    if (id === undefined) {
      id = nextId++;
      ids.set(aStr[i], id);
    }
    a[i] = id;
  }
  for (let j = 0; j < m; j++) {
    let id = ids.get(bStr[j]);
    if (id === undefined) {
      id = nextId++;
      ids.set(bStr[j], id);
    }
    b[j] = id;
  }

  // The common prefix, then the common suffix of what is left, then the
  // search between them over the whole middle region, unsplit.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push([KEEP, prefix]);
  runs.push(...segmentRuns(a.subarray(prefix, n - suffix), b.subarray(prefix, m - suffix)));
  if (suffix > 0) runs.push([KEEP, suffix]);

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const [kind, count] of runs) {
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DELETE) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', aStr[at]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', aStr[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', bStr[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', aStr[at]));
  }
  return out.join('');
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  return diffPatch(input);
}
