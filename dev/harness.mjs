// Test harness (dev only). Runs a program file (node <file>) per case with
// MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR, checks byte-identical output
// against (a) the kit's public examples, (b) an independent brute-force
// oracle (Map over every prefix string — O(L^2), small cases only), and
// (c) the dev reference trie on every case. Also checks determinism (two
// runs byte-identical) and reports per-case wall time.
// Usage: node dev/harness.mjs [main|reference] [--stress]
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const KIT = "/home/hatch/workspace/kit-fresh/prefix-finder-kit/u-neon-autonomous-fastest-prefix-finder-in-node-22-4debc7f7-kit";
const prog = process.argv[2] === "reference" ? "dev/reference.ts" : "main.ts";
const doStress = process.argv.includes("--stress");

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261209);
const ALPHA = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
function rstr(n, alpha = ALPHA) {
  let s = "";
  for (let i = 0; i < n; i++) s += alpha[Math.floor(rand() * alpha.length)];
  return s;
}

// Independent brute-force oracle: every prefix of >=8 code points, counted
// in a Map keyed by the prefix string; best by count desc, length desc,
// code-point order asc (== UTF-8 byte order).
function oracle(inputBuf) {
  const text = inputBuf.toString("utf8");
  const lines = [];
  let s = 0;
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") { lines.push(text.slice(s, i)); s = i + 1; }
  if (s < text.length) lines.push(text.slice(s));
  const counts = new Map();
  for (const line of lines) {
    const cps = Array.from(line);
    if (cps.length < 8) continue;
    for (let k = 8; k <= cps.length; k++) {
      const p = cps.slice(0, k).join("");
      counts.set(p, (counts.get(p) ?? 0) + 1);
    }
  }
  let best = "", bestCount = 0, bestLen = 0;
  for (const [p, c] of counts) {
    if (c < 2) continue;
    const len = Array.from(p).length;
    if (c > bestCount || (c === bestCount && len > bestLen) ||
      (c === bestCount && len === bestLen && Buffer.compare(Buffer.from(p), Buffer.from(best)) < 0)) {
      best = p; bestCount = c; bestLen = len;
    }
  }
  return Buffer.from(best + "\n" + bestCount + "\n");
}

// Direct check of a claimed answer: prefix really prefixes >=count lines.
function directCheck(inputBuf, outBuf) {
  const text = inputBuf.toString("utf8");
  const lines = [];
  let s = 0;
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") { lines.push(text.slice(s, i)); s = i + 1; }
  if (s < text.length) lines.push(text.slice(s));
  const out = outBuf.toString("utf8");
  if (!out.endsWith("\n")) return "no trailing LF";
  const nl = out.indexOf("\n");
  const prefix = out.slice(0, nl);
  const count = Number(out.slice(nl + 1, -1));
  if (!/^(0|[1-9][0-9]*)$/.test(out.slice(nl + 1, -1))) return "bad count format";
  if (outBuf.includes(13)) return "CR present";
  if (count === 0) return prefix === "" ? null : "count 0 but non-empty prefix";
  if (Array.from(prefix).length < 8) return "prefix shorter than 8 chars";
  let c = 0;
  for (const l of lines) if (l.startsWith(prefix)) c++;
  if (c !== count) return `claimed ${count} but ${c} lines start with prefix`;
  return null;
}

function runProg(progFile, inputBuf, id) {
  const base = mkdtempSync(join(tmpdir(), "pf-"));
  const inDir = join(base, "in"), outDir = join(base, "out");
  mkdirSync(inDir); mkdirSync(outDir);
  writeFileSync(join(inDir, id + ".in"), inputBuf);
  const t0 = performance.now();
  const r = spawnSync("node", [progFile], {
    cwd: "/home/hatch/workspace/prefix-finder-entry-v1",
    env: { ...process.env, MAKEFUN_INPUT_DIR: inDir, MAKEFUN_OUTPUT_DIR: outDir },
    timeout: 120000,
  });
  const ms = performance.now() - t0;
  if (r.status !== 0) return { error: `exit ${r.status}: ${String(r.stderr).slice(0, 300)}`, ms };
  try {
    return { bytes: readFileSync(join(outDir, id + ".out")), ms };
  } catch { return { error: "no output file", ms }; }
}

// ---- synthetic cases ----
const cases = [];
function addCase(name, inputBuf, useOracle) { cases.push({ name, input: inputBuf, useOracle }); }

