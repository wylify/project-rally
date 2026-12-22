// Sample buildings of the factory kit: for the viewer (sites.html) and for the
// check script (scripts/kit-check.ts). Not used by the game.

import { stream } from './noise';
import type { BuildingLook, SiteBuilding, SiteDoor, SiteLane, SiteRoof } from './siteTypes';

const door = (side: 0 | 1 | 2 | 3, at: number, w: number, h: number, road = false, y = 0): SiteDoor => ({ side, at, w, h, y, road });

const base = (id: number, look: BuildingLook, roof: SiteRoof, w: number, d: number, h: number, o: Partial<SiteBuilding> = {}): SiteBuilding => ({ id, x: 0, y: 0, z: 0, rot: 0, w, d, h, look, roof, storeys: 1, care: 0.7, working: false, doors: [], decks: [], lane: null, seed: 100 + id * 77, ...o });

/** The hall with an upper gallery: in at the back, up a ramp along the right wall, out over the gallery's front door. */
export function galleryHall(id = 0, look: BuildingLook = 'steel', roof: SiteRoof = 'monitor', o: Partial<SiteBuilding> = {}): SiteBuilding {
  const up = 5;
  const x = 7;
  const ground: SiteLane = {
    pts: [
      { x: -5, z: -39, y: 0, half: 3.1 },
      { x: -4.4, z: -33, y: 0, half: 3.2 },
      { x: 6.3, z: -28.4, y: 0, half: 3.2 },
      { x, z: -25.2, y: 0, half: 3.1 },
      { x, z: -24, y: 0, half: 3.1 },
    ],
    top: 4.6,
  };
  return base(id, look, roof, 26, 78, 12.6, {
    working: look === 'steel',
    care: 0.62,
    doors: [door(2, -5, 7.5, 6.2, true), door(0, x, 7, 5.6, true, up), door(0, -6, 5, 4.8), door(3, 12, 4.4, 4.4)],
    decks: [
      { x, z: -8, w: 7.6, d: 32, y0: 0, y1: up, rails: 2 | 8 },
      { x, z: 23.4, w: 9.6, d: 30.8, y0: up, y1: up, rails: 8 },
    ],
    lane: ground,
    lanes: [
      ground,
      { pts: [{ x, z: -24, y: 0, half: 3.1 }, { x, z: 8, y: up, half: 3.1 }, { x, z: 39, y: up, half: 3.1 }], top: up + 4.6 },
    ],
    ...o,
  });
}

/** Straight through on the ground floor. */
function through(id: number, look: BuildingLook, roof: SiteRoof, w: number, d: number, h: number, o: Partial<SiteBuilding> = {}): SiteBuilding {
  const y = Math.min(5.6, h - 1);
  return base(id, look, roof, w, d, h, { doors: [door(0, 0, 7.4, y, true), door(2, 0, 7.4, y, true), door(1, d * 0.2, 4, 3.8)], lane: { pts: [{ x: 0, z: -d / 2, y: 0, half: 3.2 }, { x: 0, z: d / 2, y: 0, half: 3.2 }], top: y - 0.2 }, ...o });
}

/** Every look with every roof it is likely to have. Laid out for the viewer by `layout`. */
export function samples(): SiteBuilding[] {
  return [
    galleryHall(0),
    through(1, 'brick', 'gable', 17, 48, 8.4, { care: 0.6 }),
    through(2, 'brick', 'saw', 26, 40, 7.4, { care: 0.75 }),
    through(3, 'ruin', 'gable', 20, 46, 9, { care: 0.25 }),
    through(4, 'modern', 'flat', 34, 52, 9.5, { care: 1, working: true }),
    through(5, 'concrete', 'saw', 30, 44, 8.6, { care: 0.55, working: true }),
    through(6, 'steel', 'gable', 24, 56, 10.5, { care: 0.35 }),
    through(7, 'ruin', 'saw', 28, 38, 7.6, { care: 0.4 }),
    base(8, 'brick', 'gable', 14, 26, 13, { storeys: 3, care: 0.85, doors: [door(0, 0, 3.4, 3.6)] }),
    base(9, 'brick', 'monitor', 22, 30, 8, { care: 0.45, doors: [door(0, -3, 4, 4.2), door(1, 4, 3.6, 3.8)] }),
    base(10, 'modern', 'flat', 40, 24, 8, { care: 1, storeys: 2, doors: [door(0, 12, 3, 3)] }),
    base(11, 'concrete', 'flat', 18, 28, 14, { storeys: 3, care: 0.5, doors: [door(1, 0, 4, 4)] }),
    base(12, 'steel', 'saw', 34, 22, 7, { care: 0.8, doors: [door(0, 8, 5, 4.6)] }),
    base(13, 'steel', 'gable', 46, 30, 8, { care: 0.6, working: true, doors: [door(0, -12, 5, 5), door(0, 10, 5, 5)] }),
    base(14, 'brick', 'gable', 30, 13, 7, { care: 0.7, doors: [door(0, 4, 3.6, 3.8)] }),
    base(15, 'ruin', 'flat', 20, 24, 10, { storeys: 2, care: 0.3, doors: [door(0, 0, 4, 4)] }),
  ];
}

/** Places samples in rows with room around them. */
export function layout(list: SiteBuilding[], across = 4): SiteBuilding[] {
  return list.map((b, i) => ({ ...b, x: ((i % across) - (across - 1) / 2) * 78, z: -Math.floor(i / across) * 120, rot: b.rot }));
}

/** Many random buildings, some with a road through them, for the check. */
export function randomSites(n: number, seed = 5): SiteBuilding[] {
  const r = stream(seed, 0x1177);
  const out: SiteBuilding[] = [];
  for (let i = 0; i < n; i++) {
    const look = (['brick', 'steel', 'concrete', 'modern', 'ruin'] as const)[i % 5];
    const roof = (['gable', 'monitor', 'saw', 'flat'] as const)[Math.floor(r() * 4)];
    const o: Partial<SiteBuilding> = { care: r(), working: r() < 0.5, seed: Math.floor(r() * 1e9), rot: r() * 6.28, x: (r() - 0.5) * 900, z: (r() - 0.5) * 900, y: r() * 30 };
    const h = 6.8 + r() * 7;
    const [w, d] = [14 + r() * 30, 18 + r() * 50];
    if (i % 4 === 0) out.push(galleryHall(i, look, roof, o));
    else if (i % 4 < 3) out.push(through(i, look, roof, w, d, h, o));
    else out.push(base(i, look, roof, w, d, h, { ...o, storeys: 1 + Math.floor(r() * 3), doors: [door(0, (r() - 0.5) * (w - 6), 3.6, 3.8), door(1, (r() - 0.5) * (d - 6), 4, 3.8)] }));
  }
  return out;
}
