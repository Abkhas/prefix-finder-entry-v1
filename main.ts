import { readdirSync, readFileSync, writeFileSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";

// Fastest Prefix Finder — sorted adjacent-LCP design (own design).
//
// Byte order == code-point order for UTF-8, so sorting the lines as raw
// byte slices sorts them in code-point order. In that order every set of
// lines sharing a prefix is contiguous, and the best prefix (max count,
// then max length, then smallest) is always the full longest common prefix
// (in code points) of some adjacent pair: take the optimum prefix P with
// count C and length K, its maximal run R, and the gap in R with the
// smallest LCP m >= K — that gap's full-LCP prefix has count >= C and
// length m >= K, so it beats or equals P. Hence one pass over adjacent
// pairs suffices; no prefix string is ever materialised, and the only
// per-line work is a byte scan of the shared region (4-byte chunks).
// Counts come from a monotonic stack over the LCP array (largest-
// rectangle shape): for each gap, the maximal span whose gaps all have
// LCP >= its own LCP. All walks are iterative; nothing recurses.

const inDir = process.env.MAKEFUN_INPUT_DIR ?? "/input";
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

let inName = "";
for (const f of readdirSync(inDir)) {
  try {
    if (statSync(join(inDir, f)).isFile()) { inName = f; break; }
  } catch { /* ignore */ }
}
const buf = readFileSync(join(inDir, inName));

// Split into line views (zero-copy subarrays) at LF (byte 10). A final LF
// ends the last line and starts no new one; no trailing LF keeps the tail.
const lines: Buffer[] = [];
let s = 0;
for (let i = 0; i < buf.length; i++) {
  if (buf[i] === 10) { lines.push(buf.subarray(s, i)); s = i + 1; }
}
if (s < buf.length) lines.push(buf.subarray(s));

const n = lines.length;
let out: Buffer;
if (n < 2) {
  out = Buffer.from("\n0\n");
} else {
  lines.sort((a, b) => Buffer.compare(a, b));
  const g = n - 1;
  const lcp = new Int32Array(g);      // LCP length in code points
  const lcpBytes = new Int32Array(g); // byte length of that LCP
  for (let i = 0; i < g; i++) {
    const a = lines[i];
    const b = lines[i + 1];
    const m = a.length < b.length ? a.length : b.length;
    let j = 0;
    let cp = 0;
    while (j + 4 <= m) {
      if (a.readUInt32BE(j) !== b.readUInt32BE(j)) break;
      if ((a[j] & 0xc0) !== 0x80) cp++;
      if ((a[j + 1] & 0xc0) !== 0x80) cp++;
      if ((a[j + 2] & 0xc0) !== 0x80) cp++;
      if ((a[j + 3] & 0xc0) !== 0x80) cp++;
      j += 4;
    }
    while (j < m && a[j] === b[j]) {
      if ((a[j] & 0xc0) !== 0x80) cp++;
      j++;
    }
    // j = matched bytes. If the mismatch sits on a continuation byte, the
    // code point it belongs to is incomplete: drop it from cp and back the
    // byte length off to that code point's leading byte.
    let bl = j;
    if (j < m && j > 0 && (a[j] & 0xc0) === 0x80) {
      cp--;
      let k = j;
      while (k > 0 && (a[k - 1] & 0xc0) === 0x80) k--;
      bl = k - 1;
    }
    lcp[i] = cp;
    lcpBytes[i] = bl;
  }

  // prevLess[i] = previous gap with LCP < lcp[i] (or -1);
  // nextLess[i] = next gap with LCP < lcp[i] (or g).
  const prevLess = new Int32Array(g);
  const nextLess = new Int32Array(g);
  const st: number[] = [];
  for (let i = 0; i < g; i++) {
    while (st.length > 0 && lcp[st[st.length - 1]] >= lcp[i]) st.pop();
    prevLess[i] = st.length > 0 ? st[st.length - 1] : -1;
    st.push(i);
  }
  st.length = 0;
  for (let i = g - 1; i >= 0; i--) {
    while (st.length > 0 && lcp[st[st.length - 1]] >= lcp[i]) st.pop();
    nextLess[i] = st.length > 0 ? st[st.length - 1] : g;
    st.push(i);
  }

  let bestCount = 1;
  let bestLen = 0;
  let bestLine = -1;
  let bestBytes = 0;
  for (let i = 0; i < g; i++) {
    const L = lcp[i];
    if (L < 8) continue;
    const cnt = nextLess[i] - prevLess[i];
    if (cnt < 2 || cnt < bestCount) continue;
    if (cnt === bestCount && L < bestLen) continue;
    if (cnt === bestCount && L === bestLen && bestLine >= 0) {
      if (Buffer.compare(lines[i].subarray(0, lcpBytes[i]), lines[bestLine].subarray(0, bestBytes)) >= 0) continue;
    }
    bestCount = cnt;
    bestLen = L;
    bestLine = i;
    bestBytes = lcpBytes[i];
  }

  if (bestLine < 0) {
    out = Buffer.from("\n0\n");
  } else {
    out = Buffer.concat([
      lines[bestLine].subarray(0, bestBytes),
      Buffer.from("\n" + bestCount + "\n"),
    ]);
  }
}

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, inName.replace(/\.in$/, "") + ".out"), out);
