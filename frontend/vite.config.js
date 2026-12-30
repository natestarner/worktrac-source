import { defineConfig } from 'vite'
import { execSync } from 'node:child_process'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// The service worker is what lets the app cold-load with no network (precached shell + assets).
// It is deliberately kept OUT of the Vitest run (the plugin injects a build-only virtual module and
// SW machinery that unit tests neither need nor can execute) and OUT of `vite dev` via
// devOptions.enabled:false, so it can't interfere with the shared-port local dev flow. Exercise it
// against a production build: `npm run build && npm run preview`.
const isTest = process.env.VITEST

// Shared by the dev server and `vite preview` so both reach the local backend identically.
// Both the port and the backend origin are overridable via env vars so each git worktree can
// run its own fully isolated stack (see scripts/worktree-env.sh) -- default to the historical
// 3000/:8080 pairing so a plain `npm run dev` with no env vars set behaves exactly as before.
const FRONTEND_PORT = Number(process.env.FRONTEND_PORT) || 3000
const BACKEND_ORIGIN = process.env.VITE_BACKEND_ORIGIN || 'http://localhost:8080'
// The names a phone on the tailnet opens the dev server by (scripts/worktree-env.sh's
// DEV_TAILSCALE_HOST / DEV_TAILSCALE_IP, with the same defaults so a bare `npm run dev` accepts them
// too). Vite refuses a Host header it doesn't know, its guard against DNS rebinding; IP addresses
// always pass, so the IP is listed only to say so. '.ts.net' is the tailnet's full MagicDNS name.
const DEV_ALLOWED_HOSTS = [
  process.env.DEV_TAILSCALE_HOST || 'nate-alienware',
  process.env.DEV_TAILSCALE_IP || '100.118.31.23',
  '.ts.net',
]
const devProxy = {
  '/api': { target: BACKEND_ORIGIN, changeOrigin: true },
  '/actuator': { target: BACKEND_ORIGIN, changeOrigin: true },
  // The anonymous page-count beacon (PageViewController), outside /api on purpose.
  '/public': { target: BACKEND_ORIGIN, changeOrigin: true },
}

