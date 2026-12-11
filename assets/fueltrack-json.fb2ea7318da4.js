/* Native, bounded lossless history transport. No external decoder or scripts. */
(function(global) {
  'use strict';
  async function readResponse(response, compression) {
    if (!response.ok) throw new Error('History unavailable');
    if (compression == null) return response.json();
    if (compression !== 'gzip' || typeof DecompressionStream !== 'function' || !response.body) throw new Error('Unsupported history compression');
    const reader = response.body.pipeThrough(new DecompressionStream('gzip')).getReader();
    const decoder = new TextDecoder('utf-8', {fatal:true});
    const parts = [];
    let bytes = 0;
    try {
      while (true) {
        const {value, done} = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 16000000) throw new Error('Decoded history exceeds size limit');
        parts.push(decoder.decode(value, {stream:true}));
      }
      parts.push(decoder.decode());
      return JSON.parse(parts.join(''));
    } finally {
      await reader.cancel().catch(()=>{});
      reader.releaseLock();
    }
  }
  const api = {readResponse};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.FuelTrackJSON = api;
})(typeof window === 'undefined' ? globalThis : window);
