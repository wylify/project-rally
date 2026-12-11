# Buggy picker fixes and US English (branch claude/buggy-picker8-087657)

## The BUGGY screen (TRAIL menu → BUGGY)
- **Nothing moves any more.** The panel has one width, and the description has room for two lines, so
  stepping through all ten colors and any number leaves every button where it was. Checked at desktop
  (1280×800), phone upright (375×812 and 320×568) and phone sideways (812×375).
- **Two rows:** **COLOR** ◀ NAME ▶ and **NUMBER** ◀ 27 ▶, with the arrows in the same places.
- **COLOR** is also the confirm button (it was "Drive These Colours"): pressing the row, between or beside
  the arrows, keeps the color and number. BACK / Esc puts the saved ones back.
- The separate NEXT and PREVIOUS color items are gone.
- The title now says **BAJA BUG**, since the color's name is in its own row.
- **RND** sits to the left of the number's arrows (on a narrow phone, on the NUMBER line). **✕** appears
  beside it once you've picked your own number.
- Gone: the small "selected" note on the confirm button, the "· ITS OWN" text after the number, and the
  dot before NUMBER. The ✕ now tells you the number is your own pick.
- Keyboard, controller (checked with a simulated pad) and touch buttons work. Touch was checked by
  pressing the buttons in a phone-sized window, not on a real phone.

Screenshots: `buggy-picker8-shots/`.

## Rally's CAR screen (added afterwards)
- Same layout as the buggy's: **CAR** ◀ NAME ▶ (press the row to keep it) and **NUMBER** with RND and ✕.
  NEXT CAR, PREVIOUS CAR and DRIVE THIS CAR are gone, and so is its "selected" note. The title says
  **RALLY CAR**.
- **Racing number 0-99** on the rally cars: doors, roof, hood plate and registration plates (RR 1xx).
  One pick counts for every rally car, as on the buggy; ✕ goes back to each car's own. Saved as
  `settings.rallyNumber`. The main menu shows it next to the car's name.
- The two screens share their rows and styles (`setPickerMenu` in `src/main.ts`, `#cars` in `index.html`).
- Checked at 1280×800, 768×1024, 375×812, 320×568, 667×375 and 568×320: nothing moves or overflows.

## ULTRA LOW (added afterwards)
Both picker screens now show the car with full-size textures on ULTRA LOW too. The car is built again at
the small size as the screen closes, so driving is as before. The scenery behind it stays small, and the
picture is still drawn at ULTRA LOW's 240 lines.

## US English: what changed on screen
Only text the game shows. Saved settings, share codes and internal names are as before.

- **-our → -or:** colour → color (builder, What's New), harbour → harbor (the stage "Harbor Run", its
  championship leg, What's New).
- **tyre → tire:** TIRES in the stage info and tire choice screen, the tire description, the sponsor
  "KORA TIRES" painted on three rally cars, tuning panel, What's New.
- **-re → -er:** centre → center (tuning panel), metres → meters, kilometre → kilometer,
  recentre → recenter (controller screen, keyboard help).
- **grey → gray** (What's New).
- **Double letters:** cancelled → canceled (backup message), chequered → checkered (Lemon Drop).
- **-ise → -ize:** customised → customized (controller screen).
- **Other spellings:** matt → matte (Night Grape), neighbouring → neighboring.
- **Different words:** bonnet → hood (camera name, keyboard help, tuning panel, What's New), saloon →
  sedan (two car descriptions), wings (the car body panels) → fenders, verge → roadside (What's New).

Left as they are, because they are also normal in the US: autumn, tarmac, handbrake, co-driver, rear wing.

## Checks
Typecheck passes; trail codes check 0 fails; gates test 47/47; era check, tire bench and crash bench
identical to the baselines. The long fingerprint check was not run.
