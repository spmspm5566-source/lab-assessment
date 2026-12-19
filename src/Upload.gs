/**
 * Upload.gs — 照片上傳與人工批改（第 3 階段）
 *
 * 照片步驟 type = 'photo'，contentJson：
 *   { prompt, photoCount: 1~3, maxRetries: 0~3, gradingMode: 'manual'|'ai'|'ai_review'（見 Ai.gs）,
 *     strictness: 'strict'|'normal'|'lenient', referenceData: 標準答案數據（給 AI 比對）,
 *     rubric: [{ name, check, points }] }
 *
 * Uploads 一列 = 學生某步驟的「第 round 次」上傳：
 *   fileId            JSON 陣列（雲端硬碟檔案 id，1～3 張）
 *   gradeStatus       pending（待批改）／draft（老師已批、未發佈）／published（學生看得到）
 *   teacherResultJson 老師最新批改內容
 *   finalResultJson   發佈給學生的結果
 *   批改結果格式：{ items:[{name, result, comment, score, points}], comment, score, max, gradedBy, gradedAt }
 */

const RESULT_OPTIONS = ['正確', '需修正', '無法判讀'];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;   // 每張壓縮後上限 5 MB
const PHOTO_ROOT_NAME = '實驗評量系統照片';

// ---------------------------------------------------------------------------
// 共用
// ---------------------------------------------------------------------------

/** 整理老師在編輯器填的照片步驟設定（validateExp_ 與 t_saveExperiment 共用）。 */
function normalizePhotoContent_(c, label) {
  c = c || {};
  const photoCount = Math.round(Number(c.photoCount) || 1);
  if (photoCount < 1 || photoCount > 3) throw new Error(label + '：照片張數要在 1～3 張。');
  const maxRetries = Math.round(Number(c.maxRetries));
  const retries = isNaN(maxRetries) ? 1 : maxRetries;
  if (retries < 0 || retries > 3) throw new Error(label + '：可重新上傳次數要在 0～3 次。');
  const rubric = (c.rubric || []).map(r => ({
    name: String(r.name || '').trim(),
    check: String(r.check || '').trim(),
    points: Math.max(0, Number(r.points) || 0)
  }));
  if (!rubric.length) throw new Error(label + '：至少需要一個評分項目。');
  rubric.forEach((r, i) => { if (!r.name) throw new Error(label + '：第 ' + (i + 1) + ' 個評分項目沒有名稱。'); });
  const mode = AI_MODES.indexOf(c.gradingMode) >= 0 ? c.gradingMode : 'manual';
  const strictness = STRICTNESS_TEXT[c.strictness] ? c.strictness : 'normal';
  return { prompt: String(c.prompt || ''), photoCount: photoCount, maxRetries: retries, gradingMode: mode,
           strictness: strictness, referenceData: String(c.referenceData || '').trim(), rubric: rubric };
}

function rubricMax_(rubric) {
  return (rubric || []).reduce((s, r) => s + Number(r.points || 0), 0);
}

/** 依 rubric 把老師的選擇整理成正式批改結果並算分。 */
function buildGrade_(rubric, input, graderId) {
  const items = rubric.map((r, i) => {
    const it = (input.items || [])[i] || {};
    const result = String(it.result || '');
    if (RESULT_OPTIONS.indexOf(result) < 0) throw new Error('「' + r.name + '」還沒選擇結果。');
    return { name: r.name, result: result, comment: String(it.comment || '').trim(), points: r.points, score: result === '正確' ? r.points : 0 };
  });
  return {
    items: items,
    comment: String(input.comment || '').trim(),
    score: items.reduce((s, x) => s + x.score, 0),
    max: rubricMax_(rubric),
    gradedBy: graderId,
    gradedAt: now_()
  };
}

function uploadsOf_(attemptId, stepId, all) {
  return (all || readAll_('Uploads'))
    .filter(u => u.attemptId === attemptId && u.stepId === stepId)
    .sort((a, b) => Number(a.round) - Number(b.round));
}

