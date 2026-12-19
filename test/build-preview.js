/**
 * build-preview.js — 產生 test/preview.html：真正的前端＋後端程式碼，跑在模擬的 GAS 環境（瀏覽器直接開）
 * 執行：node test/build-preview.js
 * 預設資料：管理員 admin / admin123；教師 teacher1 / teacher123；測試國中 810 班 3 位學生，密碼 pass01～pass03
 */
const fs = require('fs');
const path = require('path');
const src = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');

const backend = ['Db.gs', 'Auth.gs', 'Teacher.gs', 'Experiment.gs', 'Upload.gs', 'Ai.gs', 'Templates.gs'].map(src).join('\n');

// 前端語法檢查
const vm = require('vm');
const appJs = src('app.html').replace(/^\s*<script>/, '').replace(/<\/script>\s*$/, '');
new vm.Script(appJs, { filename: 'app.html' });

const seed = `
  setup();
  // 假的 AI：不真的連網，固定回「表格正確、圖形需修正」，信心 0.85（會直接發佈）
  PropertiesService.getScriptProperties().setProperty('ANTHROPIC_API_KEY', 'sk-ant-preview-fake-key-0000');
  __mock.fetch.handler = function (url, opts) {
    const body = JSON.parse(opts.payload);
    if (!body.output_config.format) return { code: 200, body: { model: body.model, stop_reason: 'end_turn', content: [{ type: 'text', text: '連線成功' }], usage: { input_tokens: 20, output_tokens: 5 } } };
    const rubric = body.messages[0].content.slice(-1)[0].text.split('\\n').filter(function (l) { return /^\\d+\\. /.test(l); });
    return { code: 200, body: { model: body.model, stop_reason: 'end_turn', usage: { input_tokens: 1800, output_tokens: 260 },
      content: [{ type: 'text', text: JSON.stringify({
        items: rubric.map(function (l, i) { return { name: l, result: i % 2 ? '需修正' : '正確', comment: i % 2 ? '趨勢線要通過原點，並標示圖例。' : '數據完整，ΔT 計算正確。' }; }),
        summary: '（模擬）水 ΔT 0→20℃；甘油 ΔT 0→35℃', overall: '（模擬 AI）表格很完整，圖形再補上趨勢線就更好了！', confidence: 0.85 }) }] } };
  };
  (function () {
    const salt = newSalt_();
    update_('Teachers', 'account', 'admin', { pwHash: hash_('admin123', salt), salt: salt });
    const t = { teacherId: 'T_demo1', name: '王老師', account: 'teacher1', email: 'teacher1@demo.edu.tw', role: 'teacher', active: 'TRUE', createdAt: now_() };
    t.salt = newSalt_(); t.pwHash = hash_('teacher123', t.salt);
    insert_('Teachers', t);
    const sch = insert_('Schools', { schoolId: 'SCH_demo', name: '測試國中' });
    insert_('Classes', { classId: 'C_demo810', schoolId: sch.schoolId, className: '810', ownerTeacherId: 'T_demo1', loginMode: 'password', createdAt: now_() });
    [['1','王小明'],['2','陳小華'],['3','林大同']].forEach(function (r, i) {
      const s = newSalt_();
      insert_('Students', { studentId: 'S_demo' + r[0], classId: 'C_demo810', seat: r[0], name: r[1], email: '', pwHash: hash_('pass0' + (i + 1), s), salt: s, mustChangePw: i === 0 ? 'TRUE' : 'FALSE' });
    });
    const tk = teacherLogin('teacher1', 'teacher123').token;
    const tpl = JSON.parse(JSON.stringify(TEMPLATES_.heat51));
    tpl.status = 'open'; tpl.classIds = ['C_demo810'];
    tpl.steps.splice(1, 0, { type: 'photo', title: '拍照上傳紀錄頁', content: {
      prompt: '把紀錄 1 表格和紀錄 2 圖形整頁直拍，字要清楚、不要反光。', photoCount: 1, maxRetries: 1,
      gradingMode: 'ai', strictness: 'normal', referenceData: '水 0,5,10,15,20℃；甘油 0,9,18,27,35℃',
      rubric: [{ name: '紀錄 1 表格', check: '數據完整、ΔT＝T−T₀ 計算正確', points: 2 }, { name: '紀錄 2 圖形', check: '座標點正確、畫出趨勢線、標示圖例', points: 2 }] } });
    t_saveExperiment(tk, tpl);
    logout(tk);
  })();
`;

const fakeRun = `
  window.google = { script: { run: (function () {
    function make(ok, fail) {
      return new Proxy({}, { get: function (_, name) {
        if (name === 'withSuccessHandler') return function (f) { return make(f, fail); };
        if (name === 'withFailureHandler') return function (f) { return make(ok, f); };
        return function () {
          const args = JSON.parse(JSON.stringify(Array.prototype.slice.call(arguments)));
          setTimeout(function () {
            try { const r = window[name].apply(null, args); ok && ok(r === undefined ? r : JSON.parse(JSON.stringify(r))); }
            catch (e) { console.warn('[server]', name, e.message); fail && fail(e); }
          }, 150);
        };
      } });
    }
    return make(null, null);
  })() } };
`;

let html = src('index.html')
  .replace("<?!= include('styles'); ?>", src('styles.html'))
  .replace("<?!= include('app'); ?>", src('app.html'))
  .replace("<?= initialView ?>", 'student')
  .replace('<base target="_top">', '');

const head = '<script>' + fs.readFileSync(path.join(__dirname, 'gas-mock.js'), 'utf8') + '</script>\n' +
  '<script>' + backend + '\n' + seed + '\n' + fakeRun + '</script>\n';
html = html.replace('<body>', '<body>\n<div style="background:#fde68a;padding:6px 12px;font-size:13px">本機預覽（模擬資料，重新整理即重置）｜admin / admin123｜teacher1 / teacher123｜810 班 1～3 號：pass01～pass03</div>\n' + head);

const out = path.join(__dirname, 'preview.html');
fs.writeFileSync(out, html);
console.log('已產生 ' + out);
