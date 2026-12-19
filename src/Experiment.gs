/**
 * Experiment.gs — 實驗（教師編輯）與作答（學生）
 *
 * 步驟 type：
 *   info  說明頁  contentJson = { text }
 *   quiz  題目頁  contentJson = { intro, chart }   chart = { title, xLabel, yLabel, x:[], series:[{name, values:[], color}] } 或 null
 *   photo 照片上傳  contentJson 見 Upload.gs
 * 題目 type：single（單選）  optionsJson = ["A","B",...]  answerJson = 正解索引
 */

const STEP_TYPES = ['info', 'quiz', 'photo'];

function parseJson_(s, fallback) {
  try { return s ? JSON.parse(s) : fallback; } catch (e) { return fallback; }
}

function ownExp_(sess, expId) {
  const exp = findOne_('Experiments', 'expId', expId);
  if (!exp) throw new Error('找不到實驗。');
  if (sess.role !== 'admin' && exp.ownerTeacherId !== sess.id) throw new Error('這不是你的實驗。');
  return exp;
}

/** 讀出一個實驗的完整結構（含正解）。 */
function loadExpFull_(expId) {
  const exp = findOne_('Experiments', 'expId', expId);
  if (!exp) throw new Error('找不到實驗。');
  const steps = readAll_('Steps').filter(s => s.expId === expId).sort((a, b) => Number(a.order) - Number(b.order));
  const stepIds = steps.map(s => s.stepId);
  const qs = readAll_('Questions').filter(q => stepIds.indexOf(q.stepId) >= 0);
  return {
    expId: exp.expId, ownerTeacherId: exp.ownerTeacherId, title: exp.title, tag: exp.tag, description: exp.description,
    status: exp.status || 'draft', openFrom: exp.openFrom, openTo: exp.openTo, unlockMode: exp.unlockMode || 'sequential',
    config: parseJson_(exp.configJson, {}),
    classIds: readAll_('ExpClasses').filter(x => x.expId === expId).map(x => x.classId),
    steps: steps.map(s => ({
      stepId: s.stepId, type: s.type, title: s.title, content: parseJson_(s.contentJson, {}),
      questions: qs.filter(q => q.stepId === s.stepId).sort((a, b) => Number(a.order) - Number(b.order)).map(q => ({
        qId: q.qId, type: q.type || 'single', stem: q.stem, options: parseJson_(q.optionsJson, []),
        answer: parseJson_(q.answerJson, null), explanation: q.explanation, points: Number(q.points || 1)
      }))
    }))
  };
}

// ======================= 教師 =======================

function t_listExperiments(token) {
  const s = requireSession_(token, ['teacher']);
  const classes = readAll_('Classes');
  const links = readAll_('ExpClasses');
  const attempts = readAll_('Attempts');
  const uploads = readAll_('Uploads');
  return readAll_('Experiments')
    .filter(e => s.role === 'admin' || e.ownerTeacherId === s.id)
    .map(e => ({
      expId: e.expId, title: e.title, tag: e.tag, status: e.status || 'draft',
      classes: links.filter(l => l.expId === e.expId).map(l => {
        const c = classes.find(x => x.classId === l.classId);
        return c ? c.className : '';
      }).filter(Boolean),
      started: attempts.filter(a => a.expId === e.expId).length,
      submitted: attempts.filter(a => a.expId === e.expId && a.status === 'submitted').length,
      pending: uploads.filter(u => u.gradeStatus !== 'published' && attempts.some(a => a.attemptId === u.attemptId && a.expId === e.expId)).length
    }));
}

function t_getExperiment(token, expId) {
  const s = requireSession_(token, ['teacher']);
  ownExp_(s, expId);
  const full = loadExpFull_(expId);
  full.hasAttempts = readAll_('Attempts').some(a => a.expId === expId);
  return full;
}

