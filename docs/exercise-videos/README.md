# Library exercise videos

Each `library-videos-*.csv` here is a reviewed mapping from a Huddle library exercise to a how-to
video, turned into a Flyway migration by `scripts/video-migration.mjs` (the migration throws on a
name that matches no library exercise). The CSV is the source of truth: to change a video, add a new
CSV and migration; never edit an applied one. Background: `docs/architecture/data-model.md`, "How-to
videos".

## 2026-11-06: 57 of 163 library exercises (`V97`)

**Decided by Nate on 2026-11-06:** go ahead and embed Muscle & Strength's videos. Permission was
asked by email on 2026-11-05, and no reply had come by then. Only ids are stored. Nothing is copied
from their site (text, images, page structure), and the player is YouTube's own embed of a video on
their public channel.

**How the ids were found.** Their demo clips do not show up in YouTube search (they behave as
unlisted), so each id came from the exercise's own page on muscleandstrength.com. Pages were read
in an ordinary browser, one request at a time. Each exercise was matched to their page by name. The
match was made by their directory listing where it had one, otherwise by trying likely page
addresses.

**How each was checked.** Every id was asked of YouTube's oEmbed endpoint: it answered 200
(public, embeddable) and named **Muscle & Strength** as the author. Each YouTube title was then read
against our exercise by hand.

**Left out on purpose** (106):

- **Vimeo instead of YouTube (34).** Their newer clips are on Vimeo with playback restricted to their
  own site ("Because of its privacy settings, this video cannot be played here"; 403 when framed
  from app.huddle.fitness). Among them: Plank, Side Plank, Dumbbell Lateral Raise, Hammer Curl,
  Barbell Curl, EZ-Bar Curl, Cable Curl, Preacher Curl, Seated Cable Row, Pec Deck, Cable Crunch,
  Russian Twist, Tricep Dip, Hanging Leg Raise / Knee Raise, Standing Calf Raise, Leg Curl, Dumbbell
  Step-Up, Dumbbell RDL, Upright Row, Smith Machine Bench and Shoulder Press.
- **No page found (70).** Mostly conditioning and bodyweight moves they don't cover as exercises
  (carries, sled, jumps, crawls, burpees, holds, dead bug, bird dog), and a few lifts under page
  addresses we didn't guess (face pull, goblet squat, kettlebell swing, sumo / trap bar deadlift,
  hip thrust, glute bridge, cleans, snatch, push press, Pendlay row).
- **Judged not close enough (2).** Romanian Deadlift's video is titled "Stiff Leg Deadlift" (M&S
  treats them as one; Huddle's aliases don't), and Cable Chest Fly's is a lying "Supine Cable Fly",
  where Cable Crossover already has their standing one.

The app hides any of these videos YouTube later reports as gone (`ExerciseVideoChecker`, daily).

## 2026-11-06: 22 of the 50 new library exercises (`V101`)

The library expansion (V98) added 50 exercises, each picked because Muscle & Strength has a page for
the same movement. The ids were found and checked exactly as above. 22 have a YouTube clip, all
oEmbed-verified with titles matching. The other 28 are site-locked Vimeo, including all the new
curls, Bench Dip, Tricep Kickback, and the lunges and squats other than Box and Overhead Squat.
One of the 22, Barbell Stiff-Leg Deadlift, reuses the "Stiff Leg Deadlift" clip that was judged
wrong for Romanian Deadlift. Here it names the same lift.

## 2026-11-30: every library exercise (`V119`, `V120`)

**Decided by Nate on 2026-11-30:** videos may come from channels other than Muscle & Strength, and
intros should be skipped where possible. After these two migrations all 316 library exercises have a
video.

- **`V119`, the 103 new exercises** (`library-videos-2026-11-30-expansion.csv`, the V115 expansion).
  72 are Muscle & Strength YouTube clips found as above. The other 31 are other channels' clips for
  exercises whose M&S clip is site-locked Vimeo: Live Lean TV (21), FITASTIC (4), My PT Hub (2),
  Bodybuilding.com, Get Right Results, OPEX Fitness and PureGym.
