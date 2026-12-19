/**
 * Ai.gs — AI 批改（第 4 階段）
 *
 * 照片步驟 contentJson 的 gradingMode：
 *   manual     人工批改（第 3 階段）
 *   ai         AI 立即批改：有把握就直接發佈給學生；信心低或有「無法判讀」→ 進老師覆核佇列
 *   ai_review  AI 初評＋老師覆核：AI 只給建議，一律等老師確認後發佈
 * 「系統預設規準」＝編輯器的「載入系統預設規準」按鈕帶入 DEFAULT_PHOTO_RUBRIC，老師可再修改。
 *
 * 呼叫 Claude Messages API（UrlFetchApp，Apps Script 沒有官方 SDK，所以用 HTTP）。
 * 設定都存在「指令碼屬性」，金鑰不會傳回前端：
 *   ANTHROPIC_API_KEY  API 金鑰
 *   AI_MODEL           模型（預設 claude-sonnet-5-5）
 *   AI_DAILY_LIMIT     每日呼叫上限（預設 200；0 = 停用 AI）
 *   AI_THRESHOLD       信心門檻（預設 0.6）
 *   AI_USAGE           用量 JSON：{ day, dayCalls, month, monthCalls, monthIn, monthOut }
 *
 * Uploads.aiResultJson：
 *   成功 { ok:true, items:[{name,result,comment,score,points}], summary, overall, confidence, score, max, review, reasons[], model, at }
 *   失敗 { ok:false, error, at }
 */

const AI_API_URL = 'https://api.anthropic.com/v1/messages';
const AI_API_VERSION = '2026-10-21';
const AI_DEFAULT_MODEL = 'claude-sonnet-5-5';
const AI_MODES = ['manual', 'ai', 'ai_review'];
const STRICTNESS_TEXT = {
  strict: '嚴格：數據、計算、單位、圖形細節都要正確才算「正確」。',
  normal: '一般：主要概念與數據正確即可；小筆誤可在評語提醒，不影響結果。',
  lenient: '寬鬆：方向正確、大致完成就算「正確」，評語以鼓勵為主。'
};
// 伺服器端「拒答時自動改用其他模型」只支援這些模型；其他模型不送 fallbacks 參數。
const AI_FALLBACK_MODELS = ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-opus-5', 'claude-fable-5-1', 'claude-fable-5-2'];
const AI_RETRY_WAIT_MS = [2000, 5000];   // 失敗重試 2 次

const DEFAULT_PHOTO_RUBRIC = [
  { name: '照片清楚完整', check: '整張紀錄頁都有拍到，字跡可辨認，沒有嚴重反光或模糊。', points: 1 },
  { name: '數據紀錄', check: '表格或數據欄位都有填寫，數值合理、有寫單位。', points: 2 },
  { name: '計算與圖形', check: '需要計算的欄位計算正確；有畫圖時座標點位置正確、有標示軸名稱與單位。', points: 2 },
  { name: '結論', check: '有寫出結論，且結論和自己的數據一致。', points: 1 }
];

// ---------------------------------------------------------------------------
// 設定與用量
// ---------------------------------------------------------------------------

function aiSettings_() {
  const p = PropertiesService.getScriptProperties();
  const limit = p.getProperty('AI_DAILY_LIMIT');
  const th = p.getProperty('AI_THRESHOLD');
  return {
    apiKey: p.getProperty('ANTHROPIC_API_KEY') || '',
    model: p.getProperty('AI_MODEL') || AI_DEFAULT_MODEL,
    dailyLimit: limit === null || limit === '' ? 200 : Number(limit),
    threshold: th === null || th === '' ? 0.6 : Number(th)
  };
}

function aiUsage_() {
  const u = parseJson_(PropertiesService.getScriptProperties().getProperty('AI_USAGE'), {}) || {};
  const t = now_(), day = t.slice(0, 10), month = t.slice(0, 7);
  if (u.day !== day) { u.day = day; u.dayCalls = 0; }
  if (u.month !== month) { u.month = month; u.monthCalls = 0; u.monthIn = 0; u.monthOut = 0; }
  ['dayCalls', 'monthCalls', 'monthIn', 'monthOut'].forEach(k => { u[k] = Number(u[k] || 0); });
  return u;
}

