// How many of each of the harbor's goods are still there once everything in the way is gone.
//   deno run -A --unstable-sloppy-imports scripts/harbor-goods.ts [n=12]
import { planSite } from '../src/sites.ts';
const n = Number(Deno.args.find((a) => a.startsWith('n='))?.slice(2) ?? 12);
for (const [kind, len, names] of [['terminal', 900, ['sts', 'straddle', 'boxes', 'boxtunnel', 'marks']], ['drydock', 850, ['hull', 'dockgate', 'ribs', 'luff', 'staging', 'section']], ['brickquay', 650, ['hoist', 'quaycrane', 'boatup', 'cart']], ['ship', 700, ['ferry', 'ferryin', 'booths', 'gangway', 'ferrydeck', 'marks']]] as const) {
  const c: Record<string, number> = {};
  const spaces: Record<string, number> = {};
  for (let q = 0; q < n; q++) {
    const s = planSite(kind, { seed: 500 + q * 7919, len, mirror: q % 2 === 1 });
    for (const g of s?.goods ?? []) if ((names as readonly string[]).includes(g.k)) c[g.k] = (c[g.k] ?? 0) + 1;
    for (const w of s?.variant.split(': ')[1]?.split(' ') ?? []) spaces[w] = (spaces[w] ?? 0) + 1;
  }
  console.log(kind, c, JSON.stringify(spaces));
}