- **`V120`, the 134 older exercises that had none** (`library-videos-2026-11-30-backfill.csv`).
  Claude Duet picked them: Live Lean TV for 115, and a handful of others (My PT Hub, Hinge Health,
  Scott Herman Fitness, Catalyst Athletics, CrossFit, Rogue Fitness and more). Two picks were
  changed on review. Cable Chest Fly uses Live Lean's "Middle Cable Fly" instead of a 3-minute
  M&S crossover talk, and Cable Crossover already has M&S's crossover clip. Barbell Lunge uses
  Live Lean's barbell forward lunge (Nate's pick) instead of a walking lunge, which Barbell Walking
  Lunge already shows.

**How each was checked.** Every id answered 200 from oEmbed under the expected channel, and its
watch page says it can be played in an embed. Each title was read against the exercise.

**Start times.** Start times came from each video's storyboard (YouTube's strip of one frame a
second), read by eye. Live Lean opens on a 3-4 second logo card, and the other channels' longer
intros run up to 15 s. Scott Herman's Seated Leg Curl starts at 81 s, where the curl itself begins
after a walk-through of the machine settings. 0 (blank) means the demo starts on the first frame.
The player is muted, so a coach talking over the demo doesn't matter.

**Labels.** `source_label` is the channel's short name ("Live Lean TV", not "Live Lean TV Daily
Exercises"; "Girls Gone Strong"), shown under the player.

## 2026-12-04: 124 of the 144 time exercises (`V132`)

The time exercises (V128) added holds and carries, stretches and yoga poses, warm-ups and cardio.
`library-videos-2026-12-04-time-exercises.csv` gives 124 of them a video. Same rules as Nov 30:
Muscle & Strength first, then Live Lean TV, then another channel's short demo of the same movement.

- **Sources.** Live Lean TV 34, Muscle & Strength 15, and 75 from other channels, one or two
  each: yoga teachers for the poses (Leap Fitness for seven), physical therapists and clinics for
  the stretches (Hinge Health, Medbridge, Hospital for Special Surgery, Cleveland Clinic, POGO
  Physio), and coaches for the ring and lever holds.
- **Found by a Claude subagent, checked by Claude.** Muscle & Strength ids came from their exercise
  pages read in a browser (their old `.html` pages embed site-locked Vimeo and were skipped). Every id
  was then re-asked of oEmbed independently (all 200) and every title read against the exercise.
- **A reps clip stands in for a hold** where nobody films the hold: Clamshell, Dead Bug, Single-Leg
  Glute Bridge and Hip Thrust, Side-Lying Hip Abduction and Adduction, Single Leg RDL and the two
  Triceps Dip holds. The clip shows the exact position being held.
- **Changed on review.** 90/90 Switch uses Live Lean's "90/90 Hip Switch Rotation" over M&S's "90/90
  Hip Crossover". Cat Stretch shares Cat-Cow's clip. Labels are shortened to the channel's own short
  name ("Girls Gone Strong", "Lesley Logan").
- **Start times.** 3 s on every Live Lean clip (its logo card); blank elsewhere. Not read from
  storyboards this time; the player is muted, so a short spoken intro costs little.

**Left without a video (20).** The eight cardio machines (Air Bike, Elliptical, Rowing Machine,
SkiErg, Stair Climber, Stationary Bike, Treadmill Run, Treadmill Walk; agreed with Nate, Dec 3), and
Run, Walk and Bike Ride, whose only clips were form tips or bike fitting rather than a demo. No
usable short demo was found for Back Lever, Front Lever, Barbell Isometric Squat Hold, Barbell
Zercher Squat Hold, Glute Kickback Hold, Landmine Single-Arm Overhead Hold, Lean-Back 90/90 Hold,
Standing Side Bend Flow or Thread the Needle Flow. They show in the admin portal's Videos tab.

## 2026-12-23: the 34 gym exercises (`V163`)

