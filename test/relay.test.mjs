// 中繼站（relay/Relay.gs）和 Edge Function（relay.ts）的簽章互通測試：用 Node 模擬 Apps Script 的 Utilities／Drive。
// 執行：node test/relay.test.mjs
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { sign, verify } from '../../數位差異化教學系統/新版/supabase/functions/lab/relay.ts';

const SECRET = 'abc123';
const toSigned = buf => Array.from(buf, b => (b > 127 ? b - 256 : b));   // Apps Script 的 byte[] 是有號數
const drive = {}; let seq = 0, folders = 0;
const folder = name => ({
  name, kids: {},
  getFoldersByName(n) { const f = this.kids[n]; return { hasNext: () => !!f, next: () => f }; },
  createFolder(n) { folders++; return (this.kids[n] = folder(n)); },
  createFile(b) { const id = 'F' + ++seq; drive[id] = { ...b, parent: this.name }; return { getId: () => id }; },
  getId: () => 'ROOT', getUrl: () => 'https://drive/root',
});
const root = folder('root');
const props = { RELAY_SECRET: SECRET };
const cache = {};
const sandbox = {
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
  CacheService: { getScriptCache: () => ({ get: k => cache[k] ?? null, put: (k, v) => { cache[k] = v; } }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  DriveApp: {
    getFolderById: () => root, createFolder: () => root,
    getFileById: id => ({ getBlob: () => ({ getContentType: () => drive[id].mime, getBytes: () => drive[id].bytes }), setTrashed: v => { drive[id].trashed = v; } }),
  },
  Utilities: {
    Charset: { UTF_8: 'utf8' },
    computeHmacSha256Signature: (msg, key) => toSigned(crypto.createHmac('sha256', key).update(msg, 'utf8').digest()),
    base64EncodeWebSafe: bytes => Buffer.from(bytes.map(b => b & 0xff)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
    base64DecodeWebSafe: s => toSigned(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64')),
    base64Decode: s => toSigned(Buffer.from(s, 'base64')),
    base64Encode: bytes => Buffer.from(bytes.map(b => b & 0xff)).toString('base64'),
    newBlob: (data, mime, name) => {
      const bytes = typeof data === 'string' ? toSigned(Buffer.from(data, 'utf8')) : data;
      return { bytes, mime, name, getBytes: () => bytes, getContentType: () => mime, getDataAsString: () => Buffer.from(bytes.map(b => b & 0xff)).toString('utf8') };
    },
    getUuid: () => crypto.randomUUID(),
  },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ setMimeType: () => ({ body: JSON.parse(s) }) }) },
  Logger: { log() {} },
};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(new URL('../relay/Relay.gs', import.meta.url), 'utf8'), sandbox);
const post = body => sandbox.doPost({ postData: { contents: JSON.stringify(body) } }).body;

let n = 0;
const test = async (name, fn) => { await fn(); n++; console.log('✓', name); };

await test('put：Edge 簽的憑證中繼站認得，存到 實驗/學校/班級，收據 Edge 驗得過（中文檔名）', async () => {
  const ticket = await sign(SECRET, { op: 'put', t: 'T1', n: 2, exp: Date.now() + 60000, max: 100, path: ['物體受熱', '測試國中', '810'], names: ['810_1_陳小明_步驟4_第1次_1', '810_1_陳小明_步驟4_第1次_2'] });
  const r = post({ op: 'put', ticket, files: [{ mime: 'image/jpeg', data: 'AAAA' }, { mime: 'image/png', data: 'BBBB' }] });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.files.map(f => f.mime), ['image/jpeg', 'image/png']);
  assert.equal(drive[r.files[0].id].name, '810_1_陳小明_步驟4_第1次_1.jpg');
  assert.equal(drive[r.files[1].id].name.endsWith('.png'), true);
  assert.ok(root.kids['物體受熱'].kids['測試國中'].kids['810']);
  const rc = await verify(SECRET, r.receipt);
  assert.deepEqual(rc, { t: 'T1', files: r.files });
  // 同一張憑證不能再用
  assert.match(post({ op: 'put', ticket, files: [{ mime: 'image/jpeg', data: 'AAAA' }, { mime: 'image/jpeg', data: 'AAAA' }] }).error, /用過/);
});

await test('put：過期、偽造、張數不對、格式不對、太大都擋', async () => {
  const mk = p => sign(SECRET, { op: 'put', t: 'T' + Math.random(), n: 1, exp: Date.now() + 60000, max: 4, path: ['a'], names: ['x'], ...p });
  assert.match(post({ op: 'put', ticket: await mk({ exp: Date.now() - 1 }), files: [{ mime: 'image/jpeg', data: 'AAAA' }] }).error, /過期/);
  assert.match(post({ op: 'put', ticket: (t => t.slice(0, -1) + (t.endsWith('0') ? '1' : '0'))(await mk({})), files: [] }).error, /憑證不正確/);
  assert.match(post({ op: 'put', ticket: await sign('wrong', { op: 'put' }), files: [] }).error, /憑證不正確/);
  assert.match(post({ op: 'put', ticket: await mk({}), files: [] }).error, /張數/);
  assert.match(post({ op: 'put', ticket: await mk({}), files: [{ mime: 'image/gif', data: 'AAAA' }] }).error, /格式/);
  assert.match(post({ op: 'put', ticket: await mk({}), files: [{ mime: 'image/jpeg', data: 'AAAAAAAA' }] }).error, /太大/);
  assert.match(post({ op: 'get', ticket: await mk({}) }).error, /憑證不正確/);   // put 憑證不能拿來讀檔
});

await test('get／trash：讀回 base64、丟垃圾桶', async () => {
  const ids = Object.keys(drive).slice(0, 1);
  const g = post({ op: 'get', ticket: await sign(SECRET, { op: 'get', ids, exp: Date.now() + 60000 }) });
  assert.equal(g.ok, true, g.error);
  assert.equal(g.files[0].data, 'AAAA');
  assert.equal(post({ op: 'trash', ticket: await sign(SECRET, { op: 'trash', ids, exp: Date.now() + 60000 }) }).ok, true);
  assert.equal(drive[ids[0]].trashed, true);
});

console.log(n + ' 個測試通過');
