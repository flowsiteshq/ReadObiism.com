import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('bulk confirmation presents each short code with simple copy and WhatsApp sharing', async () => {
  const html = await read('bulk-confirmation.html');
  const script = await read('assets/js/custom/bulk-confirmation-share-20261211.js');
  const style = await read('assets/css/custom/bulk-confirmation-individual-codes-20261213.css');

  assert.match(html, /bulk-confirmation-individual-codes-20261213\.js/);
  assert.match(html, /bulk-confirmation-individual-codes-20261213\.css/);
  assert.match(html, /individual-code-list/);
  assert.match(script, /data\.individual_codes/);
  assert.match(script, /textContent = "COPY"/);
  assert.match(script, /textContent = "WHATSAPP"/);
  assert.match(script, /wa\.me/);
  assert.match(style, /individual-code-row/);
});