`library-videos-2026-12-23-gym-exercises.csv`, one for every V159 exercise, reviewed by Nate before
they ship. Found by YouTube search and picked for a short, clear demo of the same movement: Live Lean
TV 13, then PureGym, OPEX, Catalyst Athletics and others. Muscle & Strength's pages were not searched
this time. Every id answered 200 from oEmbed and its watch page allows embedding. Frames of each were
looked at: storyboards for most, YouTube's four stills for the ones too short to have one. That
dropped a "Glute Kickback" on a mat and a rack pull that looked like a deficit deadlift. Start times
came from the storyboards.

## Adding more

**What needs one:** the admin portal's **Videos** tab (`/admin/videos`, `GET /api/admin/library-videos`)
lists every library exercise with no video to show, the ones people log most first. It also lists any
video the daily check hid because YouTube said it was gone, with the dead id, so it can be confirmed
and replaced. The tab is read-only; the steps below are still how a video is added.

1. Find the video. For Muscle & Strength, the exercise page's YouTube embed; anything else, a channel
   whose terms allow embedding.
2. Check it: `https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=<id>`
   must answer 200 with the expected author, and the title must name the same movement.
3. Add the rows to a new dated CSV here, then
   `node scripts/video-migration.mjs docs/exercise-videos/<file>.csv <next version> <description>`.

## 2026-12-23: the 49 home exercises (`V168`)

`library-videos-2026-12-23-home-exercises.csv`, one for every V164 exercise. Nate's standard, given that
day: professional, clear, and explains the proper form. Live Lean TV has 24, Pilates Anytime the 5
Pilates moves, and the rest come from physical therapy clinics, coaches and CrossFit. Checked as above,
with frames from the whole length of each one but Single-Arm Kettlebell Row (four stills). Each was also
held against our drawing, which changed three picks: Banded Hip Thrust (band above the knees, back on a
bench), Exercise Ball Hip Bridge (shoulders on the ball) and Single-Arm Kettlebell Row (knee on a bench).
Muscle & Strength has pages for about ten of these; only Heel Touch was read before their site
rate-limited us, so the others were not compared.

## 2026-12-23: the rest of RepDB (`V173`)

`library-videos-2026-12-23-remaining-exercises.csv`, one for each of the 173 V169 exercises, to the same
standard. Live Lean TV has 39; the rest come from coaches, gyms, clinics and strength channels, and some
of the rarer lifts are short demonstrations. Every id answered the embed check. Stills from each video
were held against our drawing, and the opening seconds of nearly all were read to start after the title
screens. Nine show a close relative of the drawing because no clear video of the exact version turned up:
Decline EZ-Bar Bench Press and EZ-Bar Wrist Curl (straight bar), Barbell Overhead Tricep Extension
(standing), Banded Figure 4 Stretch (no band), Bench Chest Stretch (no bench), Kettlebell Concentration
Curl (kneeling), Dumbbell Step-Up to Balance (one weight), and Close-Stance and Wide-Stance Leg Press
(seated machine). A better one replaces them by an UPDATE migration.

## 2026-12-27: the review exercises (`V194`)

`library-videos-2026-12-27-batch-4.csv`, one for 31 of the 34 V190 exercises, to the same standard; Live Lean TV
has 10. Checked by the embed check and by stills through each video, not by ear. Bulgarian Split Squat's video
was the dumbbell version, so it moved to Dumbbell Bulgarian Split Squat and the bodyweight one has a new video.
**Hike, Swim and Sprint have none on purpose** (Nate: only with a really good one), so the admin Videos tab lists
them.

## 2026-12-27: the home workout moves (`V214`)

`library-videos-2026-12-27-batch-5.csv`, one for each of the 38 V210 exercises, checked the same way. The weaker
ones, to replace if a better one turns up: Straight-Arm Sit-up (12 seconds) and Dumbbell Burpee (11 seconds),
both short; Plank Drag (uses a kettlebell); Glute Bridge Chest Press (hips stay low).
