/* 수업관리 — PIN 암호화 (Web Crypto: PBKDF2-SHA256 + AES-GCM) */
(function () {
  const CC = (window.CC = window.CC || {});
  const ITER = 150000;
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  function toB64(buf) {
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  }

  function fromB64(s) {
    const bin = atob(String(s || ''));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function toB64Url(bytes) {
    return toB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function fromB64Url(s) {
    let t = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
    while (t.length % 4) t += '=';
    return fromB64(t);
  }

  async function sha256Hex(text) {
    const h = await crypto.subtle.digest('SHA-256', enc.encode(text));
    return Array.from(new Uint8Array(h)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }

  function randomSaltB64() {
    return toB64(crypto.getRandomValues(new Uint8Array(16)));
  }

  async function deriveKey(pin, saltB64, iter) {
    const base = await crypto.subtle.importKey('raw', enc.encode(String(pin)), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: fromB64(saltB64), iterations: iter || ITER, hash: 'SHA-256' },
      base,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function pinHashOf(pin) { return sha256Hex('cc-pin:' + pin); }

  // 세션: PIN + salt → { pin, salt, key, pinHash }
  async function makeSession(pin, saltB64) {
    const salt = saltB64 || randomSaltB64();
    const key = await deriveKey(pin, salt);
    const pinHash = await pinHashOf(pin);
    return { pin: String(pin), salt: salt, key: key, pinHash: pinHash };
  }

  async function encryptWith(session, state) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, session.key, enc.encode(JSON.stringify(state)));
    return {
      v: 1, alg: 'AES-GCM', kdf: 'PBKDF2-SHA256', iter: ITER,
      salt: session.salt, iv: toB64(iv), pinHash: session.pinHash, ct: toB64(ct)
    };
  }

  async function decryptWith(session, env) {
    const iv = fromB64(env.iv);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv }, session.key, fromB64(env.ct));
    return JSON.parse(dec.decode(plain));
  }

  function parseEnv(blob) {
    try {
      const e = typeof blob === 'string' ? JSON.parse(blob) : blob;
      if (e && e.v === 1 && e.ct && e.iv && e.salt) return e;
    } catch (_) {}
    return null;
  }

  async function gzipToB64Url(text) {
    const bytes = enc.encode(text);
    if (typeof CompressionStream === 'undefined') return null;
    try {
      const cs = new CompressionStream('gzip');
      const writer = cs.writable.getWriter();
      writer.write(bytes);
      writer.close();
      const buf = await new Response(cs.readable).arrayBuffer();
      return toB64Url(new Uint8Array(buf));
    } catch (_) { return null; }
  }

  async function gunzipFromB64Url(b64) {
    const bytes = fromB64Url(b64);
    if (typeof DecompressionStream === 'undefined') throw new Error('no-decompress');
    const ds = new DecompressionStream('gzip');
    const writer = ds.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const buf = await new Response(ds.readable).arrayBuffer();
    return dec.decode(buf);
  }

  CC.crypto = {
    ITER, toB64, fromB64, toB64Url, fromB64Url, sha256Hex, deriveKey, pinHashOf, makeSession,
    encryptWith, decryptWith, parseEnv, gzipToB64Url, gunzipFromB64Url, enc, dec
  };
})();