function saveAiUsage_(u) {
  PropertiesService.getScriptProperties().setProperty('AI_USAGE', JSON.stringify(u));
}

/** 預約一次呼叫額度；超過每日上限回傳 false。呼叫端須已持有鎖或自行上鎖。 */
function reserveAiCall_(set) {
  const u = aiUsage_();
  if (u.dayCalls >= set.dailyLimit) return false;
  u.dayCalls++; u.monthCalls++;
  saveAiUsage_(u);
  return true;
}

function addAiTokens_(usage) {
  if (!usage) return;
  withLock_(() => {
    const u = aiUsage_();
    u.monthIn += Number(usage.input_tokens || 0) + Number(usage.cache_read_input_tokens || 0) + Number(usage.cache_creation_input_tokens || 0);
    u.monthOut += Number(usage.output_tokens || 0);
    saveAiUsage_(u);
  });
}

/** 檢查能不能呼叫 AI 並預約額度；不行就丟出給人看的原因。 */
function aiPrecheck_(set) {
  if (!set.apiKey) throw new Error('管理員還沒設定 AI 金鑰。');
  if (!(set.dailyLimit > 0)) throw new Error('AI 批改目前停用（每日上限為 0）。');
  const ok = withLock_(() => reserveAiCall_(set));
  if (!ok) throw new Error('已達今日 AI 批改上限（' + set.dailyLimit + ' 次），改由老師批改。');
}

// ---------------------------------------------------------------------------
// 呼叫 Claude
// ---------------------------------------------------------------------------

const AI_SYSTEM_PROMPT = [
  '你是台灣國中自然科老師的批改助理，負責看學生實驗紀錄頁的照片，依老師給的評分規準逐項判斷。',
  '',
  '判斷規則：',
  '- 每個評分項目只能給三種結果之一：「正確」、「需修正」、「無法判讀」。',
  '- 「無法判讀」只用在照片模糊、反光、裁切或字跡無法辨認，導致這一項看不出來時；內容寫錯請給「需修正」。',
  '- 依老師指定的寬鬆度判斷；有標準答案數據時，請和學生的數據比對（實驗數據有合理誤差）。',
  '- comment：每項一兩句，具體指出哪裡對或要怎麼改，語氣友善，寫給學生看。',
  '- summary：簡述你從照片讀到的關鍵數據或內容（給老師覆核用）。',
  '- overall：一句話的整體評語，寫給學生看。',
  '- confidence：0 到 1，代表你對整體判斷的把握；照片不清楚、看不懂學生寫什麼或規準難以判斷時要給低分。',
  '- items 的數量與順序必須和評分規準完全一致，name 照抄規準的項目名稱。',
  '- 全部使用繁體中文（台灣用語）。'
].join('\n');

function aiSchema_() {
  return {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            result: { type: 'string', enum: RESULT_OPTIONS },
            comment: { type: 'string' }
          },
          required: ['name', 'result', 'comment'],
          additionalProperties: false
        }
      },
      summary: { type: 'string' },
      overall: { type: 'string' },
      confidence: { type: 'number' }
    },
    required: ['items', 'summary', 'overall', 'confidence'],
    additionalProperties: false
  };
}

function aiUserText_(content) {
  const lines = [];
  lines.push('以上是學生上傳的實驗紀錄照片（共 ' + content.photoCount + ' 張）。');
  if (content.prompt) lines.push('老師給學生的拍照說明：' + content.prompt);
  lines.push('', '寬鬆度：' + (STRICTNESS_TEXT[content.strictness] || STRICTNESS_TEXT.normal));
  if (content.referenceData) lines.push('', '標準答案數據（供比對）：', content.referenceData);
  lines.push('', '評分規準（請依序逐項判斷）：');
  content.rubric.forEach((r, i) => {
    lines.push((i + 1) + '. ' + r.name + (r.check ? '：' + r.check : ''));
  });
  return lines.join('\n');
}

