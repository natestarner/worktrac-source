// Temporary: taps the page's buttons in a real Safari and prints what its voice did.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)); const ios = process.argv[2]; // a simulator's id, or nothing for this Mac
http.createServer((q, r) => { const f = path.join(HERE, q.url === '/' ? 'index.html' : path.basename(q.url)); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': f.endsWith('js') ? 'text/javascript' : 'text/html' }); r.end(fs.readFileSync(f)); }).listen(8792);
const port = ios ? 4446 : 4445; const d = spawn('safaridriver', ['-p', String(port)], { stdio: 'inherit' });
const wait = (ms) => new Promise((r) => setTimeout(r, ms)); await wait(2500);
const call = async (method, p, body) => { const r = await fetch(`http://localhost:${port}${p}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(240000) }); const j = await r.json(); if (j.value?.error) throw new Error(JSON.stringify(j.value).slice(0, 600)); return j.value; };
const caps = ios ? { browserName: 'Safari', platformName: 'iOS', 'safari:useSimulator': true, 'safari:deviceUDID': ios } : { browserName: 'Safari' };
let failed = 0;
try {
  for (const n of ['nogesture', 'bare', 'app', 'primed', 'primedbeep', 'interrupt', 'primedthentap', 'hush']) {
    try {
      const { sessionId: s, capabilities } = await call('POST', '/session', { capabilities: { alwaysMatch: caps } });
      const js = (script) => call('POST', `/session/${s}/execute/sync`, { script, args: [] });
      await call('POST', `/session/${s}/url`, { url: 'http://localhost:8792/' }); await wait(1500);
      if (n === 'nogesture') { console.log(JSON.stringify(capabilities)); console.log(await js('return navigator.userAgent + " audioSession " + navigator.audioSession?.type')); console.log((await js('return voices()')).join('\n')); await js('nogesture()'); }
      else { const el = await call('POST', `/session/${s}/element`, { using: 'css selector', value: `#${n}` }); await call('POST', `/session/${s}/element/${Object.values(el)[0]}/click`, {}); }
      await wait(7500); console.log(`== ${n}\n${(await js('return log')).join('\n')}`); await call('DELETE', `/session/${s}`); await wait(800);
    } catch (e) { failed += 1; console.log(`== ${n} FAILED ${e.message}`); }
  }
} finally { d.kill(); }
process.exit(failed ? 1 : 0);
