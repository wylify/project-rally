// Headless round trip of the save backup (src/saveData.ts): rally and trail keys
// out and back, older backups, tuning overrides left out.
//   deno run -A --unstable-sloppy-imports scripts/save-test.ts
const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    get length() {
      return store.size;
    },
    key: (i: number) => [...store.keys()][i] ?? null,
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  },
});

const { makeBackup, parseBackup, restoreBackup } = await import('../src/saveData.ts');
const { TRAIL_STORE } = await import('../src/trail/types.ts');

let fails = 0;
let checks = 0;
function check(what: string, ok: boolean): void {
  checks++;
  if (ok) return;
  fails++;
  console.log(`FAIL ${what}`);
}
const fill = (data: Record<string, string>) => {
  store.clear();
  for (const [k, v] of Object.entries(data)) store.set(k, v);
};
const same = (data: Record<string, string>) => store.size === Object.keys(data).length && Object.entries(data).every(([k, v]) => store.get(k) === v);

const progress = {
  'project-rally:settings': JSON.stringify({ menuMode: 'trail', trailMinimap: true, trailBuggyColor: 3 }),
  'project-rally:best:forest': '{"time":100}',
  'project-rally:saved-stages': '[]',
  [`${TRAIL_STORE}best:dune-run`]: '{"time":305,"splits":[],"gates":[12.5],"frames":[0,1,2]}',
  [`${TRAIL_STORE}saved`]: '[{"key":"TRAIL-1-DESERT-5"}]',
};
const tuning = {
  [`${TRAIL_STORE}tune`]: '{"mass":1}',
  [`${TRAIL_STORE}tuning:bug`]: '{"mass":2}',
  'project-rally:tuning': '{"mass":3}',
  'project-rally:bug-tune': '{"mass":4}',
};
const foreign = { 'someone-else': 'x' };

// Round trip: out of one device, into an empty one.
fill({ ...progress, ...tuning, ...foreign });
const file = JSON.stringify(makeBackup('test'));
const backup = parseBackup(file)!;
check('backup parses', !!backup);
check('backup holds the progress', Object.keys(backup.data).sort().join() === Object.keys(progress).sort().join());
store.clear();
restoreBackup(backup);
check('empty device gets the progress back', same(progress));

// A restore replaces progress, and leaves tuning overrides and foreign keys.
fill({ 'project-rally:best:desert': '1', [`${TRAIL_STORE}best:dry-wash`]: '1', ...tuning, ...foreign });
restoreBackup(backup);
check('restore replaces progress, keeps tuning', same({ ...progress, ...tuning, ...foreign }));

// Tuning overrides in a (hand-edited) file are not restored.
store.clear();
restoreBackup({ ...backup, data: { ...progress, ...tuning, ...foreign } });
check('tuning and foreign keys in a file are skipped', same(progress));

// A backup from before the trail keys, under the old app name.
const old = parseBackup(JSON.stringify({ app: 'retro-rally', version: '0.20.0', exported: '2026-12-05T00:00:00Z', data: { 'retro-rally:best:forest': '{"time":99}' } }))!;
check('old backup parses', !!old);
const trail = { [`${TRAIL_STORE}best:dune-run`]: progress[`${TRAIL_STORE}best:dune-run`] };
fill({ 'project-rally:best:desert': '1', ...trail });
restoreBackup(old);
check('old backup restores, trail data stays', same({ 'project-rally:best:forest': '{"time":99}', ...trail }));

// A newer backup with no trail data does clear it: it is a full copy.
fill(trail);
restoreBackup({ ...backup, data: {} });
check('full backup without trails clears them', store.size === 0);

check('not a save', parseBackup('{"app":"other","data":{}}') === null && parseBackup('nonsense') === null);

console.log(`${checks - fails}/${checks} checks passed`);
if (fails) (globalThis as unknown as { Deno: { exit(c: number): never } }).Deno.exit(1);