{ // 1. no-share
  const ls = [];
  for (let i = 0; i < 120; i++) ls.push("abcdefg");
  for (let i = 0; i < 20; i++) ls.push("");
  for (let i = 0; i < 100; i++) ls.push("shared" + String.fromCharCode(33 + (i % 90)) + rstr(5));
  for (let i = 0; i < 90; i++) ls.push(rstr(3));
  addCase("syn-noshare", Buffer.from(ls.join("\n") + "\n"), true);
}
{ // 2. whole-line repeat
  const ls = [];
  for (let i = 0; i < 100; i++) ls.push("whole-line-repeat-0123456789");
  for (let i = 0; i < 90; i++) ls.push("other-" + rstr(12));
  addCase("syn-repeat", Buffer.from(ls.join("\n") + "\n"), true);
}
{ // 3. tie on count, longer wins; longer-but-one-fewer loses
  const ls = [];
  for (let i = 0; i < 30; i++) ls.push("a".repeat(12) + "A" + String.fromCharCode(33 + i) + rstr(4));
  for (let i = 0; i < 30; i++) ls.push("b".repeat(20) + "B" + String.fromCharCode(33 + i) + rstr(4));
  for (let i = 0; i < 29; i++) ls.push("c".repeat(25) + "C" + String.fromCharCode(33 + i) + rstr(4));
  addCase("syn-tie-length", Buffer.from(ls.join("\n") + "\n"), true);
}
{ // 4. tie on count+length, decided by order; leading spaces, tab, trailing space
  const ls = [];
  const P1 = "  alpha\tX ", P2 = "  alpha\tY ";
  for (let i = 0; i < 25; i++) ls.push(P1 + String.fromCharCode(33 + i) + rstr(6));
  for (let i = 0; i < 25; i++) ls.push(P2 + String.fromCharCode(33 + i) + rstr(6));
  addCase("syn-tie-order", Buffer.from(ls.join("\n") + "\n"), true);
}
{ // 5. ～ (U+FF5E) vs 😀 (U+1F600) tie — code-point order picks ～
  const ls = [];
  for (let i = 0; i < 20; i++) ls.push("～".repeat(8) + String.fromCharCode(33 + i) + rstr(6));
  for (let i = 0; i < 20; i++) ls.push("😀".repeat(8) + String.fromCharCode(33 + i) + rstr(6));
  addCase("syn-tilde-emoji", Buffer.from(ls.join("\n") + "\n"), true);
}
{ // 6. 8-byte / 8-UTF16 traps + real 8-char group
  const ls = [];
  for (let i = 0; i < 40; i++) ls.push("éééé" + String.fromCharCode(33 + i) + rstr(5)); // 4 chars, 8 bytes
  for (let i = 0; i < 40; i++) ls.push("😀😀😀😀" + String.fromCharCode(33 + i) + rstr(5)); // 4 chars, 8 UTF-16 units
  for (let i = 0; i < 30; i++) ls.push("abcdefgh" + "Ж世" + String.fromCharCode(33 + i) + rstr(4));
  for (let i = 0; i < 30; i++) ls.push("жжжжжжжж" + String.fromCharCode(33 + i) + rstr(4)); // 8 Cyrillic chars
  addCase("syn-byte-traps", Buffer.from(ls.join("\n") + "\n"), true);
}
{ // 7. line exactly = group prefix; empty/short lines; NO trailing LF
  const ls = ["exactprefix"];
  for (let i = 0; i < 24; i++) ls.push("exactprefix" + String.fromCharCode(33 + i) + rstr(6));
  ls.push("", "abc", "1234567", "short");
  addCase("syn-exact-prefix", Buffer.from(ls.join("\n")), true);
}
{ // 8. ~45 near-identical lines up to ~7500 chars (~270 KB)
  const MIX = "abcXYZ019 äöüЖжД世中文😀😃～\t /.-_";
  const base = rstr(7500, MIX);
  const ls = [];
  for (let i = 0; i < 45; i++) {
    const len = 7000 + Math.floor(rand() * 500);
    let s2 = base.slice(0, len);
    // a few mutations
    for (let m = 0; m < 3; m++) {
      const pos = Math.floor(rand() * s2.length);
      s2 = s2.slice(0, pos) + MIX[Math.floor(rand() * MIX.length)] + s2.slice(pos + 1);
    }
    ls.push(s2);
  }
  addCase("syn-long", Buffer.from(ls.join("\n") + "\n"), false);
}
{ // 9. ~600 lines ~50 KB, many shared prefixes, close counts
  const ls = [];
  const groups = [["alpha-group-", 50], ["beta-group--", 48], ["gamma-group-", 47], ["delta-group-", 45], ["omega-group-", 44]];
  for (const [p, cnt] of groups) for (let i = 0; i < cnt; i++) ls.push(p + rstr(20));
  for (let i = 0; i < 600 - 234; i++) ls.push(rstr(8 + Math.floor(rand() * 70)));
  addCase("syn-many", Buffer.from(ls.join("\n") + "\n"), true);
}
{ // 10. ~500 path-like lines ~70 KB, nested groups, 3-way tie on count+length
  const ls = [];
  const roots = ["/usr/local/lib/python3.11/", "/usr/local/lib/python3.12/", "/usr/local/bin/python3.11/"];
  for (const r of roots) for (let i = 0; i < 60; i++) ls.push(r + "site-packages/" + rstr(10) + "/" + rstr(8) + ".py");
  for (const r of roots) for (let i = 0; i < 40; i++) ls.push(r + "bin/" + rstr(12));
  for (let i = 0; i < 500 - 300; i++) ls.push("/var/log/app/" + rstr(16) + ".log");
  addCase("syn-paths", Buffer.from(ls.join("\n") + "\n"), true);
}

