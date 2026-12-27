// The harbor kinds of works (docs/industry-rework-plan.md, H1), beside those of
// worksKinds.ts: how their buildings look, what lies on their ground, which
// markers they use. Their spaces lie one after the other along the water and are
// put down by worksHarbor.ts; the odds here are for those.

import type { SiteKind } from './siteTypes';
import type { WorksKind } from './worksLay';

/** Works that lie at the water. */
export const HARBOR = new Set<SiteKind>(['terminal', 'drydock', 'brickquay', 'ship']);

/** No stage has two of these: a ship to drive aboard stays special. */
export const ONCE = new Set<SiteKind>(['ship']);

/** Height of a quay over the sea (m). */
export const QUAY = 3.2;

export const HARBOR_KINDS: Partial<Record<SiteKind, WorksKind>> = {
  // Containers in blocks, wide aprons under the big cranes, a ship alongside.
  terminal: {
    kind: 'terminal', name: 'CONTAINER TERMINAL',
    spaces: { boxLanes: 4, boxBack: 3.4, boxSlant: 3, boxTrain: 3, craneApron: 2.6, boxGate: 2.4, boxRamp: 3, boxCanyon: 2.6, dockRow: 1, craneBay: 1, longHall: 0.7, pierRun: 1.7, basinRound: 1.7, quayRun: 2.2, boxCurve: 3, boxSkew: 2.6, craneSlalom: 2.4, wideYard: 1.6 },
    hall: { looks: [['modern', 4], ['steel', 2]], roofs: [['flat', 5], ['gable', 1]], h: [8, 11], floor: [['polished', 2], ['slab', 2]], care: [0.6, 0.9], working: 0.9, types: [['warehouse', 5], ['modern', 1]] },
    yard: [['tarmac', 3], ['slab', 4]],
    fill: [['containers', 7], ['trucks', 2], ['pallets', 0.6]],
    strew: [['container', 3], ['truck', 2], ['car', 0.6]],
    hard: ['concrete', 'rail'], soft: ['cones', 'plastic'],
    size: 1.1, width: 1.1, dense: 0.35, indoors: 0.1, fence: ['mesh'],
  },
  // Down into the dock and round the ship on its blocks; plate halls, ribs, cranes, sparks.
  drydock: {
    kind: 'drydock', name: 'SHIPYARD',
    spaces: { ribs: 4, plateYard: 4, longHall: 3, twoHalls: 1.6, craneBay: 2, mezzanine: 1.4, columnHall: 1, kicker: 1.2, pierRun: 2.6, basinRound: 2, quayRun: 3, wideYard: 2.6, craneSlalom: 1.6 },
    hall: { looks: [['steel', 5], ['brick', 2]], roofs: [['gable', 3], ['monitor', 3], ['saw', 1]], h: [11, 16], floor: [['slab', 3], ['plate', 1.4], ['broken', 1]], care: [0.4, 0.75], working: 0.95, types: [['steelworks', 4], ['foundry', 2]] },
    yard: [['slab', 4], ['broken', 1.6], ['cinder', 0.8]],
    fill: [['slabs', 4], ['beams', 4], ['tubes', 2], ['house', 2], ['spools', 1.4], ['tank', 0.6]],
    strew: [['slabpile', 3], ['beams', 3], ['spools', 2], ['skip', 2], ['pipes', 1]],
    hard: ['rail', 'concrete'], soft: ['tape', 'cones'],
    size: 1.05, width: 1, dense: 0.5, indoors: 0.3, fence: ['sheet', 'panels'],
  },
  // Old stores of brick, cobbles, hoists, boats: tight.
  brickquay: {
    kind: 'brickquay', name: 'OLD QUAY',
    spaces: { storeLane: 4, throughStore: 5, throughGap: 2.4, waterfront: 5, canalBridge: 2.4, archway: 1.6, columnHall: 1.2, mezzanine: 1.8, dockHall: 0.9, pierRun: 3.4, basinRound: 4, quayRun: 4 },
    hall: { looks: [['brick', 1]], roofs: [['gable', 5], ['flat', 1]], h: [12, 17], floor: [['cobbles', 2], ['slab', 2], ['broken', 1]], care: [0.5, 0.9], working: 0.5, types: [['quaystore', 4], ['warehouse', 1]] },
    yard: [['cobbles', 1]],
    fill: [['house', 6], ['crates', 2], ['drums', 2], ['pallets', 1.4]],
    strew: [['crates', 4], ['drums', 3], ['spools', 2], ['pallets', 2], ['car', 0.8]],
    hard: ['concrete', 'tires', 'rail'], soft: ['cones', 'tape', 'plastic'],
    size: 0.86, width: 0.9, dense: 1, indoors: 0.4, fence: ['brick'],
  },
  // On board, over the car deck, off again.
  ship: {
    kind: 'ship', name: 'FERRY PORT',
    spaces: { checkin: 7, carLanes: 5, craneApron: 1.4, dockRow: 1.6, sway: 2, longHall: 1.6, boxLanes: 1, boxSlant: 1.6, boxBack: 2.4, kicker: 1.4, pierRun: 1.6, basinRound: 1.6, quayRun: 3, wideYard: 2.6, craneSlalom: 1.8, boxCurve: 1.6, boxSkew: 1.4 },
    hall: { looks: [['modern', 5], ['concrete', 1]], roofs: [['flat', 5], ['saw', 1]], h: [8, 10], floor: [['polished', 3], ['slab', 1]], care: [0.75, 0.95], working: 0.95, types: [['modern', 2], ['warehouse', 2]] },
    yard: [['tarmac', 5], ['slab', 1]],
    fill: [['trucks', 5], ['cars', 5], ['containers', 1.4]],
    strew: [['car', 4], ['truck', 2]],
    hard: ['rail', 'concrete'], soft: ['cones', 'plastic'],
    size: 1.05, width: 1.08, dense: 0.35, indoors: 0.2, fence: ['mesh'],
  },
};
