## What it is

An exact drop-in for makefun-diff 1.0.0 (`solve.js`, dependency-free ES
module, `run(input)` returns the reference's patch string). `main.ts` is the
driver the harness runs: reads `/input/cases.json`, answers each case alone
with `run`, writes `/output/answers.json`.

## The one measured differentiator

Interned lines plus the reference's own greedy Myers over the whole middle
region, unsplit: every distinct line becomes one small integer, so the
search compares integers instead of ~40-character strings, and the texts
are held in typed arrays. An earlier version of this file split the search
at long runs of identical lines ("anchors"); that was dropped before this
commit, because a segment search starting from one point can place an edit
run differently from the whole-text search at the same cost, and the split
changed the script on the practice set. The shipped code searches the
whole middle region as one, so the answer is the reference's.

## Measurements (local, this VM, Node 24.22.1, re-measured 27 Nov 2026 ~15:05 WIB)

- Practice set, byte-identical to the reference on 4/4 cases (checked
  against `practice/reference/expected.json` `cases[].output`, and by the
  kit's own `grade-local --driver process`: `{"cases_passed":4,
  "cases_total":4,"passed":1}`, eligible ranked yes, prize yes).
- House baseline (kit's `baselines/makefun-diff`): ~1,584 ms wall median
  for the 4 practice cases (3 runs: 1,655 / 1,584 / 1,533 ms, node startup
  and JSON I/O included).
- This entry, whole `main.ts` run: ~1,011 ms wall median (5 runs: 1,071 /
  1,011 / 1,117 / 978 / 883 ms).
- `run()` only, same process, after one warm-up case: entry 661 / 1,223 /
  1,094 ms total across three processes; baseline 2,708 / 1,400 ms in the
  same processes. The VM is noisy (shared CPU), so the honest reading is
  roughly 1.3–2.2x faster than the baseline on this machine, not the
  ~15x an earlier draft of these notes claimed for the dropped anchor
  version. That earlier claim is withdrawn: it described code that is not
  shipped.
- Board live (27 Nov 2026 ~15:00 WIB, 350 entries): #1 at 110 ms CPU
  (trimmed mean, @tidy-meteor-25); at build time (~14:00 WIB) #10 was
  1,090 ms and #42 was 1,500 ms cpu_us (dev board, provisional). The
  entry's local ~1,000 ms wall sits near the #10 line of that board, but
  board numbers are medians of 3 runs net of the null-entry control on the
  server's machine, so the local figure is a guide, not a board promise.
  The final heat re-times everything on the scored set drawn after
  entries close, so a dev-board rank is not a prize.

## Validation

- Practice set: 4/4 byte-identical (see above), also confirmed by the
  kit's own grader (`grade-local --driver process`, result_sha256
  680fb919ab0db68d97bebfa170e6d7ba54378aec858feed9842c56a878b3a73c).
- Generated sets: no run log for a generated-case validation run was
  found in this session (nothing under the makefun working directory
  records one), so no generated-set mismatch count is claimed here. The
  shipped search is the reference's own greedy Myers with its tie-breaks
  reproduced step for step, so its correctness does not rest on the
  anchor heuristic the earlier draft relied on.
- Safety net inside `solve.js`: none needed beyond the search itself —
  the whole middle region is searched as one, exactly as the reference
  does.

## Limits, stated honestly

- The entry is a plain interned Myers: its cost is the reference's own
  D²/2 frontier steps (D ≈ 3,500–4,000 edits per case here), only with
  cheaper comparisons. It beats the baseline by a small factor, roughly
  1.3–2.2x locally, and places also need beating the house baseline at
  95% confidence in the final heat. A fast dev-board number is not a
  prize, and this entry is not the fastest on the dev board (#1 at
  110 ms vs this entry's ~1,000 ms local wall).
- The scored set is drawn after entries close from the same generator,
  so the distribution matches the practice set, but the final heat
  re-times everything and a later entry passes an earlier one only when
  faster at 95% confidence.