/** 驗證並整理前端送來的實驗資料。 */
function validateExp_(d) {
  const title = String(d.title || '').trim();
  if (!title) throw new Error('請輸入實驗名稱。');
  if (!d.steps || !d.steps.length) throw new Error('至少需要一個步驟。');
  d.steps.forEach((st, i) => {
    const label = '步驟 ' + (i + 1);
    if (STEP_TYPES.indexOf(st.type) < 0) throw new Error(label + '：步驟類型不正確。');
    if (!String(st.title || '').trim()) throw new Error(label + '：請輸入標題。');
    if (st.type === 'photo') st.content = normalizePhotoContent_(st.content, label);
    if (st.type === 'quiz') {
      if (!st.questions || !st.questions.length) throw new Error(label + '：至少需要一題。');
      st.questions.forEach((q, j) => {
        const ql = label + ' 第 ' + (j + 1) + ' 題';
        if (!String(q.stem || '').trim()) throw new Error(ql + '：請輸入題目。');
        const opts = (q.options || []).map(o => String(o || '').trim());
        if (opts.length < 2 || opts.some(o => !o)) throw new Error(ql + '：選項至少 2 個且不可空白。');
        const ans = Number(q.answer);
        if (!(ans >= 0 && ans < opts.length)) throw new Error(ql + '：請選擇正確答案。');
        q.options = opts; q.answer = ans;
        q.points = Math.max(0, Number(q.points) || 1);
      });
      const ch = st.content && st.content.chart;
      if (ch) {
        const n = (ch.x || []).length;
        if (!n) throw new Error(label + '：參考圖需要 X 軸數值。');
        (ch.series || []).forEach(se => {
          if ((se.values || []).length !== n) throw new Error(label + '：參考圖「' + se.name + '」的數值個數要和 X 軸一樣（' + n + ' 個）。');
        });
      }
    }
  });
  return title;
}

/** 新增或儲存整個實驗（步驟與題目整批取代，保留既有 id 讓作答紀錄不脫鉤）。 */
function t_saveExperiment(token, d) {
  const s = requireSession_(token, ['teacher']);
  const title = validateExp_(d);
  const myClasses = readAll_('Classes').filter(c => s.role === 'admin' || c.ownerTeacherId === s.id).map(c => c.classId);
  const classIds = (d.classIds || []).filter(id => myClasses.indexOf(id) >= 0);

  return withLock_(() => {
    let expId = d.expId;
    const row = {
      title: title, tag: String(d.tag || '').trim(), description: String(d.description || ''),
      status: ['draft', 'open', 'closed'].indexOf(d.status) >= 0 ? d.status : 'draft',
      openFrom: d.openFrom || '', openTo: d.openTo || '',
      unlockMode: d.unlockMode === 'free' ? 'free' : 'sequential', maxRetries: '1',
      configJson: JSON.stringify(d.config || {})
    };
    if (expId) {
      ownExp_(s, expId);
      update_('Experiments', 'expId', expId, row);
    } else {
      expId = newId_('E');
      insert_('Experiments', Object.assign({ expId: expId, ownerTeacherId: s.id }, row));
    }

    // 步驟與題目
    const oldSteps = readAll_('Steps').filter(x => x.expId === expId).map(x => x.stepId);
    deleteWhere_('Questions', q => oldSteps.indexOf(q.stepId) >= 0);
    deleteWhere_('Steps', x => x.expId === expId);
    const stepRows = [], qRows = [];
    d.steps.forEach((st, i) => {
      const stepId = st.stepId && oldSteps.indexOf(st.stepId) >= 0 ? st.stepId : newId_('ST');
      const content = st.type === 'info'
        ? { text: String((st.content && st.content.text) || '') }
        : st.type === 'photo' ? st.content
        : { intro: String((st.content && st.content.intro) || ''), chart: (st.content && st.content.chart) || null };
      stepRows.push({ stepId: stepId, expId: expId, order: i + 1, type: st.type, title: String(st.title).trim(), contentJson: JSON.stringify(content) });
      (st.type === 'quiz' ? st.questions : []).forEach((q, j) => {
        qRows.push({
          qId: q.qId || newId_('Q'), stepId: stepId, order: j + 1, type: 'single', stem: String(q.stem).trim(),
          optionsJson: JSON.stringify(q.options), answerJson: JSON.stringify(q.answer),
          explanation: String(q.explanation || '').trim(), points: q.points, gradingMode: 'auto'
        });
      });
    });
    insertMany_('Steps', stepRows);
    insertMany_('Questions', qRows);

    deleteWhere_('ExpClasses', x => x.expId === expId);
    insertMany_('ExpClasses', classIds.map(c => ({ expId: expId, classId: c })));

    log_(s.id, d.expId ? 'exp.update' : 'exp.create', expId, title);
    return expId;
  });
}

