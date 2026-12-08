# Rally baselines

Recorded on `main` at 79e3f35, before any trail work, and checked again from a clean
checkout. Trail work must leave every one of these byte-identical (docs/trail-mode-plan.md, rule 1).

```bash
deno run -A --unstable-sloppy-imports scripts/era-check.ts > /tmp/era.txt && diff /tmp/era.txt docs/baselines/era-check.txt
deno run -A scripts/tire-bench.ts > /tmp/tire.txt && diff /tmp/tire.txt docs/baselines/tire-bench.txt
deno run -A scripts/crash-bench.ts > /tmp/crash.txt && diff /tmp/crash.txt docs/baselines/crash-bench.txt
deno run -A --unstable-sloppy-imports scripts/fingerprint.ts 120 > /tmp/fp.txt && diff /tmp/fp.txt docs/baselines/fingerprint-120.txt
```

The fingerprint takes about 5 minutes; the others take a second each.
