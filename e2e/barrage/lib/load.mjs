// Helpers for the suites that put many people on the backend at once.
import { gzipSync } from 'node:zlib';
import { Mismatch } from './device.mjs';
import { sleep } from './config.mjs';

export const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
export const p95 = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.max(0, Math.ceil(s.length * 0.95) - 1)] : null; };

// What a phone downloads for an answer: the server compresses it, and fetch has already undone that. A new
// field that is empty on every set adds hundreds of KB to the text and next to nothing to this.
export const downloadKb = (r) => gzipSync(JSON.stringify(r.body)).length / 1024;

// What the app does with a request (frontend api/client.js, lib/queryClient.js): gives up on it after 15
// seconds, and tries a read twice more. The server keeps working on what the phone gave up on.
export const APP_TIMEOUT = { timeoutMs: 15000 };
export const APP_TRIES = 3;

export class Overloaded extends Error {}

// Stops the whole run when the backend stops answering anyone: 25 failures in a row, across everything a
// suite is doing. One slow request, or a few 503s under contention, never trips it.
export class Breaker {
  constructor(limit = 25) { this.limit = limit; this.inARow = 0; }

  saw(ok, what) {
    this.inARow = ok ? 0 : this.inARow + 1;
    if (this.inARow >= this.limit) throw new Overloaded(`stopped: ${this.inARow} requests in a row failed (last: ${what})`);
  }
}

// A read, tried as the app tries it. `send` throws when it failed. Resolves { ok, tries, error }.
export async function readLikeTheApp(send, breaker) {
  let error;
  for (let attempt = 1; attempt <= APP_TRIES; attempt += 1) {
    try { const value = await send(); breaker.saw(true); return { ok: true, tries: attempt, value }; } catch (e) {
      if (e instanceof Mismatch) throw e;
      error = e.message;
      breaker.saw(false, error);
    }
    if (attempt < APP_TRIES) await sleep(1000 * 2 ** (attempt - 1));
  }
  return { ok: false, tries: APP_TRIES, error };
}

// A durable write, as the outbox replays it: the same body, with its idempotency key, until it is
// answered. Resolves the answer with the time the person's phone spent on it.
export async function writeLikeTheOutbox(api, method, path, body, breaker) {
  const started = performance.now();
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const r = await api.req(method, path, body, APP_TIMEOUT);
    if (r.status >= 200 && r.status < 300) { breaker.saw(true); return { ...r, ms: performance.now() - started, tries: attempt + 1 }; }
    breaker.saw(false, `${method} ${path} -> ${r.status}`);
    if (r.status >= 400 && r.status < 500 && r.status !== 429) throw new Error(`${method} ${path} -> ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
    await sleep(Math.min(1000 * 2 ** attempt, 8000));
  }
  throw new Error(`${method} ${path}: no answer after 8 tries`);
}
