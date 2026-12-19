/**
 * run-tests.js — 用模擬環境跑後端（src/*.gs）的第 1 階段流程
 * 執行：node test/run-tests.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const mock = require('./gas-mock.js');
const ctx = vm.createContext(Object.assign({ console }, mock));
const srcDir = path.join(__dirname, '..', 'src');
['Db.gs', 'Auth.gs', 'Teacher.gs', 'Experiment.gs', 'Upload.gs', 'Ai.gs', 'Templates.gs'].forEach(f => {
  vm.runInContext(fs.readFileSync(path.join(srcDir, f), 'utf8'), ctx, { filename: f });
});
const G = fn => ctx[fn] || vm.runInContext(fn, ctx);

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failed++; console.log('  ✗ ' + name + '\n      ' + e.message); }
}
function throwsMsg(fn, re) {
  try { fn(); } catch (e) { assert.match(e.message, re); return; }
  throw new Error('預期會出錯，但沒有：' + re);
}
const call = (fn, ...a) => vm.runInContext(fn, ctx)(...a);

console.log('第 1 階段後端測試');

let adminPw;
test('setup 建立資料表與管理員', () => {
  call('setup');
  const line = mock.__mock.logs.find(l => l.includes('初始密碼'));
  assert.ok(line, '應該印出管理員密碼');
  adminPw = line.match(/初始密碼：(\S+)（/)[1];
  assert.strictEqual(adminPw.length, 10);
  const ss = Object.values(mock.__mock.spreadsheets)[0];
  assert.ok(ss.getSheetByName('Students'));
  assert.strictEqual(ss.getSheetByName('工作表1'), null, '預設工作表應刪除');
});

test('setup 重跑不會重複建立管理員', () => {
  call('setup');
  assert.strictEqual(call('readAll_', 'Teachers').length, 1);
});

let adminTk, t1Tk, t2Tk, t1Pw;
test('管理員登入', () => {
  const r = call('teacherLogin', 'admin', adminPw);
  assert.strictEqual(r.role, 'admin');
  adminTk = r.token;
});

test('管理員新增兩位教師', () => {
  const a = call('a_createTeacher', adminTk, { account: 'teacher1', name: '王老師', email: 'T1@school.edu.tw' });
  t1Pw = a.password;
  const b = call('a_createTeacher', adminTk, { account: 'teacher2', name: '李老師' });
  t1Tk = call('teacherLogin', 'teacher1', t1Pw).token;
  t2Tk = call('teacherLogin', 'teacher2', b.password).token;
  throwsMsg(() => call('a_createTeacher', adminTk, { account: 'teacher1', name: 'x' }), /已存在/);
  throwsMsg(() => call('a_createTeacher', adminTk, { account: '王', name: 'x' }), /英數字/);
});

test('一般教師不能管理教師帳號', () => {
  throwsMsg(() => call('a_listTeachers', t1Tk), /沒有權限/);
});

test('教師登入密碼錯 5 次後鎖定', () => {
  for (let i = 0; i < 4; i++) throwsMsg(() => call('teacherLogin', 'teacher2', 'wrong'), /還可以再試/);
  throwsMsg(() => call('teacherLogin', 'teacher2', 'wrong'), /過多/);
  throwsMsg(() => call('teacherLogin', 'teacher2', 'whatever'), /15 分鐘/);
});

let classId;
test('教師建立班級（學校自動建立），重複會擋', () => {
  classId = call('t_createClass', t1Tk, { schoolName: '測試國中', className: '810', loginMode: 'password' });
  throwsMsg(() => call('t_createClass', t1Tk, { schoolName: '測試國中', className: '810' }), /已經存在/);
  const opt = call('getLoginOptions');
  assert.strictEqual(opt.schools.length, 1);
  assert.strictEqual(opt.classes[0].className, '810');
});

let created;
test('匯入名單：標題列、Tab/逗號分隔、座號 01 正規化', () => {
  const text = '座號\t姓名\n01\t王小明\n2,陳小華\n3 林大\n';
  const r = call('t_importStudents', t1Tk, classId, text, 'merge');
  created = r.created;
  assert.strictEqual(r.created.length, 3);
  assert.strictEqual(JSON.stringify(r.created.map(x => x.seat)), '["1","2","3"]');
  assert.ok(r.created.every(x => /^[a-z2-9]{6}$/.test(x.password)));
});

test('匯入名單有錯時整批不匯入', () => {
  throwsMsg(() => call('t_importStudents', t1Tk, classId, '1\t甲\nabc\t乙\n5', 'merge'), /座號不正確[\s\S]*少了姓名/);
  throwsMsg(() => call('t_importStudents', t1Tk, classId, '1\t甲\n1\t乙', 'merge'), /重複/);
  assert.strictEqual(call('t_listStudents', t1Tk, classId).length, 3);
});

test('合併匯入：同座號更新姓名、密碼不變', () => {
  const r = call('t_importStudents', t1Tk, classId, '3\t林大同\n4\t張四', 'merge');
  assert.strictEqual(r.created.length, 1);
  assert.strictEqual(r.updated, 1);
  const list = call('t_listStudents', t1Tk, classId);
  assert.strictEqual(list.find(s => s.seat === '3').name, '林大同');
  call('studentLogin', classId, '3', created[2].password); // 舊密碼仍可用
});

test('座號下拉只給遮蔽姓名', () => {
  const seats = call('getClassSeats', classId);
  assert.strictEqual(JSON.stringify(seats.map(s => s.maskedName)), '["王○明","陳○華","林○同","張○"]');
});

test('其他教師不能看或改別人的班級', () => {
  throwsMsg(() => call('t_listStudents', t2Tk, classId), /不是你的班級/);
  throwsMsg(() => call('t_importStudents', t2Tk, classId, '9\t駭客', 'merge'), /不是你的班級/);
  assert.strictEqual(call('t_listClasses', t2Tk).length, 0);
  assert.strictEqual(call('t_listClasses', adminTk).length, 1, '管理員看得到全部');
});

let stuTk;
test('學生登入：首次需改密碼，改完再登入不需改', () => {
  const r = call('studentLogin', classId, '01', created[0].password);
  assert.strictEqual(r.mustChangePw, true);
  assert.strictEqual(r.profile.name, '王小明');
  assert.strictEqual(r.profile.schoolName, '測試國中');
  stuTk = r.token;
  throwsMsg(() => call('studentChangePassword', stuTk, 'bad', 'newpass1'), /不正確/);
  throwsMsg(() => call('studentChangePassword', stuTk, created[0].password, '123'), /至少 6/);
  call('studentChangePassword', stuTk, created[0].password, 'mypass99');
  const r2 = call('studentLogin', classId, '1', 'mypass99');
  assert.strictEqual(r2.mustChangePw, false);
  throwsMsg(() => call('studentLogin', classId, '1', created[0].password), /密碼錯誤/);
});

test('學生 token 不能呼叫教師功能', () => {
  throwsMsg(() => call('t_listClasses', stuTk), /沒有權限/);
});

test('登出後 token 失效', () => {
  call('logout', stuTk);
  throwsMsg(() => call('studentMe', stuTk), /逾時/);
});

test('重設單人密碼與全班密碼', () => {
  const list = call('t_listStudents', t1Tk, classId);
  const one = call('t_resetPasswords', t1Tk, classId, [list[0].studentId]);
  assert.strictEqual(one.length, 1);
  assert.strictEqual(call('studentLogin', classId, '1', one[0].password).mustChangePw, true);
  const all = call('t_resetPasswords', t1Tk, classId, []);
  assert.strictEqual(all.length, 4);
  call('studentLogin', classId, '4', all[3].password);
});

test('取代匯入會刪掉名單中沒有的座號', () => {
  const r = call('t_importStudents', t1Tk, classId, '1\t王小明\n2\t陳小華', 'replace');
  assert.strictEqual(r.removed, 2);
  assert.strictEqual(call('t_listStudents', t1Tk, classId).length, 2);
});

test('Google 登入模式：Email 比對、密碼登入被擋', () => {
  const gid = call('t_createClass', t1Tk, { schoolName: '測試國中', className: '811', loginMode: 'google' });
  call('t_importStudents', t1Tk, gid, '1\t趙一\tS1@School.edu.tw', 'merge');
  throwsMsg(() => call('studentLogin', gid, '1', 'x'), /Google/);
  mock.__mock.sessionUser.email = 'nobody@school.edu.tw';
  throwsMsg(() => call('studentGoogleLogin'), /名單中沒有/);
  mock.__mock.sessionUser.email = 's1@school.edu.tw';
  const r = call('studentGoogleLogin');
  assert.strictEqual(r.profile.name, '趙一');
  assert.strictEqual(r.mustChangePw, false);
  mock.__mock.sessionUser.email = 't1@school.edu.tw';
  assert.strictEqual(call('teacherGoogleLogin').profile.account, 'teacher1');
});

test('停用教師後無法登入', () => {
  const t2 = call('a_listTeachers', adminTk).find(t => t.account === 'teacher1');
  call('a_setTeacherActive', adminTk, t2.teacherId, false);
  throwsMsg(() => call('teacherLogin', 'teacher1', t1Pw), /停用/);
  call('a_setTeacherActive', adminTk, t2.teacherId, true);
  call('teacherLogin', 'teacher1', t1Pw);
});

test('刪除班級連同學生名單', () => {
  const n = call('t_deleteClass', t1Tk, classId);
  assert.strictEqual(n, 2);
  assert.ok(!call('readAll_', 'Students').some(s => s.classId === classId));
});

test('稽核紀錄有寫入', () => {
  const logs = call('readAll_', 'AuditLog').map(l => l.action);
  ['teacher.create', 'class.create', 'students.import', 'student.changePassword', 'class.delete'].forEach(a => assert.ok(logs.includes(a), '缺少 ' + a));
});

test('SHA-256 實作正確', () => {
  const hex = mock.__mock.sha256Bytes('abc').map(b => ('0' + (b & 0xff).toString(16)).slice(-2)).join('');
  assert.strictEqual(hex, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

// ======================= 第 2 階段 =======================
console.log('\n第 2 階段後端測試');
const J = x => JSON.parse(JSON.stringify(x));

let expId, cls2, stuA, stuB, pwA;
test('從範本建立實驗並讀回', () => {
  expId = call('t_createFromTemplate', t1Tk, 'heat51');
  const e = J(call('t_getExperiment', t1Tk, expId));
  assert.strictEqual(e.steps.length, 3);
  assert.strictEqual(e.steps[2].content.chart.series.length, 2);
  assert.strictEqual(e.steps[1].questions[1].answer, 1);
  assert.strictEqual(e.status, 'draft');
});

test('其他老師看不到也改不了', () => {
  throwsMsg(() => call('t_getExperiment', t2Tk, expId), /不是你的實驗/);
  assert.strictEqual(call('t_listExperiments', t2Tk).length, 0);
});

test('儲存驗證：缺正解、參考圖數值個數不符', () => {
  const e = J(call('t_getExperiment', t1Tk, expId));
  const bad1 = J(e); bad1.steps[1].questions[0].answer = 9;
  throwsMsg(() => call('t_saveExperiment', t1Tk, bad1), /正確答案/);
  const bad2 = J(e); bad2.steps[2].content.chart.series[0].values.pop();
  throwsMsg(() => call('t_saveExperiment', t1Tk, bad2), /個數/);
  const bad3 = J(e); bad3.steps[1].questions[0].options[2] = ' ';
  throwsMsg(() => call('t_saveExperiment', t1Tk, bad3), /不可空白/);
});

test('指派班級（只能指派自己的班）並開放；學生看得到', () => {
  cls2 = call('t_createClass', t1Tk, { schoolName: '測試國中', className: '820' });
  const r = call('t_importStudents', t1Tk, cls2, '1\t甲同學\n2\t乙同學', 'merge');
  pwA = r.created;
  const other = call('t_createClass', t2Tk, { schoolName: '測試國中', className: '899' });
  const e = J(call('t_getExperiment', t1Tk, expId));
  e.classIds = [cls2, other];
  const qIdsBefore = e.steps[1].questions.map(q => q.qId).join();
  call('t_saveExperiment', t1Tk, e);
  const e2 = J(call('t_getExperiment', t1Tk, expId));
  assert.strictEqual(JSON.stringify(e2.classIds), JSON.stringify([cls2]), '別人的班不能被指派');
  assert.strictEqual(e2.steps[1].questions.map(q => q.qId).join(), qIdsBefore, '儲存後題目 id 不變');
  stuA = call('studentLogin', cls2, '1', pwA[0].password).token;
  stuB = call('studentLogin', cls2, '2', pwA[1].password).token;
  assert.strictEqual(call('s_listExperiments', stuA).length, 0, '草稿不顯示');
  call('t_setExperimentStatus', t1Tk, expId, 'open');
  const list = J(call('s_listExperiments', stuA));
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].state, 'not_started');
});

test('學生取得的資料不含正解與解析', () => {
  const e = J(call('s_getExperiment', stuA, expId));
  const q = e.steps[1].questions[0];
  assert.ok(!('answer' in q) && !('explanation' in q));
});

test('依序解鎖：沒讀注意事項不能作答', () => {
  const e = J(call('s_getExperiment', stuA, expId));
  const q = e.steps[1].questions;
  throwsMsg(() => call('s_saveAnswers', stuA, expId, e.steps[1].stepId, { [q[0].qId]: 1 }, false), /請先完成「實驗注意事項」/);
});

let full;
test('作答流程：暫存、缺題擋下、完成、送出計分', () => {
  full = J(call('t_getExperiment', t1Tk, expId));
  const [info, p1, p2] = full.steps;
  call('s_completeInfo', stuA, expId, info.stepId);
  call('s_saveAnswers', stuA, expId, p1.stepId, { [p1.questions[0].qId]: 1 }, false);
  throwsMsg(() => call('s_saveAnswers', stuA, expId, p1.stepId, {}, true), /第 2、3 題/);
  const e = J(call('s_getExperiment', stuA, expId));
  assert.strictEqual(e.answers[p1.questions[0].qId], 1, '暫存的答案讀得回來');
  // 改答案（更新既有列）
  call('s_saveAnswers', stuA, expId, p1.stepId, { [p1.questions[0].qId]: 0, [p1.questions[1].qId]: 1, [p1.questions[2].qId]: 1 }, true);
  throwsMsg(() => call('s_submit', stuA, expId), /還沒完成：圖表判讀/);
  call('s_saveAnswers', stuA, expId, p2.stepId, { [p2.questions[0].qId]: 1, [p2.questions[1].qId]: 0, [p2.questions[2].qId]: 2 }, true);
  const r = J(call('s_submit', stuA, expId));
  assert.strictEqual(r.pages[0].score, 2, 'P1 答錯 1 題');
  assert.strictEqual(r.pages[1].score, 3);
  assert.strictEqual(r.total, 5); assert.strictEqual(r.max, 6);
  assert.strictEqual(r.change, 1);
  assert.strictEqual(r.pages[0].items[0].correct, false);
  assert.strictEqual(r.pages[0].items[0].answer, 1);
  assert.ok(!('flat' in r));
  assert.strictEqual(call('readAll_', 'Answers').filter(a => a.isCorrect === 'FALSE').length, 1);
});

test('送出後不能再改，重新進入看得到分析', () => {
  throwsMsg(() => call('s_saveAnswers', stuA, expId, full.steps[1].stepId, {}, false), /已經送出/);
  const e = J(call('s_getExperiment', stuA, expId));
  assert.strictEqual(e.submitted, true);
  assert.strictEqual(e.result.total, 5);
  assert.strictEqual(J(call('s_listExperiments', stuA))[0].state, 'submitted');
});

test('關閉後未送出的學生看不到；已送出的仍可看成績', () => {
  call('s_completeInfo', stuB, expId, full.steps[0].stepId);
  call('t_setExperimentStatus', t1Tk, expId, 'closed');
  assert.strictEqual(call('s_listExperiments', stuB).length, 0);
  throwsMsg(() => call('s_getExperiment', stuB, expId), /沒有開放/);
  assert.strictEqual(J(call('s_getExperiment', stuA, expId)).submitted, true);
});

test('開放時段外不顯示', () => {
  const e = J(call('t_getExperiment', t1Tk, expId));
  e.status = 'open'; e.openFrom = '2099-01-01T00:00';
  call('t_saveExperiment', t1Tk, e);
  assert.strictEqual(call('s_listExperiments', stuB).length, 0);
  e.openFrom = ''; call('t_saveExperiment', t1Tk, e);
  assert.strictEqual(call('s_listExperiments', stuB).length, 1);
});

test('有人送出後不能刪除；複本可刪', () => {
  throwsMsg(() => call('t_deleteExperiment', t1Tk, expId), /不能刪除/);
  const copy = call('t_copyExperiment', t1Tk, expId);
  const c = J(call('t_getExperiment', t1Tk, copy));
  assert.ok(c.title.endsWith('（複本）'));
  assert.strictEqual(c.classIds.length, 0);
  assert.strictEqual(c.status, 'draft');
  call('t_deleteExperiment', t1Tk, copy);
  assert.ok(!call('readAll_', 'Steps').some(s => s.expId === copy));
});

test('老師清單統計人數', () => {
  const l = J(call('t_listExperiments', t1Tk)).find(x => x.expId === expId);
  assert.strictEqual(l.started, 2); assert.strictEqual(l.submitted, 1);
  assert.strictEqual(JSON.stringify(l.classes), '["820"]');
});

// ======================= 第 3 階段 =======================
console.log('\n第 3 階段後端測試（照片上傳＋人工批改）');
const IMG = { data: Buffer.from('fake-jpeg-bytes').toString('base64'), mime: 'image/jpeg' };
const photoStep = (over) => Object.assign({
  type: 'photo', title: '上傳紀錄頁',
  content: { prompt: '整張直拍', photoCount: 1, maxRetries: 1, rubric: [
    { name: '紀錄 1 表格', check: 'ΔT 計算正確', points: 2 },
    { name: '紀錄 2 圖形', check: '趨勢線', points: 2 }
  ] }
}, over || {});

let pExp, pFull, stuC, stuD, photoStepId;
test('照片步驟驗證：張數、重傳次數、評分項目', () => {
  const tpl = J(call('t_getExperiment', t1Tk, call('t_createFromTemplate', t1Tk, 'heat51')));
  const bad = s => { const e = J(tpl); delete e.expId; e.steps.splice(1, 0, s); return e; };
  throwsMsg(() => call('t_saveExperiment', t1Tk, bad(photoStep({ content: { photoCount: 4, rubric: [{ name: 'a', points: 1 }] } }))), /1～3 張/);
  throwsMsg(() => call('t_saveExperiment', t1Tk, bad(photoStep({ content: { photoCount: 1, maxRetries: 5, rubric: [{ name: 'a', points: 1 }] } }))), /0～3 次/);
  throwsMsg(() => call('t_saveExperiment', t1Tk, bad(photoStep({ content: { photoCount: 1, rubric: [] } }))), /評分項目/);
  call('t_deleteExperiment', t1Tk, tpl.expId);
});

test('建立含照片步驟的實驗；學生端看不到評分細節', () => {
  const tpl = J(call('t_getExperiment', t1Tk, call('t_createFromTemplate', t1Tk, 'heat51')));
  tpl.steps.splice(1, 0, photoStep());
  tpl.status = 'open'; tpl.classIds = [cls2]; tpl.title = '照片測試';
  call('t_saveExperiment', t1Tk, tpl);
  pExp = tpl.expId;
  pFull = J(call('t_getExperiment', t1Tk, pExp));
  photoStepId = pFull.steps[1].stepId;
  assert.strictEqual(pFull.steps[1].content.rubric[0].check, 'ΔT 計算正確');
  const r = call('t_importStudents', t1Tk, cls2, '3\t丙同學\n4\t丁同學', 'merge');
  stuC = call('studentLogin', cls2, '3', r.created[0].password).token;
  stuD = call('studentLogin', cls2, '4', r.created[1].password).token;
  const e = J(call('s_getExperiment', stuC, pExp));
  const st = e.steps[1];
  assert.strictEqual(st.type, 'photo');
  assert.ok(!('check' in st.content.rubric[0]), '學生不該看到檢查內容');
  assert.strictEqual(st.photo.canUpload, true);
  assert.strictEqual(st.photo.roundsLeft, 2);
});

test('上傳檢查：依序解鎖、張數、格式', () => {
  throwsMsg(() => call('s_uploadPhotos', stuC, pExp, photoStepId, [IMG]), /請先完成/);
  call('s_completeInfo', stuC, pExp, pFull.steps[0].stepId);
  throwsMsg(() => call('s_uploadPhotos', stuC, pExp, photoStepId, []), /選擇照片/);
  throwsMsg(() => call('s_uploadPhotos', stuC, pExp, photoStepId, [IMG, IMG]), /要上傳 1 張/);
  throwsMsg(() => call('s_uploadPhotos', stuC, pExp, photoStepId, [{ data: IMG.data, mime: 'application/pdf' }]), /圖片格式/);
});

let up1;
test('上傳成功 → 待批改；批改前換照片會取代同一次', () => {
  const r = J(call('s_uploadPhotos', stuC, pExp, photoStepId, [IMG]));
  assert.ok(r.doneStepIds.includes(photoStepId), '上傳後步驟完成');
  assert.strictEqual(r.photo.rounds.length, 1);
  assert.strictEqual(r.photo.rounds[0].status, 'pending');
  const oldFile = JSON.parse(call('readAll_', 'Uploads')[0].fileId)[0];
  const r2 = J(call('s_uploadPhotos', stuC, pExp, photoStepId, [IMG]));
  assert.strictEqual(r2.photo.rounds.length, 1, '仍是第 1 次');
  assert.strictEqual(mock.__mock.driveFiles[oldFile].trashed, true, '舊照片丟垃圾桶');
  up1 = r2.photo.rounds[0].uploadId;
  const f = mock.__mock.driveFiles[JSON.parse(call('findOne_', 'Uploads', 'uploadId', up1).fileId)[0]];
  assert.strictEqual(f.getName(), '820_3_丙同學_步驟1_第1次.jpg');
  assert.strictEqual(f.parent.name, '820');
  assert.strictEqual(f.parent.parent.parent.name, '照片測試');
  assert.strictEqual(J(call('s_getPhotos', stuC, up1))[0].indexOf('data:image/jpeg;base64,'), 0);
  throwsMsg(() => call('s_getPhotos', stuD, up1), /找不到/);
});

test('老師待批改清單與權限', () => {
  const l = J(call('t_listUploads', t1Tk, { expId: pExp }));
  assert.strictEqual(l.rows.length, 1);
  assert.strictEqual(l.rows[0].name, '丙同學');
  assert.strictEqual(l.counts.pending, 1);
  assert.strictEqual(J(call('t_listUploads', t2Tk, {})).rows.length, 0);
  throwsMsg(() => call('t_getUpload', t2Tk, up1), /不是你的實驗/);
  throwsMsg(() => call('t_getUpload', stuC, up1), /沒有權限/);
  const d = J(call('t_getUpload', t1Tk, up1));
  assert.strictEqual(d.rubric.length, 2);
  assert.strictEqual(d.images.length, 1);
  assert.strictEqual(J(call('t_listExperiments', t1Tk)).find(x => x.expId === pExp).pending, 1);
});

test('批改：缺結果擋下；存草稿學生看不到；批次發佈後看得到', () => {
  throwsMsg(() => call('t_gradeUpload', t1Tk, up1, { items: [{ result: '正確' }] }, false), /紀錄 2 圖形.*還沒選擇/);
  const g = J(call('t_gradeUpload', t1Tk, up1, { items: [{ result: '正確' }, { result: '需修正', comment: '少趨勢線' }], comment: '加油' }, false));
  assert.strictEqual(g.score, 2); assert.strictEqual(g.gradeStatus, 'draft');
  assert.strictEqual(J(call('s_getExperiment', stuC, pExp)).steps[1].photo.rounds[0].status, 'pending');
  assert.strictEqual(call('t_publishUploads', t1Tk, [up1]), 1);
  const st = J(call('s_getExperiment', stuC, pExp)).steps[1];
  assert.strictEqual(st.photo.rounds[0].status, 'published');
  assert.strictEqual(st.photo.rounds[0].result.items[1].comment, '少趨勢線');
  assert.strictEqual(st.photo.canUpload, true);
  assert.strictEqual(st.photo.roundsLeft, 1);
  assert.strictEqual(J(call('t_listUploads', t1Tk, { expId: pExp })).rows.length, 0, '已發佈不在待批改');
});

test('送出：總分含照片；送出後補傳第 2 次、發佈後總分更新、全對不能再傳', () => {
  const [, , p1, p2] = pFull.steps;
  const ans = (p, arr) => { const o = {}; p.questions.forEach((q, i) => { o[q.qId] = arr[i]; }); return o; };
  call('s_saveAnswers', stuC, pExp, p1.stepId, ans(p1, [1, 1, 1]), true);
  call('s_saveAnswers', stuC, pExp, p2.stepId, ans(p2, [1, 0, 2]), true);
  const r = J(call('s_submit', stuC, pExp));
  assert.strictEqual(r.total, 8); assert.strictEqual(r.max, 10);
  assert.strictEqual(r.photos[0].score, 2);
  assert.strictEqual(r.waiting, 0);
  const up = J(call('s_uploadPhotos', stuC, pExp, photoStepId, [IMG]));
  assert.strictEqual(up.photo.rounds.length, 2);
  const e = J(call('s_getExperiment', stuC, pExp));
  assert.strictEqual(e.result.waiting, 1, '第 2 次等批改');
  assert.strictEqual(e.result.total, 8, '先沿用第 1 次分數');
  call('t_gradeUpload', t1Tk, up.photo.rounds[1].uploadId, { items: [{ result: '正確' }, { result: '正確' }] }, true);
  assert.strictEqual(call('findAttempt_', pExp, J(call('studentMe', stuC)).studentId).totalScore, '10');
  const st = J(call('s_getExperiment', stuC, pExp)).steps[1];
  assert.strictEqual(st.photo.canUpload, false);
  throwsMsg(() => call('s_uploadPhotos', stuC, pExp, photoStepId, [IMG]), /全部正確/);
});

test('重傳次數用完就不能再傳', () => {
  call('s_completeInfo', stuD, pExp, pFull.steps[0].stepId);
  const bad = { items: [{ result: '無法判讀' }, { result: '需修正' }] };
  for (let i = 0; i < 2; i++) {
    const u = J(call('s_uploadPhotos', stuD, pExp, photoStepId, [IMG]));
    call('t_gradeUpload', t1Tk, u.photo.rounds[i].uploadId, bad, true);
  }
  throwsMsg(() => call('s_uploadPhotos', stuD, pExp, photoStepId, [IMG]), /用完/);
});

test('刪除實驗（無人送出）連同照片一起清掉', () => {
  const tpl = J(call('t_getExperiment', t1Tk, call('t_createFromTemplate', t1Tk, 'heat51')));
  tpl.steps.splice(1, 0, photoStep());
  tpl.status = 'open'; tpl.classIds = [cls2];
  call('t_saveExperiment', t1Tk, tpl);
  const f = J(call('t_getExperiment', t1Tk, tpl.expId));
  call('s_completeInfo', stuD, tpl.expId, f.steps[0].stepId);
  const u = J(call('s_uploadPhotos', stuD, tpl.expId, f.steps[1].stepId, [IMG]));
  const fid = JSON.parse(call('findOne_', 'Uploads', 'uploadId', u.photo.rounds[0].uploadId).fileId)[0];
  call('t_deleteExperiment', t1Tk, tpl.expId);
  assert.strictEqual(mock.__mock.driveFiles[fid].trashed, true);
  assert.ok(!call('readAll_', 'Uploads').some(x => x.uploadId === u.photo.rounds[0].uploadId));
});

// ======================= 第 4 階段 =======================
console.log('\n第 4 階段後端測試（AI 批改）');
const F = mock.__mock.fetch;
const aiReply = (items, conf, extra) => ({ code: 200, body: Object.assign({
  model: 'claude-sonnet-5-5', stop_reason: 'end_turn', usage: { input_tokens: 1500, output_tokens: 300 },
  content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify({
    items: items.map((r, i) => ({ name: '項目' + i, result: r, comment: '評語' + i })), summary: '水 ΔT=20', overall: '做得不錯', confidence: conf }) }]
}, extra || {}) });
let aiExp, aiFull, aiStepId, stuE, stuF2;

test('AI 設定：只有管理員能改；金鑰不回傳、格式檢查', () => {
  throwsMsg(() => call('a_getAiSettings', t1Tk), /沒有權限/);
  let s = J(call('a_getAiSettings', adminTk));
  assert.strictEqual(s.hasKey, false); assert.strictEqual(s.model, 'claude-sonnet-5-5'); assert.strictEqual(s.threshold, 0.6);
  throwsMsg(() => call('a_saveAiSettings', adminTk, { apiKey: 'abc', model: 'claude-sonnet-5-5', dailyLimit: 5, threshold: 0.6 }), /sk-ant-/);
  throwsMsg(() => call('a_saveAiSettings', adminTk, { model: 'claude-sonnet-5-5', dailyLimit: 5, threshold: 2 }), /0～1/);
  s = J(call('a_saveAiSettings', adminTk, { apiKey: 'sk-ant-test-1234567890abcd', model: 'claude-sonnet-5-5', dailyLimit: 50, threshold: 0.6 }));
  assert.strictEqual(s.hasKey, true); assert.strictEqual(s.keyHint, '…abcd');
  assert.ok(!JSON.stringify(s).includes('1234567890'), '不能回傳完整金鑰');
  s = J(call('a_saveAiSettings', adminTk, { model: 'claude-sonnet-5-5', dailyLimit: 50, threshold: 0.6 }));
  assert.strictEqual(s.hasKey, true, '留空不會清掉金鑰');
});

test('照片步驟的批改方式、寬鬆度存檔；學生只看到批改方式', () => {
  const tpl = J(call('t_getExperiment', t1Tk, call('t_createFromTemplate', t1Tk, 'heat51')));
  const ps = photoStep();
  Object.assign(ps.content, { gradingMode: 'ai', strictness: 'strict', referenceData: '水 20℃' });
  tpl.steps.splice(1, 0, ps);
  tpl.status = 'open'; tpl.classIds = [cls2]; tpl.title = 'AI 測試';
  call('t_saveExperiment', t1Tk, tpl);
  aiExp = tpl.expId;
  aiFull = J(call('t_getExperiment', t1Tk, aiExp));
  aiStepId = aiFull.steps[1].stepId;
  assert.strictEqual(aiFull.steps[1].content.gradingMode, 'ai');
  assert.strictEqual(aiFull.steps[1].content.strictness, 'strict');
  const r = call('t_importStudents', t1Tk, cls2, '5\t戊同學\n6\t己同學', 'merge');
  stuE = call('studentLogin', cls2, '5', r.created[0].password).token;
  stuF2 = call('studentLogin', cls2, '6', r.created[1].password).token;
  const st = J(call('s_getExperiment', stuE, aiExp)).steps[1];
  assert.strictEqual(st.content.gradingMode, 'ai');
  assert.ok(!('referenceData' in st.content), '學生看不到標準答案');
  call('s_completeInfo', stuE, aiExp, aiFull.steps[0].stepId);
  call('s_completeInfo', stuF2, aiExp, aiFull.steps[0].stepId);
});

test('AI 有把握 → 直接發佈；請求格式正確；分數由系統計算', () => {
  F.calls.length = 0;
  F.handler = () => aiReply(['正確', '需修正'], 0.9);
  const r = J(call('s_uploadPhotos', stuE, aiExp, aiStepId, [IMG]));
  assert.deepStrictEqual(r.ai, { ok: true, published: true });
  assert.strictEqual(r.photo.rounds[0].status, 'published');
  const res = r.photo.rounds[0].result;
  assert.strictEqual(res.score, 2); assert.strictEqual(res.gradedBy, 'AI');
  assert.strictEqual(res.items[0].name, '紀錄 1 表格', '項目名稱用規準的');
  assert.strictEqual(res.comment, '做得不錯');
  const c = F.calls[0];
  assert.strictEqual(c.url, 'https://api.anthropic.com/v1/messages');
  assert.strictEqual(c.opts.headers['x-api-key'], 'sk-ant-test-1234567890abcd');
  assert.ok(c.opts.headers['anthropic-version']);
  assert.strictEqual(c.opts.headers['anthropic-beta'], 'server-side-fallback-2026-07-01');
  assert.strictEqual(c.body.model, 'claude-sonnet-5-5');
  assert.strictEqual(c.body.fallbacks, 'default');
  assert.strictEqual(c.body.output_config.format.type, 'json_schema');
  assert.strictEqual(c.body.messages[0].content[0].type, 'image');
  assert.strictEqual(c.body.messages[0].content[0].source.media_type, 'image/jpeg');
  const txt = c.body.messages[0].content[1].text;
  assert.ok(txt.includes('ΔT 計算正確') && txt.includes('水 20℃') && txt.includes('嚴格'), '規準、標準答案、寬鬆度要送給 AI');
  assert.ok(!('thinking' in c.body) && !('temperature' in c.body));
  const u = J(call('a_getAiSettings', adminTk)).usage;
  assert.strictEqual(u.dayCalls, 1); assert.strictEqual(u.monthIn, 1500); assert.strictEqual(u.monthOut, 300);
});

test('信心低或無法判讀 → 留給老師覆核，批改畫面帶入 AI 建議', () => {
  F.handler = () => aiReply(['正確', '無法判讀'], 0.95);
  const r = J(call('s_uploadPhotos', stuF2, aiExp, aiStepId, [IMG]));
  assert.deepStrictEqual(r.ai, { ok: true, published: false });
  assert.strictEqual(r.photo.rounds[0].status, 'pending');
  const id = r.photo.rounds[0].uploadId;
  const row = J(call('t_listUploads', t1Tk, { expId: aiExp })).rows.find(x => x.uploadId === id);
  assert.strictEqual(row.ai.review, true);
  const d = J(call('t_getUpload', t1Tk, id));
  assert.strictEqual(d.ai.items[1].result, '無法判讀');
  assert.ok(d.ai.reasons.some(x => /無法判讀/.test(x)));
  assert.strictEqual(d.result, null);
  // 換照片 → 重新批改；這次信心低
  F.handler = () => aiReply(['正確', '正確'], 0.3);
  const r2 = J(call('s_uploadPhotos', stuF2, aiExp, aiStepId, [IMG]));
  assert.strictEqual(r2.photo.rounds[0].status, 'pending');
  assert.ok(J(call('t_getUpload', t1Tk, id)).ai.reasons.some(x => /信心 0.30/.test(x)));
  // 老師確認後發佈
  call('t_gradeUpload', t1Tk, id, { items: [{ result: '正確' }, { result: '正確' }] }, true);
  assert.strictEqual(J(call('s_getExperiment', stuF2, aiExp)).steps[1].photo.rounds[0].result.gradedBy, call('findOne_', 'Teachers', 'account', 'teacher1').teacherId);
});

test('AI 失敗：5xx 重試 2 次後留給老師；401 不重試', () => {
  const tpl = J(call('t_getExperiment', t1Tk, aiExp));
  const r0 = call('t_importStudents', t1Tk, cls2, '7\t庚同學', 'merge');
  const stuG = call('studentLogin', cls2, '7', r0.created[0].password).token;
  call('s_completeInfo', stuG, aiExp, tpl.steps[0].stepId);
  F.calls.length = 0;
  F.handler = () => ({ code: 529, body: { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } } });
  const r = J(call('s_uploadPhotos', stuG, aiExp, aiStepId, [IMG]));
  assert.strictEqual(F.calls.length, 3, '1 次＋重試 2 次');
  assert.deepStrictEqual(r.ai, { ok: false, published: false });
  assert.strictEqual(r.photo.rounds[0].status, 'pending', '學生不會卡住');
  const id = r.photo.rounds[0].uploadId;
  assert.match(J(call('t_getUpload', t1Tk, id)).ai.error, /忙碌/);
  F.calls.length = 0;
  F.handler = () => ({ code: 401, body: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } });
  throwsMsg(() => call('t_retryAi', t1Tk, id), /金鑰無效/);
  assert.strictEqual(F.calls.length, 1);
  // 老師手動請 AI 批改：結果只當建議，不自動發佈
  F.handler = () => aiReply(['正確', '正確'], 0.99);
  const d = J(call('t_retryAi', t1Tk, id));
  assert.strictEqual(d.gradeStatus, 'pending');
  assert.strictEqual(d.ai.ok, true); assert.strictEqual(d.ai.review, true);
});

test('拒答與格式錯誤都當失敗', () => {
  F.handler = () => aiReply(['正確', '正確'], 0.9, { stop_reason: 'refusal', content: [] });
  throwsMsg(() => call('t_trialGrade', t1Tk, aiFull.steps[1].content, [IMG]), /拒絕/);
  F.handler = () => ({ code: 200, body: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'not json' }] } });
  throwsMsg(() => call('t_trialGrade', t1Tk, aiFull.steps[1].content, [IMG]), /格式不正確/);
});

test('試批：用未存檔的設定，不寫入資料', () => {
  const before = call('readAll_', 'Uploads').length;
  F.handler = () => aiReply(['需修正', '正確'], 0.8);
  const c = Object.assign({}, aiFull.steps[1].content, { gradingMode: 'ai_review' });
  const r = J(call('t_trialGrade', t1Tk, c, [IMG]));
  assert.strictEqual(r.score, 2); assert.strictEqual(r.max, 4); assert.strictEqual(r.review, true);
  assert.strictEqual(call('readAll_', 'Uploads').length, before);
  throwsMsg(() => call('t_trialGrade', stuE, c, [IMG]), /沒有權限/);
});

test('AI 初評＋覆核模式：一律等老師；超過每日上限改人工', () => {
  const tpl = J(call('t_getExperiment', t1Tk, aiExp));
  tpl.steps[1].content.gradingMode = 'ai_review';
  call('t_saveExperiment', t1Tk, tpl);
  const r0 = call('t_importStudents', t1Tk, cls2, '8\t辛同學\n9\t壬同學', 'merge');
  const stuH = call('studentLogin', cls2, '8', r0.created[0].password).token;
  const stuI = call('studentLogin', cls2, '9', r0.created[1].password).token;
  [stuH, stuI].forEach(t => call('s_completeInfo', t, aiExp, tpl.steps[0].stepId));
  F.handler = () => aiReply(['正確', '正確'], 0.99);
  const r = J(call('s_uploadPhotos', stuH, aiExp, aiStepId, [IMG]));
  assert.strictEqual(r.photo.rounds[0].status, 'pending');
  assert.ok(J(call('t_getUpload', t1Tk, r.photo.rounds[0].uploadId)).ai.reasons[0].includes('覆核'));
  const used = J(call('a_getAiSettings', adminTk)).usage.dayCalls;
  call('a_saveAiSettings', adminTk, { model: 'claude-sonnet-5-5', dailyLimit: used, threshold: 0.6 });
  F.calls.length = 0;
  const r2 = J(call('s_uploadPhotos', stuI, aiExp, aiStepId, [IMG]));
  assert.strictEqual(F.calls.length, 0, '超過上限不呼叫');
  assert.strictEqual(r2.photo.rounds[0].status, 'pending');
  assert.match(J(call('t_getUpload', t1Tk, r2.photo.rounds[0].uploadId)).ai.error, /上限/);
});

test('人工模式不呼叫 AI；預設規準', () => {
  const tpl = J(call('t_getExperiment', t1Tk, call('t_createFromTemplate', t1Tk, 'heat51')));
  tpl.steps.splice(1, 0, photoStep());
  tpl.status = 'open'; tpl.classIds = [cls2];
  call('t_saveExperiment', t1Tk, tpl);
  const f = J(call('t_getExperiment', t1Tk, tpl.expId));
  assert.strictEqual(f.steps[1].content.gradingMode, 'manual', '預設人工');
  call('s_completeInfo', stuE, tpl.expId, f.steps[0].stepId);
  F.calls.length = 0;
  const u = J(call('s_uploadPhotos', stuE, tpl.expId, f.steps[1].stepId, [IMG]));
  assert.strictEqual(F.calls.length, 0);
  assert.strictEqual(u.ai, null);
  assert.ok(J(call('t_defaultRubric', t1Tk)).length >= 3);
});

console.log('\n結果：' + passed + ' 通過，' + failed + ' 失敗');
process.exit(failed ? 1 : 0);
