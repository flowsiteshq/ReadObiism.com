import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const script = readFileSync(new URL('../assets/js/custom/read-along-20261214.js', import.meta.url), 'utf8');
const settle = () => new Promise(resolve => setImmediate(resolve));
const audioResponse = () => new Response('audio', { headers: { 'Content-Type': 'audio/mpeg', 'X-Narrator-Name': 'Test narrator' } });

function reader({ enabled = true, request = audioResponse, mobile = false } = {}) {
  const requests = [], spoken = [], controls = new Map();
  let media, observer;
  const get = selector => {
    if (!controls.has(selector)) controls.set(selector, { value: '1' });
    return controls.get(selector);
  };
  const paragraphs = ['First paragraph.', 'Second paragraph.', 'Last paragraph.'].map(textContent => ({
    textContent, scrollIntoView() {}, classList: new Set()
  }));
  const ui = { setAttribute() {}, querySelector: get, classList: { toggle() {} }, remove() {}, isConnected: true };
  const reading = {
    querySelectorAll: () => paragraphs, querySelector: () => ({after() {}}), closest: () => null,
    style: { setProperty() {}, removeProperty() {} }
  };
  const window = {
    addEventListener() {}, removeEventListener() {},
    speechSynthesis: { getVoices: () => [], speak: s => spoken.push(s), cancel() {}, pause() {}, resume() {} },
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } }
  };
  vm.runInNewContext(script, {
    window, document: {createElement: () => ui}, navigator: { userActivation: { isActive: mobile } },
    matchMedia: () => ({matches: true}), URL, AbortController,
    SpeechSynthesisUtterance: window.SpeechSynthesisUtterance,
    MutationObserver: class { constructor(cb) {observer = cb;} observe() {} disconnect() {} },
    Audio: class {
      constructor() { media = this; }
      async play() { this.paused = false; }
      pause() { this.paused = true; }
      removeAttribute() { this.src = ''; }
      load() {}
    }
  });
  // Model DOMTokenList with a set to make highlight assertions readable.
  for (const p of paragraphs) p.classList.remove = p.classList.delete;
  window.OBI_READ_ALONG.mount({
    reading, enabled, sectionId: 'one', sessionId: 'paid', deviceToken: 'device',
    apiFetch: async (path, options) => {
      requests.push({ path, body: JSON.parse(options.body), signal: options.signal });
      return request();
    }
  });
  return {
    media, requests, spoken, paragraphs, controls, speed: get('select'),
    click: name => get('[data-' + name + ']').onclick(),
    status: () => get('[role=status]').textContent,
    revoke() { ui.isConnected = false; observer(); }
  };
}

test('standard readers get no playback controls or requests', () => {
  const r = reader({ enabled: false });
  assert.equal(r.controls.has('[data-play]'), false);
  assert.equal(r.requests.length, 0);
});

test('play, pause, speed, skip, advance and revocation preserve the licensed paragraph', async () => {
  const r = reader();
  assert.equal(r.requests.length, 0);
  r.click('play');
  await settle();
  assert.deepEqual(r.requests[0].body, {session_id: 'paid', device_token: 'device', section_id: 'one', paragraph_index: 0});
  assert.equal(r.requests[0].path, '/api/narration');
  assert.match(r.status(), /Test narrator/);
  assert.match(r.media.src, /^blob:/);
  assert.ok(r.paragraphs[0].classList.has('read-along-active'));
  r.click('play');
  assert.ok(r.media.paused);
  r.speed.value = '1.5';
  r.speed.onchange();
  r.click('play');
  assert.equal(r.media.playbackRate, 1.5);
  assert.equal(r.media.paused, false);
  assert.equal(r.requests.length, 1);
  const stale = r.media.onended;
  r.click('next');
  await settle();
  stale();
  assert.equal(r.requests.length, 2);
  assert.ok(r.paragraphs[1].classList.has('read-along-active'));
  r.media.onended();
  await settle();
  assert.equal(r.requests[2].body.paragraph_index, 2);
  r.revoke();
  assert.ok(r.media.paused);
  assert.equal(r.media.src, '');
  assert.ok(r.paragraphs.every(p => !p.classList.size));
});

test('mobile gesture primes one audio element, pausing a pending request reuses its result', async () => {
  const pending = Promise.withResolvers();
  const r = reader({mobile: true, request: () => pending.promise});
  r.click('play');
  assert.match(r.media.src, /^data:audio\/wav/);
  r.click('play');
  pending.resolve(audioResponse());
  await settle();
  assert.ok(r.media.paused);
  r.click('play');
  assert.equal(r.media.paused, false);
  assert.equal(r.requests.length, 1);
  r.click('stop');
  assert.ok(r.requests[0].signal.aborted);
});

test('denied access never invokes device speech', async () => {
  for (const status of [401, 403]) {
    const r = reader({request: () => new Response('', {status})});
    r.click('play');
    await settle();
    assert.match(r.status(), /access has ended/);
    assert.equal(r.spoken.length, 0);
  }
});

test('one fallback for a failed decode and a fresh narrator attempt after Stop', async () => {
  const r = reader();
  r.media.play = async () => { r.media.onerror(); throw Error('unsupported'); };
  r.click('play');
  await settle();
  assert.equal(r.spoken.length, 1);
  assert.match(r.status(), /Device voice/);
  r.spoken[0].onend();
  assert.equal(r.spoken[1].text, 'Second paragraph.');
  assert.equal(r.requests.length, 1);
  r.click('stop');
  r.media.play = async () => {};
  r.click('play');
  await settle();
  assert.equal(r.requests.length, 2);
  assert.match(r.status(), /Test narrator/);
  r.click('stop');
});

test('blocked autoplay offers a direct resume without a second request or a voice switch', async () => {
  const r = reader();
  r.media.play = async () => { throw new DOMException('Gesture required', 'NotAllowedError'); };
  r.click('play');
  await settle();
  assert.match(r.status(), /Tap Resume/);
  r.media.play = async () => { r.media.paused = false; };
  r.click('play');
  assert.equal(r.requests.length, 1);
  assert.equal(r.spoken.length, 0);
  assert.equal(r.media.paused, false);
  r.click('stop');
});

test('a cached narrator paragraph follows a device fallback even during a generation outage', async () => {
  const unavailable = new Response('', { status: 503, headers: { 'X-Narration-Cache': 'enabled' } });
  const responses = [unavailable, audioResponse()];
  const r = reader({ request: () => responses.shift() });
  r.click('play');
  await settle();
  assert.equal(r.spoken.length, 1);
  r.spoken[0].onend();
  await settle();
  assert.equal(r.requests.length, 2);
  assert.equal(r.requests[1].body.paragraph_index, 1);
  assert.match(r.status(), /Test narrator/);
  assert.equal(r.spoken.length, 1);
  r.click('stop');
});
