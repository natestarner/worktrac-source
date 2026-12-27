# Fixing 2.4 while `main` holds 2.5

This file lives only on `claude/release-2.4`. Production runs 2.4 (source `def3e2f8`), and the App Store build is
2.4.0 (97), from `b625783b`: the same code plus one Watch fix. This branch starts at `b625783b`.

Two branches, one name: `claude/release-2.4` here holds the code. The one in `worktrac-deploy` starts at `production`
and holds the built files. A push to either deploys nothing.

## Before you start

- **No migration.** 2.5 already uses V182 onward, so a new one here would clash with it. A fix that needs one waits
  for 2.5.
- Lower runs 2.5, so a 2.4 fix can't be tried there. Test it on a local stack, on a database at V181.
- Make the same fix in 2.5 as well, unless it is there already.
- A production deploy, an App Store build and a submission each need Nate's own yes.

## Server and web app

1. Branch from `claude/release-2.4` and open a pull request into it. The full CI runs, as it does for `main`.
2. Merge it. CI pushes the server image, tagged with the short commit, and commits that tag and both built sites to
   `claude/release-2.4` in `worktrac-deploy`.
3. Check first that nothing newer is on `production` there: merge `production` into the branch if there is.
4. With Nate's yes, open a pull request from that branch into `production`, and merge it. This is the exception to
   "production only by promotion from `lower`", because lower holds 2.5.
5. Going back is the previous tag and builds, from the merge before. The database stays at V181.

## iPhone and Watch app

1. Nate allows the branch once, in this repo on GitHub: Settings, Environments, `mobile-production`, Deployment branches
   and tags, add `claude/release-2.4`. Without that the build is refused.
2. Run "Release mobile app" from `claude/release-2.4`: environment `production`, lane `beta`, and the next version,
   such as 2.4.1. Nate approves it in GitHub, as always. Build numbers go on counting across branches.
3. The signed-in phone tests in that run use lower, which is on 2.5. They don't block the upload.

## When 2.5 is in production

Delete both branches, and take `claude/release-2.4` off the `mobile-production` environment again.