// `vite build --mode native` (npm run build:native) is the bundle inside the iOS/Android app, and it
// ships with NO service worker. WKWebView doesn't run one on Capacitor's capacitor:// scheme, and on
// Android one would keep serving the old bundle after a store update. The app needs none anyway: its
// files are on the device, so a cold boot offline never depended on a precache. `disable` (rather
// than dropping the plugin) keeps virtual:pwa-register importable as a no-op, so main.jsx and the
// update banner run the same code on both builds and simply never see an update.
const pwaPlugin = (mode) => VitePWA({
  disable: mode === 'native',
  registerType: 'prompt', // never auto-reload mid-workout; ServiceWorkerUpdater prompts instead
  injectRegister: null, // we call registerSW() ourselves in main.jsx
  manifest: false, // keep the existing hand-written public/manifest.webmanifest
  workbox: {
    // webp: the muscle diagram's body art (src/assets/body/), which must draw offline like the
    // rest of the Log screen -- without it here the web app showed the diagram with no body.
    globPatterns: ['**/*.{js,css,html,svg,png,webp,ico,webmanifest,woff,woff2}'],
    // The Capacitor plugins' lazy chunks (named by NATIVE_CHUNK below). lib/native imports them
    // only inside its native branch, so a browser never loads one -- precaching them would make
    // every web install and update download ~20 KB of code that can never run there.
    // The YouTube embed page (public/embed/) is also left out: it is only useful online (it frames
    // YouTube), and it must reach the browser with its OWN route headers from
    // staticwebapp.config.json -- the one route that may be framed -- not as a precached copy.
    // assets/male-*.webp / female-*.webp are js-rich-body-highlighter's OWN default bodies. Its
    // code names them with new URL(..., import.meta.url), so Vite emits them, but the app always
    // passes its own (assets/body-*.webp, with the fitted heads) -- they are never requested.
    // exercise-images/ (the search thumbnails) and exercise-images-512/ (the player's big picture)
    // are cached as they are seen instead -- see the runtimeCaching entries below for why they must
    // not be in the install.
    globIgnores: ['**/native-*.js', 'embed/**', 'assets/male-*.webp', 'assets/female-*.webp', 'exercise-images/**', 'exercise-images-512/**', 'gallery/**'],
    navigateFallback: '/index.html',
    // Never hand app-shell HTML to API/health calls; let those hit the network (and fail cleanly
    // offline, which the app handles) instead of being answered with index.html. /embed/ is a
    // static page of its own, framed by the app, and must never be answered with the app shell.
    navigateFallbackDenylist: [/^\/api\//, /^\/actuator\//, /^\/config\.json$/, /^\/embed\//, /^\/gallery\//],
    runtimeCaching: [
      {
        // Runtime config: serve fresh when online so a changed apiUrl still updates, but fall back
        // to the last-known copy offline so the cold boot in main.jsx isn't blocked.
        //
        // networkTimeoutSeconds matters as much as the NetworkFirst choice itself: without it,
        // NetworkFirst waits for the network fetch to settle -- resolve OR reject -- before ever
        // trying the cache, with no bound of its own. A hard-offline device rejects fast and was
        // never at risk; a connection to this app's own static host that's merely SLOW rather than
        // outright failing (nothing else in the app watches for that -- reachabilityMonitor only
        // instruments /api/* calls) could leave this pending indefinitely, and main.jsx awaits
        // loadConfig() before createRoot().render() is ever called -- nothing paints until it
        // settles one way or the other. 5s matches config.js's own CONFIG_FETCH_TIMEOUT_MS, and is
        // comfortably inside boot-watchdog.js's GRACE_MS (7s). See
        // docs/incidents/2026-08-31-boot-white-screen-recurrence.md.
        urlPattern: ({ url }) => url.pathname === '/config.json',
        handler: 'NetworkFirst',
        options: { cacheName: 'runtime-config', expiration: { maxEntries: 1 }, networkTimeoutSeconds: 5 },
      },
      {
        // Exercise search's thumbnails (public/exercise-images/, ExerciseThumb.jsx): kept as they are
        // seen, the way a web app usually treats content images, NOT precached with the shell.
        // Precaching all 213 (~1.2 MB) made the install 249 files instead of 36 and took the worker
        // from ~0.3s to ~1.5s to become active on a local preview (measured 2026-11-29) -- longer
        // still on a phone -- and an install is all-or-nothing, so one picture failing on a weak
        // signal would have delayed the whole app's offline cold boot, not just the picture.
        //
        // Cost, accepted and on resilience.md's register: offline on the WEB, a picture this device
        // has never shown draws ExerciseThumb's dumbbell placeholder (its onError). The search list
        // loads pictures as they scroll into view, so ordinary use fills this. The App Store app has
        // every file on the device and is unaffected.
        //
        // CacheFirst: a cached picture never waits on the network. maxAgeSeconds is how a REDRAWN
        // picture (same key, same file name) reaches a device that already has the old one: within
        // 30 days. One that must show at once gets a new key in a migration instead.
        // maxEntries sits above the library's size (716 with library batch 3; it was 400, under it, until
        // Duet loop 4) so the library itself is never evicted.
        urlPattern: ({ url }) => url.pathname.startsWith('/exercise-images/'),
        handler: 'CacheFirst',
        options: {
          cacheName: 'exercise-images',
          expiration: { maxEntries: 900, maxAgeSeconds: 30 * 24 * 60 * 60, purgeOnQuotaError: true },
          cacheableResponse: { statuses: [200] },
        },
      },
      {
        // The player's big picture (public/exercise-images-512/, Duet loop 4): the same drawings at
        // 512px, ~20 KB each, 9 MB for the set -- far too much to precache, and only the routines a
        // person plays ever need them. Same rules as the thumbnails above, in a cache of its own so
        // one set never evicts the other. Offline, one never shown falls back to the 168px file and
        // then the dumbbell (ExerciseThumb's onError), the same register entry as the thumbnails.
        urlPattern: ({ url }) => url.pathname.startsWith('/exercise-images-512/'),
        handler: 'CacheFirst',
        options: {
          cacheName: 'exercise-images-512',
          expiration: { maxEntries: 900, maxAgeSeconds: 30 * 24 * 60 * 60, purgeOnQuotaError: true },
          cacheableResponse: { statuses: [200] },
        },
      },
      {
        // Creators' cover photos (components/covers), from Azure's storage: kept as they are seen, like the
        // drawings above, and with the same register entry. A changed photo or framing has a new address, so one
        // kept is never out of date. A second ask for a slow one (CoverPicture.jsx) is the same photo, whatever
        // follows the "?".
        urlPattern: ({ url }) => /^huddlephotos[a-z]+\.blob\.core\.windows\.net$/.test(url.hostname),
        handler: 'CacheFirst',
        options: {
          cacheName: 'cover-photos',
          matchOptions: { ignoreSearch: true },
          expiration: { maxEntries: 60, maxAgeSeconds: 90 * 24 * 60 * 60, purgeOnQuotaError: true },
          cacheableResponse: { statuses: [200] },
        },
      },
    ],
    // Do NOT cache /api responses -- the TanStack Query cache owns data; a second SW cache would
    // fight invalidation and serve stale reads.
  },
  devOptions: { enabled: false },
})

// A Capacitor plugin module: @capacitor/* except core (which the web genuinely runs), and the
// community @capgo/capacitor-* plugins. Either path separator.
const NATIVE_PLUGIN = /[\\/](@capacitor[\\/](?!core[\\/])|@capgo[\\/]capacitor-)/;

function appCommit() {
  const given = (process.env.APP_COMMIT || '').trim()
  if (given) return given.slice(0, 7)
  try {
    return execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || 'dev'
  } catch {
    return 'dev'
  }
}

// https://vite.dev/config/

export default defineConfig(({ mode }) => ({
  plugins: [react(), ...(isTest ? [] : [pwaPlugin(mode)])],
  // Stamped into the bundle at build time and attached to Contact Us submissions, so a bug report
  // says WHICH build it came from. There is no version in package.json worth reading (it is
  // "0.0.0") and no git SHA available here -- that would have to come from the deploy repo -- so
  // the build instant is the honest answer to "which deploy is this".
  //
  // The app build adds the store version: an App Store install can be months behind, so "which
  // release is this person on" matters more there than the build instant. The release workflow
  // passes the SAME NATIVE_APP_VERSION / NATIVE_BUILD_NUMBER to xcodebuild, so the value baked in
  // here is the one the App Store shows. Empty on the web.
  define: {
    __APP_BUILD__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ')),
    // The short commit, named in Help, App Settings and Contact Us (lib/appBuild.js#formatAppBuild).
    // CI sets APP_COMMIT (ci.yml: the PR's head commit, not the merge commit GitHub checks out;
    // mobile-release.yml: the commit released). Locally, the checkout's own; 'dev' under Vitest,
    // so the handbook export (helpExport.test.jsx) doesn't change with every commit.
    __APP_COMMIT__: JSON.stringify(isTest ? 'dev' : appCommit()),
    __APP_VERSION__: JSON.stringify(
      mode === 'native'
        ? `${process.env.NATIVE_APP_VERSION || '0.0.0'} (${process.env.NATIVE_BUILD_NUMBER || '0'})`
        : ''
    ),
  },
  // No explicit JSX runtime config needed: @vitejs/plugin-react sets the automatic runtime
  // itself (via its own internal oxc config) for dev, build, AND the Vitest transform alike --
  // which is what lets the app's components (and its tests) never import React. An earlier
  // esbuild.jsx:'automatic' override here predates plugin-react doing this and had gone
  // redundant; it now just collides with plugin-react's oxc config and prints a
  // "both esbuild and oxc options were set" warning on every run, so it's been dropped.
  //
  // Lazy chunks made only of Capacitor plugins get a `native-` prefix so the service worker can
  // leave them out of the web precache (globIgnores above). @capacitor/core is excluded from the
  // test: it is the one Capacitor package the web genuinely runs (isNativePlatform), and it lives
  // in the main chunk anyway. The community @capgo/capacitor-* plugins (today the Apple and Google
  // sign-in sheets) are plugins too; without them in the test their chunk would land in every web
  // install's precache.
  build: {
    rolldownOptions: {
      output: {
        // A chunk counts as native when it holds at least one plugin and nothing else but
        // `tslib`, the TypeScript helper the @capgo plugins import (it rode along in the sign-in
        // plugin's chunk and kept it out of `native-`, so the web precached 44 KB it can never run).
        // "At least one plugin" keeps an app chunk that merely uses tslib from being renamed.
        chunkFileNames: (chunk) =>
          chunk.moduleIds.some((id) => NATIVE_PLUGIN.test(id)) &&
          chunk.moduleIds.every((id) => NATIVE_PLUGIN.test(id) || /[\\/]node_modules[\\/]tslib[\\/]/.test(id))
            ? 'assets/native-[hash].js'
            : 'assets/[name]-[hash].js',
      },
    },
  },
  server: {
    port: FRONTEND_PORT,
    // Every interface (`vite --host`), so a phone on the tailnet can open it. That includes the LAN
    // and any other network this laptop is on: Windows Firewall's rule for node is what stands in
    // front of it. The API needs no second port: it is reached through the proxy below.
    host: true,
    allowedHosts: DEV_ALLOWED_HOSTS,
    proxy: devProxy
  },
  // `vite preview` serves the PRODUCTION build -- the only build that includes the service worker --
  // so it's how you exercise offline cold-load locally: `npm run build && npm run preview`. Kept on
  // the SAME port as `server` above (the only CORS-allowed origin for this worktree, per
  // CORS_ALLOWED_ORIGINS) with the same /api proxy target. Note: after preview testing, unregister
  // the service worker in DevTools before running `vite dev` again on this port, or the stale SW
  // will keep serving cached assets over the dev server.
  preview: {
    port: FRONTEND_PORT,
    proxy: devProxy
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/setupTests.js'
  }
}))
