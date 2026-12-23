// The kinds of works (docs/industry-rework-plan.md): which spaces each is made
// of, how its buildings look, what lies on its ground and stands in its yards.
// A new kind: one entry here, and its odds in `WORKS_ODDS` (worksPlan.ts).

import type { SiteKind } from './siteTypes';
import type { WorksKind } from './worksLay';

export const KINDS: Partial<Record<SiteKind, WorksKind>> = {
  // Great halls, two levels, heavy goods in wide yards.
  steelworks: {
    kind: 'steelworks', name: 'STEELWORKS',
    spaces: { avenue: 2, stackLane: 1.6, greatHall: 3, sweeper: 2.6, sway: 2.4, kicker: 2.2, gallery: 3, longHall: 3, craneBay: 3, slideYard: 3, crest: 1.6, basin: 1, wagons: 1.4, twoHalls: 1.6, cutting: 1.4, mezzanine: 2, hairpin: 1.2, siloRing: 1.2, slalom: 1.6, courtyard: 1.2, grade: 1.4, coolingHall: 1.3, dock: 1.2, tunnel: 1.2, spiralUp: 0.6, spiralOn: 0.4, bridge: 3, rampDown: 2, jumpDown: 2, hallDrop: 2, gapBridge: 1.6, loft: 1, roofDeck: 0.6, spiralDown: 0.6, weighbridge: 0.8 },
    hall: { looks: [['steel', 5], ['concrete', 1], ['brick', 1]], roofs: [['monitor', 4], ['gable', 2], ['saw', 1]], h: [10, 15], floor: [['slab', 4], ['plate', 1], ['broken', 1]], care: [0.45, 0.75], working: 0.8, types: [['steelworks', 4], ['foundry', 3], ['turbine', 2], ['boiler', 2]] },
    yard: [['slab', 4], ['cinder', 2], ['broken', 1.4], ['tarmac', 1]],
    fill: [['slabs', 4], ['coils', 3], ['beams', 3], ['tubes', 2], ['house', 2.4], ['tank', 1.4], ['heap', 1], ['holder', 0.8], ['chimney', 0.6], ['bunkers', 1]],
    strew: [['slabpile', 3], ['coils', 3], ['skip', 2], ['beams', 1.4], ['spools', 1], ['car', 1]],
    hard: ['concrete', 'rail'], soft: ['cones', 'board'],
    size: 1.12, width: 1.08, dense: 0.6, indoors: 0.42, fence: ['panels', 'mesh', 'sheet'],
  },
  // Close brick courts: square corners, arches, cobbles.
  brickworks: {
    kind: 'brickworks', name: 'BRICK WORKS',
    spaces: { avenue: 3, greatHall: 1.4, stackLane: 0.8, kicker: 0.7, alley: 4, alleyCorner: 5, archway: 5, courtyard: 4, turnHall: 3, twoHalls: 2.4, columnHall: 2, basement: 2, zed: 1.4, collapsed: 1.2, paintLine: 0.8, loft: 3, spiralUp: 1.2, spiralOn: 0.8, roofDeck: 2.4, bridge: 1.6, rampDown: 1.4, hallDrop: 1.6, spiralDown: 1.4, mezzanine: 1, dockHall: 1, grade: 1.4, siloRing: 0.8, jumpDown: 0.6 },
    hall: { looks: [['brick', 6], ['ruin', 0.6]], roofs: [['gable', 3], ['saw', 3], ['flat', 1]], h: [7, 10], floor: [['slab', 2], ['cobbles', 2], ['broken', 1], ['polished', 0.6]], care: [0.4, 0.85], working: 0.4, types: [['brickworks', 4], ['kiln', 3], ['mill', 2], ['glass', 1.4], ['boiler', 0.6]] },
    yard: [['cobbles', 6], ['broken', 1], ['slab', 1]],
    fill: [['house', 6], ['pallets', 2], ['crates', 1.6], ['drums', 1], ['chimney', 1.2], ['bunkers', 0.6], ['spools', 1]],
    strew: [['pallets', 4], ['crates', 3], ['skip', 1.4], ['drums', 1], ['car', 1], ['pipes', 0.6]],
    hard: ['concrete', 'tires'], soft: ['tape', 'cones'],
    size: 0.86, width: 0.9, dense: 1, indoors: 0.42, fence: ['brick', 'brick', 'panels'],
  },
  // Dirt between heaps, in and out of open sheds.
  scrapyard: {
    kind: 'scrapyard', name: 'SCRAPYARD',
    spaces: { stackLane: 4, avenue: 0.6, sway: 1.2, kicker: 2.6, sweeper: 1, slalom: 4, zed: 3, hairpin: 3, crest: 4, courtyard: 3, collapsed: 3, craneBay: 1.6, weighbridge: 2, wagons: 1.6, longHall: 1.4, dock: 2.4, grade: 2, columnHall: 1, turnHall: 1.4, slideYard: 1.4, cutting: 1, basin: 0.8 },
    hall: { looks: [['steel', 4], ['ruin', 2]], roofs: [['gable', 3], ['monitor', 1]], h: [7.5, 11], floor: [['broken', 3], ['dirt', 2], ['slab', 1]], care: [0.2, 0.45], working: 0.35, types: [['scrap', 5], ['sawmill', 1.4], ['foundry', 0.8]] },
    yard: [['dirt', 5], ['gravel', 2], ['cinder', 1.4], ['broken', 1]],
    fill: [['scrap', 6], ['heap', 2], ['cars', 3], ['containers', 1.2], ['skip', 1], ['drums', 1], ['pipes', 0.6], ['house', 0.6]],
    strew: [['car', 4], ['heap', 3], ['skip', 2], ['drums', 2], ['container', 1], ['pipes', 1]],
    hard: ['tires', 'concrete'], soft: ['tape', 'plastic'],
    size: 0.95, width: 0.98, dense: 0.45, indoors: 0.25, fence: ['sheet', 'sheet', 'panels'],
  },
  // White boxes, smooth floors, racks and docks.
  warehouse: {
    kind: 'warehouse', name: 'WAREHOUSES',
    spaces: { stackLane: 3, greatHall: 3, avenue: 2, sweeper: 2, sway: 2, kicker: 1, racks: 3.4, dockRow: 4, dockHall: 3, columnHall: 3, longHall: 2.4, turnHall: 2.4, containers: 3, slideYard: 2.4, parking: 3, spiralUp: 1.4, spiralOn: 1.4, loft: 2, roofDeck: 3, spiralDown: 2.4, rampDown: 1.6, bridge: 2, hallDrop: 1.4, weighbridge: 1.2, grade: 1.4, mezzanine: 2, coolingHall: 0.8, paintLine: 1.4, cutting: 1.6, siloRing: 0.5 },
    hall: { looks: [['modern', 6], ['concrete', 1]], roofs: [['flat', 6], ['saw', 1]], h: [8, 11], floor: [['polished', 5], ['slab', 1]], care: [0.7, 0.95], working: 0.9, types: [['warehouse', 4], ['modern', 3], ['silos', 0.5]] },
    yard: [['tarmac', 5], ['slab', 3]],
    fill: [['trucks', 4], ['containers', 4], ['house', 2.4], ['pallets', 2], ['cars', 2], ['crates', 1], ['tank', 0.4]],
    strew: [['truck', 2], ['container', 3], ['pallets', 2], ['car', 2], ['skip', 1]],
    hard: ['rail', 'concrete'], soft: ['plastic', 'cones'],
    size: 1.16, width: 1.1, dense: 0.6, indoors: 0.5, fence: ['mesh'],
  },
  // Down into the pit by the benches, over its floor, up past the crusher.
  quarry: {
    kind: 'quarry', name: 'QUARRY',
    spaces: { benchRun: 6, stackLane: 0.8, sweeper: 4, sway: 3, kicker: 2.4, benchDown: 6, benchUp: 6, pitFloor: 7, crest: 1.6, craneBay: 0.6, slideYard: 1.4, slalom: 1, longHall: 1.4, turnHall: 1, hairpin: 1, weighbridge: 1.2, courtyard: 1, siloRing: 1.2 },
    hall: { looks: [['steel', 3], ['concrete', 2]], roofs: [['gable', 2], ['flat', 1]], h: [9, 14], floor: [['gravel', 2], ['slab', 1], ['dirt', 1]], care: [0.3, 0.6], working: 0.7, types: [['crusher', 4], ['silos', 2], ['mill', 0.6]] },
    yard: [['gravel', 4], ['dirt', 2], ['sand', 1.4]],
    fill: [['heap', 6], ['sand', 3], ['silos', 1], ['tank', 0.7], ['house', 0.7], ['trucks', 1], ['bunkers', 1]],
    strew: [['stone', 7], ['heap', 3.4], ['truck', 1.4], ['skip', 0.8], ['pipes', 0.8], ['spools', 0.6]],
    hard: ['tires', 'rail'], soft: ['board', 'tape'],
    size: 1.1, width: 1.12, dense: 0.25, indoors: 0.1, fence: ['mesh', 'sheet'], digs: true,
  },
};
