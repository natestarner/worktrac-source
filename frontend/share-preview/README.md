# Link previews for shared routines and programs

A texted `/r/{code}` link should unfurl as that routine: its name, "About 24 min · 6 exercises · Shared
by Pat S." and a picture of its exercises. Messages, Slack and the rest read a page's raw HTML and run no script, so
the app's one `index.html` can't do it. This is a small Azure Static Web Apps function, on the web app's
own free-tier site, that answers `/r/*` and `/p/*` with that same `index.html` and the routine's or program's tags filled in.

- `handler.js`: the page. Any failure (link off, too many opens, a slow or cold API) answers the plain
  page, so a preview can go missing but a link can never break.
- `public/`: what ships beside it: the function's own config, and `enable.mjs`.
- `npm run build` puts it all in `dist/share-preview/`, so it travels with the frontend build.

**It is off until a deploy turns it on.** `enable.mjs` runs in the deploy workflow after the
environment's origins are filled: it moves the function out of the site, gives it the finished
`index.html`, and adds the `/r/*` and `/p/*` routes. They are never in `staticwebapp.config.json` itself,
because a site without the function would then answer every shared link with a 404. An environment
whose workflow doesn't run it keeps today's plain previews.

The words come from the app's own code (`utils/routineCard.js`), the routine from
`GET /api/shared/{code}/preview`, and the picture from `/api/shared/{code}/preview.jpg`
(`SharedRoutineImage.java`).

The picture prints the length, exercises and rounds, which `handler.js` works out and puts in the
picture's address (`?exercises=6&min=24&rounds=3`). A program (`/p/{code}`)
comes from `GET /api/shared-programs/{code}/preview`, and its picture's numbers are worked out by the server.
