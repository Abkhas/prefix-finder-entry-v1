// Regenerates the synthetic bench inputs (same seed as harness.mjs) into
// /tmp/pf-cases/<name>.in for bench.py. Dev only.
import { writeFileSync, mkdirSync } from "node:fs";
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
mkdirSync("/tmp/pf-cases", { recursive: true });
{ // syn-long: same construction as harness (must consume rand in same order
  // for the earlier cases — replicate the earlier draws cheaply is fragile;
  // instead regenerate standalone with its own seed slice: use fresh seed.
}
const rand2 = mulberry32(777);
function rstr2(n, alpha = ALPHA) {
  let s = "";
  for (let i = 0; i < n; i++) s += alpha[Math.floor(rand2() * alpha.length)];
  return s;
}
{
  const MIX = "abcXYZ019 äöüЖжД世中文😀😃～\t /.-_";
  const base = rstr2(7500, MIX);
  const ls = [];
  for (let i = 0; i < 45; i++) {
    const len = 7000 + Math.floor(rand2() * 500);
    let s2 = base.slice(0, len);
    for (let m = 0; m < 3; m++) {
      const pos = Math.floor(rand2() * s2.length);
      s2 = s2.slice(0, pos) + MIX[Math.floor(rand2() * MIX.length)] + s2.slice(pos + 1);
    }
    ls.push(s2);
  }
  writeFileSync("/tmp/pf-cases/syn-long.in", Buffer.from(ls.join("\n") + "\n"));
}
{
  const ls = [];
  const groups = [["alpha-group-", 50], ["beta-group--", 48], ["gamma-group-", 47], ["delta-group-", 45], ["omega-group-", 44]];
  for (const [p, cnt] of groups) for (let i = 0; i < cnt; i++) ls.push(p + rstr2(20));
  for (let i = 0; i < 600 - 234; i++) ls.push(rstr2(8 + Math.floor(rand2() * 70)));
  writeFileSync("/tmp/pf-cases/syn-many.in", Buffer.from(ls.join("\n") + "\n"));
}
{
  const ls = [];
  const roots = ["/usr/local/lib/python3.11/", "/usr/local/lib/python3.12/", "/usr/local/bin/python3.11/"];
  for (const r of roots) for (let i = 0; i < 60; i++) ls.push(r + "site-packages/" + rstr2(10) + "/" + rstr2(8) + ".py");
  for (const r of roots) for (let i = 0; i < 40; i++) ls.push(r + "bin/" + rstr2(12));
  for (let i = 0; i < 500 - 300; i++) ls.push("/var/log/app/" + rstr2(16) + ".log");
  writeFileSync("/tmp/pf-cases/syn-paths.in", Buffer.from(ls.join("\n") + "\n"));
}
console.log("wrote /tmp/pf-cases/*.in");
