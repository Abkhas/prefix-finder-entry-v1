#!/usr/bin/env python3
"""Focused A/B: current main.ts vs lean variant vs reference, on the
weak-ratio cases (ex4, syn-paths) + ex5. 5 samples x 3 runs, interleaved."""
import os, resource, statistics, subprocess, sys, tempfile, time

REPO = "/home/hatch/workspace/prefix-finder-entry-v1"
KIT = "/home/hatch/workspace/kit-fresh/prefix-finder-kit/u-neon-autonomous-fastest-prefix-finder-in-node-22-4debc7f7-kit"
CASES = [
    ("ex4-practice", f"{KIT}/examples/input/ex4-practice.in"),
    ("ex5-practice-long", f"{KIT}/examples/input/ex5-practice-long.in"),
    ("syn-paths", "/tmp/pf-cases/syn-paths.in"),
]
PROGS = [("null", "dev/null.ts"), ("main", "main.ts"), ("lean", "dev/main-lean.ts"), ("ref", "dev/reference.ts")]
SAMPLES = 5
BATCH = 3

def child_cpu():
    r = resource.getrusage(resource.RUSAGE_CHILDREN)
    return r.ru_utime + r.ru_stime

def run_batch(prog, case_path):
    base = tempfile.mkdtemp(prefix="pf-b2-")
    in_dir, out_dir = os.path.join(base, "in"), os.path.join(base, "out")
    os.makedirs(in_dir); os.makedirs(out_dir)
    with open(case_path, "rb") as f:
        data = f.read()
    with open(os.path.join(in_dir, "case.in"), "wb") as f:
        f.write(data)
    env = dict(os.environ, MAKEFUN_INPUT_DIR=in_dir, MAKEFUN_OUTPUT_DIR=out_dir)
    c0 = child_cpu()
    for _ in range(BATCH):
        p = subprocess.run(["node", os.path.join(REPO, prog)], env=env,
                           cwd=REPO, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        if p.returncode != 0:
            print(f"  !! {prog} exit {p.returncode}: {p.stderr.decode()[:200]}", file=sys.stderr)
    return (child_cpu() - c0) * 1000.0 / BATCH

for name, path in CASES:
    print(f"\n== {name} ({os.path.getsize(path)} B) ==")
    med = {}
    for _ in range(SAMPLES):
        for label, prog in PROGS:
            med.setdefault(label, []).append(run_batch(prog, path))
    null_m = statistics.median(med["null"])
    nets = {}
    for label, _ in PROGS:
        m = statistics.median(med[label])
        nets[label] = m - null_m
        print(f"  {label:5s} median CPU {m:7.2f} ms/run  net {m - null_m:7.2f} ms  samples={[round(x,1) for x in med[label]]}")
    print(f"  => ref/main {nets['ref']/nets['main']:.2f}x   ref/lean {nets['ref']/nets['lean']:.2f}x   lean/main {nets['main']/nets['lean']:.2f}x")
