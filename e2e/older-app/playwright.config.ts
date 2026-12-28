import base from '../playwright.config';

// An older App Store version's app against today's server. scripts/older-app.sh copies this folder into that
// version's checkout, so `base`, the specs and their helpers are the older version's own.
//
// Left out: the real email (it needs the email service), what the deployed site's own headers say, and the
// email templates (they are the server's, and only the version's frontend/ and e2e/ are unpacked).
export default {
  ...base,
  testDir: '..',
  testMatch: ['tests/**/*.spec.ts', 'older-app/**/*.spec.ts'],
  testIgnore: [
    '**/offline-durability.spec.ts',
    '**/live-email-canary.spec.ts',
    '**/search-indexing.spec.ts',
    '**/emails-fit-a-phone.spec.ts',
  ],
  globalTeardown: '../tests/support/globalTeardown.ts',
  use: {
    ...base.use,
    // A machine with its own Chromium, such as a cloud session, names it here.
    launchOptions: { executablePath: process.env.E2E_CHROMIUM || undefined },
  },
};
