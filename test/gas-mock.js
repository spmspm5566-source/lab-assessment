/**
 * gas-mock.js — 在 Node 或瀏覽器模擬 Google Apps Script 服務（僅供本機測試）
 * 提供：SpreadsheetApp、PropertiesService、CacheService、LockService、Utilities、Session、Logger、DriveApp、UrlFetchApp
 * UrlFetchApp 的回應由 __mock.fetch.handler(url, opts) 決定（回傳 { code, body }，或丟出錯誤模擬斷線），請求記在 __mock.fetch.calls
 */
(function (root) {
  'use strict';

  // ---- 純 JS SHA-256（回傳帶正負號的位元組陣列，與 GAS 相同） ----
  function sha256Bytes(str) {
    const utf8 = unescape(encodeURIComponent(str));
    const bytes = [];
    for (let i = 0; i < utf8.length; i++) bytes.push(utf8.charCodeAt(i));
    const K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
    let H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    const l = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    for (let i = 7; i >= 0; i--) bytes.push(i >= 4 ? 0 : (l >>> (i * 8)) & 0xff);
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));
    for (let i = 0; i < bytes.length; i += 64) {
      const w = new Array(64);
      for (let t = 0; t < 16; t++) w[t] = (bytes[i + t * 4] << 24) | (bytes[i + t * 4 + 1] << 16) | (bytes[i + t * 4 + 2] << 8) | bytes[i + t * 4 + 3];
      for (let t = 16; t < 64; t++) {
        const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
        const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let t = 0; t < 64; t++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + K[t] + w[t]) | 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const mj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + mj) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H = H.map((v, k) => (v + [a, b, c, d, e, f, g, h][k]) | 0);
    }
    const out = [];
    H.forEach(v => { for (let s = 24; s >= 0; s -= 8) { const byte = (v >>> s) & 0xff; out.push(byte > 127 ? byte - 256 : byte); } });
    return out;
  }

  function uuid() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = Math.random() * 16 | 0;
      return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
    });
  }

  // ---- 試算表 ----
  function Sheet(name) { this.name = name; this.data = []; }
  Sheet.prototype = {
    getName() { return this.name; },
    getLastRow() { return this.data.length; },
    getDataRange() {
      const self = this;
      return { getValues() { return self.data.length ? self.data.map(r => r.slice()) : [['']]; } };
    },
    getRange(a, col, nr, nc) {
      const self = this;
      if (typeof a === 'string') return { setNumberFormat() { return this; } };
      return {
        setValues(vals) {
          for (let i = 0; i < (nr || 1); i++) {
            while (self.data.length < a + i) self.data.push([]);
            const row = self.data[a - 1 + i];
            for (let j = 0; j < (nc || 1); j++) row[col - 1 + j] = vals[i][j];
          }
          return this;
        },
        setFontWeight() { return this; },
        setNumberFormat() { return this; }
      };
    },
    appendRow(arr) { this.data.push(arr.map(v => String(v))); },
    deleteRow(r) { this.data.splice(r - 1, 1); },
    setFrozenRows() {}
  };

  const spreadsheets = {};
  function Spreadsheet(name) {
    this.id = 'SS_' + uuid(); this.name = name;
    this.sheets = [new Sheet('工作表1')];
    spreadsheets[this.id] = this;
  }
  Spreadsheet.prototype = {
    getId() { return this.id; },
    getUrl() { return 'https://mock/spreadsheets/' + this.id; },
    getSheetByName(n) { return this.sheets.find(s => s.name === n) || null; },
    insertSheet(n) { const s = new Sheet(n); this.sheets.push(s); return s; },
    getSheets() { return this.sheets.slice(); },
    deleteSheet(s) { this.sheets = this.sheets.filter(x => x !== s); }
  };

  // ---- 雲端硬碟（記憶體） ----
  const driveFiles = {}, driveFolders = {};
  function b64encode(bytes) {
    let bin = '';
    bytes.forEach(b => { bin += String.fromCharCode(b & 0xff); });
    return typeof btoa === 'function' ? btoa(bin) : Buffer.from(bin, 'binary').toString('base64');
  }
  function b64decode(str) {
    const bin = typeof atob === 'function' ? atob(str) : Buffer.from(str, 'base64').toString('binary');
    const out = [];
    for (let i = 0; i < bin.length; i++) { const c = bin.charCodeAt(i); out.push(c > 127 ? c - 256 : c); }
    return out;
  }
  function Blob(bytes, mime, name) { this.bytes = bytes; this.mime = mime; this.name = name; }
  Blob.prototype = {
    getBytes() { return this.bytes.slice(); },
    getContentType() { return this.mime; },
    getName() { return this.name; }
  };
  function File(blob, parent) { this.id = 'F_' + uuid(); this.blob = blob; this.parent = parent; this.trashed = false; driveFiles[this.id] = this; }
  File.prototype = {
    getId() { return this.id; },
    getName() { return this.blob.name; },
    getBlob() { return this.blob; },
    setTrashed(v) { this.trashed = !!v; return this; },
    isTrashed() { return this.trashed; }
  };
  function Folder(name, parent) { this.id = 'D_' + uuid(); this.name = name; this.parent = parent; driveFolders[this.id] = this; }
  Folder.prototype = {
    getId() { return this.id; },
    getName() { return this.name; },
    createFolder(n) { return new Folder(n, this); },
    getFoldersByName(n) {
      const list = Object.values(driveFolders).filter(f => f.parent === this && f.name === n);
      let i = 0;
      return { hasNext: () => i < list.length, next: () => list[i++] };
    },
    createFile(blob) { return new File(blob, this); }
  };
  const driveRoot = new Folder('我的雲端硬碟', null);

  const props = {};
  const cache = {};
  const logs = [];
  const sessionUser = { email: '' };
  const fetchState = { calls: [], handler: null };

  const mock = {
    SpreadsheetApp: {
      create(n) { return new Spreadsheet(n); },
      openById(id) { if (!spreadsheets[id]) throw new Error('No spreadsheet ' + id); return spreadsheets[id]; }
    },
    PropertiesService: {
      getScriptProperties() {
        return { getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); } };
      }
    },
    CacheService: {
      getScriptCache() {
        return {
          get: k => (k in cache ? cache[k] : null),
          put: (k, v) => { cache[k] = String(v); },
          remove: k => { delete cache[k]; }
        };
      }
    },
    LockService: { getScriptLock() { return { waitLock() {}, releaseLock() {} }; } },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      computeDigest: (alg, s) => sha256Bytes(s),
      getUuid: uuid,
      formatDate: d => d.toISOString().replace('T', ' ').slice(0, 19),
      base64Encode: b64encode,
      base64Decode: b64decode,
      newBlob: (bytes, mime, name) => new Blob(bytes, mime, name),
      sleep: ms => { fetchState.slept = (fetchState.slept || 0) + ms; }
    },
    UrlFetchApp: {
      fetch(url, opts) {
        fetchState.calls.push({ url, opts, body: opts && opts.payload ? JSON.parse(opts.payload) : null });
        if (!fetchState.handler) throw new Error('No fetch handler');
        const r = fetchState.handler(url, opts);
        const text = typeof r.body === 'string' ? r.body : JSON.stringify(r.body);
        return { getResponseCode: () => r.code, getContentText: () => text };
      }
    },
    DriveApp: {
      createFolder: n => driveRoot.createFolder(n),
      getFolderById(id) { if (!driveFolders[id]) throw new Error('No folder ' + id); return driveFolders[id]; },
      getFileById(id) { if (!driveFiles[id]) throw new Error('No file ' + id); return driveFiles[id]; }
    },
    Session: { getActiveUser() { return { getEmail: () => sessionUser.email }; } },
    Logger: { log: m => { logs.push(String(m)); } },
    __mock: { props, cache, logs, sessionUser, spreadsheets, sha256Bytes, driveFiles, driveFolders, fetch: fetchState }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = mock;
  else Object.assign(root, mock);
})(typeof window !== 'undefined' ? window : globalThis);
