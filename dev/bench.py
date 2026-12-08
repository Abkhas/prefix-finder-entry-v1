#!/usr/bin/env python3
"""A/B CPU bench: main.ts vs dev/reference.ts vs dev/null.ts (control).

Measures child CPU (user+sys, resource.getrusage RUSAGE_CHILDREN deltas)
per run. Each sample = 3 back-to-back runs; 7 samples per program per
case, programs interleaved (null, main, ref) to cancel drift. Reports
median CPU ms per run, net of the null median, and ref/main ratio.
Usage: python3 dev/bench.py
"""
import os, resource, statistics, subprocess, sys, tempfile, time

REPO = "/home/hatch/workspace/prefix-finder-entry-v1"
KIT = "/home/hatch/workspace/kit-fresh/prefix-finder-kit/u-neon-autonomous-fastest-prefix-finder-in-node-22-4debc7f7-kit"
CASES = [
    ("ex4-practice", f"{KIT}/examples/input/ex4-practice.in"),
    ("ex5-practice-long", f"{KIT}/examples/input/ex5-practice-long.in"),
    ("syn-long", "/tmp/pf-cases/syn-long.in"),
    ("syn-many", "/tmp/pf-cases/syn-many.in"),
    ("syn-paths", "/tmp/pf-cases/syn-paths.in"),
]
PROGS = [("null", "dev/null.ts"), ("main", "main.ts"), ("ref", "dev/reference.ts")]
SAMPLES = 7
BATCH = 3

def child_cpu():
    r = resource.getrusage(resource.RUSAGE_CHILDREN)
    return r.ru_utime + r.ru_stime

def run_batch(prog, case_path):
    """Run prog BATCH times on case_path; return (cpu_ms_per_run, wall_ms_per_run)."""
    base = tempfile.mkdtemp(prefix="pf-bench-")
    in_dir, out_dir = os.path.join(base, "in"), os.path.join(base, "out")
    os.makedirs(in_dir); os.makedirs(out_dir)
    with open(case_path, "rb") as f:
        data = f.read()
    in_file = os.path.join(in_dir, "case.in")
    with open(in_file, "wb") as f:
        f.write(data)
    env = dict(os.environ, MAKEFUN_INPUT_DIR=in_dir, MAKEFUN_OUTPUT_DIR=out_dir)
    c0, w0 = child_cpu(), time.perf_counter()
    for _ in range(BATCH):
        p = subprocess.run(["node", os.path.join(REPO, prog)], env=env,
                           cwd=REPO, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        if p.returncode != 0:
            print(f"  !! {prog} exit {p.returncode}: {p.stderr.decode()[:200]}", file=sys.stderr)
    c1, w1 = child_cpu(), time.perf_counter()
    return (c1 - c0) * 1000.0 / BATCH, (w1 - w0) * 1000.0 / BATCH

def median(xs):
    return statistics.median(xs)

print(f"node: ", end="")
print(subprocess.run(["node", "--version"], capture_output=True, text=True).stdout.strip())
print(f"samples={SAMPLES} batch={BATCH} runs per program per case={SAMPLES*BATCH}")
results = {}
for name, path in CASES:
    print(f"\n== {name} ({os.path.getsize(path)} B) ==")
    med = {}
    for _ in range(SAMPLES):
        for label, prog in PROGS:
            cpu, wall = run_batch(prog, path)
            med.setdefault(label, []).append(cpu)
    null_m = median(med["null"])
    row = {}
    for label, _ in PROGS:
        m = median(med[label])
        net = m - null_m
        row[label] = (m, net)
        print(f"  {label:5s} median CPU {m:7.2f} ms/run  net {net:7.2f} ms  samples={[round(x,1) for x in med[label]]}")
    ratio = row["ref"][1] / row["main"][1] if row["main"][1] > 0 else float("inf")
    print(f"  => ref/main net-CPU ratio: {ratio:.2f}x  (net ref {row['ref'][1]:.2f} ms vs net main {row['main'][1]:.2f} ms)")
    results[name] = ratio
print("\nSUMMARY ratios (ref/main, net CPU):")
for k, v in results.items():
    print(f"  {k}: {v:.2f}x")
