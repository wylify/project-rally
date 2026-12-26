// Version and release notes. To release: bump "version" in package.json and
// add an entry at the top of CHANGELOG. Returning players see the notes for
// every version newer than the one they last saw, once.

import { version } from '../package.json';

export const VERSION: string = version;

export interface Release {
  version: string;
  date: string;
  title: string;
  notes: string[];
}

export const CHANGELOG: Release[] = [
  {
    // Draft: the package.json version is bumped at release.
    version: '0.28.0',
    date: '2026-12-12',
    title: 'Rust Yards and Docklands',
    notes: [
      'Two new industrial landscapes: Rust Yards, with quarries, steelworks, power stations and rail yards, and Docklands, with container terminals, dry docks, brick quays and large ferries by the sea.',
      'Stages lead straight through whole works: in at the gate, through halls and yards, up ramps, along upper floors, over jumps, down into a quarry or aboard a ferry. Every works is laid out anew, some well kept and some falling apart, and the co-driver calls what comes: "into hall", "over rails", "ramp up".',
      'Cones, tape, crates and barrels fly when you hit them. You may leave the marked way inside a works and find your own line back.',
      'Six new ready-made stages from 2.8 to 6.5 km: Slag Sprint, Deep Quarry, Powerhouse Night, Dry Dock Dash, Container Alley and The Last Ferry, together in the six-round Iron & Harbor Cup.',
      'Endless roads run through works too, one after another. In the rally builder, choose how much of the road goes through works and which kind, for a stage or an endless road.',
      'In the builder, typing just a number as the seed now keeps the choices you have made.',
      'On a phone or tablet, type or paste a seed or a code with ENTER CODE or the SEED row.',
      'Full screen is one tap away while driving and in the pause menu.',
    ],
  },
  {
    version: '0.27.0',
    date: '2026-12-11',
    title: 'Trail mode',
    notes: [
      'A second game: switch the main menu from RALLY to TRAIL for off-road racing in a Baja Bug across desert, moorland, alpine meadows and jungle.',
      'No road to follow: find your own line across open ground through every smoke gate, in order. An arrow points to the next one, and some gates have two ways to reach them.',
      'Six trail stages built for speed, terrain or a mix, each with a stage screen before the start, plus a Trail Builder for seeded, shared, saved and endless trails with your own conditions and options.',
      'Pick the bug\'s colors and racing number, knock over cacti, push through bushes, climb rocks and land big jumps. Press T during a trail run to tune the bug.',
      'Mud pools in rally and trail slow you down in muddy landscapes, more so in the rain.',
      'Rally: jump and landing sounds, ruts on loose roads, bushes you can push through and cacti that fall over, racing numbers, a tidier car picker, and a car that no longer gets flung after rolling onto its side.',
      'Rally: the gearbox no longer hunts between gears on slow climbs, and the hood camera no longer clips into the car.',
      'The game now uses US English.',
    ],
  },
  {
    version: '0.26.3',
    date: '2026-12-09',
    title: 'Better jungle trees',
    notes: [
      'Rainforest giants are now real 3D trees: a flared, mossy trunk on buttress roots under a layered, shaded canopy, with some trees hung with creepers. They keep their shape from every side and no longer pop or jump.',
      'ULTRA LOW keeps the cheaper painted trees, redrawn to look closer to the 3D ones.',
      'Trees now sway as a whole in the wind instead of shearing, with a gentler leaf flutter on tall ones.',
    ],
  },
  {
    version: '0.26.2',
    date: '2026-12-07',
    title: 'Clearer view on touch screens',
    notes: [
      'The camera, reset and pause buttons now sit at the bottom of the screen, between the driving controls, wherever there is room, and are more see-through.',
      'Settings has a new TOUCH MENU BUTTONS option to keep them at the top.',
    ],
  },
  {
    version: '0.26.1',
    date: '2026-12-07',
    title: 'Mountain streams',
    notes: [
      'Waterfalls in the cloud lands now come down the real slope from a spring, white where they fall and clear where they run, with a pool only where the ground is flat.',
      'The cloud is softer: it never fully hides the road ahead and thins out gently at its top and bottom.',
      'Falling rocks are smaller, and the stone channels beside hairpins are gone.',
    ],
  },
  {
    version: '0.26.0',
    date: '2026-12-07',
    title: 'Above the clouds',
    notes: [
      'Three new landscapes: Cloud Forest, Sky Ridges and Cloud Line, where the road climbs out of a sea of cloud and dives back into it. Drive them in Misty Ascent, Above the Clouds and Through the Veil.',
      'New shelf roads, steep rock on one side and a drop on the other, and gray high rock. Old stages keep their road lines, but the land around them can look different.',
      'Stage gates now stand properly on bridges and slopes, and come down if you fly into the top beam.',
      'A simpler ghost car, and fewer stutters and sound clicks while driving.',
      'CO-DRIVER VOICE has moved from SOUND to the main Settings list, under CO-DRIVER CALLS.',
      'Stone walls are no longer open at their ends.',
    ],
  },
  {
    version: '0.25.1',
    date: '2026-12-06',
    title: 'Tidier stages menu',
    notes: [
      'In STAGES, TIME OF DAY and WEATHER now sit under their own CONDITIONS heading, apart from the stage list.',
      'RATING GUIDE is now a button at the top right of the menu, opposite BACK (R on a keyboard, Y on a controller).',
    ],
  },
  {
    version: '0.25.0',
    date: '2026-12-06',
    title: 'Any way up',
    notes: [
      'Play in landscape or portrait, in the browser and in the installed app. Settings → ORIENTATION can hold one of them where your device allows (Android, in full screen or installed).',
      'The game now fills the whole screen, under the status and navigation bars, and no longer jumps in size when they appear; the HUD and menus move clear of them.',
      'Tilt steering works with the phone upside down.',
      'ULTRA LOW graphics use much less memory: lighter sound, smaller car textures and a simpler underside, for 1 GB phones and Chromebooks.',
      'FULL SCREEN is now a button at the top right of the main menu.',
    ],
  },
  {
    version: '0.24.0',
    date: '2026-12-06',
    title: 'Bridges and underbellies',
    notes: [
      'Bridge decks are now tarmac or concrete, never the loose road leading on to them, and carry the season and weather: wet, damp, muddy, leafy, dusty, sandy, slushy, snow-covered or icy. Grip on stages with bridges has changed.',
      'Cars have an underside to show on jumps and rollovers: sump and skid plates, driveline, exhaust, fuel tank guard and suspension that moves with the wheels.',
    ],
  },
  {
    version: '0.23.0',
    date: '2026-12-06',
    title: 'Project Rally',
    notes: [
      'The game is now called Project Rally. Your settings, times, ghosts and saved stages come with you, and older backup files still restore.',
      'New: FULL SCREEN in the main menu and Settings, in a browser tab too (iPhone Safari has no full screen for web pages).',
      'If full screen ends during a race, the game pauses.',
    ],
  },
  {
    version: '0.22.0',
    date: '2026-12-06',
    title: 'Fits your screen',
    notes: [
      'Timer, buttons, menus and messages keep clear of system bars, notches and camera holes where the browser reports them, while the picture still fills the screen.',
      'The touch layout no longer overlaps on small and upright phones, and tablets get bigger pedals and steering buttons.',
      'The minimap and co-driver calls move out of the way when the spot you chose is taken.',
      'No more accidental zooming or long-press menus while driving, and the on-screen display is lighter on the device.',
      'New: RESET TIME beside a stage\'s map, and RESET STAGE TIMES and RESET CHAMPIONSHIPS in Settings.',
    ],
  },
  {
    version: '0.21.1',
    date: '2026-12-05',
    title: 'Quicker into reverse',
    notes: ['Keep braking at the end of a stop and reverse engages almost at once, without the old pause.'],
  },
  {
    version: '0.21.0',
    date: '2026-12-05',
    title: 'Fords and crashes',
    notes: [
      'Fords hold their water: it fills the road\'s dip and the creek bed up to the banks, with no steps or sheets standing in the air, pale at the shore and darker where it is deep.',
      'Driving through water drags on the wheels by depth and speed: crawling through barely notices, hitting it flat out is a hard shove.',
      'Scraping a wall or guard rail at a shallow angle slides you along it and keeps most of your speed; only square hits stop you dead.',
      'Hits spin the car less, and landing on a rail or bridge parapet no longer throws the car forward: it lands and slides off.',
      'Rails and walls are as high to hit as they look.',
    ],
  },
  {
    version: '0.20.2',
    date: '2026-12-05',
    title: 'Menus on phones and controllers',
    notes: [
      'On phones the title and BACK stay at the top while a menu scrolls, descriptions sit under their labels, and the arrows are bigger to tap.',
      'With a controller, up and down scroll through long text a page at a time before moving on, and the right stick scrolls any menu.',
      'In the RALLY BUILDER: X sets a setting back to AUTO, Y copies the stage code and LB saves the stage.',
      'Saving and deleting work without a keyboard or touchscreen: a controller keeps the suggested name, and deleting asks you to press again.',
    ],
  },
  {
    version: '0.20.1',
    date: '2026-12-05',
    title: 'Back button',
    notes: [
      'BACK is now a button at the top left of each menu, beside the title, instead of the last row of the list.',
      'Esc and the controller B button still go back.',
    ],
  },
  {
    version: '0.20.0',
    date: '2026-12-05',
    title: 'Loading screens',
    notes: [
      'A loading cover with a spinner shows while a stage or endless road is being built, while graphics settings are applied, and while the RALLY BUILDER looks for a stage.',
      'Map previews and the menu backdrop show a spinner until they are ready.',
      'Presses made while something is loading no longer go through.',
      'Retrying an endless run that has to rebuild its road shows the loading cover too.',
    ],
  },
  {
    version: '0.19.1',
    date: '2026-12-05',
    title: 'One road generator',
    notes: [
      'The old road generator is gone: every road is now built to its twistiness and elevation levels.',
      'The three original stages (Forest Gravel, Alpine Snow and Desert Canyon) now have rated roads too, so their roads are new and start with fresh records.',
      'Endless routes and seeds saved before rated roads existed are rebuilt on rated roads; their old best times no longer show.',
    ],
  },
  {
    version: '0.19.0',
    date: '2026-12-05',
    title: 'Rally Builder',
    notes: [
      'New RALLY BUILDER: build one stage from a seed, or switch MODE to drive an endless road. It replaces the Stage Builder and the Endless Rally menu.',
      'Pick landscape, season, length (up to 12 km), road width and how much it changes, climb, surface, villages, jumps, tunnels, viaducts, sights in the distance and more. Leave anything on AUTO, and reset any setting with its ✕.',
      'Every stage has a short code: COPY CODE to share it, and paste a code into SEED to drive the same stage.',
      'All roads are now rated roads; the old ROADS switch is gone.',
      'Menus renamed for clarity: SAVED STAGES, DEVICE CHECK.',
      'Fixed: a sheet of water could stand up under an overpass.',
    ],
  },
  {
    version: '0.18.4',
    date: '2026-12-04',
    title: 'Better car lights',
    notes: [
      'Headlights now throw two beams, one from each lamp, that merge a short way ahead. A broken headlamp puts out its own side.',
      'Tail lamps cast red light on the road behind the car, much more of it under braking.',
      'The shadow under the car is fainter at night.',
    ],
  },
  {
    version: '0.18.3',
    date: '2026-12-04',
    title: 'Less memory, fewer stutters',
    notes: [
      'Fixed: memory no longer grows with every stage you load.',
      'Stage ground is built a little at a time while you drive, for fewer stutters.',
      'Ultra Low keeps textures at half size and, on stages, trees only near the road.',
    ],
  },
  {
    version: '0.18.2',
    date: '2026-12-04',
    title: 'Lighter on weak devices',
    notes: [
      'Ultra Low has a much shorter view and fog distance, and holds less scenery in memory.',
      'New setting: resolution (auto, 320p, 240p or 200p).',
      'Pace notes redraw only when they change, with the distance in 5 m steps. On Ultra Low the minimap redraws less often.',
    ],
  },
  {
    version: '0.18.1',
    date: '2026-12-04',
    title: 'Controller overhaul',
    notes: [
      'New Settings → Controller screen with a live pixel-art controller, button icons (Xbox, PlayStation or Nintendo) and a test mode.',
      'Change any binding on its own, including the camera stick, look behind, view, reset, pause and co-driver; or set up everything in turn.',
      'The right stick now works on more controllers, and can be set up by hand. Up and down move the camera over or under the car.',
      'Camera stick modes: look (swings back) or orbit (stays put, R3 recenters), with speed, deadzone and inversion. It also turns the camera in the menus.',
      'More options: southpaw or right-stick pedals layouts, steering sensitivity, trigger deadzone and vibration strength.',
    ],
  },
  {
    version: '0.18.0',
    date: '2026-12-04',
    title: 'Mountains and hairpins',
    notes: [
      'Stages, seeds and endless runs are now rated for twistiness (T1 fast to T5 serpentine) and elevation (E1 flat to E5 extreme). Choose both for a seed or an endless run, and see every stage in STAGES → RATING GUIDE.',
      'Hairpins can be open, regular, tight or mixed, and there is a new acute turn.',
      'Hilly roads are rebuilt: steep climbs and fast descents, crests, dips and plunges, with mountainsides and valleys around them, in endless too.',
      'Roads run through tunnels at an even slope, without crests or jumps, and stay above lakes and the sea.',
      'Most stages have new roads. ROADS → PREVIOUS brings back the earlier ones; records, ghosts and championships are kept separately for each.',
    ],
  },
  {
    version: '0.17.0',
    date: '2026-12-03',
    title: 'Scenic garage',
    notes: [
      'The main menu now sits in one of six daytime scenes (forest, alpine winter, desert, Tuscany in autumn, jungle and a beach) in random weather, with your car parked on the road and the camera slowly circling it. The car picker uses the same scene.',
      'New setting for the menu background: live, a still picture, or auto (a still picture on Ultra Low).',
      'A WRONG WAY warning shows while you drive back along the road.',
      'Tires no longer look see-through from the side.',
      'Trees and plants sway more gently in the wind, with a light flutter of the leaves.',
    ],
  },
  {
    version: '0.16.0',
    date: '2026-12-03',
    title: 'Changing landscapes',
    notes: [
      'Endless rally can now move on into a neighboring landscape every 3, 5, 10 or 20 km (forest to alpine, farmland to Tuscany, jungle to karst…), through a tunnel where the road allows, else blending over about 700 m. Records with biome changes are kept apart.',
      'New endless setting for how often the weather changes: off, rare, normal or often.',
      'Stages need much less memory and load faster: the detailed ground is only built along the road and around the car. On Ultra Low, trees far from the road are left out and distant ground is simpler.',
      'Wheels no longer look cut off by the ground: the car is drawn over its shadow and the tires sit on the road surface.',
      'Co-driver: INTO is only called when one corner really runs into the next, and the call text size and position can be set.',
    ],
  },
  {
    version: '0.15.0',
    date: '2026-12-02',
    title: 'Roads with character',
    notes: [
      'Every road is new: corners from 6 (barely a bend) to 1 (very sharp), square corners and hairpins, that ease in and out, tighten or open, and waver like real roads. They come alone or linked: S-bends, chicanes, runs of esses and fast corners into slow ones. Straights range from a few meters to half a kilometer.',
      'Stages have a shape: a warm-up, a build, a breather where the woods open up, a peak and a run home, and one to three signature moments such as a long straight into a hairpin, a flat-out sweeper, a rhythm section, a blind crest, a jump into a corner or a run of crests. Endless runs have them too.',
      'Villages are proper streets with square corners. Fast corners are banked, some gravel ones lean the wrong way, and brake marks and a worn line show where cars slow and turn.',
      'Crowds and walls of chevrons mark the big corners, and landmarks stand at the end of long straights.',
      'Pace notes now call squares, hairpins, tightening and opening corners, linked corners ("INTO") and crests.',
      'Distant hills are no longer cut off in fog and snow, river valleys no longer end in walls, and buildings no longer stand with a corner in the air.',
      'All stages and seeds have new roads, so earlier best times are for different roads.',
    ],
  },
  {
    version: '0.14.0',
    date: '2026-12-01',
    title: 'Tires, Ultra Low graphics and natural rock arches',
    notes: [
      'Tire choice before every stage, round and endless run: all-round, sport, mud or studded. The screen shows the conditions and recommends the best match; each tire grips differently on every surface, wet or dry.',
      'Ultra Low graphics for weak devices: lower resolution, shorter view and less scenery. Weak or unsupported devices start on it once, with a notice.',
      'Browser Info: a checklist of what your device and browser support, with a warning on the home page when something is missing.',
      'Show FPS, and an FPS limit (Auto, Off, 60 or 30).',
      'Look around the car: drag with the mouse, Q/E/X, the right stick or a touch drag.',
      'Rock arches now stand where the road crosses high ground, in a rock ridge the road cuts through, instead of on their own in open country. Stages with arches have changed shape around them.',
    ],
  },
  {
    version: '0.13.0',
    date: '2026-12-01',
    title: 'Tuscany, jungle, karst, islands and bamboo hills',
    notes: [
      'Bamboo Hills: a new, very hilly East Asian landscape of lush green slopes and bamboo groves. Pagodas stand on the rises, walled temples with red columns and curved tile roofs sit back from the road, and villages hold a street market with stalls, paper lanterns strung across the road and painted gateways at each end. Two new stages, Pagoda Hills and Bamboo Valley, and the Jade Mountain Cup championship; in endless, pagodas, temples and roadside markets.',
      'Four new landscapes, in stages, seeds and endless: Tuscan hills with cypresses, olive trees, vineyards and ochre farmhouses; a rainforest on red mud roads; karst country where limestone towers rise out of the fields; and an island coast with islands out at sea. Seven new stages and a Mediterranean Cup championship.',
      'Roman aqueducts stride across valleys (sometimes right over the road), walled towns sit on distant hilltops, and winter stages can have a ski run with its chairlift crossing the road. Shore to Summit climbs from a beach to a mountain top, and Summit to Shore comes back down. Ski runs are groomed, fenced and have snow cannons and a piste basher.',
      'Water splashes are now creeks: they cross the road in a dip and wind away through the woods, running downhill.',
      'Stages start from a public road with a service park beside it, and finish at a stop control before meeting another road, instead of ending in the middle of nowhere.',
      'A road never runs across itself any more, not even past the finish, except over a bridge: some stages (Crossover Woods, and a quarter of the seeds) loop round and pass over their own road.',
      'Endless runs start from a public road and a service park too, and pass aqueducts, hilltop towns and, in winter, ski runs.',
      'Seeds now draw from every landscape equally, so a seed may give a different stage than before.',
      'MY STAGES: save a seeded stage, or the route of an endless run, under your own name to drive again later.',
      'Time of day and weather can be picked in the stage menus, random by default.',
      'Faster drawing: trees, ground and roads are drawn in fewer, bigger pieces, and every tree comes from one shared texture.',
    ],
  },
  {
    version: '0.12.0',
    date: '2026-11-30',
    title: 'Rivers, viaducts and things to knock over',
    notes: [
      'Rivers now follow the land downhill from each bridge, growing from brooks into wide rivers, joining up and opening into the sea. Some bridges cross dry gullies, and new viaducts span broad valleys.',
      'Steep slopes, crests and high ground show bare rock, with ledges and crags on rocky hillsides away from the road.',
      'Marker poles, signs, street lamps, tape posts, umbrellas and the start, sector and finish gates fall over when you hit them, and spectator tape snaps. Everything stands back up on a restart.',
      'Calmer jumps: the car no longer bounces off crests. Drifts hold a wider angle and turn faster.',
      'Minimap size, position and opacity are now under Settings.',
    ],
  },
  {
    version: '0.11.0',
    date: '2026-11-29',
    title: 'No more catapults off cliffs and cuttings',
    notes: [
      'Fixed: crashing into a cliff, a rock cutting, a sea cliff or the side of a bridge could throw the car back or fling it up and over to the other side. Steep faces now stop the car like a wall.',
    ],
  },
  {
    version: '0.10.0',
    date: '2026-11-29',
    title: 'Solid scenery, a new chase camera and richer textures',
    notes: [
      'The car hits things with its real shape: corners and sides count, buildings have solid walls, and every tree, cactus and palm in the background is now solid too.',
      'New chase camera: no lag on hills, it rises to show the road over brows and banks, and keeps the whole car in view. Phones in portrait get a wider view.',
      'Tunnels now run through proper hills, entered along rock cuttings, instead of sitting on flat ground. Stages with a tunnel have changed shape around it.',
      'Rougher, more detailed ground, road, rock and building textures, muddier cars and ragged road edges.',
      'Redesigned minimap: a round pixel-art disc.',
      'Tail lights glow softly with the lights on and brightly under braking.',
      'Fixed: swiping back again on the home screen no longer closes the game.',
    ],
  },
  {
    version: '0.9.0',
    date: '2026-11-29',
    title: 'Coast roads, set pieces and new sound',
    notes: [
      'Sixteen stages across eight biomes: new coast and beach roads beside the sea, and two ultra hilly stages. Picking a stage shows its map and height profile.',
      'New championship: the Coast Trophy, three rounds by the sea.',
      'On some stages: surface changes, water splashes, tunnels, rock arches and switchback hairpins, with new co-driver calls.',
      'Windmills, castle ruins, harbors and piers by the road, plus sheep, gulls and a helicopter.',
      'Endless rally: new HILLS: ULTRA setting with its own records.',
      'All-new sound: an engine for each car, surface, slide and crash effects, trackside sounds and exhaust flames. Volumes under Settings → SOUND.',
      'Smoother roads and ground, fixed bridges and better shadows under the car.',
      'Cliffside Tarmac now runs beside the sea and starts new records. Bridge stages and many endless routes have changed shape.',
    ],
  },
  {
    version: '0.8.0',
    date: '2026-11-29',
    title: 'Six cars, crash damage and a minimap',
    notes: [
      'Six new rally cars in turn-of-the-millennium console style. Pick yours under CAR in the main menu. They all drive the same for now.',
      'Crash damage: bodywork dents and scuffs, glass cracks and shatters, lamps break, and bumpers, mirrors and fenders come off.',
      'Damage affects driving a little: less power after front hits, a pull in the steering, less grip with bent suspension. Set Settings → DAMAGE to looks and handling, looks only, or off. Restarting repairs the car.',
      'Sharper handling: more steering lock, extra cornering bite and slides that start from lower speeds.',
      'Minimap at the top of the screen shows the road ahead.',
      'Roads swell and pinch more naturally, and the trees stand in looser groves.',
      'Winter trees are bare, with dry stalks poking out of the snow.',
      'The back gesture now pauses or goes up a menu, and closing the game during a run asks first.',
    ],
  },
  {
    version: '0.7.0',
    date: '2026-11-28',
    title: 'Seasons, championship and living roadsides',
    notes: [
      'CHAMPIONSHIP: the Four Seasons Rally, five rounds from a spring morning to a golden-hour finale. Your times add up; rival drivers post theirs and the standings update after every round.',
      'Nine new stages and four new worlds: Farmland Lanes, Coastal Tarmac, Highland Moor and Lakeland Jumps.',
      'Seasons: spring, summer, autumn and winter change the colors, crops and trees, the weather odds and the grip. Autumn brings mud and leaves, winter snow banks and frozen puddles.',
      'Golden hour: low, warm sun, long shadows and a glowing sky.',
      'STAGE FROM SEED: any number builds its own stage (biome, season, length, twistiness, hills, width). Same seed, same stage, so you can share them.',
      'Roads are no longer perfect: they get narrower and wider, climb and drop, have broken patches, puddles, grass up the middle of narrow lanes, ditches (deep ones get a "DON\'T CUT" call), jumps and narrow bridges over ravines.',
      'Along the road: villages with a church and street lamps, farms with fields, barns and silos, fences, hedges, dry-stone walls and guard rails, all styled to the region and the season.',
      'New co-driver calls: JUMP, NARROW BRIDGE, VILLAGE and NARROWS.',
      'Fixed: the ghost car no longer vanishes when it is close to (or overlapping) your car; it just fades a little.',
      'Endless rally: pick the season too.',
    ],
  },
  {
    version: '0.6.0',
    date: '2026-11-28',
    title: 'Endless rally',
    notes: [
      'New ENDLESS RALLY mode: a brand-new procedural road every run, built around you as you drive.',
      'Pick the biome, the starting time of day and weather, the length (2 to 50 km, or forever) and the sector length.',
      'Time of day and weather change from sector to sector and blend in smoothly. Or keep them fixed if you prefer.',
      'Records per biome and length; forever runs keep your longest distance. RETRY replays the same route, NEW ROUTE makes another.',
      'Auto reset (Settings, on by default): the car is put back on the road when it ends up far off it, stuck or on its roof.',
    ],
  },
  {
    version: '0.5.0',
    date: '2026-11-28',
    title: 'Weather, new worlds and a new car',
    notes: [
      'A whole new look in late-90s console style: lit, textured stages with distant mountains, lakes, forests, grass and flowers under a cloudy sky.',
      'A new car: a classic 90s-style rally sedan with a big rear wing, flared arches, gold or white rally wheels and three liveries.',
      'Time of day: morning, midday, sunset, or night with working headlights. Pick it in the menu, or choose RANDOM.',
      'Weather: clear, overcast, fog, rain or snow. Temperature decides whether it rains or snows.',
      'Conditions change the driving: wet gravel, mud, fresh snow, slush and ice patches all affect grip and braking.',
      'Rally atmosphere: spectators behind tape, straw bales on hairpins and chevron boards on tight corners.',
      'Handbrake turns slide less and turn the car more at high speed.',
      'Drive recklessly sideways into the roadside and you can now roll the car.',
      'Smoother car and camera motion, especially on 90 and 120 Hz screens. The ghost car moves smoothly too.',
      'New GRAPHICS setting (HIGH or LOW). Phones start on LOW.',
    ],
  },
  {
    version: '0.4.0',
    date: '2026-11-27',
    title: 'Camera views',
    notes: ['Chase cameras rise and look further ahead at speed.', 'Far, close and hood views (C, LB or the CAM button).'],
  },
  {
    version: '0.3.0',
    date: '2026-11-27',
    title: 'Play anywhere',
    notes: ['Touch controls with drag, button or tilt steering.', 'Gamepads, wheels and pedals, with remapping.', 'Installable as an app; plays offline.'],
  },
  {
    version: '0.2.0',
    date: '2026-11-27',
    title: 'Handling',
    notes: ['Stronger brakes, calmer high-speed ride and an oversteer assist for arcade slides.'],
  },
  {
    version: '0.1.0',
    date: '2026-11-27',
    title: 'First playable',
    notes: ['Three stages (forest, alpine, desert), ghost car, splits and co-driver calls.'],
  },
];