/**
 * 送出一次 Messages API 請求（含重試）。回傳解析好的回應 JSON。
 * 429／5xx／連線錯誤會重試 2 次；金鑰錯、請求格式錯等 4xx 不重試。
 */
function aiFetch_(set, body) {
  const headers = { 'x-api-key': set.apiKey, 'anthropic-version': AI_API_VERSION };
  if (body.fallbacks) headers['anthropic-beta'] = 'server-side-fallback-2026-07-01';
  const opts = { method: 'post', contentType: 'application/json', headers: headers, payload: JSON.stringify(body), muteHttpExceptions: true };
  let lastErr = null;
  for (let attempt = 0; attempt <= AI_RETRY_WAIT_MS.length; attempt++) {
    if (attempt > 0) Utilities.sleep(AI_RETRY_WAIT_MS[attempt - 1]);
    let res;
    try {
      res = UrlFetchApp.fetch(AI_API_URL, opts);
    } catch (e) {
      lastErr = new Error('連不上 AI 服務：' + e.message);
      continue;
    }
    const code = res.getResponseCode();
    const data = parseJson_(res.getContentText(), {}) || {};
    if (code === 200) return data;
    const msg = (data.error && data.error.message) || ('HTTP ' + code);
    if (code === 429 || code >= 500) { lastErr = new Error('AI 服務忙碌（' + code + '）：' + msg); continue; }
    if (code === 401 || code === 403) throw new Error('AI 金鑰無效或沒有權限（' + code + '）。');
    throw new Error('AI 請求失敗（' + code + '）：' + msg);
  }
  throw lastErr || new Error('AI 服務沒有回應。');
}

/** 取出回應最後一個文字區塊；拒答、被截斷都當失敗。 */
function aiText_(data) {
  if (data.stop_reason === 'refusal') throw new Error('AI 拒絕批改這張照片，改由老師批改。');
  if (data.stop_reason === 'max_tokens') throw new Error('AI 回覆太長被截斷。');
  const texts = (data.content || []).filter(b => b.type === 'text').map(b => b.text);
  if (!texts.length) throw new Error('AI 沒有回覆內容。');
  return texts[texts.length - 1];
}

/**
 * 請 AI 依規準批改照片。images = [{ mime, data(base64) }]
 * 回傳整理好的結果（分數由系統依結果計算，不採用 AI 自己算的分數）。
 */
function callAiGrader_(set, content, images) {
  const body = {
    model: set.model,
    max_tokens: 8000,
    system: AI_SYSTEM_PROMPT,
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: aiSchema_() } },
    messages: [{
      role: 'user',
      content: images.map(im => ({ type: 'image', source: { type: 'base64', media_type: im.mime, data: im.data } }))
        .concat([{ type: 'text', text: aiUserText_(content) }])
    }]
  };
  if (AI_FALLBACK_MODELS.indexOf(set.model) >= 0) body.fallbacks = 'default';
  const data = aiFetch_(set, body);
  addAiTokens_(data.usage);
  const out = parseJson_(aiText_(data), null);
  if (!out || !Array.isArray(out.items)) throw new Error('AI 回覆格式不正確。');
  return normalizeAiResult_(content, out, data.model || set.model, set.threshold);
}

/** 把 AI 回覆對齊規準並算分，判斷要不要老師覆核。 */
function normalizeAiResult_(content, out, model, threshold) {
  const items = content.rubric.map((r, i) => {
    const it = out.items[i] || {};
    const result = RESULT_OPTIONS.indexOf(it.result) >= 0 ? it.result : '無法判讀';
    return { name: r.name, result: result, comment: String(it.comment || '').trim(), points: r.points, score: result === '正確' ? r.points : 0 };
  });
  let conf = Number(out.confidence);
  if (isNaN(conf)) conf = 0;
  conf = Math.max(0, Math.min(1, conf));
  const reasons = [];
  if (out.items.length !== content.rubric.length) reasons.push('AI 回覆的項目數和規準不同');
  if (conf < threshold) reasons.push('AI 信心 ' + conf.toFixed(2) + ' 低於門檻 ' + threshold);
  if (items.some(x => x.result === '無法判讀')) reasons.push('有項目無法判讀');
  return {
    ok: true, items: items,
    summary: String(out.summary || '').trim(), overall: String(out.overall || '').trim(), confidence: conf,
    score: items.reduce((s, x) => s + x.score, 0), max: rubricMax_(content.rubric),
    reasons: reasons, model: model, at: now_()
  };
}

