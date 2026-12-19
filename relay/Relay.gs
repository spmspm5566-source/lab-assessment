/**
 * Relay.gs — 實驗照片的雲端硬碟上傳中繼站（Apps Script 網頁應用程式）
 *
 * 照片存在「部署者」的 Google 雲端硬碟：實驗評量系統照片 / 實驗名稱 / 學校 / 班級 / 檔名。
 * 本身不認得學生，一律只認 Supabase Edge Function `lab` 簽發的憑證（共用密鑰 HMAC-SHA256）：
 *   token = base64url(JSON) + '.' + hex(HMAC-SHA256(base64url 字串, RELAY_SECRET))
 *
 * POST（Content-Type: text/plain，內容是 JSON）：
 *   { op:'put',   ticket, files:[{ mime, data(base64) }] }  → { ok, files:[{ id, mime }], receipt }
 *   { op:'get',   ticket }                                   → { ok, files:[{ id, mime, data }] }
 *   { op:'trash', ticket }                                   → { ok }
 * put 憑證內容：{ op:'put', t: 憑證 id, n: 張數, exp: 到期毫秒, max: 每張上限 bytes, path:[資料夾…], names:[檔名…] }
 * get／trash 憑證內容：{ op, ids:[檔案 id], exp }
 *
 * 指令碼屬性：RELAY_SECRET（必填，和 Supabase secret LAB_RELAY_SECRET 同一串）、PHOTO_FOLDER_ID（自動建立）
 */

const ROOT_NAME = '實驗評量系統照片';
const IMAGE_MIME = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

function doPost(e) {
  let out;
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const p = verify_(body.ticket);
    if (!p || p.op !== body.op) throw new Error('憑證不正確');
    if (!(Number(p.exp) > Date.now())) throw new Error('憑證已過期，請重新整理後再試');
    if (p.op === 'put') out = put_(p, body.files || []);
    else if (p.op === 'get') out = { files: (p.ids || []).map(get_) };
    else if (p.op === 'trash') { (p.ids || []).forEach(trash_); out = {}; }
    else throw new Error('不認得的操作');
    out.ok = true;
  } catch (err) {
    out = { ok: false, error: err.message };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return ContentService.createTextOutput(JSON.stringify({ ok: true, name: '實驗評量系統照片中繼站' })).setMimeType(ContentService.MimeType.JSON);
}

// ---------- 簽章 ----------

function secret_() {
  const s = PropertiesService.getScriptProperties().getProperty('RELAY_SECRET');
  if (!s) throw new Error('中繼站還沒設定 RELAY_SECRET');
  return s;
}

function hex_(bytes) {
  return bytes.map(b => ('0' + (b & 0xff).toString(16)).slice(-2)).join('');
}

function hmac_(msg) {
  return hex_(Utilities.computeHmacSha256Signature(msg, secret_(), Utilities.Charset.UTF_8));
}

function b64url_(str) {
  return Utilities.base64EncodeWebSafe(Utilities.newBlob(str).getBytes()).replace(/=+$/, '');
}

function sign_(payload) {
  const body = b64url_(JSON.stringify(payload));
  return body + '.' + hmac_(body);
}

function verify_(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const want = hmac_(parts[0]);
  if (want.length !== parts[1].length) return null;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ parts[1].charCodeAt(i);
  if (diff) return null;
  const padded = parts[0] + '==='.slice((parts[0].length + 3) % 4);
  try {
    return JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(padded)).getDataAsString('UTF-8'));
  } catch (e) {
    return null;
  }
}

// ---------- 存取檔案 ----------

function put_(p, files) {
  if (files.length !== Number(p.n)) throw new Error('照片張數不對');
  // 同一張憑證只能上傳一次
  const cache = CacheService.getScriptCache();
  if (cache.get('put:' + p.t)) throw new Error('這張憑證已經用過，請重新上傳');
  const blobs = files.map((f, i) => {
    const ext = IMAGE_MIME[f.mime];
    if (!ext) throw new Error('第 ' + (i + 1) + ' 張不是支援的圖片格式（JPG、PNG、WebP）');
    const bytes = Utilities.base64Decode(String(f.data || ''));
    if (!bytes.length) throw new Error('第 ' + (i + 1) + ' 張照片是空的');
    if (bytes.length > Number(p.max)) throw new Error('第 ' + (i + 1) + ' 張照片太大');
    return Utilities.newBlob(bytes, f.mime, String(p.names[i] || '照片') + '.' + ext);
  });
  cache.put('put:' + p.t, '1', 21600);
  const folder = folderOf_(p.path || []);
  const out = blobs.map(b => ({ id: folder.createFile(b).getId(), mime: b.getContentType() }));
  return { files: out, receipt: sign_({ t: p.t, files: out }) };
}

function get_(id) {
  const blob = DriveApp.getFileById(id).getBlob();
  return { id: id, mime: blob.getContentType() || 'image/jpeg', data: Utilities.base64Encode(blob.getBytes()) };
}

function trash_(id) {
  try { DriveApp.getFileById(id).setTrashed(true); } catch (e) { /* 已經不在就略過 */ }
}

/** 根目錄 / 實驗 / 學校 / 班級；全班同時上傳時用鎖避免建出兩個同名資料夾 */
function folderOf_(path) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    let f = root_();
    path.forEach(name => {
      const it = f.getFoldersByName(name);
      f = it.hasNext() ? it.next() : f.createFolder(name);
    });
    return f;
  } finally {
    lock.releaseLock();
  }
}

function root_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('PHOTO_FOLDER_ID');
  if (id) {
    try { return DriveApp.getFolderById(id); } catch (e) { /* 被刪了就重建 */ }
  }
  const f = DriveApp.createFolder(ROOT_NAME);
  props.setProperty('PHOTO_FOLDER_ID', f.getId());
  return f;
}

/**
 * 第一次部署：在編輯器選這個函式執行，按「允許」存取雲端硬碟。
 * 會產生一組隨機密鑰存進 RELAY_SECRET（已經有就沿用），並在執行紀錄印出來，貼到 Supabase：
 *   npx supabase secrets set LAB_RELAY_SECRET=<這串> LAB_RELAY_URL=<網頁應用程式 /exec 網址>
 */
function setup() {
  const props = PropertiesService.getScriptProperties();
  let s = props.getProperty('RELAY_SECRET');
  if (!s) {
    s = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
    props.setProperty('RELAY_SECRET', s);
  }
  const root = root_();
  Logger.log('RELAY_SECRET = ' + s);
  Logger.log('照片資料夾：' + root.getUrl());
}