// ---- public examples ----
for (const id of ["ex1-brief", "ex2-brief", "ex3-brief", "ex4-practice", "ex5-practice-long"]) {
  cases.push({
    name: id,
    input: readFileSync(join(KIT, "examples/input", id + ".in")),
    expected: readFileSync(join(KIT, "examples/reference", id + ".out")),
    useOracle: false,
  });
}

let pass = 0, fail = 0;
for (const c of cases) {
  const r1 = runProg(prog, c.input, "case");
  if (r1.error) { console.log(`FAIL ${c.name}: ${r1.error}`); fail++; continue; }
  const r2 = runProg(prog, c.input, "case");
  if (r2.error || !r2.bytes.equals(r1.bytes)) { console.log(`FAIL ${c.name}: non-deterministic / rerun error`); fail++; continue; }
  const expected = c.expected ?? (c.useOracle ? oracle(c.input) : null);
  let ok = true, why = "";
  if (expected) {
    if (!r1.bytes.equals(expected)) { ok = false; why = `expected ${JSON.stringify(expected.toString("utf8").slice(0, 60))} count-line ${expected.toString("utf8").split("\n")[1]} got ${JSON.stringify(r1.bytes.toString("utf8").slice(0, 60))} ${r1.bytes.toString("utf8").split("\n")[1]}`; }
  } else {
    // long case: cross-check vs reference trie + direct check of the claim
    const rr = runProg("dev/reference.ts", c.input, "case");
    if (rr.error || !rr.bytes.equals(r1.bytes)) { ok = false; why = rr.error ? `reference error: ${rr.error}` : `main != reference: main=${JSON.stringify(r1.bytes.toString("utf8").slice(0, 80))} ref=${JSON.stringify(rr.bytes.toString("utf8").slice(0, 80))}`; }
    const dc = directCheck(c.input, r1.bytes);
    if (dc) { ok = false; why = (why ? why + "; " : "") + "direct: " + dc; }
  }
  if (ok) { pass++; console.log(`PASS ${c.name} (${c.input.length} B, ${r1.ms.toFixed(1)} ms wall)`); }
  else { fail++; console.log(`FAIL ${c.name}: ${why}`); }
}

if (doStress) {
  console.log("--- stress: ~64 MiB, 100k lines sharing a 600-char prefix ---");
  const common = "common-prefix-" + "x".repeat(586);
  const parts = [];
  for (let i = 0; i < 100000; i++) parts.push(common + String(i).padStart(10, "0") + rstr(20));
  const big = Buffer.from(parts.join("\n") + "\n");
  console.log(`stress input: ${big.length} B`);
  const r1 = runProg(prog, big, "stress");
  if (r1.error) { console.log(`FAIL stress: ${r1.error}`); fail++; }
  else {
    const r2 = runProg(prog, big, "stress");
    const dc = directCheck(big, r1.bytes);
    const det = r2.bytes && r2.bytes.equals(r1.bytes);
    console.log(`stress: ${r1.ms.toFixed(0)} ms wall, deterministic=${det}, direct=${dc ?? "ok"}, answer=${JSON.stringify(r1.bytes.toString("utf8").slice(0, 80))} count=${r1.bytes.toString("utf8").split("\n")[1]}`);
    if (!det || dc) fail++; else pass++;
  }
}
console.log(`\n${prog}: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