function t_setExperimentStatus(token, expId, status) {
  const s = requireSession_(token, ['teacher']);
  ownExp_(s, expId);
  if (['draft', 'open', 'closed'].indexOf(status) < 0) throw new Error('狀態不正確。');
  withLock_(() => update_('Experiments', 'expId', expId, { status: status }));
  log_(s.id, 'exp.status', expId, status);
  return true;
}

/** 複製實驗（不含指派班級與作答），新實驗為草稿。 */
function t_copyExperiment(token, expId) {
  const s = requireSession_(token, ['teacher']);
  ownExp_(s, expId);
  const full = loadExpFull_(expId);
  return t_saveExperiment(token, cloneForNew_(full, full.title + '（複本）'));
}

function cloneForNew_(full, title) {
  return {
    title: title, tag: full.tag, description: full.description, status: 'draft',
    unlockMode: full.unlockMode, config: {}, classIds: [],
    steps: full.steps.map(st => ({
      type: st.type, title: st.title, content: st.content,
      questions: (st.questions || []).map(q => ({ stem: q.stem, options: q.options, answer: q.answer, explanation: q.explanation, points: q.points }))
    }))
  };
}

function t_createFromTemplate(token, templateId) {
  requireSession_(token, ['teacher']);
  const tpl = TEMPLATES_[templateId];
  if (!tpl) throw new Error('找不到範本。');
  return t_saveExperiment(token, JSON.parse(JSON.stringify(tpl)));
}

function t_listTemplates(token) {
  requireSession_(token, ['teacher']);
  return Object.keys(TEMPLATES_).map(k => ({ id: k, title: TEMPLATES_[k].title, tag: TEMPLATES_[k].tag }));
}

/** 只有沒人送出過的實驗可以刪除；同時刪掉未送出的作答草稿。 */
function t_deleteExperiment(token, expId) {
  const s = requireSession_(token, ['teacher']);
  ownExp_(s, expId);
  return withLock_(() => {
    const atts = readAll_('Attempts').filter(a => a.expId === expId);
    if (atts.some(a => a.status === 'submitted')) throw new Error('已經有學生送出作答，不能刪除，請改為「關閉」。');
    const attIds = atts.map(a => a.attemptId);
    readAll_('Uploads').filter(u => attIds.indexOf(u.attemptId) >= 0).forEach(u => trashFiles_(u.fileId));
    deleteWhere_('Uploads', u => attIds.indexOf(u.attemptId) >= 0);
    deleteWhere_('Answers', a => attIds.indexOf(a.attemptId) >= 0);
    deleteWhere_('StepProgress', p => attIds.indexOf(p.attemptId) >= 0);
    deleteWhere_('Attempts', a => a.expId === expId);
    const stepIds = readAll_('Steps').filter(x => x.expId === expId).map(x => x.stepId);
    deleteWhere_('Questions', q => stepIds.indexOf(q.stepId) >= 0);
    deleteWhere_('Steps', x => x.expId === expId);
    deleteWhere_('ExpClasses', x => x.expId === expId);
    deleteWhere_('Experiments', e => e.expId === expId);
    log_(s.id, 'exp.delete', expId);
    return true;
  });
}

// ======================= 學生 =======================

function isOpenNow_(exp) {
  if ((exp.status || 'draft') !== 'open') return false;
  const now = now_();
  if (exp.openFrom && now < String(exp.openFrom).replace('T', ' ')) return false;
  if (exp.openTo && now > String(exp.openTo).replace('T', ' ')) return false;
  return true;
}

