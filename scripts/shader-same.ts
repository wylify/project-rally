// Is the shader of everything but the car still what it was? Compares the code the graphics card gets (comments and unused
// branches taken out) for every kind of material of `retro.ts` in two copies of the source.
//   git worktree or `git archive <commit> src | tar -x -C /tmp/old`, then
//   deno run -A --unstable-sloppy-imports scripts/shader-same.ts /tmp/old/src
const was = await import(`file://${Deno.args[0]}/retro.ts`);
const now = await import('../src/retro.ts');

/** The source as the compiler sees it with these defines. */
function plain(src: string, defs: Record<string, string>): string {
  const known = new Map(Object.entries(defs));
  const test = (e: string): boolean => {
    const js = e.replace(/defined\s*\(\s*(\w+)\s*\)/g, (_, n) => String(known.has(n))).replace(/[A-Za-z_]\w*/g, (n) => (n === 'true' || n === 'false' ? n : (known.get(n) || '0')));
    return !!new Function(`return (${js});`)();
  };
  const out: string[] = [];
  const st: { on: boolean; any: boolean }[] = [];
  const live = () => st.every((s) => s.on);
  for (const raw of src.replace(/\/\*[\s\S]*?\*\//g, '').split('\n')) {
    const l = raw.replace(/\/\/.*$/, '').trim();
    const m = /^#\s*(ifdef|ifndef|if|elif|else|endif|define)\b\s*(.*)$/.exec(l);
    if (!m) {
      if (l && live()) out.push(l);
      continue;
    }
    const [, k, a] = m;
    if (k === 'endif') st.pop();
    else if (k === 'else') st[st.length - 1].on = !st[st.length - 1].any;
    else if (k === 'elif') {
      const top = st[st.length - 1];
      top.on = !top.any && test(a);
      top.any ||= top.on;
    } else if (k === 'define') live() && out.push(l);
    else {
      const on = live() && (k === 'ifdef' ? known.has(a) : k === 'ifndef' ? !known.has(a) : test(a));
      st.push({ on, any: on || !live() });
    }
  }
  if (st.length) throw new Error('unbalanced');
  return out.join(' ').replace(/\s+/g, ' ');
}

const t = {} as never;
const flags: Record<string, unknown> = {
  map: t, unlit: true, worldUv: true, opacity: 0.5, fog: false, reflect: 0.3, spec: 0.2, lift: 0.4, alphaTest: true, foliage: true, wind: 1, flutter: true, terrain: { map2: t, map3: t }, kinds: { snow: t, sand: t },
  water: true, roadEdge: true, yard: true, ground: { floors: null, state: { value: null } }, retro: true, atlas: t, city: t, site: { glow: null, night: { value: null } }, self: { value: 1 }, street: true, cards: true, grime: t,
};
const names = Object.keys(flags);
let n = 0;
let bad = 0;
const check = (opts: Record<string, unknown>) => {
  const [a, b] = [was.retroMaterial(opts), now.retroMaterial(opts)];
  n++;
  const same = JSON.stringify(a.defines) === JSON.stringify(b.defines) && Object.keys(a.uniforms).join() === Object.keys(b.uniforms).join() && (['vertexShader', 'fragmentShader'] as const).every((k) => plain(a[k], a.defines) === plain(b[k], b.defines));
  if (!same && bad++ < 5) console.log('DIFFERS', Object.keys(opts).join(' '), JSON.stringify(a.defines), JSON.stringify(b.defines));
};
check({});
for (const a of names) check({ [a]: flags[a] });
for (const a of names) for (const b of names) if (a < b) check({ [a]: flags[a], [b]: flags[b] });
// And mixed at random, as many as there are in the game several times over.
let s = 7;
for (let i = 0; i < 1500; i++) check(Object.fromEntries(names.filter(() => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff < 0.25).map((k) => [k, flags[k]])));
console.log(`${n} kinds of material, ${bad} differ`);
Deno.exit(bad ? 1 : 0);
