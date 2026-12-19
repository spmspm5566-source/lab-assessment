/**
 * Teacher.gs — 教師：班級與學生名單；管理員：教師帳號
 */

function normalizeSeat_(seat) {
  const n = parseInt(String(seat).trim(), 10);
  if (isNaN(n) || n <= 0 || n > 99) throw new Error('座號格式不正確：' + seat);
  return String(n);
}

/** 確認班級存在且屬於這位老師（管理員可存取全部）。 */
function ownClass_(sess, classId) {
  const cls = findOne_('Classes', 'classId', classId);
  if (!cls) throw new Error('找不到班級。');
  if (sess.role !== 'admin' && cls.ownerTeacherId !== sess.id) throw new Error('這不是你的班級。');
  return cls;
}

function findOrCreateSchool_(name) {
  const n = String(name || '').trim();
  if (!n) throw new Error('請輸入學校名稱。');
  const exist = readAll_('Schools').find(s => s.name === n);
  if (exist) return exist;
  return insert_('Schools', { schoolId: newId_('SCH'), name: n });
}

// ---------- 班級 ----------

function t_listClasses(token) {
  const s = requireSession_(token, ['teacher']);
  const schools = readAll_('Schools');
  const students = readAll_('Students');
  const teachers = s.role === 'admin' ? readAll_('Teachers') : [];
  return readAll_('Classes')
    .filter(c => s.role === 'admin' || c.ownerTeacherId === s.id)
    .map(c => {
      const sch = schools.find(x => x.schoolId === c.schoolId);
      const owner = teachers.find(x => x.teacherId === c.ownerTeacherId);
      return {
        classId: c.classId, className: c.className, schoolName: sch ? sch.name : '',
        loginMode: c.loginMode || 'password',
        studentCount: students.filter(st => st.classId === c.classId).length,
        ownerName: owner ? owner.name : ''
      };
    })
    .sort((a, b) => (a.schoolName + a.className).localeCompare(b.schoolName + b.className, 'zh-Hant', { numeric: true }));
}

function t_createClass(token, data) {
  const s = requireSession_(token, ['teacher']);
  const className = String(data.className || '').trim();
  if (!className) throw new Error('請輸入班級名稱。');
  const loginMode = data.loginMode === 'google' ? 'google' : 'password';
  return withLock_(() => {
    const school = findOrCreateSchool_(data.schoolName);
    const dup = readAll_('Classes').find(c => c.schoolId === school.schoolId && c.className === className);
    if (dup) throw new Error('「' + school.name + ' ' + className + '」已經存在。');
    const cls = insert_('Classes', {
      classId: newId_('C'), schoolId: school.schoolId, className: className,
      ownerTeacherId: s.id, loginMode: loginMode, createdAt: now_()
    });
    log_(s.id, 'class.create', cls.classId, school.name + ' ' + className);
    return cls.classId;
  });
}

function t_updateClass(token, classId, data) {
  const s = requireSession_(token, ['teacher']);
  ownClass_(s, classId);
  const patch = {};
  if (data.className !== undefined) {
    const n = String(data.className).trim();
    if (!n) throw new Error('班級名稱不可空白。');
    patch.className = n;
  }
  if (data.loginMode !== undefined) patch.loginMode = data.loginMode === 'google' ? 'google' : 'password';
  withLock_(() => update_('Classes', 'classId', classId, patch));
  log_(s.id, 'class.update', classId, JSON.stringify(patch));
  return true;
}

/** 刪除班級與其學生名單。 */
function t_deleteClass(token, classId) {
  const s = requireSession_(token, ['teacher']);
  const cls = ownClass_(s, classId);
  return withLock_(() => {
    const n = deleteWhere_('Students', st => st.classId === classId);
    deleteWhere_('Classes', c => c.classId === classId);
    log_(s.id, 'class.delete', classId, cls.className + '，學生 ' + n + ' 人');
    return n;
  });
}

// ---------- 學生名單 ----------

function t_listStudents(token, classId) {
  const s = requireSession_(token, ['teacher']);
  ownClass_(s, classId);
  return readAll_('Students')
    .filter(st => st.classId === classId)
    .map(st => ({ studentId: st.studentId, seat: st.seat, name: st.name, email: st.email, mustChangePw: st.mustChangePw === 'TRUE' }))
    .sort((a, b) => Number(a.seat) - Number(b.seat));
}

/**
 * 解析貼上的名單文字。每行：座號, 姓名[, Email]，分隔可用 Tab、逗號或空白。
 * 第一行若不是數字開頭視為標題列略過。
 */
function parseRoster_(text) {
  const lines = String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const rows = [];
  const errors = [];
  lines.forEach((line, i) => {
    const cells = line.split(/\t|,|，|\s+/).map(c => c.trim()).filter(Boolean);
    if (i === 0 && !/^\d/.test(cells[0] || '')) return; // 標題列
    if (cells.length < 2) { errors.push('第 ' + (i + 1) + ' 行少了姓名：' + line); return; }
    let seat;
    try { seat = normalizeSeat_(cells[0]); } catch (e) { errors.push('第 ' + (i + 1) + ' 行座號不正確：' + line); return; }
    const email = (cells[2] || '').toLowerCase();
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { errors.push('第 ' + (i + 1) + ' 行 Email 格式不正確：' + email); return; }
    rows.push({ seat: seat, name: cells[1], email: email });
  });
  const seen = {};
  rows.forEach(r => { if (seen[r.seat]) errors.push('座號 ' + r.seat + ' 重複'); seen[r.seat] = true; });
  return { rows: rows, errors: errors };
}

