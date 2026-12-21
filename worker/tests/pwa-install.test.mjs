import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(dirname(dirname(fileURLToPath(import.meta.url)))));

function pngDimensions(file) {
  const bytes = readFileSync(join(root, file));
  assert.ok(bytes.length > 24, `${file} should be a readable PNG`);
  assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], `${file} should have a PNG signature`);
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  return [width, height];
}

test('reader PWA manifest has Android-ready any and maskable icons', () => {
  const manifest = JSON.parse(readFileSync(join(root, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.id, '/reader');
  assert.equal(manifest.start_url, '/reader');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.name, 'OBI-ISM Reader');
  assert.equal(manifest.short_name, 'OBI-ISM');

  const icons = manifest.icons || [];
  const findIcon = (size, purpose) => icons.find((icon) => icon.sizes === `${size}x${size}` && icon.type === 'image/png' && icon.purpose.split(/\s+/).includes(purpose));
  for (const [size, purpose] of [[192, 'any'], [512, 'any'], [512, 'maskable']]) {
    const icon = findIcon(size, purpose);
    assert.ok(icon, `missing ${size}x${size} ${purpose} icon`);
    assert.ok(icon.src.startsWith('/'), 'icon URLs should be absolute so clean reader aliases resolve them');
    assert.ok(existsSync(join(root, icon.src.slice(1))), `${icon.src} should exist`);
    assert.deepEqual(pngDimensions(icon.src.slice(1)), [size, size], `${icon.src} dimensions should match the manifest`);
  }
});

test('reader page registers the shared install helper and fresh service worker', () => {
  const html = readFileSync(join(root, 'reader.html'), 'utf8');
  assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest">/);
  const pwaScript = html.indexOf('/assets/js/custom/pwa-install-20261221.js?v=');
  const readerScript = html.indexOf('reader-simple-transfer-20261212.js?v=');
  assert.ok(pwaScript > 0 && readerScript > 0 && pwaScript < readerScript, 'install helper should load early on the reader page');
  assert.doesNotMatch(html, /pwa-install-20261221\.js\?v=202610/);

  const client = readFileSync(join(root, 'assets/js/custom/pwa-install-20261221.js'), 'utf8');
  assert.match(client, /addEventListener\('beforeinstallprompt'/);
  assert.match(client, /event\.preventDefault\(\)/);
  assert.match(client, /event\.prompt\(\)/);
  assert.match(client, /serviceWorker\.register\('\/sw\.js', \{ scope: '\/', updateViaCache: 'none' \}\)/);
  assert.match(client, /intent:\/\/readobiism\.com\/reader#Intent;scheme=https;package=com\.android\.chrome/);
  assert.match(client, /OPEN IN CHROME/);

  const reader = readFileSync(join(root, 'assets/js/custom/reader-simple-transfer-20261212.js'), 'utf8');
  assert.doesNotMatch(reader, /beforeinstallprompt/, 'reader should not duplicate the install prompt listener');
  assert.match(reader, /window\.OBI_PWA\?\.refreshInstallUI\?\.\(\)/);
});

test('service worker keeps manifest fresh and includes the maskable icon', () => {
  const sw = readFileSync(join(root, 'sw.js'), 'utf8');
  assert.match(sw, /obi-ism-static-v4/);
  assert.match(sw, /'\/icon-maskable-512\.png'/);
  assert.match(sw, /url\.pathname === '\/manifest\.webmanifest'/);
  assert.match(sw, /self\.addEventListener\('fetch'/);
  assert.match(sw, /url\.pathname\.startsWith\('\/api\/'\)\) return;/);
  assert.match(sw, /request\.mode === 'navigate'\) return;/);
});
