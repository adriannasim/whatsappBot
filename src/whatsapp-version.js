const VERSION_URL = 'https://raw.githubusercontent.com/WhiskeySockets/Baileys/master/src/Defaults/baileys-version.json';
const MAX_RESPONSE_BYTES = 4096;

function unavailable() {
  return Object.assign(new Error('Could not fetch the supported WhatsApp Web version. Check network access and try again.'), {
    code: 'WHATSAPP_VERSION_UNAVAILABLE',
  });
}

// rc14's bundled Web version can be rejected with 405. Baileys maintains this
// legacy JSON endpoint for older clients (upstream PR #2990). Never silently
// fall back to the bundled version when discovery fails.
export async function fetchWhatsAppVersion({ fetchImpl = fetch, timeoutMs = 10_000 } = {}) {
  if (typeof fetchImpl !== 'function') throw new TypeError('fetchImpl must be a function');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) throw new TypeError('timeoutMs must be a positive integer');
  const controller = new AbortController();
  let reader;
  let timeout;
  const deadline = new Promise((_, reject) => {
    timeout = setTimeout(() => { controller.abort(); reject(unavailable()); }, timeoutMs);
  });
  try {
    return await Promise.race([
      (async () => {
        const response = await fetchImpl(VERSION_URL, {
          method: 'GET', headers: { Accept: 'application/json' }, signal: controller.signal,
        });
        controller.signal.throwIfAborted();
        if (!response.ok || Number(response.headers?.get('content-length')) > MAX_RESPONSE_BYTES) throw unavailable();
        reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8', { fatal: true });
        let bytes = 0;
        let text = '';
        while (true) {
          const { done, value } = await reader.read();
          controller.signal.throwIfAborted();
          if (done) break;
          bytes += value.byteLength;
          if (bytes > MAX_RESPONSE_BYTES) throw unavailable();
          text += decoder.decode(value, { stream: true });
        }
        const { version } = JSON.parse(text + decoder.decode());
        if (!Array.isArray(version) || version.length !== 3
          || !version.every(value => Number.isSafeInteger(value) && value >= 0)
          || !version.some(value => value > 0)) throw unavailable();
        return Object.freeze([...version]);
      })(),
      deadline,
    ]);
  } catch {
    throw unavailable();
  } finally {
    clearTimeout(timeout);
    controller.abort();
    // Do not let an unresponsive body keep a timed-out request waiting here.
    try { reader?.cancel().catch(() => {}); } catch { /* Best-effort cleanup. */ }
  }
}
