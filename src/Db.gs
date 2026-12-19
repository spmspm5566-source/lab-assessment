/**
 * Db.gs — 試算表資料存取層
 * 每個工作表第 1 列是欄位名，其餘每列一筆資料；所有儲存格以純文字存放。
 */

const SCHEMA = {
  Teachers:     ['teacherId', 'name', 'account', 'pwHash', 'salt', 'email', 'role', 'active', 'createdAt'],
  Schools:      ['schoolId', 'name'],
  Classes:      ['classId', 'schoolId', 'className', 'ownerTeacherId', 'loginMode', 'createdAt'],
  Students:     ['studentId', 'classId', 'seat', 'name', 'email', 'pwHash', 'salt', 'mustChangePw'],
  Experiments:  ['expId', 'ownerTeacherId', 'title', 'tag', 'description', 'status', 'openFrom', 'openTo', 'unlockMode', 'maxRetries', 'configJson'],
  ExpClasses:   ['expId', 'classId'],
  Steps:        ['stepId', 'expId', 'order', 'type', 'title', 'contentJson'],
  Questions:    ['qId', 'stepId', 'order', 'type', 'stem', 'optionsJson', 'answerJson', 'explanation', 'points', 'gradingMode'],
  Rubrics:      ['rubricId', 'ownerTeacherId', 'name', 'itemsJson', 'strictness', 'referenceData'],
  Attempts:     ['attemptId', 'expId', 'studentId', 'status', 'startedAt', 'submittedAt', 'totalScore'],
  StepProgress: ['attemptId', 'stepId', 'status', 'completedAt'],
  Answers:      ['attemptId', 'qId', 'answerJson', 'isCorrect', 'score', 'gradedBy'],
  Uploads:      ['uploadId', 'attemptId', 'stepId', 'round', 'fileId', 'uploadedAt', 'gradingMode', 'aiResultJson', 'teacherResultJson', 'finalResultJson', 'gradeStatus'],
  AuditLog:     ['time', 'userId', 'action', 'targetId', 'detail']
};

function db_() {
  const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!id) throw new Error('系統尚未初始化，請管理員先執行 setup()。');
  return SpreadsheetApp.openById(id);
}

function sheet_(name) {
  const sh = db_().getSheetByName(name);
  if (!sh) throw new Error('找不到工作表：' + name);
  return sh;
}

/** 讀出整張表，回傳物件陣列（每個物件多一個 _row 表示試算表列號）。 */
function readAll_(name) {
  const values = sheet_(name).getDataRange().getValues();
  const headers = SCHEMA[name];
  const out = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    if (row.every(v => v === '' || v === null)) continue;
    const obj = { _row: i + 1 };
    headers.forEach((h, j) => { obj[h] = row[j] === null || row[j] === undefined ? '' : String(row[j]); });
    out.push(obj);
  }
  return out;
}

function findOne_(name, field, value) {
  return readAll_(name).find(r => r[field] === String(value)) || null;
}

function toRow_(name, obj) {
  return SCHEMA[name].map(h => (obj[h] === undefined || obj[h] === null) ? '' : String(obj[h]));
}

function insert_(name, obj) {
  sheet_(name).appendRow(toRow_(name, obj));
  return obj;
}

function insertMany_(name, objs) {
  if (!objs.length) return;
  const sh = sheet_(name);
  const rows = objs.map(o => toRow_(name, o));
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, SCHEMA[name].length).setValues(rows);
}

/** 依主鍵更新部分欄位。 */
function update_(name, keyField, keyValue, patch) {
  const rec = findOne_(name, keyField, keyValue);
  if (!rec) throw new Error('找不到資料：' + name + ' ' + keyValue);
  const merged = Object.assign({}, rec, patch);
  sheet_(name).getRange(rec._row, 1, 1, SCHEMA[name].length).setValues([toRow_(name, merged)]);
  return merged;
}

/** 批次更新：patches 為 { 主鍵值: {欄位: 值} }，只讀一次表、逐列寫回。 */
function updateMany_(name, keyField, patches) {
  const sh = sheet_(name);
  const width = SCHEMA[name].length;
  let n = 0;
  readAll_(name).forEach(rec => {
    const p = patches[rec[keyField]];
    if (!p) return;
    sh.getRange(rec._row, 1, 1, width).setValues([toRow_(name, Object.assign({}, rec, p))]);
    n++;
  });
  return n;
}

/** 刪除符合條件的所有列（由下往上刪，避免列號位移）。 */
function deleteWhere_(name, predicate) {
  const sh = sheet_(name);
  const rows = readAll_(name).filter(predicate).map(r => r._row).sort((a, b) => b - a);
  rows.forEach(r => sh.deleteRow(r));
  return rows.length;
}

function newId_(prefix) {
  return prefix + '_' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
}

function now_() {
  return Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd HH:mm:ss');
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function log_(userId, action, targetId, detail) {
  try {
    insert_('AuditLog', { time: now_(), userId: userId, action: action, targetId: targetId || '', detail: detail || '' });
  } catch (e) { /* 紀錄失敗不影響主流程 */ }
}

/**
 * 初始化：在 Apps Script 編輯器手動執行一次。
 * 1. 若尚未設定 SPREADSHEET_ID，建立新的試算表
 * 2. 建立所有工作表與欄位名（已存在者只補欄位名）
 * 3. 若沒有任何管理員，建立 admin 帳號並把隨機密碼印在「執行紀錄」
 */
function setup() {
  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty('SPREADSHEET_ID');
  let ss;
  if (id) {
    ss = SpreadsheetApp.openById(id);
  } else {
    ss = SpreadsheetApp.create('實驗評量系統資料庫');
    id = ss.getId();
    props.setProperty('SPREADSHEET_ID', id);
  }

  Object.keys(SCHEMA).forEach(name => {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    const headers = SCHEMA[name];
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.getRange('A:Z').setNumberFormat('@'); // 全部純文字，避免「01」變成 1
    sh.setFrozenRows(1);
  });
  const def = ss.getSheetByName('工作表1') || ss.getSheetByName('Sheet1');
  if (def && ss.getSheets().length > 1) ss.deleteSheet(def);

  const hasAdmin = readAll_('Teachers').some(t => t.role === 'admin');
  if (!hasAdmin) {
    const pw = genPassword_(10);
    const salt = newSalt_();
    insert_('Teachers', {
      teacherId: newId_('T'), name: '系統管理員', account: 'admin',
      pwHash: hash_(pw, salt), salt: salt, email: '', role: 'admin', active: 'TRUE', createdAt: now_()
    });
    Logger.log('已建立管理員帳號 admin，初始密碼：' + pw + '（登入後請立即修改）');
  }
  Logger.log('資料庫：' + ss.getUrl());
  return ss.getUrl();
}
