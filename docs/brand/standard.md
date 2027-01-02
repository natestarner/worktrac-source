# The brand standard

How Huddle looks, behaves and talks, beyond the logo. The logo's own rules are in
[README.md](README.md), and token values are in
[design-system.md](../architecture/design-system.md). This is the short version of the illustrated
guide, kept as the artifact "Huddle brand guide" in the Huddle project (it is not public).

Huddle should feel like a premium app: calm, clear and finished. People use it with a dumbbell in the
other hand, often several of them on one device.

## Before a screen is done

1. **Is it calm?** One strong orange thing at most.
2. **Can a new person use it without guessing?** Words beside icons, and an obvious next step.
3. **Does it match its neighbors?** The same job looks and sits the same on every screen and device.
4. **Does every card earn its place?** Nothing repeated, nothing the person doesn't need now.
5. **Is it finished?** Long names, dark mode, no signal, nothing logged yet, one person and five.

## Decided

Nate has chosen these. Don't change one without asking.

| What | Decision | Turned down |
|---|---|---|
| Phone tabs (2.4) | Bottom, full width, every name shown, soft gray block behind the chosen one, its icon filled in orange. Five at most | A floating rounded bar, a solid orange pill, icons without names |
| A phone on its side (2.5) | The same tabs down the left edge, no logo row. Log set beside the open exercise. A timed routine for one: a big picture beside a big clock | Turning off rotation |
| Wider than 600px (2.4) | Tabs stay at the top, as words | |
| Workout and routine bars (2.4) | One bar joined to the tabs. Self-paced and timed routines match | A second bar |
| Self-paced routine (2.4) | A row of pictures with names. On iPad and computer, a picture panel leads to the next exercise | Text pills, a large dark Next button |
| Finishing a routine (2.4) | "End routine" becomes a softly tinted "Finish routine" | A progress ring with a peach glow |
| A ready-made workout (2.6) | "Start" is the one filled button and saves it too; "Add it for later" is quiet text under it | "Add to routines" first, then finding it to start |
| Huddle can't be reached (2.7) | The Huddle mark, standing still, the same calm page and note everywhere | The mark moving in any way: one circle missing, all a step apart |
| The emailed code (2.7) | "The letter": the address on an envelope with a Huddle stamp, over six boxes. The same boxes wherever a code is typed | Six boxes alone; only the digits on a line |
| Two versions of a routine (2.7) | Listed once with "2 versions"; tapping it asks "Which Push Day?" and says why there are two | Two lists with the same name in both |
| The end of a timed routine (2.6) | One page: a card each, "Log reps" for who counted, Done | A celebration, a review and two questions in a row; "Add reps" |
| Ending a workout (2.7) | One card, on the question. End, and it flies into History | A second "Workout done" screen; "Beat these next time"; "Who else trains with you?" |
| How key moments move (2.6) | Short and physical, moving the app's own things: the number, the weights, the card. Each kind of PR has its own, picked at random. `docs/architecture/motion.md` | Circles that turn or orbit, a page that fades when people switch, numbers flying over Log set |
| PRs and Trends before anything is logged (2.6) | An easy first step, left-aligned like the page it becomes. PRs asks "Where will you start?" over six round drawings that open the exercise to log. Trends shows this week, Monday to Sunday, with today ringed and waiting | A made-up PR card and chart marked "Example"; a centered notice with a fan of drawings |
| Creating an account (2.6) | The name fills in your own pill as you type. It is in sight while the phone's keyboard is up because the page is short, never because something holds it there, waits in the same place on the code page, and lands at the top of the app. Your color is a field of the form, under the name, one already picked. Only the pill wears it: behind it are the welcome screen's two circles at half strength, in the corners, the same whatever is picked | The colors under the pill, an almost black gradient behind the form, a background in the person's color, "Just you, or the whole family" |
| Right after registering, and right after upgrading (2.6) | "Day 1": a dark card like the PR card, over an app that is only softly dimmed and easy to see, the 1 drops and lands, the drawings hop, the card flies into Log. "Unlocks": a dark screen, a padlock opens for every major thing the plan turns on, and its tile lights up with a picture in several colors. The Huddle logo on both | Circles that turn, confetti, slow little stories, a dark screen behind "Day 1", a light card in the person's color |
| Ending | One charcoal card, about this person's progress | Two cards in a row |
| Warnings (2.4) | Soft sand (`--color-warning-*`), for real warnings only, with outlined buttons. A missing number is an empty box with one orange "Add" | Yellow panels, filled yellow rows and buttons |
| History cards | The date is the divider, and the routine name is quieter. A soft orange line runs beside the exercises done in a routine, and nothing beside the others | Tinted heading strips, the routine in its own panel |
| Watch buttons (2.4) | "Log set", "Next step". "Finish" ends the workout | "Done" |
| Plus on History, PRs and Trends (2.5) | One quiet heading above the content: "Last 90 days", and "22 earlier workouts", which explains Plus. The offer comes once, at the end of History | The gray See Plus box, an offer only at the end |
| A new PR (2.5) | One charcoal card: the exercise's drawing with the record's symbol, one big number, how much it beat the old best. Swipe to see the climb. Confetti across the whole screen | A generic triangle on a white card |
| Tools on PRs, History and Routines (2.5) | Search first, then round buttons in the same row. History's record key is one line, "What the record badges mean" | Gray named menus above search, one button for everything |
| The workout bar (2.5) | The last exercise: picture, name, "2 sets · since 9:41 AM", the rest clock and End. Drawn like the routine and timed bars | "Session in progress" with nothing about the workout |
| Trends (2.5) | Muscle bars in the calendar's peach. Exercises are chosen from a sheet with pictures and search. On Free, headings say "last 90 days" | Near-black bars, the browser's own menu, "All-time" over 90 days of data |
| Trends, the redesign (after 2.5) | One big chart leads, with its number above it and the period control always in view. An exercise or a routine opens its own page, whose name is only a name: Back is the way to another. "Worth a look" states facts, never advice, and is gone when there is nothing to say. Down is calm gray, never red | A control that changes charts below the screen, a stack of equal small charts, an arrow beside a page's name, "Next exercise", advice, a lone "0" |
| Family (after 2.5) | Its own page, first in the account menu, with a house. Calm: time together, this week, each person's own progress, then a journal of the days. Nobody is ranked | A sixth tab, a chip in the row of names, a cluster of circles, a card after the update, a line in History, a widget |
| Emails (2.5) | A soft charcoal band with the logo, a white body, fluid width, the code or button first. Footer: "One screen, everyone's workout." | A fixed 600px width, white on light orange, cream on cream |
| Last time and record (2.5) | One white card: the sets on the left, the record as a large number on the right. A note runs along the bottom, two lines and then "More". Three rows of sets, then "+5 more" | Two boxes, a peach one that stretches with the note |
| Plates (2.5) | Under How-to. Charcoal, each with one thin peach stripe and its number. The big ones are one height and only get thinner | A drawn clip, the numbers repeated above the bar |
| Signing in on a computer (2.5) | Daylight: the tagline and a tilted phone showing Huddle, in the website's frame and circles, beside a white form. The logo animation plays once | Stock photos of people training together, a flat phone |
| The second strong button (2.5) | Soft charcoal, `--brand-card-top`: Start timer, slimmer than Log set and with a stopwatch, and Add and Save in Customize | Solid black, a round play button, an outline, a tinted block |
| One word (2.5) | "Workout" | "Session" |
| Getting in and out (2.5) | "Sign in", "Sign up" and "Sign out" everywhere | "Log in" |
| Account pages (2.6) | Profile, App settings, Plan & billing, Help and Contact us are full pages, like the routine builder: Back and the name in one bar | The row of names and the tabs over them, as if they were the picked person's |
| Editing a past workout (2.6) | A page of its own under a dark bar: "Editing Mon, Dec 28", whose it is, and Done; the button says "Add set to Mon, Dec 28" | The names, the tabs and "Log set for Nate" over it, which read as logging a new workout |
| Trends' periods on Free (2.6) | 4 weeks and 90 days | 12 weeks beside 90 days |
| Dead ends (2.5) | Every page has a way on, a shared link that stopped working included, and an emailed one (`AuthWayOut`) | A message with nothing to tap |
| Marketing | The Daylight look, below | The charcoal pictures |
| Name and line | "Huddle: Workout Tracker", "One screen, everyone's workout" | "Sets" in the line |
| Tone | Never looks or sounds like a social app | "Community", "train together", "share" as a selling point |
| Photos | Resistance training. The banner is all home workouts | Stretching, young children, stock poses |
| What only Plus has (2.6) | The real field or button, softly dimmed, with a small lock and "Unlock with Plus", and what it is for under it. One quiet spot per feature. Import, a person's login, their email when adding them, and an AI app at the end of Trends | Pop-ups, anything during a workout, a lock over somebody's own workouts |

