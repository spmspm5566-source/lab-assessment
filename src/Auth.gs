/**
 * Auth.gs — 密碼、登入、session
 */

const SESSION_TTL = 6 * 60 * 60;     // 6 小時（CacheService 上限）
const MAX_FAILS = 5;                  // 連錯 5 次
const LOCK_SECONDS = 15 * 60;         // 鎖 15 分鐘

function hash_(pw, salt) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + '|' + pw, Utilities.Charset.UTF_8);
  return bytes.map(b => ('0' + (b & 0xff).toString(16)).slice(-2)).join('');
}

function newSalt_() {
  return Utilities.getUuid().replace(/-/g, '');
}

/** 產生好辨識的密碼（去掉 0/O、1/l/I 等易混字元）。 */
function genPassword_(len) {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let s = '';
  for (let i = 0; i < (len || 6); i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
  return s;
}

function checkPasswordRule_(pw) {
  if (!pw || String(pw).length < 6) throw new Error('新密碼至少 6 個字元。');
}

// ---------- session ----------

function createSession_(data) {
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('s_' + token, JSON.stringify(data), SESSION_TTL);
  return token;
}

/** 取得 session；roles 指定允許的角色（'student' / 'teacher' / 'admin'）。admin 也具備 teacher 權限。 */
function requireSession_(token, roles) {
  if (!token) throw new Error('請先登入。');
  const raw = CacheService.getScriptCache().get('s_' + token);
  if (!raw) throw new Error('登入已逾時，請重新登入。');
  const s = JSON.parse(raw);
  const role = s.role;
  const ok = roles.some(r => r === role || (r === 'teacher' && role === 'admin'));
  if (!ok) throw new Error('沒有權限執行此操作。');
  return s;
}

function logout(token) {
  if (token) CacheService.getScriptCache().remove('s_' + token);
  return true;
}

// ---------- 錯誤次數鎖定 ----------

function checkLocked_(key) {
  const c = CacheService.getScriptCache();
  if (c.get('lock_' + key)) throw new Error('密碼錯誤次數過多，請 15 分鐘後再試。');
}

function recordFail_(key) {
  const c = CacheService.getScriptCache();
  const n = Number(c.get('fail_' + key) || 0) + 1;
  if (n >= MAX_FAILS) {
    c.put('lock_' + key, '1', LOCK_SECONDS);
    c.remove('fail_' + key);
  } else {
    c.put('fail_' + key, String(n), LOCK_SECONDS);
  }
  return MAX_FAILS - n;
}

function clearFail_(key) {
  CacheService.getScriptCache().remove('fail_' + key);
}

// ---------- 公開資料（登入頁用） ----------

/** 登入頁下拉選單資料：學校、班級。不含任何學生資料。 */
function getLoginOptions() {
  const schools = readAll_('Schools').map(s => ({ schoolId: s.schoolId, name: s.name }));
  const classes = readAll_('Classes').map(c => ({
    classId: c.classId, schoolId: c.schoolId, className: c.className, loginMode: c.loginMode || 'password'
  }));
  schools.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
  classes.sort((a, b) => a.className.localeCompare(b.className, 'zh-Hant', { numeric: true }));
  return { schools: schools, classes: classes };
}

/** 選班級後列出座號；姓名中間字遮蔽（王小明 → 王○明），只給學生確認自己沒選錯。 */
function getClassSeats(classId) {
  return readAll_('Students')
    .filter(s => s.classId === String(classId))
    .map(s => ({ seat: s.seat, maskedName: maskName_(s.name) }))
    .sort((a, b) => Number(a.seat) - Number(b.seat));
}

function maskName_(name) {
  const n = String(name || '');
  if (n.length <= 1) return n;
  if (n.length === 2) return n.charAt(0) + '○';
  return n.charAt(0) + '○'.repeat(n.length - 2) + n.charAt(n.length - 1);
}

// ---------- 學生登入 ----------

function studentLogin(classId, seat, password) {
  const cls = findOne_('Classes', 'classId', classId);
  if (!cls) throw new Error('找不到班級。');
  if ((cls.loginMode || 'password') !== 'password') throw new Error('這個班級請使用 Google 帳號登入。');
  const st = readAll_('Students').find(s => s.classId === String(classId) && s.seat === normalizeSeat_(seat));
  if (!st) throw new Error('找不到這個座號，請確認班級與座號。');

  const key = 'stu_' + st.studentId;
  checkLocked_(key);
  if (hash_(String(password || ''), st.salt) !== st.pwHash) {
    const left = recordFail_(key);
    throw new Error(left > 0 ? '密碼錯誤，還可以再試 ' + left + ' 次。' : '密碼錯誤次數過多，請 15 分鐘後再試。');
  }
  clearFail_(key);
  return studentSessionResult_(st, cls);
}

/** Google 帳號登入（需以「存取網頁應用程式的使用者」身分可取得 Email 的部署方式，見 README）。 */
function studentGoogleLogin() {
  const email = String(Session.getActiveUser().getEmail() || '').toLowerCase();
  if (!email) throw new Error('無法取得 Google 帳號，請確認已用學校帳號登入瀏覽器。');
  const st = readAll_('Students').find(s => s.email.toLowerCase() === email);
  if (!st) throw new Error('名單中沒有這個帳號（' + email + '），請洽老師。');
  const cls = findOne_('Classes', 'classId', st.classId);
  if (!cls || cls.loginMode !== 'google') throw new Error('這個班級請使用座號＋密碼登入。');
  return studentSessionResult_(st, cls);
}

function studentSessionResult_(st, cls) {
  const school = findOne_('Schools', 'schoolId', cls.schoolId);
  const profile = {
    studentId: st.studentId, classId: cls.classId, className: cls.className,
    schoolName: school ? school.name : '', seat: st.seat, name: st.name
  };
  const token = createSession_({ role: 'student', id: st.studentId, profile: profile });
  return { token: token, role: 'student', profile: profile, mustChangePw: st.mustChangePw === 'TRUE' && cls.loginMode !== 'google' };
}

function studentChangePassword(token, oldPw, newPw) {
  const s = requireSession_(token, ['student']);
  const st = findOne_('Students', 'studentId', s.id);
  if (hash_(String(oldPw || ''), st.salt) !== st.pwHash) throw new Error('目前的密碼不正確。');
  checkPasswordRule_(newPw);
  const salt = newSalt_();
  withLock_(() => update_('Students', 'studentId', st.studentId, { pwHash: hash_(newPw, salt), salt: salt, mustChangePw: 'FALSE' }));
  log_(st.studentId, 'student.changePassword', st.studentId);
  return true;
}

function studentMe(token) {
  const s = requireSession_(token, ['student']);
  return s.profile;
}

// ---------- 教師登入 ----------

function teacherLogin(account, password) {
  const acc = String(account || '').trim();
  const t = findOne_('Teachers', 'account', acc);
  const key = 'tch_' + acc;
  checkLocked_(key);
  if (!t || hash_(String(password || ''), t.salt) !== t.pwHash) {
    const left = recordFail_(key);
    throw new Error(left > 0 ? '帳號或密碼錯誤，還可以再試 ' + left + ' 次。' : '錯誤次數過多，請 15 分鐘後再試。');
  }
  if (t.active !== 'TRUE') throw new Error('此帳號已停用，請洽管理員。');
  clearFail_(key);
  return teacherSessionResult_(t);
}

function teacherGoogleLogin() {
  const email = String(Session.getActiveUser().getEmail() || '').toLowerCase();
  if (!email) throw new Error('無法取得 Google 帳號。');
  const t = readAll_('Teachers').find(x => x.email.toLowerCase() === email);
  if (!t) throw new Error('沒有綁定這個 Google 帳號的教師（' + email + '）。');
  if (t.active !== 'TRUE') throw new Error('此帳號已停用，請洽管理員。');
  return teacherSessionResult_(t);
}

function teacherSessionResult_(t) {
  const profile = { teacherId: t.teacherId, name: t.name, account: t.account, role: t.role };
  const token = createSession_({ role: t.role === 'admin' ? 'admin' : 'teacher', id: t.teacherId, profile: profile });
  return { token: token, role: t.role === 'admin' ? 'admin' : 'teacher', profile: profile };
}

function teacherChangePassword(token, oldPw, newPw) {
  const s = requireSession_(token, ['teacher']);
  const t = findOne_('Teachers', 'teacherId', s.id);
  if (hash_(String(oldPw || ''), t.salt) !== t.pwHash) throw new Error('目前的密碼不正確。');
  checkPasswordRule_(newPw);
  const salt = newSalt_();
  withLock_(() => update_('Teachers', 'teacherId', t.teacherId, { pwHash: hash_(newPw, salt), salt: salt }));
  log_(t.teacherId, 'teacher.changePassword', t.teacherId);
  return true;
}
