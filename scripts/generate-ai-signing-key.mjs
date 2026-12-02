#!/usr/bin/env node
// Generates the AI connector's signing key (docs/architecture/ai-connector.md, "Running it"): a
// private P-256 JWK, written to STDOUT only, so it can be piped straight into a GitHub secret and
// never lands on disk or on screen:
//
//   node scripts/generate-ai-signing-key.mjs lower | gh secret set AI_CONNECT_SIGNING_KEY_LOWER -R <owner>/worktrac-deploy
//
// The argument only labels the key id ("huddle-ai-lower-2026-12-01"), which makes a token's
// origin readable in its header. Each environment gets its OWN key: a lower token must never
// verify against production.
import { generateKeyPairSync } from 'node:crypto';

const environment = (process.argv[2] || 'env').replace(/[^a-z0-9-]/gi, '');
const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const jwk = privateKey.export({ format: 'jwk' });
jwk.kid = `huddle-ai-${environment}-${new Date().toISOString().slice(0, 10)}`;
process.stdout.write(JSON.stringify(jwk));