/** -1, 0 or 1 comparing dotted version numbers. */
export function compareVersions(a: string, b: string): number {
  // A pre-release ("0.28.0-alpha1") counts as its release.
  const pa = a.split('-')[0].split('.').map(Number);
  const pb = b.split('-')[0].split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

const SEEN_KEY = 'project-rally:seenVersion';
// Players from before versioning existed last saw what is now 0.4.0.
const PRE_VERSIONING = '0.4.0';

/** Releases the player hasn't seen yet (newest first). Empty for brand-new players. */
export function unseenReleases(): Release[] {
  let seen: string | null = null;
  try {
    seen = localStorage.getItem(SEEN_KEY);
    if (!seen) {
      const returning = Object.keys(localStorage).some((k) => k.startsWith('project-rally:') && k !== SEEN_KEY);
      if (!returning) return [];
      seen = PRE_VERSIONING;
    }
  } catch {
    return [];
  }
  return CHANGELOG.filter((r) => compareVersions(r.version, seen!) > 0 && compareVersions(r.version, VERSION) <= 0);
}

export function markSeen(): void {
  try {
    localStorage.setItem(SEEN_KEY, VERSION);
  } catch {
    /* ignore */
  }
}

if (import.meta.env.DEV && CHANGELOG[0].version !== VERSION)
  console.warn(`package.json is ${VERSION} but the newest CHANGELOG entry is ${CHANGELOG[0].version}`);
