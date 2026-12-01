// Anonymous page counts for huddle.fitness: one beacon per page opened, which adds one to that
// page's count for the day (POST /public/page-views on the API; PageViewController). Sent: which page,
// and the site that linked here if it was another one. Not sent, and not kept: anything about the
// visitor. No cookie, no storage, no id. The privacy policy says so.
//
// The API's address comes from the page's own __APP_ORIGIN__ (filled per environment at deploy, see
// docs/marketing-site.md), read off this script tag: the app lives at app.<domain> and its API at
// api.<domain>. Anywhere else (a local preview, where the app is on localhost) the app's own origin is
// used, whose dev server forwards /public to the backend.
//
// A text/plain beacon needs no CORS preflight and reads no response, so the marketing origin needs no
// CORS grant. If the browser won't queue it, the page simply isn't counted.
(function () {
  try {
    var script = document.currentScript;
    var appOrigin = script && script.getAttribute('data-app-origin');
    if (!appOrigin || appOrigin.indexOf('__') === 0 || !navigator.sendBeacon) return;
    var app = new URL(appOrigin);
    var apiHost = app.hostname.indexOf('app.') === 0 ? 'api.' + app.hostname.slice(4) : app.host;
    var endpoint = app.protocol + '//' + apiHost + '/public/page-views';

    // The 404 page is served at whatever URL was asked for, so it names itself.
    var page = script.getAttribute('data-page') || location.pathname;

    // Only another site counts as a referrer: a click from one of our own pages, or from the app,
    // would only say people move around.
    var referrer = '';
    if (document.referrer) {
      var from = new URL(document.referrer);
      if (from.host !== location.host && from.host !== app.host) referrer = from.origin;
    }

    navigator.sendBeacon(endpoint, JSON.stringify({ source: 'MARKETING', page: page, referrer: referrer }));
  } catch (e) {
    // A count is never worth an error on the page.
  }
})();
