// 外框：Google 登入 → init → 學生（我的實驗）／老師後台。身分、名單都來自闖關系統的同一個 Supabase。
import { Suspense, lazy, useEffect, useState, type ReactNode } from 'react';
import { MOCK, QUEST_URL, call, currentEmail, getAs, onAuthChange, setAs, signIn, signOut } from './api.ts';
import { Btn, Card, ErrorBox, Input, Loading, UiProvider, errMsg, useLoad } from './ui.tsx';
import type { Me } from './lab.tsx';
import { StudentApp } from './student/StudentApp.tsx';
// 老師後台分開打包：學生手機不用下載
const Teacher = lazy(() => import('./teacher/Teacher.tsx').then(m => ({ default: m.Teacher })));

export interface InitData { orgName: string; me: Me; roster?: { id: string; cls: string; seat: string; name: string }[] }

export default function App() {
  return <UiProvider><Root /></UiProvider>;
}

function Root() {
  const [email, setEmail] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    const check = () => currentEmail().then(setEmail, () => setEmail(null));
    check();
    return onAuthChange(check);
  }, []);
  if (email === undefined) return <Shell><Loading /></Shell>;
  if (!email) return <Shell><Login onDone={() => currentEmail().then(setEmail)} /></Shell>;
  return <Main email={email} onLogout={async () => { await signOut(); setEmail(null); }} />;
}

export function Shell({ children, who, right, tabs, banner }: { children: ReactNode; who?: string; right?: ReactNode; tabs?: ReactNode; banner?: ReactNode }) {
  return (
    <div className="min-h-dvh">
      <header className="app-header safe-top sticky top-0 z-30 border-b border-line bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
          <h1 className="w-full text-base font-bold sm:w-auto sm:text-lg">🧪 AI 輔助自然科實驗探究與評量系統</h1>
          {who && <span className="min-w-0 flex-1 truncate text-sm text-muted">{who}</span>}
          <div className="ml-auto">{right}</div>
        </div>
        {banner}
        {tabs && <nav className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{tabs}</nav>}
      </header>
      <main className="mx-auto max-w-6xl px-3 py-4 sm:px-4">{children}</main>
    </div>
  );
}

function Login({ onDone }: { onDone: () => void }) {
  const [err, setErr] = useState('');
  const [accounts, setAccounts] = useState<{ email: string; label: string }[]>([]);
  const [custom, setCustom] = useState('');
  useEffect(() => { if (MOCK) fetch('/__mock/accounts', { method: 'POST' }).then(r => r.json()).then(setAccounts, () => {}); }, []);
  const go = async (e?: string) => {
    try { await signIn(e); if (MOCK) onDone(); } catch (x) { setErr(errMsg(x)); }
  };
  return (
    <div className="mx-auto max-w-md">
      <Card title="登入">
        {!MOCK && <>
          <p className="mb-4 leading-relaxed">請用<b>學校的 Google 帳號</b>登入（和闖關系統同一個帳號）。</p>
          <Btn className="w-full" onClick={() => go()}>用 Google 帳號登入</Btn>
        </>}
        {MOCK && <>
          <p className="mb-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">本機假資料模式：資料存在這台電腦的記憶體，重開 dev server 就會重置。選一個帳號登入：</p>
          <div className="grid gap-2">
            {accounts.map(a => <Btn key={a.email} kind="plain" className="justify-start text-left" onClick={() => go(a.email)}>{a.label}<span className="ml-auto text-xs text-muted">{a.email}</span></Btn>)}
          </div>
          <form className="mt-3 flex gap-2" onSubmit={e => { e.preventDefault(); if (custom.trim()) go(custom); }}>
            <Input placeholder="其他 email" value={custom} onChange={e => setCustom(e.target.value)} />
            <Btn type="submit" kind="ghost">登入</Btn>
          </form>
        </>}
        {err && <p className="mt-3 text-red-700">{err}</p>}
      </Card>
    </div>
  );
}

function Main({ email, onLogout }: { email: string; onLogout: () => void }) {
  const [asId, setAsId] = useState(getAs());
  const init = useLoad(() => call<InitData>('init'), [asId, email]);
  const impersonate = (id: string | null) => { setAs(id); setAsId(id); window.scrollTo(0, 0); };
  const d = init.data;
  const st = d?.me.student;
  const who = st ? `${st.cls} 班 ${st.seat} 號 ${st.name}` : d?.me.isTeacher ? '老師' + (d.me.teacherName ? ' ' + d.me.teacherName : '') : email;
  const right = <Btn small kind="plain" onClick={onLogout}>登出</Btn>;
  const banner = asId ? (
    <div className="flex flex-wrap items-center gap-2 bg-amber-100 px-4 py-1.5 text-sm text-amber-900">
      老師測試模式：目前以 {st?.name || '學生'} 的身分操作，作答會寫入這位學生的紀錄。
      <Btn small kind="plain" onClick={() => impersonate(null)}>結束測試</Btn>
    </div>
  ) : null;

  if (!d) {
    return <Shell who={email} right={right} banner={banner}>{init.error ? <><ErrorBox error={init.error} retry={init.reload} />{asId && <Btn className="mt-3" kind="plain" onClick={() => impersonate(null)}>結束測試</Btn>}</> : <Loading />}</Shell>;
  }
  if (d.me.isTeacher) {
    return <Suspense fallback={<Shell who={who} right={right}><Loading /></Shell>}><Teacher init={d} shell={(tabs, body) => <Shell who={who} right={right} tabs={tabs}>{body}</Shell>} onImpersonate={impersonate} /></Suspense>;
  }
  if (!st) {
    return (
      <Shell who={who} right={right} banner={banner}>
        <div className="mx-auto max-w-md">
          <Card title="還沒綁定座號">
            <p className="leading-relaxed">你的帳號（{email}）還沒綁定班級座號。請先到<b>闖關系統</b>選自己的班級和座號，等老師確認後，再回來這裡重新整理。</p>
            {QUEST_URL && <a href={QUEST_URL} className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-brand px-4 font-medium text-white">前往闖關系統綁定</a>}
            <Btn kind="plain" className="mt-2 w-full" onClick={init.reload}>我綁好了，重新整理</Btn>
          </Card>
        </div>
      </Shell>
    );
  }
  return <Shell who={who} right={right} banner={banner}><StudentApp /></Shell>;
}