/**
 * 匯入名單。
 * mode = 'merge'：同座號更新姓名／Email（保留密碼），新座號新增
 * mode = 'replace'：另外刪除名單中沒有的座號
 * 回傳新建學生的初始密碼（只在這一次看得到）。
 */
function t_importStudents(token, classId, text, mode) {
  const s = requireSession_(token, ['teacher']);
  ownClass_(s, classId);
  const parsed = parseRoster_(text);
  if (parsed.errors.length) throw new Error('名單有問題，沒有匯入：\n' + parsed.errors.join('\n'));
  if (!parsed.rows.length) throw new Error('沒有讀到任何學生。');

  return withLock_(() => {
    const existing = readAll_('Students').filter(st => st.classId === classId);
    const created = [];
    const toInsert = [];
    const patches = {};
    let updated = 0;
    parsed.rows.forEach(r => {
      const ex = existing.find(st => st.seat === r.seat);
      if (ex) {
        if (ex.name !== r.name || ex.email !== r.email) {
          patches[ex.studentId] = { name: r.name, email: r.email };
          updated++;
        }
      } else {
        const pw = genPassword_(6);
        const salt = newSalt_();
        toInsert.push({
          studentId: newId_('S'), classId: classId, seat: r.seat, name: r.name, email: r.email,
          pwHash: hash_(pw, salt), salt: salt, mustChangePw: 'TRUE'
        });
        created.push({ seat: r.seat, name: r.name, password: pw });
      }
    });
    updateMany_('Students', 'studentId', patches);
    insertMany_('Students', toInsert);

    let removed = 0;
    if (mode === 'replace') {
      const keep = {};
      parsed.rows.forEach(r => { keep[r.seat] = true; });
      removed = deleteWhere_('Students', st => st.classId === classId && !keep[st.seat]);
    }
    log_(s.id, 'students.import', classId, '新增 ' + created.length + '、更新 ' + updated + '、刪除 ' + removed);
    return { created: created, updated: updated, removed: removed };
  });
}

/** 重設密碼；studentIds 為空陣列表示全班。回傳新密碼清單。 */
function t_resetPasswords(token, classId, studentIds) {
  const s = requireSession_(token, ['teacher']);
  ownClass_(s, classId);
  return withLock_(() => {
    const target = readAll_('Students').filter(st =>
      st.classId === classId && (!studentIds || !studentIds.length || studentIds.indexOf(st.studentId) >= 0));
    const patches = {};
    const out = target.map(st => {
      const pw = genPassword_(6);
      const salt = newSalt_();
      patches[st.studentId] = { pwHash: hash_(pw, salt), salt: salt, mustChangePw: 'TRUE' };
      return { seat: st.seat, name: st.name, password: pw };
    }).sort((a, b) => Number(a.seat) - Number(b.seat));
    updateMany_('Students', 'studentId', patches);
    log_(s.id, 'students.resetPassword', classId, out.length + ' 人');
    return out;
  });
}

function t_deleteStudent(token, classId, studentId) {
  const s = requireSession_(token, ['teacher']);
  ownClass_(s, classId);
  return withLock_(() => {
    const n = deleteWhere_('Students', st => st.classId === classId && st.studentId === studentId);
    log_(s.id, 'students.delete', studentId);
    return n;
  });
}

// ---------- 管理員：教師帳號 ----------

function a_listTeachers(token) {
  requireSession_(token, ['admin']);
  return readAll_('Teachers').map(t => ({
    teacherId: t.teacherId, name: t.name, account: t.account, email: t.email,
    role: t.role, active: t.active === 'TRUE', createdAt: t.createdAt
  }));
}

function a_createTeacher(token, data) {
  const s = requireSession_(token, ['admin']);
  const account = String(data.account || '').trim();
  const name = String(data.name || '').trim();
  const email = String(data.email || '').trim().toLowerCase();
  if (!/^[A-Za-z0-9_.-]{3,30}$/.test(account)) throw new Error('帳號需為 3～30 個英數字（可含 _ . -）。');
  if (!name) throw new Error('請輸入教師姓名。');
  return withLock_(() => {
    if (findOne_('Teachers', 'account', account)) throw new Error('帳號已存在。');
    const pw = genPassword_(8);
    const salt = newSalt_();
    const t = insert_('Teachers', {
      teacherId: newId_('T'), name: name, account: account, pwHash: hash_(pw, salt), salt: salt,
      email: email, role: data.role === 'admin' ? 'admin' : 'teacher', active: 'TRUE', createdAt: now_()
    });
    log_(s.id, 'teacher.create', t.teacherId, account);
    return { account: account, password: pw };
  });
}

function a_setTeacherActive(token, teacherId, active) {
  const s = requireSession_(token, ['admin']);
  if (teacherId === s.id && !active) throw new Error('不能停用自己的帳號。');
  withLock_(() => update_('Teachers', 'teacherId', teacherId, { active: active ? 'TRUE' : 'FALSE' }));
  log_(s.id, active ? 'teacher.enable' : 'teacher.disable', teacherId);
  return true;
}

function a_resetTeacherPassword(token, teacherId) {
  const s = requireSession_(token, ['admin']);
  const pw = genPassword_(8);
  const salt = newSalt_();
  withLock_(() => update_('Teachers', 'teacherId', teacherId, { pwHash: hash_(pw, salt), salt: salt }));
  log_(s.id, 'teacher.resetPassword', teacherId);
  return pw;
}