Rows marked 2.4, 2.5 or 2.6 arrive with that version. Until it ships, the app on `main` can still look different.

## How the app already works

- **Orange:** `--color-accent` fills the one large button, `--color-accent-strong` small ones, and
  `--color-accent-text` is for words. The logo's `#E8734A` is for the logo and marketing circles only.
- **Meaning:** peach (`--color-highlight-*`) is finished, new or tagged. Apricot (`--color-record-*`) is
  a personal record and nothing else. Green is done, blue gray is resting, sand is a warning, red is a problem.
  A color never carries the meaning alone.
- **People:** a person's color is theirs on every screen, and is never used for anything else.
- **Icons:** thin rounded Lucide lines, filled only when chosen. Never emoji.
- **Exercise drawings:** Huddle's own, on the cream tile, which stays cream in dark mode.
- **Movement:** 120ms for a press, 180ms for color, 280ms to enter or slide. It confirms something and
  never makes anyone wait. Reduce Motion turns it off. Confetti is for a personal record
  and nothing else.
- **Watch:** black ground, one number readable mid-set, one orange button at most, rest around the edge.
- **Lock Screen card:** dark on any wallpaper, with no buttons.

## Marketing: Daylight

- Cream ground, light app screens, and Huddle's circles behind them, large and cropped.
- One headline in Barlow Bold: the first part in ink, the second in rust. One plain sentence under it.
- One piece of the real screen enlarged. Never a made-up screen or a feature that isn't out.
- Photos sit in a large circle that runs off the edge.
- **The picture of the app** appears on the home page, the family safety page, the link preview and, from 2.5,
  the sign-in and sign-up pages. When it is retaken, it changes in all of them.
- The website may only use a drawn Watch. Apple's device frames are for App Store pictures.

Every photo of a person needs a license that covers advertising. Licensed photos and Apple's frames
never go in this repo, which is public.

## Words

| Say | Not |
|---|---|
| Log set for Alex | Submit |
| Next step | Done |
| Workout saved to History. | Success! |
| Tap a name. Trade places. | Switch people without losing anyone's place. |

Short sentences, in sentence case. Say what Huddle does well, and never claim to be the only app that
does it.

## Proposed, not decided

Don't build these without a yes.

- One arrangement for the top of every page: a way back, a title, then the tools in one row.
- New photos are always at home, not only on the banner, and never show AI-made people.