function fileImages_(fileIdsJson) {
  return parseJson_(fileIdsJson, []).map(id => {
    const blob = DriveApp.getFileById(id).getBlob();
    return { mime: blob.getContentType() || 'image/jpeg', data: Utilities.base64Encode(blob.getBytes()) };
  });
}

/**
 * 對一筆上傳跑 AI 批改並寫回。opts.forceReview = true 時結果只當建議（老師按「請 AI 批改」）。
 * 不會丟出錯誤：失敗時把原因寫進 aiResultJson，上傳維持「待批改」讓老師處理，學生不會卡住。
 * 回傳 aiResult。
 */
function aiGradeUpload_(uploadId, opts) {
  opts = opts || {};
  const u = findOne_('Uploads', 'uploadId', uploadId);
  if (!u) return null;
  const att = findOne_('Attempts', 'attemptId', u.attemptId);
  const full = att && loadExpFull_(att.expId);
  const st = full && full.steps.find(x => x.stepId === u.stepId);
  if (!st || st.type !== 'photo') return null;
  const mode = st.content.gradingMode;
  if (mode === 'manual' && !opts.forceReview) return null;

  const set = aiSettings_();
  let ai;
  try {
    aiPrecheck_(set);
    ai = callAiGrader_(set, st.content, fileImages_(u.fileId));
  } catch (e) {
    ai = { ok: false, error: e.message, at: now_() };
  }

  return withLock_(() => {
    const cur = findOne_('Uploads', 'uploadId', uploadId);
    // 批改期間學生換了照片，或老師已經批改／發佈 → 這次結果作廢
    if (!cur || cur.fileId !== u.fileId || (cur.gradeStatus !== 'pending' && !opts.forceReview)) return ai;
    const patch = {};
    if (ai.ok) {
      ai.review = !!opts.forceReview || mode !== 'ai' || ai.reasons.length > 0;
      if (mode === 'ai_review') ai.reasons.unshift('這一步設定為 AI 初評＋老師覆核');
      if (!ai.review && cur.gradeStatus === 'pending') {
        const grade = { items: ai.items, comment: ai.overall, score: ai.score, max: ai.max, gradedBy: 'AI', gradedAt: ai.at };
        patch.finalResultJson = JSON.stringify(grade);
        patch.gradeStatus = 'published';
      }
    }
    patch.aiResultJson = JSON.stringify(ai);
    update_('Uploads', 'uploadId', uploadId, patch);
    if (patch.gradeStatus === 'published') recomputeAttemptScore_(cur.attemptId);
    log_('AI', ai.ok ? (patch.gradeStatus === 'published' ? 'ai.publish' : 'ai.suggest') : 'ai.fail', uploadId,
      ai.ok ? ai.score + '/' + ai.max + ' 信心 ' + ai.confidence : ai.error);
    return ai;
  });
}

// ---------------------------------------------------------------------------
// 教師
// ---------------------------------------------------------------------------

/** 試批：用編輯器目前（未存檔）的設定批改一張範例照片，不寫入任何資料。 */
function t_trialGrade(token, content, images) {
  requireSession_(token, ['teacher']);
  const c = normalizePhotoContent_(content, '試批');
  if (!images || !images.length) throw new Error('請先選擇範例照片。');
  const imgs = images.slice(0, 3).map((im, i) => {
    const mime = String(im.mime || '');
    if (!/^image\/(jpeg|png|webp)$/.test(mime)) throw new Error('第 ' + (i + 1) + ' 張不是支援的圖片格式。');
    const data = String(im.data || '');
    if (!data || Utilities.base64Decode(data).length > MAX_IMAGE_BYTES) throw new Error('第 ' + (i + 1) + ' 張照片是空的或太大。');
    return { mime: mime, data: data };
  });
  const set = aiSettings_();
  aiPrecheck_(set);
  const ai = callAiGrader_(set, c, imgs);
  ai.review = c.gradingMode !== 'ai' || ai.reasons.length > 0;
  return ai;
}