/** 這一步能不能再上傳，以及原因（給學生畫面顯示）。 */
function uploadRule_(content, rounds) {
  const maxRounds = 1 + Number(content.maxRetries || 0);
  const last = rounds[rounds.length - 1];
  if (!last) return { canUpload: true, replace: false, roundsLeft: maxRounds, reason: '' };
  if (last.gradeStatus !== 'published') {
    return { canUpload: true, replace: true, roundsLeft: maxRounds - rounds.length, reason: '老師還沒批改，可以換照片（會取代這次上傳）。' };
  }
  const res = parseJson_(last.finalResultJson, null);
  if (res && res.score >= res.max) return { canUpload: false, replace: false, roundsLeft: 0, reason: '已經全部正確，不需要再上傳。' };
  if (rounds.length >= maxRounds) return { canUpload: false, replace: false, roundsLeft: 0, reason: '已用完上傳次數。' };
  return { canUpload: true, replace: false, roundsLeft: maxRounds - rounds.length, reason: '' };
}

/** 學生看得到的上傳紀錄（不含照片本身，照片另外用 s_getPhotos 取）。 */
function studentRounds_(rounds) {
  return rounds.map(u => ({
    uploadId: u.uploadId, round: Number(u.round), uploadedAt: u.uploadedAt,
    photoCount: parseJson_(u.fileId, []).length,
    status: u.gradeStatus === 'published' ? 'published' : 'pending',
    aiMode: u.gradingMode === 'ai' || u.gradingMode === 'ai_review',
    result: u.gradeStatus === 'published' ? parseJson_(u.finalResultJson, null) : null
  }));
}

/** 取最新一次「已發佈」的批改結果；沒有則看是否有待批改。 */
function photoPageResult_(st, rounds) {
  const max = rubricMax_(st.content.rubric);
  const pub = rounds.filter(u => u.gradeStatus === 'published');
  const last = pub[pub.length - 1];
  if (last) {
    const r = parseJson_(last.finalResultJson, {});
    return { status: 'published', score: Number(r.score || 0), max: max, round: Number(last.round), items: r.items || [], comment: r.comment || '',
             waitingNewer: rounds.length > pub.length };
  }
  return { status: rounds.length ? 'pending' : 'none', score: 0, max: max, round: 0, items: [], comment: '', waitingNewer: false };
}

/** 依目前作答與已發佈的照片批改，重算並寫回 Attempts.totalScore（只對已送出的作答）。 */
function recomputeAttemptScore_(attemptId) {
  const att = findOne_('Attempts', 'attemptId', attemptId);
  if (!att || att.status !== 'submitted') return null;
  const full = loadExpFull_(att.expId);
  const answers = {};
  readAll_('Answers').filter(a => a.attemptId === attemptId).forEach(a => { answers[a.qId] = parseJson_(a.answerJson, null); });
  const r = buildResult_(full, answers, readAll_('Uploads').filter(u => u.attemptId === attemptId));
  update_('Attempts', 'attemptId', attemptId, { totalScore: r.total });
  return r.total;
}

// ---------- 雲端硬碟 ----------

function getOrCreateFolder_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function photoRoot_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('PHOTO_FOLDER_ID');
  if (id) {
    try { return DriveApp.getFolderById(id); } catch (e) { /* 資料夾被刪，重建 */ }
  }
  const f = DriveApp.createFolder(PHOTO_ROOT_NAME);
  props.setProperty('PHOTO_FOLDER_ID', f.getId());
  return f;
}

