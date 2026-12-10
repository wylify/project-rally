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

**Re-recorded in WP7 (gear hunting fix, C2; the user approved this rally change):** `tire-bench.txt` and
`crash-bench.txt`. The automatic gearbox now shifts on road speed with a gap between its shift points and a
short hold after an upshift (`src/vehicle.ts`, gearbox). Wheelspin used to flare the revs into an upshift,
the car was then too slow for that gear and changed down again, over and over, cutting the drive each time.
On snow and ice the rally cars did that too: 0-80 km/h on packed snow 4.7 → 3.7 s, on ice 9.0 → 5.4 s
(the tyre comparisons shift with it). The crash bench moves by 1-2 km/h where the car is set off at speed
in first gear and climbs through the box. Era check and the 120-seed fingerprint are unchanged.

**Re-recorded in WP7 resets (spring guard on for rally; the user approved this rally change):** `crash-bench.txt`
only. `springGuard` is now 1 in `defaultParams` (`src/vehicle.ts`), as the buggy already had. Rally cars no longer
get flung by their springs after rolling onto their side (`scripts/rally-roll-bench.ts`: sliding on its side at
70 km/h it went 213 m, now 27 m; at 100 km/h 262 m → 55 m; energy added 148-201 J/kg → ~0). In the crash bench
the rail-landing rows move by a few km/h, and the landing sweep now ends on the side/roof 15 of 42 times instead
of 1: the rail knocks the car fully onto its side and the old springs used to throw it back upright (the same
bug). Tyre bench, era check and the 120-seed fingerprint are unchanged.