/** 老師在批改畫面按「請 AI 批改」：結果只當建議，不會自動發佈。 */
function t_retryAi(token, uploadId) {
  const s = requireSession_(token, ['teacher']);
  const x = ownUpload_(s, uploadId);
  if (x.u.gradeStatus === 'published') throw new Error('已發佈的批改不能再請 AI 批改。');
  const ai = aiGradeUpload_(uploadId, { forceReview: true });
  if (ai && !ai.ok) throw new Error(ai.error);
  return t_getUpload(token, uploadId);
}

function t_defaultRubric(token) {
  requireSession_(token, ['teacher']);
  return DEFAULT_PHOTO_RUBRIC.map(r => Object.assign({}, r));
}

// ---------------------------------------------------------------------------
// 管理員
// ---------------------------------------------------------------------------

function a_getAiSettings(token) {
  requireSession_(token, ['admin']);
  const set = aiSettings_();
  const u = aiUsage_();
  return {
    hasKey: !!set.apiKey, keyHint: set.apiKey ? '…' + set.apiKey.slice(-4) : '',
    model: set.model, dailyLimit: set.dailyLimit, threshold: set.threshold,
    usage: { day: u.day, dayCalls: u.dayCalls, month: u.month, monthCalls: u.monthCalls, monthIn: u.monthIn, monthOut: u.monthOut }
  };
}

/** data = { apiKey（留空不變）, clearKey, model, dailyLimit, threshold } */
function a_saveAiSettings(token, data) {
  const s = requireSession_(token, ['admin']);
  data = data || {};
  const p = PropertiesService.getScriptProperties();
  const key = String(data.apiKey || '').trim();
  if (key) {
    if (!/^sk-ant-[A-Za-z0-9_\-]{10,}$/.test(key)) throw new Error('金鑰格式不正確（應以 sk-ant- 開頭）。');
    p.setProperty('ANTHROPIC_API_KEY', key);
  } else if (data.clearKey) {
    p.setProperty('ANTHROPIC_API_KEY', '');
  }
  const model = String(data.model || AI_DEFAULT_MODEL).trim();
  if (!/^claude-[a-z0-9.\-]+$/.test(model)) throw new Error('模型名稱格式不正確。');
  const limit = Math.round(Number(data.dailyLimit));
  if (isNaN(limit) || limit < 0 || limit > 10000) throw new Error('每日上限要在 0～10000 之間。');
  const th = Number(data.threshold);
  if (isNaN(th) || th < 0 || th > 1) throw new Error('信心門檻要在 0～1 之間。');
  p.setProperty('AI_MODEL', model);
  p.setProperty('AI_DAILY_LIMIT', String(limit));
  p.setProperty('AI_THRESHOLD', String(th));
  log_(s.id, 'ai.settings', '', model + ' 上限 ' + limit + ' 門檻 ' + th + (key ? ' 更新金鑰' : (data.clearKey ? ' 清除金鑰' : '')));
  return a_getAiSettings(token);
}

/** 測試金鑰與模型是否可用（會用掉 1 次額度）。 */
function a_testAi(token) {
  requireSession_(token, ['admin']);
  const set = aiSettings_();
  aiPrecheck_(set);
  const data = aiFetch_(set, {
    model: set.model, max_tokens: 2000, output_config: { effort: 'low' },
    messages: [{ role: 'user', content: '請只回覆「連線成功」四個字。' }]
  });
  addAiTokens_(data.usage);
  return { model: data.model || set.model, reply: aiText_(data).trim() };
}
