// RULES-faithful reference implementation (dev only — NEVER shipped in
// main.ts). Plain per-character trie: one node per distinct prefix, each
// node holding its count and a Map of children; iterative stack walk.
// Used only as the A/B baseline the coordinator's >=2x bar is measured
// against. Same I/O contract as main.ts (MAKEFUN_INPUT_DIR /
// MAKEFUN_OUTPUT_DIR env vars, /input + /output fallback).
import { readdirSync, readFileSync, writeFileSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";

const inDir = process.env.MAKEFUN_INPUT_DIR ?? "/input";
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
let inName = "";
for (const f of readdirSync(inDir)) {
  try {
    if (statSync(join(inDir, f)).isFile()) { inName = f; break; }
  } catch { /* ignore */ }
}
const text = readFileSync(join(inDir, inName), "utf8");
const lines: string[] = [];
let s = 0;
for (let i = 0; i < text.length; i++) {
  if (text[i] === "\n") { lines.push(text.slice(s, i)); s = i + 1; }
}
if (s < text.length) lines.push(text.slice(s));

type TrieNode = { count: number; children: Map<string, TrieNode> };
const root: TrieNode = { count: 0, children: new Map() };
for (const line of lines) {
  let node = root;
  for (const ch of line) {
    let nxt = node.children.get(ch);
    if (nxt === undefined) {
      nxt = { count: 0, children: new Map() };
      node.children.set(ch, nxt);
    }
    node = nxt;
    node.count++;
  }
}

const byCodePoint = (a: string, b: string) => (a.codePointAt(0) ?? 0) - (b.codePointAt(0) ?? 0);
// Iterative stack walk. path holds the code points down to the frame.
type Frame = { node: TrieNode; depth: number; keys: string[]; ki: number };
const stack: Frame[] = [{ node: root, depth: 0, keys: [...root.children.keys()].sort(byCodePoint), ki: 0 }];
const path: string[] = [];
let bestCount = 1;
let bestDepth = 0;
let bestPath: string[] = [];
const better = (count: number, depth: number): boolean => {
  if (count !== bestCount) return count > bestCount;
  if (depth !== bestDepth) return depth > bestDepth;
  // Equal count and depth: smaller in code-point order wins.
  for (let i = 0; i < depth; i++) {
    const d = (path[i].codePointAt(0) ?? 0) - (bestPath[i].codePointAt(0) ?? 0);
    if (d !== 0) return d < 0;
  }
  return false;
};
while (stack.length > 0) {
  const f = stack[stack.length - 1];
  if (f.ki < f.keys.length) {
    const k = f.keys[f.ki++];
    const child = f.node.children.get(k) as TrieNode;
    path.push(k);
    const d = f.depth + 1;
    if (d >= 8 && child.count >= 2 && better(child.count, d)) {
      bestCount = child.count;
      bestDepth = d;
      bestPath = path.slice();
    }
    stack.push({ node: child, depth: d, keys: [...child.children.keys()].sort(byCodePoint), ki: 0 });
  } else {
    stack.pop();
    path.pop();
  }
}

const out = bestPath.length > 0
  ? bestPath.join("") + "\n" + bestCount + "\n"
  : "\n0\n";
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, inName.replace(/\.in$/, "") + ".out"), out);