function studentExps_(sess) {
  const classId = sess.profile.classId;
  const ids = readAll_('ExpClasses').filter(x => x.classId === classId).map(x => x.expId);
  return readAll_('Experiments').filter(e => ids.indexOf(e.expId) >= 0);
}

function findAttempt_(expId, studentId) {
  return readAll_('Attempts').find(a => a.expId === expId && a.studentId === studentId) || null;
}

function s_listExperiments(token) {
  const s = requireSession_(token, ['student']);
  const steps = readAll_('Steps');
  const progress = readAll_('StepProgress');
  return studentExps_(s)
    .map(e => {
      const att = findAttempt_(e.expId, s.id);
      const open = isOpenNow_(e);
      const total = steps.filter(x => x.expId === e.expId).length;
      const done = att ? progress.filter(p => p.attemptId === att.attemptId).length : 0;
      return {
        expId: e.expId, title: e.title, tag: e.tag, description: e.description,
        open: open, total: total, done: done,
        state: att && att.status === 'submitted' ? 'submitted' : (att ? 'in_progress' : 'not_started'),
        score: att && att.status === 'submitted' ? att.totalScore : ''
      };
    })
    .filter(x => x.open || x.state === 'submitted');
}

/** 學生用的實驗資料（不含正解與解析），加上自己的進度。 */
function s_getExperiment(token, expId) {
  const s = requireSession_(token, ['student']);
  const exp = studentExps_(s).find(e => e.expId === expId);
  if (!exp) throw new Error('找不到這個實驗，或沒有指派給你的班級。');
  const full = loadExpFull_(expId);
  const att = findAttempt_(expId, s.id);
  if (!isOpenNow_(exp) && !(att && att.status === 'submitted')) throw new Error('這個實驗目前沒有開放。');

  const out = {
    expId: full.expId, title: full.title, tag: full.tag, description: full.description, unlockMode: full.unlockMode,
    steps: full.steps.map(st => ({
      stepId: st.stepId, type: st.type, title: st.title, content: st.content,
      questions: st.questions.map(q => ({ qId: q.qId, type: q.type, stem: q.stem, options: q.options, points: q.points }))
    })),
    doneStepIds: [], answers: {}, submitted: false, result: null, open: isOpenNow_(exp)
  };
  const ups = att ? readAll_('Uploads').filter(u => u.attemptId === att.attemptId) : [];
  out.steps.forEach((st, i) => {
    if (st.type !== 'photo') return;
    const rounds = att ? uploadsOf_(att.attemptId, st.stepId, ups) : [];
    st.content = { prompt: st.content.prompt, photoCount: st.content.photoCount, maxRetries: st.content.maxRetries,
                   gradingMode: st.content.gradingMode || 'manual',
                   rubric: st.content.rubric.map(r => ({ name: r.name, points: r.points })) };
    st.photo = Object.assign({ rounds: studentRounds_(rounds) }, uploadRule_(full.steps[i].content, rounds));
    if (!out.open) st.photo.canUpload = false;
  });
  if (att) {
    out.doneStepIds = readAll_('StepProgress').filter(p => p.attemptId === att.attemptId).map(p => p.stepId);
    readAll_('Answers').filter(a => a.attemptId === att.attemptId).forEach(a => { out.answers[a.qId] = parseJson_(a.answerJson, null); });
    if (att.status === 'submitted') {
      out.submitted = true;
      out.result = buildResult_(full, out.answers, ups);
      out.result.submittedAt = att.submittedAt;
      delete out.result.flat;
    }
  }
  return out;
}

/** 取得或建立作答紀錄；已送出則丟錯。 */
function openAttempt_(sess, expId) {
  const exp = studentExps_(sess).find(e => e.expId === expId);
  if (!exp) throw new Error('找不到這個實驗。');
  if (!isOpenNow_(exp)) throw new Error('這個實驗目前沒有開放。');
  let att = findAttempt_(expId, sess.id);
  if (att && att.status === 'submitted') throw new Error('你已經送出了，不能再修改。');
  if (!att) {
    att = insert_('Attempts', { attemptId: newId_('A'), expId: expId, studentId: sess.id, status: 'in_progress', startedAt: now_(), submittedAt: '', totalScore: '' });
  }
  return att;
}