/** 照片資料夾：根目錄 / 實驗名稱 / 學校 / 班級 */
function photoFolder_(expTitle, schoolName, className) {
  const safe = s => String(s || '未命名').replace(/[\\/:*?"<>|]/g, '_');
  let f = photoRoot_();
  [expTitle, schoolName, className].forEach(n => { f = getOrCreateFolder_(f, safe(n)); });
  return f;
}

function trashFiles_(fileIdsJson) {
  parseJson_(fileIdsJson, []).forEach(id => {
    try { DriveApp.getFileById(id).setTrashed(true); } catch (e) { /* 已不存在就略過 */ }
  });
}

function fileDataUrl_(fileId) {
  const blob = DriveApp.getFileById(fileId).getBlob();
  return 'data:' + (blob.getContentType() || 'image/jpeg') + ';base64,' + Utilities.base64Encode(blob.getBytes());
}

// ---------------------------------------------------------------------------
// 學生
// ---------------------------------------------------------------------------

/**
 * 上傳照片。images = [{ data: base64（不含 data: 前綴）, mime: 'image/jpeg' }]
 * - 最新一次還沒發佈 → 取代那一次（舊檔丟垃圾桶）
 * - 最新一次已發佈且還有次數 → 新增下一次
 * - 已送出的作答也能補傳（實驗仍開放時），批改後自動重算總分
 */
function s_uploadPhotos(token, expId, stepId, images) {
  const s = requireSession_(token, ['student']);
  if (!images || !images.length) throw new Error('請先選擇照片。');

  const blobs = images.map((im, i) => {
    const mime = String(im.mime || '');
    if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(mime)) throw new Error('第 ' + (i + 1) + ' 張不是支援的圖片格式。');
    const bytes = Utilities.base64Decode(String(im.data || ''));
    if (!bytes.length) throw new Error('第 ' + (i + 1) + ' 張照片是空的。');
    if (bytes.length > MAX_IMAGE_BYTES) throw new Error('第 ' + (i + 1) + ' 張照片太大（超過 5 MB）。');
    return { bytes: bytes, mime: mime };
  });

  const saved = withLock_(() => {
    const exp = studentExps_(s).find(e => e.expId === expId);
    if (!exp) throw new Error('找不到這個實驗。');
    if (!isOpenNow_(exp)) throw new Error('這個實驗目前沒有開放。');
    let att = findAttempt_(expId, s.id);
    if (!att) att = openAttempt_(s, expId);

    const full = loadExpFull_(expId);
    const st = att.status === 'submitted'
      ? full.steps.find(x => x.stepId === stepId)
      : assertUnlocked_(full, stepId, doneIds_(att.attemptId));
    if (!st || st.type !== 'photo') throw new Error('步驟類型不正確。');
    if (blobs.length !== st.content.photoCount) throw new Error('這一步要上傳 ' + st.content.photoCount + ' 張照片。');

    const rounds = uploadsOf_(att.attemptId, stepId);
    const rule = uploadRule_(st.content, rounds);
    if (!rule.canUpload) throw new Error(rule.reason);

    let uploadId;
    const round = rule.replace ? Number(rounds[rounds.length - 1].round) : rounds.length + 1;
    const p = s.profile;
    const folder = photoFolder_(full.title, p.schoolName, p.className);
    const stepNo = full.steps.findIndex(x => x.stepId === stepId);
    const fileIds = blobs.map((b, k) => {
      const ext = b.mime === 'image/png' ? 'png' : (b.mime === 'image/webp' ? 'webp' : 'jpg');
      const name = [p.className, p.seat, p.name, '步驟' + stepNo, '第' + round + '次'].join('_') +
        (blobs.length > 1 ? '_' + (k + 1) : '') + '.' + ext;
      return folder.createFile(Utilities.newBlob(b.bytes, b.mime, name)).getId();
    });

    if (rule.replace) {
      const old = rounds[rounds.length - 1];
      trashFiles_(old.fileId);
      update_('Uploads', 'uploadId', old.uploadId, {
        fileId: JSON.stringify(fileIds), uploadedAt: now_(), gradingMode: st.content.gradingMode,
        aiResultJson: '', teacherResultJson: '', finalResultJson: '', gradeStatus: 'pending'
      });
      log_(s.id, 'upload.replace', old.uploadId, '第 ' + round + ' 次');
      uploadId = old.uploadId;
    } else {
      uploadId = newId_('U');
      insert_('Uploads', {
        uploadId: uploadId, attemptId: att.attemptId, stepId: stepId, round: round, fileId: JSON.stringify(fileIds),
        uploadedAt: now_(), gradingMode: st.content.gradingMode, aiResultJson: '', teacherResultJson: '', finalResultJson: '', gradeStatus: 'pending'
      });
      log_(s.id, 'upload.create', uploadId, '第 ' + round + ' 次');
    }
    markDone_(att.attemptId, stepId);
    return { uploadId: uploadId, attemptId: att.attemptId, content: st.content };
  });

  // AI 批改在鎖外面跑（要等 AI 回覆），失敗會自動留給老師批改
  let ai = null;
  if (saved.content.gradingMode !== 'manual') ai = aiGradeUpload_(saved.uploadId);

  const after = uploadsOf_(saved.attemptId, stepId);
  return {
    doneStepIds: doneIds_(saved.attemptId),
    photo: Object.assign({ rounds: studentRounds_(after) }, uploadRule_(saved.content, after)),
    ai: ai ? { ok: !!ai.ok, published: after.some(u => u.uploadId === saved.uploadId && u.gradeStatus === 'published') } : null
  };
}

/** 學生看自己某次上傳的照片。 */
function s_getPhotos(token, uploadId) {
  const s = requireSession_(token, ['student']);
  const u = findOne_('Uploads', 'uploadId', uploadId);
  const att = u && findOne_('Attempts', 'attemptId', u.attemptId);
  if (!u || !att || att.studentId !== s.id) throw new Error('找不到這次上傳。');
  return parseJson_(u.fileId, []).map(fileDataUrl_);
}

// ---------------------------------------------------------------------------
// 教師
// ---------------------------------------------------------------------------

/** 取得上傳紀錄與它所屬的實驗／步驟／學生，並檢查老師權限。 */
function ownUpload_(sess, uploadId) {
  const u = findOne_('Uploads', 'uploadId', uploadId);
  if (!u) throw new Error('找不到這筆上傳。');
  const att = findOne_('Attempts', 'attemptId', u.attemptId);
  if (!att) throw new Error('找不到作答紀錄。');
  ownExp_(sess, att.expId);
  const full = loadExpFull_(att.expId);
  const st = full.steps.find(x => x.stepId === u.stepId);
  if (!st || st.type !== 'photo') throw new Error('這個步驟已經不是照片上傳。');
  return { u: u, att: att, full: full, st: st };
}

/**
 * 批改清單。filter = { expId, classId, status: 'todo'（待批改＋未發佈，預設）| 'pending' | 'draft' | 'published' | 'all' }
 * 只列每位學生每步驟的「最新一次」上傳。
 */
function t_listUploads(token, filter) {
  const s = requireSession_(token, ['teacher']);
  filter = filter || {};
  const exps = readAll_('Experiments').filter(e => s.role === 'admin' || e.ownerTeacherId === s.id);
  const expMap = {};
  exps.forEach(e => { expMap[e.expId] = e; });
  const atts = {};
  readAll_('Attempts').forEach(a => { if (expMap[a.expId]) atts[a.attemptId] = a; });
  const steps = {};
  readAll_('Steps').forEach(x => { if (expMap[x.expId]) steps[x.stepId] = x; });
  const students = {};
  readAll_('Students').forEach(x => { students[x.studentId] = x; });
  const classes = {};
  readAll_('Classes').forEach(c => { classes[c.classId] = c; });

  // 每個 (attempt, step) 只留最新一次
  const latest = {};
  readAll_('Uploads').forEach(u => {
    if (!atts[u.attemptId] || !steps[u.stepId]) return;
    const k = u.attemptId + '|' + u.stepId;
    if (!latest[k] || Number(u.round) > Number(latest[k].round)) latest[k] = u;
  });

  const counts = { pending: 0, draft: 0, published: 0 };
  const rows = [];
  Object.keys(latest).forEach(k => {
    const u = latest[k], a = atts[u.attemptId], st = steps[u.stepId], stu = students[a.studentId] || {};
    const cls = classes[stu.classId] || {};
    if (filter.expId && a.expId !== filter.expId) return;
    if (filter.classId && stu.classId !== filter.classId) return;
    counts[u.gradeStatus] = (counts[u.gradeStatus] || 0) + 1;
    const want = filter.status || 'todo';
    if (want === 'todo' ? u.gradeStatus === 'published' : (want !== 'all' && u.gradeStatus !== want)) return;
    const res = parseJson_(u.gradeStatus === 'published' ? u.finalResultJson : u.teacherResultJson, null);
    const ai = parseJson_(u.aiResultJson, null);
    rows.push({
      uploadId: u.uploadId, expId: a.expId, expTitle: expMap[a.expId].title, stepTitle: st.title,
      classId: stu.classId || '', className: cls.className || '', seat: stu.seat || '', name: stu.name || '(已刪除)',
      round: Number(u.round), uploadedAt: u.uploadedAt, gradeStatus: u.gradeStatus,
      score: res ? res.score : '', max: res ? res.max : '', gradedBy: res ? res.gradedBy || '' : '',
      ai: ai ? (ai.ok ? { ok: true, score: ai.score, max: ai.max, confidence: ai.confidence, review: !!ai.review } : { ok: false, error: ai.error }) : null
    });
  });
  rows.sort((x, y) => x.uploadedAt < y.uploadedAt ? -1 : (x.uploadedAt > y.uploadedAt ? 1 : 0));
  return { rows: rows, counts: counts };
}

/** 批改畫面資料：照片、評分規準、目前批改內容、前幾次的結果。 */
function t_getUpload(token, uploadId) {
  const s = requireSession_(token, ['teacher']);
  const x = ownUpload_(s, uploadId);
  const stu = findOne_('Students', 'studentId', x.att.studentId) || {};
  const cls = findOne_('Classes', 'classId', stu.classId) || {};
  const rounds = uploadsOf_(x.att.attemptId, x.u.stepId);
  return {
    uploadId: x.u.uploadId, round: Number(x.u.round), uploadedAt: x.u.uploadedAt, gradeStatus: x.u.gradeStatus,
    expTitle: x.full.title, stepTitle: x.st.title, prompt: x.st.content.prompt,
    student: { className: cls.className || '', seat: stu.seat || '', name: stu.name || '' },
    rubric: x.st.content.rubric, resultOptions: RESULT_OPTIONS,
    gradingMode: x.st.content.gradingMode,
    result: parseJson_(x.u.teacherResultJson, null) || (x.u.gradeStatus === 'published' ? parseJson_(x.u.finalResultJson, null) : null),
    ai: parseJson_(x.u.aiResultJson, null),
    previous: rounds.filter(r => Number(r.round) < Number(x.u.round)).map(r => ({
      round: Number(r.round), result: parseJson_(r.finalResultJson || r.teacherResultJson, null)
    })),
    images: parseJson_(x.u.fileId, []).map(fileDataUrl_)
  };
}

/** 儲存批改；publish=true 直接發佈給學生。 */
function t_gradeUpload(token, uploadId, input, publish) {
  const s = requireSession_(token, ['teacher']);
  return withLock_(() => {
    const x = ownUpload_(s, uploadId);
    const grade = buildGrade_(x.st.content.rubric, input || {}, s.id);
    const patch = { teacherResultJson: JSON.stringify(grade), gradeStatus: publish ? 'published' : 'draft' };
    if (publish) patch.finalResultJson = JSON.stringify(grade);
    update_('Uploads', 'uploadId', uploadId, patch);
    if (publish) recomputeAttemptScore_(x.att.attemptId);
    log_(s.id, publish ? 'upload.publish' : 'upload.grade', uploadId, grade.score + '/' + grade.max);
    return { gradeStatus: patch.gradeStatus, score: grade.score, max: grade.max };
  });
}

/** 批次發佈已批改（draft）的上傳。回傳發佈筆數。 */
function t_publishUploads(token, uploadIds) {
  const s = requireSession_(token, ['teacher']);
  return withLock_(() => {
    const patches = {}, touched = {};
    (uploadIds || []).forEach(id => {
      const x = ownUpload_(s, id);
      if (x.u.gradeStatus !== 'draft' || !x.u.teacherResultJson) return;
      patches[id] = { finalResultJson: x.u.teacherResultJson, gradeStatus: 'published' };
      touched[x.att.attemptId] = true;
    });
    const n = updateMany_('Uploads', 'uploadId', patches);
    Object.keys(touched).forEach(recomputeAttemptScore_);
    log_(s.id, 'upload.publishMany', '', n + ' 筆');
    return n;
  });
}
