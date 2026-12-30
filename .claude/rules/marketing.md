---
paths:
  - "marketing/**"
---

# Marketing site invariants

No build step, so most mistakes here are silent. Each rule's full story is under the same heading in
`docs/architecture/marketing-reference.md`: **read that section before changing what a rule protects.**
Narrative: `docs/marketing-site.md`. Guards: `scripts/check-marketing.sh` and `e2e/marketing-tests/`.

## Pages

- The homepage converts **people who lift in the same room** (couples, partners, families),
  `for-trainers.html` converts **trainers**, `pricing.html` compares tiers. Don't blend audiences, and
  never make Huddle sound like a social app.
- **A new page needs**: the shared header, footer and `styles.css`; its own title, description, canonical
  and `og:url`; exactly one `<h1>`; `__SITE_ORIGIN__` / `__APP_ORIGIN__` in every absolute URL and
  `<meta name="robots" content="__SITE_ROBOTS__" />`; entries in `sitemap.xml`,
  `staticwebapp.config.json` (no-cache and the extensionless rewrite) and `site-origins.spec.ts`; and
  both footer legal lines.
- A new `check-marketing.sh` check loops `marketing/*.html`, never `index.html` alone.
- **Every `<td>` in `.compare` needs `data-label`.** Only a table may scroll sideways, in its own wrap.
- **Every class must exist in `styles.css`**: an unknown one fails silently.

## Facts that live in two places

| Change this | Change with it |
|---|---|
| A FAQ answer or price | the page's JSON-LD (and `pricing.html`) |
| `support.html`'s answers | Terms §5-6; its URL is in Stripe and the App Store listing |
| `family-safety.html` | `privacy.html`'s Children section and the role ladder. **Never "only you" about sign-ins** |
| `assets/shots/device-iphone.jpg` | `frontend/src/assets/device-iphone.jpg`, the sign-in page's phone (same file; the script saves both) |
| `.device--iphone` in `styles.css` | `.auth-phone` in the app's `index.css` |
| ™ to ® when it registers | the footers, Terms §14 and the email footers |
| A CTA's `?plan=` value | `MARKETING_PLAN_INTENTS` in `RegisterPage.jsx`, or it is silently ignored |

- The footer says "Huddle is made by Starner Consulting Co." exactly, with the trademark line under it,
  the site's only ™.
- `404.html` answers a real 404: never `"statusCode": 200`.
- `openai-apps-challenge.txt` and its rewrite stay exactly as they are (no newline, no `.well-known/`
  folder).

## Header and footer are width budgets

- `.btn` and `.site-nav__link` keep `white-space: nowrap`. Fit the row by shrinking parts, **never by
  removing the brand name or navigation**; the wordmark hides only below 360px.
- Measure at real phone widths with the webfont BLOCKED. Each footer link costs width.

## Images, video and motion

- **All screenshots come from `e2e/tools/marketing-demo-shots.mjs`** and the demo household, never a real
  family or the reviewer's account (only the widgets and Watch screens come from CI). Sign-ins are capped at 20 an hour.
- **After a re-take, bump `?v=<yyyymmdd>`** on every screenshot and `styles.css` URL, and update each
  `width`/`height`.
- `<video>` needs its own `height: auto`, and each format a MIME type in `staticwebapp.config.json`. The
  clip's MP4 comes from WebCodecs fed `toI420`, never MediaRecorder or the canvas.
- **The hero device covers the dad's face**, placed in the photo's coordinates (`.hero__stage--over`).
  Never switch the photo to `cover`, move the device out, or animate it. A new photo means re-measuring.
- Device frames hold a full screen at real proportions, in the one CSS bezel, never Apple's. **A
  `.figure` card never shows the app's logo, person pills or tabs.**
- **Reduced motion needs an explicit resting state** (`opacity: 1 !important; transform: none
  !important`); capping the duration isn't enough.
- Depth is `--contact-shadow`, with its own dark value: a `box-shadow` where the card clips.
- The mark's four colors and SVG sizes are fixed. Its hairline follows `prefers-color-scheme`.
