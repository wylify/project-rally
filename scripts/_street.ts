// Measures a stone street (street-level.ts, town-audit.ts).
interface Road {
  xs: ArrayLike<number>; zs: ArrayLike<number>; ys: ArrayLike<number>; dxs: ArrayLike<number>; dzs: ArrayLike<number>;
  bank: ArrayLike<number>; rough?: ArrayLike<number>;
  pavedAt?: (i: number) => boolean;
  halfAt(i: number): number;
  heightAt(x: number, z: number): number;
  nearestIndex(x: number, z: number): number;
}
type Note = { index: number; kind?: string; crest?: boolean; bump?: number };
export function streetFaults(st: Road & { notes: Note[] }, a: number, b: number) {
  const f = { bank: 0, broken: 0, crest: 0, cross: 0, bump: 0, width: 0 };
  const ex: string[] = [];
  let n = 0, w = 0, wmin = 9, wmax = 0, crossMax = 0, kink = 0, grade = 0;
  const bad = (k: keyof typeof f, i: number, v: number) => { f[k]++; if (ex.length < 5) ex.push(`${k} ${v.toFixed(3)}@${i}`); };
  const Y = (i: number, o: number) => st.heightAt(st.xs[i] - st.dzs[i] * o, st.zs[i] + st.dxs[i] * o);
  for (let i = a; i < b; i++) {
    if (!st.pavedAt?.(i)) continue;
    n++;
    const h = st.halfAt(i);
    w += h; wmin = Math.min(wmin, h); wmax = Math.max(wmax, h);
    if (h * 2 < 2.98 || h * 2 > 7.52) bad('width', i, h * 2);
    if (Math.abs(st.bank[i]) > 0.002) bad('bank', i, st.bank[i]);
    if (st.rough && st.rough[i] > 0.02) bad('broken', i, st.rough[i]);
    const e = h - 0.3;
    // Across, next to the grade: on a bend the inside and the outside of a slope lie at other heights.
    const c = Math.abs(Y(i, e) - Y(i, -e)) / (2 * e);
    crossMax = Math.max(crossMax, c);
    if (c > 0.045) bad('cross', i, c);
    if (i < 4 || i + 4 >= st.xs.length) continue;
    // A bump: a bend of the long section within 6 m.
    let v = 0;
    for (const o of [-e, 0, e]) v = Math.max(v, Math.abs(Y(i + 3, o) - 2 * Y(i, o) + Y(i - 3, o)));
    kink = Math.max(kink, v);
    if (v > 0.16) bad('bump', i, v);
    grade = Math.max(grade, Math.abs(st.ys[i + 3] - st.ys[i - 3]) / 6);
  }
  for (const q of st.notes) if ((q.kind === 'crest' || q.kind === 'jump' || q.crest || q.bump) && q.index + 12 >= a && q.index + 12 < b && st.pavedAt?.(q.index + 12)) bad('crest', q.index, 1);
  return { n, faults: f, ex, line: `${n} m, width ${((2 * w) / Math.max(1, n)).toFixed(1)} (${(2 * wmin).toFixed(1)}-${(2 * wmax).toFixed(1)}), cross ${crossMax.toFixed(3)}, bump ${kink.toFixed(3)}, grade ${grade.toFixed(2)}, narrows ${st.notes.filter((q) => q.kind === 'narrows' && q.index >= a && q.index < b).length}` };
}
