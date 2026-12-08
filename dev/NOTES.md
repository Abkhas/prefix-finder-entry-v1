# Prefix Finder — build notes

- Kit level: 166 (tarball sha256 `5871d9a191e9ada33dfbea53258154688d581a043a337ff053b93be349d6d856`)
- Slug: `u-neon-autonomous-fastest-prefix-finder-in-node-22-4debc7f7`
- Anchor: `b89e8d5` (drand round 34649443, wallet `44gd2f3CHvX3oAF9cqpGUojb8HMZi9eGncfm2t8sC6P3`)
- Commit: `3b5372a` (code) + this NOTES update (commit 2; hand-back carries
  the pushed SHA)
- Grade-local (`--driver process`, worktree aa5d614e64e9): 5/5 passed,
  100/100 points, `passed: 1`, L1 regrade reproduced byte for byte,
  result_sha256 `c77e2732c02311b2d98582ce5d93eafe119d1713855455e2cbae0bf7544cf08a`
- Kit check (`check --kit . --repo <repo>`, no transcripts): on the
  committed code, entrypoint PASSES ("main.ts at the root selects node22");
  7 passed, 1 failed (`transcripts_present` — no bundle supplied, the
  coordinator builds it at submit time), 15 skipped, 3 checked at
  submission. (Pre-commit run failed entrypoint only because HEAD had no
  main.ts yet.) The `check` output also notes the anchor wallet
  44gd2f3CHvX3oAF9cqpGUojb8HMZi9eGncfm2t8sC6P3 must be on the submitting
  account — coordinator's submit-time concern, not the builder's.
- 64 MiB stress: 63,100,000 B input, 100k lines sharing a 600-char prefix —
  1,730 ms wall, deterministic across 2 runs, direct check ok, answer is
  the 600-char common prefix with count 100000 (harness `--stress`, 16/16)

## Design (main.ts, own design)

Sorted adjacent-LCP. UTF-8 byte order equals code-point order, so sorting
the lines as raw byte slices sorts them in code-point order. In that order
every set of lines sharing a prefix is contiguous, and the best prefix
(max count, then max length, then smallest) is always the full longest
common prefix (in code points) of some adjacent pair: take the optimum
prefix P (count C, length K), its maximal run R, and the gap in R with the
smallest LCP m ≥ K — that gap's full-LCP prefix has count ≥ C and length
m ≥ K, so it beats or equals P. One pass over adjacent pairs suffices.

- Lines are zero-copy `Buffer.subarray` views of the single input buffer;
  no prefix string is ever materialised.
- LCP per adjacent pair is a byte scan (4-byte `readUInt32BE` chunks, then
  a byte tail) that counts code points by counting leading bytes
  (`(b & 0xC0) !== 0x80`); a mismatch on a continuation byte drops the
  incomplete code point and backs the byte length off to its leading byte.
- Counts come from a monotonic stack over the LCP array (largest-rectangle
  shape): for each gap, the maximal span whose gaps all have LCP ≥ its own
  LCP. All walks iterative; nothing recurses.
- Tie-breaks: count desc, code-point length desc, then smaller UTF-8
  bytes (`Buffer.compare` on the prefix slices) — never JS `<` on strings
  (UTF-16 order would put 😀 before ～; code-point order puts ～ first).
- I/O honours `MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR` with `/input` +
  `/output` as fallback (the kit's process driver mounts the case at a
  temp dir via those vars; hardcoding `/input` scored 0/4 on grade-local
  for Sudoku). Output file is `<id>.out` matching the input `<id>.in`.
- Output is byte-exact: prefix bytes as in the input (no trimming), LF,
  decimal count, LF, nothing else; no-share case writes `\n0\n`.

## Reference (dev/reference.ts, dev only — never in main.ts)

RULES-faithful plain per-character trie: one node per distinct prefix,
`{count, children: Map}`, iterative stack walk with a `path` array,
children visited in code-point order. Same I/O contract as main.ts.

## Harness (dev/harness.mjs)

Runs `node <prog>` per case with the env vars set; checks byte-identical
output vs the kit's 5 public examples, vs an independent brute-force
oracle (Map over every ≥8-char prefix string) on all small cases, and vs
the reference trie on every case (incl. the long-line case, where the
oracle is O(L²) and too slow); also checks two runs are byte-identical
and reports wall time. Synthetic cases cover: no-share, whole-line
repeat, tie-on-count decided by length, tie decided by order (leading
spaces + tab + trailing space), ～ vs 😀, 8-byte / 8-UTF-16 traps
(Latin+Cyrillic+Chinese+emoji), line exactly equal to its group prefix +
empty/short lines + no trailing LF, ~45 near-identical lines up to
~7,500 chars (~270 KB), ~600 lines ~50 KB, ~500 path-like lines ~70 KB.

Result: main.ts 15/15 PASS, reference.ts 15/15 PASS (two independent
algorithms agree on every case, including the long-line case).

## Timing (dev/bench.py)

Child CPU (user+sys via `resource.getrusage(RUSAGE_CHILDREN)` deltas),
7 samples × 3 runs per program per case, programs interleaved
(null → main → ref), median per run, net of the null-entry median.
Local node v24.22.1; grader runs Node 22.23.4, so these are relative
numbers only (main vs reference on the same machine).

| case | net main (ms/run) | net ref (ms/run) | ratio ref/main |
| --- | --- | --- | --- |
| ex4-practice | 84.94 | 144.16 | 1.70x |
| ex5-practice-long | 121.56 | 305.22 | 2.51x |
| syn-long | 104.15 | 617.97 | 5.93x |
| syn-many | 84.34 | 115.70 | 1.37x |
| syn-paths | 68.99 | 75.77 | 1.10x |
| ex4+ex5 combined | 206.50 | 449.38 | 2.18x |
| all 5 combined | 464.02 | 1258.82 | 2.71x |

Null-entry median is ~245–256 ms CPU/run on this VM (Node start dominates
everything; the nets above are the work). Small-case ratios are
noise-dominated (null median alone wanders ±15 ms between batches), which
is why syn-paths/syn-many sit near 1.1–1.4x while the long-line cases,
where real work dominates, are 2.5–5.9x.

Second bench (dev/bench2.py, 5 samples × 3 runs) reproduced the pattern:
ex4 1.92x, ex5 2.67x, syn-paths 1.26x. A lean variant (no `node:path`,
direct `Buffer.compare`, no `statSync`, comments stripped) showed no gain
(lean/main 0.76x ex4, 0.96x ex5, 0.69x syn-paths — within noise, lean
slower) and was dropped; the shipped main.ts is the commented version.

Submit bar (coordinator): ≥2x vs the reference on the main batch.
Verdict: YES on the practice batch (ex4+ex5 combined 2.18x; ex5 alone
2.51x; all-5 total 2.71x), NO on ex4 alone (1.70x) and on the small
many-lines/path synthetic cases (1.1–1.4x, noise-dominated). The big
hidden tests (long-line 2.08 s cap, many-lines 1.55 s) are where the
speedup lives; the eight small hidden tests are near-tied with the
reference on this VM's measurement.

## Deviations

- Docker is not installed on this VM, so grade-local ran with
  `--driver process` (Sudoku precedent), on local Node v24.22.1 instead
  of the grader's Node 22.23.4. Only stable Node 22 builtins are used
  (`node:fs`, `node:path`), so the program itself is Node 22-safe.
- result_sha256 from grade-local therefore cannot equal the server's
  (the CLI says so itself: different grader Node version, no image
  digest under the process driver).
