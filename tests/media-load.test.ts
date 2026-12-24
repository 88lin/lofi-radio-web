import assert from 'node:assert/strict';
import test from 'node:test';
import { waitForMediaReady } from '../src/lib/media-load';

class MediaStub extends EventTarget {
  readyState = 0;
  currentTime = 0;
  ranges: [number, number][] = [];
  get buffered() {
    return {
      length: this.ranges.length,
      start: (i: number) => this.ranges[i][0],
      end: (i: number) => this.ranges[i][1],
    };
  }
  listeners = new Set<EventListenerOrEventListenerObject>();
  override addEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: AddEventListenerOptions) {
    this.listeners.add(listener);
    super.addEventListener(type, listener, options);
  }
  override removeEventListener(type: string, listener: EventListenerOrEventListenerObject) {
    this.listeners.delete(listener);
    super.removeEventListener(type, listener);
  }
}

test('startup waits for continuous audio ahead of the playhead, ignoring gaps and past data', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const media = new MediaStub();
  media.currentTime = 12;
  media.ranges = [[0, 13], [15, 21]];
  const pending = waitForMediaReady(media as unknown as HTMLMediaElement, new AbortController().signal, 1000, 4);
  media.readyState = 3;
  media.dispatchEvent(new Event('canplay'));
  assert.equal(await Promise.race([pending, Promise.resolve('waiting')]), 'waiting');

  media.ranges = [[0, 16]];
  t.mock.timers.tick(500);
  assert.equal(await pending, true);
  assert.equal(media.listeners.size, 0);
});

test('a playable HLS range with a small initial timestamp offset starts without timing out', async () => {
  const media = new MediaStub();
  media.readyState = 4;
  media.ranges = [[0.08, 5.01]];
  assert.equal(await waitForMediaReady(media as unknown as HTMLMediaElement, new AbortController().signal, 10, 4), true);
});

test('native playback can start when the browser exposes no buffered ranges', async () => {
  const media = new MediaStub();
  media.readyState = 3;
  assert.equal(await waitForMediaReady(media as unknown as HTMLMediaElement, new AbortController().signal, 10, 2), true);
});

for (const event of ['abort', 'error', 'timeout']) {
  test(`a short startup buffer stops waiting on ${event} even after canplay`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
    const media = new MediaStub();
    media.readyState = 3;
    media.ranges = [[0, 0.5]];
    const controller = new AbortController();
    const pending = waitForMediaReady(media as unknown as HTMLMediaElement, controller.signal, 1000, 2);
    if (event === 'abort') controller.abort();
    if (event === 'error') media.dispatchEvent(new Event('error'));
    if (event === 'timeout') t.mock.timers.tick(1000);
    assert.equal(await pending, false);
    assert.equal(media.listeners.size, 0);
  });
}

test('cancelling native media initialization resolves immediately and removes old listeners', async () => {
  const media = new MediaStub();
  const controller = new AbortController();
  const pending = waitForMediaReady(media as unknown as HTMLMediaElement, controller.signal, 10000);
  controller.abort();
  assert.equal(await pending, false);
  assert.equal(media.listeners.size, 0);
  // A late canplay must not revive the aborted operation.
  media.dispatchEvent(new Event('canplay'));
});

for (const event of ['canplay', 'error', 'timeout']) {
  test(`native initialization cleans listeners after ${event}`, async () => {
    const media = new MediaStub();
    const pending = waitForMediaReady(media as unknown as HTMLMediaElement, new AbortController().signal, 10);
    if (event === 'canplay') media.readyState = 3;
    if (event !== 'timeout') media.dispatchEvent(new Event(event));
    assert.equal(await pending, event === 'canplay');
    assert.equal(media.listeners.size, 0);
  });
}
