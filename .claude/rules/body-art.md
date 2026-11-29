---
paths:
  - "frontend/src/components/exercise/body*"
  - "frontend/src/components/exercise/BodyMap*"
  - "frontend/src/assets/body/**"
---

# The body diagram's art

The eight `assets/body/*.webp` images are BUILT, not drawn here: js-rich-body-highlighter's bodies
plus Nate's head drawings, by `design-mockups/muscle-map-shaded-v2/build-tools/faces.js` (outside
this repo, one level up). `bodyMapArt.js`'s header says what each build step does.

- **The female images and her muscle outlines are moved by ONE function, `bodyShape.js`'s
  `shapeX`.** The build imports that file to reshape the images; `bodyMapArt.js` runs her outlines
  through `reshapePath` at load. Change a number in `bodyShape.js` and **rebuild the images**
  (`node faces.js <outDir>`, then copy the eight files here), or every female highlight lands off
  its muscle. Check alignment by overlaying all outlines on the new images, front and back.
- **`shapeX` must stay strictly increasing along every row** -- the build inverts it per row.
  `bodyShape.test.js`'s "never folds a row" pins it; any new push needs a ramp at least ~1.5x
  its amount wide.
- **Never edit the library to change the art.** Everything is configuration on our side
  (`REGISTRY`, `TRAP_CUT`, `clipToBody`, `bodyShape.js`, `bodyOutlines.js`); outline ids stay the
  library's, which e2e selects by (`pectoralis_female`).
- `reshapePath` handles the commands the library's outlines use (M/L/H/V/C/S/Q/T/Z, relative and
  absolute). A command letter is a token of exactly one letter -- numbers like `-1e-5` contain an
  `e`, and testing for "contains a letter" threw on the back outlines.
- The head/neck join is drawn from one smoothed outline with a cross-fade inside it (no erase line),
  and the heads are toned from the body's own pixels per theme. A seam, ledge or colour step at the
  neck at high zoom is a build-parameter problem (`FIT` in `faces.js`), not something to patch in
  CSS or the SVG.

## Our own outlines (`bodyOutlines.js`)

The library outlines 14 groups. Neck, hip flexors, abductors and adductors are drawn by outlines of
ours, added to the same registry, so the library draws and shades them like its own.

- **They are traced on the SHIPPED images and never reshaped.** `fitted`/`reshapePath` apply to
  the library's female outlines only. Rebuilding the images (a `bodyShape.js` change) therefore
  means re-checking OUR female outlines by eye, the same way as the library's.
- **`takesFrom` is how an outline claims area a library outline already covers.** The library's
  quadriceps covers the whole front of the thigh and its glutes include gluteus medius; ours are
  cut out of those in `clipToBody` (an even-odd clip in the path's pre-`translate` coordinates).
  Without it a quads exercise shades the adductors, and shading both darkens the overlap twice.
- **Ours must not overlap one another** (the even-odd cut would cancel where two meet).
  `bodyOutlines.test.js` checks it, along with: every muscle on both bodies in the same views, ids
  unique against the library's, points on the image's left half.
- The cut is a second clip on a path, so it is composed with `TRAP_CUT`'s by putting the trap clip
  ON the cut's `clipPath` (an intersection). Nothing of ours takes from the traps today.

## Adding a muscle to the diagram

1. **The vocabulary.** A new muscle code goes in `shared/muscles/muscles.json`, `utils/muscles.js`
   (and a `MUSCLE_GROUPS` row) and a migration. Making an existing one drawn is a migration that
   sets `drawn = 1` (V109), plus `drawn: true` in both lists. `LibraryExerciseMusclesTest` and
   `muscles.test.js` hold the three equal.
2. **Trace it.** `node frontend/scripts/preview-body-outlines.mjs --gender male --view front
   --region x0,y0,x1,y1 --grid --plain` shows the art's own muscle lines with a pixel grid. Follow
   the lines already drawn in the art. Trace the left half of the image only; `MIRROR_X` makes the
   other side.
3. **Add one entry per body and view** to `OUTLINES`: male and female, front and/or back, with
   `takesFrom` naming any library group whose outline covers the same skin.
4. **Shade it.** Add the code to `DRAWN` in `bodyMapArt.js` (`bodyMapArt.test.js` holds it equal
   to the vocabulary and checks every drawn muscle has an outline on both bodies).
5. **Check it by eye**, on all four bodies and in dark (`--dark`), at full size and zoomed. The
   tool draws the library outlines already cut, so a sliver of a library outline left showing
   next to yours means your shape is a few pixels short of its edge.