/** 依序解鎖時，前面的步驟都要完成。 */
function assertUnlocked_(full, stepId, doneIds) {
  const idx = full.steps.findIndex(st => st.stepId === stepId);
  if (idx < 0) throw new Error('找不到步驟。');
  if (full.unlockMode === 'sequential') {
    for (let i = 0; i < idx; i++) {
      if (doneIds.indexOf(full.steps[i].stepId) < 0) throw new Error('請先完成「' + full.steps[i].title + '」。');
    }
  }
  return full.steps[idx];
}

function markDone_(attemptId, stepId) {
  const exists = readAll_('StepProgress').some(p => p.attemptId === attemptId && p.stepId === stepId);
  if (!exists) insert_('StepProgress', { attemptId: attemptId, stepId: stepId, status: 'done', completedAt: now_() });
}

function doneIds_(attemptId) {
  return readAll_('StepProgress').filter(p => p.attemptId === attemptId).map(p => p.stepId);
}

/** 說明頁：勾選已閱讀。 */
function s_completeInfo(token, expId, stepId) {
  const s = requireSession_(token, ['student']);
  return withLock_(() => {
    const att = openAttempt_(s, expId);
    const full = loadExpFull_(expId);
    const st = assertUnlocked_(full, stepId, doneIds_(att.attemptId));
    if (st.type !== 'info') throw new Error('步驟類型不正確。');
    markDone_(att.attemptId, stepId);
    return doneIds_(att.attemptId);
  });
}

/** 儲存題目作答；complete=true 時檢查全部作答並標記完成。 */
function s_saveAnswers(token, expId, stepId, answers, complete) {
  const s = requireSession_(token, ['student']);
  return withLock_(() => {
    const att = openAttempt_(s, expId);
    const full = loadExpFull_(expId);
    const st = assertUnlocked_(full, stepId, doneIds_(att.attemptId));
    if (st.type !== 'quiz') throw new Error('步驟類型不正確。');

    const existing = readAll_('Answers').filter(a => a.attemptId === att.attemptId);
    const patches = {}, inserts = [];
    st.questions.forEach(q => {
      if (!answers || !(q.qId in answers)) return;
      const v = Number(answers[q.qId]);
      if (!(v >= 0 && v < q.options.length)) return;
      const ex = existing.find(a => a.qId === q.qId);
      if (ex) {
        if (ex.answerJson !== JSON.stringify(v)) patches[ex._row] = v;
      } else {
        inserts.push({ attemptId: att.attemptId, qId: q.qId, answerJson: JSON.stringify(v), isCorrect: '', score: '', gradedBy: '' });
      }
    });
    // 以列號更新既有答案
    const sh = sheet_('Answers');
    Object.keys(patches).forEach(row => {
      const rec = existing.find(a => String(a._row) === String(row));
      sh.getRange(Number(row), 1, 1, SCHEMA.Answers.length).setValues([toRow_('Answers', Object.assign({}, rec, { answerJson: JSON.stringify(patches[row]) }))]);
    });
    insertMany_('Answers', inserts);

    if (complete) {
      const saved = {};
      readAll_('Answers').filter(a => a.attemptId === att.attemptId).forEach(a => { saved[a.qId] = true; });
      const missing = st.questions.map((q, i) => saved[q.qId] ? 0 : i + 1).filter(Boolean);
      if (missing.length) throw new Error('還有第 ' + missing.join('、') + ' 題沒作答。');
      markDone_(att.attemptId, stepId);
    }
    return doneIds_(att.attemptId);
  });
}

