function hasBufferAhead(media: HTMLMediaElement, seconds: number): boolean {
  if (!seconds) return true;
  const { buffered, currentTime } = media;
  // Some native players report canplay without exposing buffered ranges.
  if (!buffered.length) return true;
  for (let i = 0; i < buffered.length; i++) {
    const start = buffered.start(i);
    // Bilibili fMP4 can start around 80 ms even when currentTime is zero.
    if (start > currentTime + 0.1) return false;
    if (buffered.end(i) >= currentTime) return buffered.end(i) - Math.max(start, currentTime) >= seconds;
  }
  return false;
}

/** A single deadline covers both canplay and any extra startup buffer. */
export function waitForMediaReady(
  media: HTMLMediaElement,
  signal: AbortSignal,
  timeoutMs: number,
  bufferSeconds = 0,
): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  const isReady = () => media.readyState >= 3 && hasBufferAhead(media, bufferSeconds);
  if (isReady()) return Promise.resolve(true);
  return new Promise(resolve => {
    const finish = (ready: boolean) => {
      clearTimeout(timer);
      clearInterval(poll);
      media.removeEventListener('canplay', check);
      media.removeEventListener('error', onError);
      signal.removeEventListener('abort', onError);
      resolve(ready);
    };
    const check = () => {
      if (isReady()) finish(true);
    };
    const onError = () => finish(false);
    const timer = setTimeout(onError, timeoutMs);
    // MediaSource appends don't reliably emit a native progress event.
    const poll = bufferSeconds ? setInterval(check, 100) : undefined;
    media.addEventListener('canplay', check);
    media.addEventListener('error', onError);
    signal.addEventListener('abort', onError, { once: true });
  });
}
