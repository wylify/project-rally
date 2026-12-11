# Playtest fixes: smoke, finish gate, roots, bonnet camera

## What changed

1. **Knocked gate sticks.** The stick stops smoking, and the smoke already in the air drifts, spreads
   and fades away over about 3 seconds. Restarting stands it up again with full smoke.
2. **The finish is a smoke gate.** Two sticks with chequered boards and black-and-white chequered
   smoke, in every landscape. The red FINISH banner arch is gone from trails (rally keeps it).
   Where the finish counts is exactly as before.
3. **Floating roots.** The "palm roots" are the roots and root fins of the big rainforest trees (the
   palms themselves are flat pictures with no roots). Each root now lies on the ground under it, and
   the trunk reaches down into slopes. The roots are shorter and lower, and the trunk foot a little
   narrower, so nothing that looks solid reaches far out. No collision was added, so driving is
   unchanged. This shows in rally, trail and the menu backdrops. ULTRA LOW graphics uses painted
   trees and is not affected.
4. **Bonnet camera.** Two causes: the buggy's body lifts and tips over bumps while the camera did not,
   and in all cars the camera cut into the bonnet scoop (or a damaged, popped-up bonnet) on a wide
   view. The camera now rides on the body as drawn and can see much closer. Normal driving looks the
   same.

Screenshots are in `wp7-props7-shots/`.

## Checks

- Typecheck passes. Gate test 47/47. Player bench and trail bench: 0 fails.
- Rally checks (era, tyres, crash, 120-seed fingerprint): all identical to the saved results.
- `scripts/marks-check.ts` was already crashing on an out-of-date test car; fixed that part and
  updated its smoke test. It passes up to its tyre-track "faded" check, which still crashes the
  same way as an out-of-date test (not looked into).

## Not checked

- Not tried on a phone. Cost added: one extra draw call per patch of rainforest.
- The finish smoke was looked at in the desert only, and a knocked stick's smoke in the jungle only.
- The bonnet camera was not watched through a really hard buggy landing in the browser.

## For merging

Small edits in files other sessions touch: `src/trail/view.ts` (finish sticks, no finish arch),
`src/trail/mode.ts` (one comment). Also `src/main.ts` (bonnet camera pose), `src/camera.ts`,
`src/endlessMesh.ts`, `src/stageMesh.ts`, `src/menuScene.ts`.
