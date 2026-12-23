import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const html = readFileSync('finder/index.html', 'utf8');
const appScript = html.match(/<script type="module">([\s\S]*?)<\/script>/);
assert.ok(appScript, 'Finder page must contain its application module');
assert.match(html, /<section id="v-finds">/, 'Discover must be the default screen');
assert.match(html, /<section id="v-check" hidden>/, 'Manual bike check must not be the landing screen');
assert.match(html, /distance == null \|\| x\.l\.distance <= 100/, 'Known listings outside the 100-mile radius must be filtered');
assert.match(html, /navigator\.serviceWorker\.register/, 'The app must register its offline service worker');
const syntax = spawnSync(process.execPath, ['--check', '--input-type=module'], { input: appScript[1], encoding: 'utf8' });
assert.equal(syntax.status, 0, syntax.stderr || 'Finder application module has invalid syntax');

for (const path of ['finder/manifest.webmanifest', 'manifest.webmanifest', 'finder/build.json', 'finder/config.json']) {
  JSON.parse(readFileSync(path, 'utf8'));
}
const manifest = JSON.parse(readFileSync('finder/manifest.webmanifest', 'utf8'));
assert.equal(manifest.name, 'MotoScout');
for (const icon of manifest.icons) {
  assert.ok(existsSync(resolve('finder', icon.src)), 'Missing PWA icon: ' + icon.src);
}
const build = JSON.parse(readFileSync('finder/build.json', 'utf8'));
assert.equal(String(build.build), build.version.replaceAll('.', ''), 'Build number must match the displayed version');
assert.match(html, new RegExp(`const BUILD_VERSION = '${build.version.replaceAll('.', '\\.')}'`), 'The app must carry the same version as build.json');

// Offline support: this file was once published empty, which quietly switched offline use off
const worker = readFileSync('sw.js', 'utf8');
assert.ok(worker.length > 500 && /addEventListener\('fetch'/.test(worker), 'sw.js must contain the offline code');
const swSyntax = spawnSync(process.execPath, ['--check', 'sw.js'], { encoding: 'utf8' });
assert.equal(swSyntax.status, 0, swSyntax.stderr || 'sw.js has invalid syntax');
for (const [, file] of worker.match(/FILES = \[([^\]]+)\]/)[1].matchAll(/'([^']+)'/g)) {
  if (file.endsWith('/') || file.endsWith('market.json')) continue; // market.json is written by the first scan
  assert.ok(existsSync(resolve(file)), 'sw.js lists a file that does not exist: ' + file);
}

// Every id the app looks up must exist, and older iPads can't load regular expressions with lookbehind
const ids = new Set([...html.matchAll(/\bid="([A-Za-z][\w-]*)"/g)].map(m => m[1]));
for (const [, id] of appScript[1].matchAll(/\$\('#([A-Za-z][\w-]*)'\)/g)) assert.ok(ids.has(id), 'The app looks for a missing element: #' + id);
for (const file of ['finder/index.html', 'finder/analyse.js']) assert.ok(!/\(\?<[=!]/.test(readFileSync(file, 'utf8')), file + ' uses a regular expression older iPads cannot run');

// This repository is public, so the saved adverts must not name private sellers (scanner.test.mjs covers each new scan)
if (existsSync('finder/data/seed-apify.json')) for (const l of JSON.parse(readFileSync('finder/data/seed-apify.json', 'utf8')).items || []) assert.ok(l.source === 'ebay' || l.seller === 'dealer' || !l.sellerName, 'seed-apify.json holds a private seller’s name');
console.log('MotoScout smoke checks passed.');