/** 送出全部作答：計分並回傳分析。 */
function s_submit(token, expId) {
  const s = requireSession_(token, ['student']);
  return withLock_(() => {
    const att = openAttempt_(s, expId);
    const full = loadExpFull_(expId);
    const done = doneIds_(att.attemptId);
    const notDone = full.steps.filter(st => done.indexOf(st.stepId) < 0).map(st => st.title);
    if (notDone.length) throw new Error('還沒完成：' + notDone.join('、'));

    const answers = {};
    const ansRows = readAll_('Answers').filter(a => a.attemptId === att.attemptId);
    ansRows.forEach(a => { answers[a.qId] = parseJson_(a.answerJson, null); });
    const result = buildResult_(full, answers, readAll_('Uploads').filter(u => u.attemptId === att.attemptId));

    // 寫回每題對錯與得分
    const sh = sheet_('Answers');
    ansRows.forEach(a => {
      const item = result.flat[a.qId];
      if (!item) return;
      sh.getRange(a._row, 1, 1, SCHEMA.Answers.length).setValues([toRow_('Answers', Object.assign({}, a, {
        isCorrect: item.correct ? 'TRUE' : 'FALSE', score: item.score, gradedBy: 'auto'
      }))]);
    });
    const submittedAt = now_();
    update_('Attempts', 'attemptId', att.attemptId, { status: 'submitted', submittedAt: submittedAt, totalScore: result.total });
    log_(s.id, 'attempt.submit', att.attemptId, result.total + '/' + result.max);
    result.submittedAt = submittedAt;
    delete result.flat;
    return result;
  });
}

/**
 * 計算成績與分析。
 * change：config.compareFrom / compareTo 指定的兩個題目頁「答對題數」差；未指定則取前兩個題目頁。
 */
function buildResult_(full, answers, uploads) {
  const flat = {};
  let total = 0, max = 0;
  const pages = full.steps.filter(st => st.type === 'quiz').map(st => {
    let score = 0, pmax = 0, correctCount = 0;
    const items = st.questions.map((q, i) => {
      const chosen = answers[q.qId];
      const correct = chosen !== null && chosen !== undefined && Number(chosen) === Number(q.answer);
      const sc = correct ? q.points : 0;
      score += sc; pmax += q.points; if (correct) correctCount++;
      flat[q.qId] = { correct: correct, score: sc };
      return { no: i + 1, stem: q.stem, options: q.options, chosen: chosen, answer: q.answer, correct: correct, explanation: q.explanation };
    });
    total += score; max += pmax;
    return { stepId: st.stepId, title: st.title, score: score, max: pmax, correctCount: correctCount, count: st.questions.length, items: items };
  });

  // 照片步驟：取最新一次已發佈的老師批改
  const photos = full.steps.filter(st => st.type === 'photo').map(st => {
    const rounds = (uploads || []).filter(u => u.stepId === st.stepId).sort((x, y) => Number(x.round) - Number(y.round));
    const r = photoPageResult_(st, rounds);
    total += r.score; max += r.max;
    return Object.assign({ stepId: st.stepId, title: st.title }, r);
  });
  const waiting = photos.filter(p => p.status !== 'published' || p.waitingNewer).length;

  const cfg = full.config || {};
  let from = pages.find(p => p.stepId === cfg.compareFrom), to = pages.find(p => p.stepId === cfg.compareTo);
  if (!from || !to) { from = pages[0]; to = pages[1]; }
  const change = (from && to) ? to.correctCount - from.correctCount : null;

  const gradedMax = max - photos.filter(p => p.status !== 'published').reduce((t, p) => t + p.max, 0);
  const rate = gradedMax ? total / gradedMax : 0;
  let comment;
  if (rate === 1) comment = '全部答對，觀念非常紮實！';
  else if (rate >= 0.8) comment = '表現很好，再看一下答錯題目的解析。';
  else if (rate >= 0.5) comment = '大致理解，建議對照解析把錯的觀念補起來。';
  else comment = '有幾個觀念還不清楚，請仔細看解析，必要時問老師。';

  if (waiting) comment += '（照片還在等老師批改，批改後總分會更新。）';

  return {
    pages: pages, photos: photos, waiting: waiting, total: total, max: max, change: change,
    changeLabel: (from && to) ? from.title + ' → ' + to.title : '',
    comment: comment, flat: flat
  };
}
