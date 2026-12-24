// 學生：我的實驗 → 作答（步驟分頁：說明／數據紀錄／照片／實驗推論／題目）→ 送出後學習分析
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { call, compressImage, photosOf, uploadPhotos, type Pick } from '../api.ts';
import { Btn, Card, ErrorBox, Loading, Muted, Select, cx, errMsg, fmtTime, useLoad, useUi } from '../ui.tsx';
import { CompareChart, DataCharts, GradeBox, LETTERS, LineChart, PhotoModal, PhotoStrip, Tag, type DiagnoseState, type Grade } from '../lab.tsx';
import { Flow } from '../pics.tsx';
import type { ChartCfg } from '../charts.tsx';
import { DiagnoseStep } from './DiagnoseStep.tsx';
import { HintBox, type Hints, type OpenHint } from './HintBox.tsx';
import { PrelabStep, type GroupView, type PrelabState } from './PrelabStep.tsx';

interface ExpItem { expId: string; title: string; tag: string; description: string; open: boolean; preOnly?: boolean; openFrom?: string; total: number; done: number; state: string; score: number | null }

export function StudentApp() {
  const [expId, setExpId] = useState<string | null>(null);
  if (expId) return <ExpView expId={expId} onBack={() => { setExpId(null); window.scrollTo(0, 0); }} />;
  return <MyExps onOpen={setExpId} />;
}

function MyExps({ onOpen }: { onOpen: (id: string) => void }) {
  const list = useLoad(() => call<ExpItem[]>('myExps'), []);
  if (list.error) return <ErrorBox error={list.error} retry={list.reload} />;
  if (!list.data) return <Loading />;
  if (!list.data.length) return <Card><p className="py-8 text-center text-muted">目前沒有開放中的實驗。<br />老師開放實驗後會顯示在這裡。</p></Card>;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {list.data.map(e => {
        const pct = e.state === 'submitted' ? 100 : e.total ? Math.round(e.done / e.total * 100) : 0;
        return (
          <Card key={e.expId} className="mb-0 flex flex-col">
            <div className="flex flex-wrap items-center gap-2">
              <Tag color="blue">{e.tag || '實驗'}</Tag>
              {e.preOnly && <Tag color="yellow">⏰ {(e.openFrom || '').replace('T', ' ')} 開放・可先做課前檢核</Tag>}
              {e.state === 'submitted' ? <Tag color="green">已送出 {e.score} 分</Tag> : e.state === 'in_progress' ? <Tag color="yellow">作答中 {e.done}/{e.total}</Tag> : <Tag>未開始</Tag>}
            </div>
            <h2 className="mt-2 text-lg font-bold">{e.title}</h2>
            {e.description && <Muted>{e.description}</Muted>}
            <div className="my-3 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-brand" style={{ width: pct + '%' }} /></div>
            <Btn className="mt-auto" onClick={() => onOpen(e.expId)}>{e.state === 'submitted' ? '查看學習分析' : e.state === 'in_progress' ? '繼續作答 ➔' : '開始 ➔'}</Btn>
          </Card>
        );
      })}
    </div>
  );
}

// ---------------- 作答 ----------------
interface Round { uploadId: string; round: number; uploadedAt: string; photoCount: number; status: string; aiMode: boolean; result: Grade | null; retake?: { message: string; items: { name: string; comment: string }[] } | null }
interface PhotoState { rounds: Round[]; canUpload: boolean; replace: boolean; roundsLeft: number; reason: string }
interface Step {
  id: string; type: 'info' | 'quiz' | 'photo' | 'reflect' | 'data' | 'prelab' | 'diagnose'; title: string; content: any;
  prelab?: PrelabState;
  questions?: { id: string; stem: string; options: string[]; points: number }[];
  photo?: PhotoState;
  reflect?: ReflectState;
  data?: DataState;
  diagnose?: DiagnoseState;
  hints?: Hints;
  teamBy?: { name: string; at: string } | null;
}
/** 整組交：我的組（沒有組別時 group 空白） */
interface TeamView { group: string; source: string; canChoose: boolean; max: number; members: { name: string; seat: string; me: boolean; absent: boolean }[] }
interface Exp { expId: string; title: string; tag: string; description: string; unlockMode: string; open: boolean; openFrom?: string; group?: GroupView | null; team?: TeamView | null; steps: Step[]; doneStepIds: string[]; answers: Record<string, number>; submitted: boolean; result: any }

function ExpView({ expId, onBack }: { expId: string; onBack: () => void }) {
  const { toast, ask } = useUi();
  const [x, setX] = useState<Exp | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [cur, setCur] = useState<number | 'result'>(0);
  const [busy, setBusy] = useState('');

  const load = useCallback(async (keep?: number | 'result') => {
    try {
      const e = await call<Exp>('getExp', { expId });
      setX(e);
      if (keep !== undefined) setCur(keep);
      else if (e.submitted) setCur('result');
      else { const first = e.steps.findIndex(s => !e.doneStepIds.includes(s.id)); setCur(first < 0 ? e.steps.length - 1 : first); }
    } catch (e) { setErr(e); }
  }, [expId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { window.scrollTo(0, 0); }, [cur]);
  // 整組交的照片步驟：每 12 秒看組員有沒有新上傳（數據步驟由 DataStep 自己更新）
  const busyRef = useRef('');
  busyRef.current = busy;
  const photoTeamId = x && cur !== 'result' && !x.submitted && ['photo', 'diagnose'].includes(x.steps[cur]?.type) && x.steps[cur]?.content?.team ? x.steps[cur].id : '';
  useEffect(() => {
    if (!photoTeamId) return;
    const t = window.setInterval(async () => {
      if (busyRef.current || document.hidden) return;
      try {
        const e = await call<Exp>('getExp', { expId });
        setX(v => v && { ...v, team: e.team, doneStepIds: e.doneStepIds, steps: v.steps.map(s => (s.id === photoTeamId || s.type === 'data' || s.type === 'diagnose' ? e.steps.find(z => z.id === s.id) || s : s)) });
      } catch { /* 下次再試 */ }
    }, 12_000);
    return () => clearInterval(t);
  }, [photoTeamId, expId]);

  if (err) return <><ErrorBox error={err} /><Btn kind="plain" className="mt-3" onClick={onBack}>← 回我的實驗</Btn></>;
  if (!x) return <Loading />;

  const isDone = (s: Step) => x.doneStepIds.includes(s.id);
  const pre = x.steps.findIndex(s => s.type === 'prelab');
  // 課前檢核：整組通過前，後面的步驟一律鎖住（自由切換模式也一樣）
  const unlocked = (i: number) => x.submitted || (!(pre >= 0 && i > pre && !isDone(x.steps[pre])) && (x.unlockMode === 'free' || x.steps.slice(0, i).every(isDone)));
  const next = (done: string[]) => {
    const i = cur as number;
    const n = x.steps.findIndex((s, k) => k > i && !done.includes(s.id));
    setCur(n >= 0 ? n : Math.min(i + 1, x.steps.length - 1));
  };
  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try { await fn(); } catch (e) { toast(errMsg(e)); } finally { setBusy(''); }
  };
  const submitAll = async (before?: () => Promise<unknown>) => {
    if (!await ask('送出後就不能再修改答案（照片若老師批改後還有次數，仍可重新上傳），確定要送出嗎？', '確定送出')) return;
    await run('送出中…', async () => {
      if (before) await before();
      await call('submit', { expId });
      await load('result');
    });
  };
  const st = cur === 'result' ? null : x.steps[cur];
  /** 打開下一層提示；老師關掉或已送出就沒有按鈕 */
  const hintFor = (s: Step): OpenHint | undefined => (x.submitted || s.content.hints === false ? undefined
    : (key, have, draft) => run(have ? '' : 'AI 老師正在想提示，請稍等…', async () => {
      const r = await call<{ hints: Hints }>('hintOpen', { expId, stepId: s.id, key, have, draft });
      setX(v => v && { ...v, steps: v.steps.map(z => (z.id === s.id ? { ...z, hints: r.hints } : z)) });
    }));
  const chooseTeam = (g: string) => run('', async () => { await call('teamGroup', { expId, group: Number(g) }); await load(cur); toast('已加入第 ' + g + ' 組'); });

  return (
    <div>
      <button type="button" className="mb-2 text-brand" onClick={onBack}>← 我的實驗</button>
      <Card>
        <Tag color="blue">{x.tag || '實驗'}</Tag>
        <h2 className="mt-1 text-xl font-bold">🔬 {x.title}</h2>
        {x.description && <Muted>{x.description}</Muted>}
        {!x.open && !x.submitted && (x.openFrom && pre >= 0
          ? <p className="mt-2 text-amber-800">⏰ 實驗 {x.openFrom.replace('T', ' ')} 開放；開放前可以先看注意事項、完成課前檢核。</p>
          : <p className="mt-2 text-red-700">這個實驗目前沒有開放。</p>)}
      </Card>
      <nav className="mb-3 flex gap-2 overflow-x-auto pb-1">
        {x.steps.map((s, i) => (
          <button key={s.id} type="button" disabled={!unlocked(i)} onClick={() => setCur(i)}
            className={cx('flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-[15px]',
              cur === i ? 'border-brand bg-brand text-white' : isDone(s) ? 'border-green-300 bg-green-50 text-green-800' : 'border-line bg-white',
              !unlocked(i) && 'cursor-not-allowed opacity-50')}>
            <span className={cx('grid h-6 w-6 place-items-center rounded-full text-xs', cur === i ? 'bg-white/25' : 'bg-slate-100')}>{i}</span>
            {isDone(s) && '✓ '}{s.title}
          </button>
        ))}
        {x.submitted && (
          <button type="button" onClick={() => setCur('result')} className={cx('flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border px-3', cur === 'result' ? 'border-brand bg-brand text-white' : 'border-green-300 bg-green-50 text-green-800')}>★ 學習分析</button>
        )}
      </nav>
      <Card>
        {st?.content?.team && <TeamBox t={x.team || null} st={st} ro={x.submitted} onChoose={chooseTeam} />}
        {cur === 'result' && x.result && <Result r={x.result} />}
        {st?.type === 'info' && <InfoStep key={st.id} st={st} no={cur as number} done={isDone(st)} readOnly={x.submitted} busy={!!busy}
          onNext={() => run('', async () => { const d = isDone(st) ? x.doneStepIds : await call<string[]>('completeInfo', { expId, stepId: st.id }); setX({ ...x, doneStepIds: d }); next(d); })} />}
        {st?.type === 'quiz' && <QuizStep key={st.id} st={st} no={cur as number} x={x} setX={setX} busy={!!busy} isLast={cur === x.steps.length - 1}
          onNext={answers => run('', async () => { const d = await call<string[]>('saveAnswers', { expId, stepId: st.id, answers, complete: true }); setX(v => v && { ...v, doneStepIds: d }); next(d); })}
          onSubmit={answers => submitAll(() => call('saveAnswers', { expId, stepId: st.id, answers, complete: true }))} />}
        {st?.type === 'photo' && <PhotoStep key={st.id} st={st} no={cur as number} x={x} isLast={cur === x.steps.length - 1} setBusy={setBusy}
          onUploaded={async (res: any) => {
            if (x.submitted) await load(cur);
            else setX(v => v && { ...v, doneStepIds: res.doneStepIds, steps: v.steps.map(s => (s.id === st.id ? { ...s, photo: res.photo } : s)) });
          }}
          onNext={() => next(x.doneStepIds)} onSubmit={() => submitAll()} />}
        {st?.type === 'data' && <DataStep key={st.id} st={st} no={cur as number} x={x} setX={setX} isLast={cur === x.steps.length - 1} setBusy={setBusy}
          onNext={d => next(d)} onSubmit={before => submitAll(before)} />}
        {st?.type === 'diagnose' && st.diagnose && <DiagnoseStep key={st.id} title={<StepTitle no={cur as number} title={st.title} />} intro={st.content.intro} team={!!st.content.team} expId={x.expId} stepId={st.id}
          d={st.diagnose} hints={st.hints} onHint={hintFor(st)} readOnly={x.submitted} blocked={!!st.content.team && !x.team?.group} isLast={cur === x.steps.length - 1} chart={<DiagnoseChart x={x} st={st} />} setBusy={setBusy}
          reload={() => load(cur)} onData={() => load(x.steps.indexOf(dataOf(x, st)!))}
          onDone={finish => (isLastStep(x, cur) ? submitAll(finish) : run('儲存中…', async () => { const r = await finish(); await load(cur); next(r.doneStepIds); }))} />}
        {st?.type === 'diagnose' && !x.submitted && st.diagnose?.finished && <Btn className="mt-3 w-full" onClick={() => (isLastStep(x, cur) ? submitAll() : next(x.doneStepIds))}>{isLastStep(x, cur) ? '確認送出全部作答並查看分析 ✅' : '前往下一步 ➔'}</Btn>}
        {st?.type === 'prelab' && <PrelabStep key={st.id} st={st} no={cur as number} x={x} setBusy={setBusy} onNext={d => next(d)}
          update={p => setX(v => v && { ...v, ...(p.group !== undefined ? { group: p.group } : {}), ...(p.doneStepIds ? { doneStepIds: p.doneStepIds } : {}),
            steps: p.prelab ? v.steps.map(s => (s.id === st.id ? { ...s, prelab: p.prelab } : s)) : v.steps })} />}
        {st?.type === 'reflect' && <ReflectStep key={st.id} st={st} no={cur as number} x={x} setX={setX} onHint={hintFor(st)} isLast={cur === x.steps.length - 1} setBusy={setBusy}
          onNext={d => next(d)} onSubmit={before => submitAll(before)} />}
      </Card>
      {busy && <div className="fixed inset-0 z-50 grid place-items-center bg-black/30"><div className="max-w-xs rounded-2xl bg-white p-5 text-center shadow-xl"><div className="mb-2 text-3xl">⏳</div>{busy}</div></div>}
    </div>
  );
}

/** 整組交的步驟上方：我的組、組員、最後是誰交的；沒有組別就選組 */
function TeamBox({ t, st, ro, onChoose }: { t: TeamView | null; st: Step; ro: boolean; onChoose: (g: string) => void }) {
  const [changing, setChanging] = useState(false);
  const opts = [{ value: '', label: '請選擇…' }, ...Array.from({ length: t?.max || 8 }, (_, i) => ({ value: String(i + 1), label: '第 ' + (i + 1) + ' 組' }))];
  const verb = st.type === 'photo' ? '上傳、重拍' : st.type === 'diagnose' ? '請 AI 老師診斷、選擇做法' : '填寫、修改';
  if (!t?.group) return (
    <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3">
      <b>👥 這一步整組交一份</b>
      {t?.canChoose && !ro ? <div className="mt-2 flex flex-wrap items-center gap-2">請選擇你的組別：<Select value="" onChange={onChoose} options={opts} /></div>
        : <p className="mt-1">你還沒有組別，請找老師分組。</p>}
    </div>
  );
  return (
    <div className="mb-4 rounded-xl border border-violet-200 bg-violet-50 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <b>👥 整組交一份・第 {t.group} 組</b>
        <span className="text-[15px]">{t.members.map((m, k) => <span key={k} className={cx('mr-2', m.me && 'font-bold', m.absent && 'text-muted line-through')}>{m.name}{m.absent ? '（請假）' : ''}</span>)}</span>
        {t.canChoose && !ro && !changing && <Btn small kind="plain" className="ml-auto" onClick={() => setChanging(true)}>換組</Btn>}
      </div>
      {changing && <div className="mt-2 flex flex-wrap items-center gap-2">換到：<Select value={t.group} onChange={g => { setChanging(false); if (g && g !== t.group) onChoose(g); }} options={opts} /><Btn small kind="plain" onClick={() => setChanging(false)}>取消</Btn></div>}
      <p className="mt-1 text-sm text-muted">組內任一人{verb}，全組都看得到同一份，組員都算完成這一步{st.teamBy ? `；最後由 ${st.teamBy.name} 在 ${fmtTime(st.teamBy.at)} 更新` : ''}。</p>
    </div>
  );
}

const isLastStep = (x: Exp, cur: number | 'result') => cur === x.steps.length - 1;
const StepTitle = ({ no, title }: { no: number; title: string }) => <h2 className="mb-3 text-lg font-bold"><span className="mr-2 rounded-lg bg-brand-soft px-2 py-0.5 text-sm text-brand">步驟 {no}</span>{title}</h2>;

function InfoStep({ st, no, done, readOnly, busy, onNext }: { st: Step; no: number; done: boolean; readOnly: boolean; busy: boolean; onNext: () => void }) {
  const { toast } = useUi();
  const [ack, setAck] = useState(done);
  return (
    <>
      <StepTitle no={no} title={st.title} />
      {st.content.text && <div className="stem rounded-xl bg-amber-50 p-4">{st.content.text}</div>}
      {st.content.cards?.length > 0 && <Flow cards={st.content.cards} />}
      <label className="my-4 flex cursor-pointer items-center gap-2 rounded-xl bg-slate-50 p-3">
        <input type="checkbox" className="h-5 w-5" checked={ack} disabled={done} onChange={e => setAck(e.target.checked)} /> 我已閱讀全部資訊
      </label>
      {!readOnly && <Btn className="w-full" disabled={busy} onClick={() => (ack ? onNext() : toast('請先勾選「我已閱讀全部資訊」'))}>確認已閱讀，前往下一步 ➔</Btn>}
    </>
  );
}

function QuizStep({ st, no, x, setX, busy, isLast, onNext, onSubmit }: {
  st: Step; no: number; x: Exp; setX: (f: (v: Exp | null) => Exp | null) => void; busy: boolean; isLast: boolean;
  onNext: (a: Record<string, number>) => void; onSubmit: (a: Record<string, number>) => void;
}) {
  const { toast } = useUi();
  const [saved, setSaved] = useState('');
  const timer = useRef(0);
  const qs = st.questions || [];
  const mine = () => Object.fromEntries(qs.filter(q => x.answers[q.id] !== undefined).map(q => [q.id, x.answers[q.id]]));
  // 用 ref 累積：連點兩題（還沒重新繪製）時不會互相蓋掉
  const latest = useRef(x.answers);
  const choose = (qid: string, k: number) => {
    if (x.submitted) return;
    const answers = { ...latest.current, [qid]: k };
    latest.current = answers;
    setX(v => v && { ...v, answers });
    setSaved('儲存中…');
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const a = Object.fromEntries(qs.filter(q => answers[q.id] !== undefined).map(q => [q.id, answers[q.id]]));
      call('saveAnswers', { expId: x.expId, stepId: st.id, answers: a, complete: false })
        .then(() => setSaved('已自動儲存 ' + new Date().toTimeString().slice(0, 5)), e => setSaved('沒有存到：' + errMsg(e)));
    }, 800);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  const go = (fn: (a: Record<string, number>) => void) => {
    clearTimeout(timer.current);
    const missing = qs.map((q, i) => (x.answers[q.id] === undefined ? i + 1 : 0)).filter(Boolean);
    if (missing.length) return toast('還有第 ' + missing.join('、') + ' 題沒作答');
    fn(mine());
  };
  return (
    <>
      <StepTitle no={no} title={st.title} />
      {st.content.intro && <Muted className="mb-2">{st.content.intro}</Muted>}
      <LineChart cfg={st.content.chart} />
      {qs.map((q, j) => (
        <div key={q.id} className="my-4">
          <div className="stem mb-2 font-medium">{j + 1}. {q.stem}</div>
          <div className="grid gap-2">
            {q.options.map((o, k) => {
              const on = x.answers[q.id] === k;
              return (
                <button key={k} type="button" disabled={x.submitted} onClick={() => choose(q.id, k)}
                  className={cx('min-h-12 rounded-xl border px-3 py-2 text-left', on ? 'border-brand bg-brand-soft font-medium text-brand' : 'border-line bg-white hover:bg-slate-50', x.submitted && 'cursor-default')}>
                  {LETTERS[k]}. {o}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {!x.submitted && <>
        <p className="mb-2 h-5 text-sm text-muted">{saved}</p>
        {isLast
          ? <Btn className="w-full bg-ok" disabled={busy} onClick={() => go(onSubmit)}>確認送出全部作答並查看分析 ✅</Btn>
          : <Btn className="w-full" disabled={busy} onClick={() => go(onNext)}>完成本頁，前往下一步 ➔</Btn>}
      </>}
    </>
  );
}

type Picks = Record<string, number[]>;
type Texts = Record<string, string>;
interface ReflectState { picks: Picks; texts: Texts; feedback: { at: string; text: string }[]; aiLeft: number }

/** 實驗推論：每題可勾選（互斥選項會清掉其他勾選）也可自己寫；自動暫存；可請 AI 對照照片給回饋 */
function ReflectStep({ st, no, x, setX, onHint, isLast, setBusy, onNext, onSubmit }: {
  st: Step; no: number; x: Exp; setX: (f: (v: Exp | null) => Exp | null) => void; onHint?: OpenHint; isLast: boolean; setBusy: (s: string) => void;
  onNext: (done: string[]) => void; onSubmit: (before: () => Promise<unknown>) => void;
}) {
  const { toast } = useUi();
  const rs: ReflectState = st.reflect || { picks: {}, texts: {}, feedback: [], aiLeft: 0 };
  const items: { id: string; prompt: string; multi: boolean; options: { text: string; exclusive: boolean }[] }[] = st.content.items || [];
  const [picks, setPicks] = useState<Picks>(rs.picks);
  const [texts, setTexts] = useState<Texts>(rs.texts);
  const [saved, setSaved] = useState('');
  const timer = useRef(0);
  const ro = x.submitted;
  const args = (p: Picks, t: Texts) => ({ expId: x.expId, stepId: st.id, picks: p, texts: t });
  const setState = (r: ReflectState) => setX(v => v && { ...v, steps: v.steps.map(s => (s.id === st.id ? { ...s, reflect: r } : s)) });
  const autosave = (p: Picks, t: Texts) => {
    setSaved('儲存中…');
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      call('saveReflect', args(p, t)).then(() => setSaved('已自動儲存 ' + new Date().toTimeString().slice(0, 5)), e => setSaved('沒有存到：' + errMsg(e)));
    }, 1000);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  const toggle = (it: typeof items[number], k: number) => {
    if (ro) return;
    const cur = picks[it.id] || [];
    let n: number[];
    if (cur.includes(k)) n = cur.filter(v => v !== k);
    else if (!it.multi || it.options[k].exclusive) n = [k];
    else n = [...cur.filter(v => !it.options[v]?.exclusive), k];
    const p = { ...picks, [it.id]: n };
    setPicks(p); autosave(p, texts);
  };
  const write = (id: string, v: string) => { const t = { ...texts, [id]: v }; setTexts(t); autosave(picks, t); };
  const missing = () => items.map((it, j) => ((picks[it.id] || []).length || (texts[it.id] || '').trim() ? 0 : j + 1)).filter(Boolean);
  const askAi = async () => {
    const m = missing();
    if (m.length) return toast('請先完成第 ' + m.join('、') + ' 題，再請 AI 看看');
    clearTimeout(timer.current);
    setBusy('AI 正在看你的紀錄頁和推論，約 10～30 秒…');
    try { setState(await call<ReflectState>('reflectFeedback', args(picks, texts))); setSaved(''); toast('AI 回饋在下方'); }
    catch (e) { toast(errMsg(e)); } finally { setBusy(''); }
  };
  const finish = async () => {
    const m = missing();
    if (m.length) return toast('第 ' + m.join('、') + ' 題還沒作答（可以勾選，也可以自己寫）');
    clearTimeout(timer.current);
    const save = () => call<{ doneStepIds: string[] }>('saveReflect', { ...args(picks, texts), complete: true });
    if (isLast) return onSubmit(save);
    setBusy('儲存中…');
    try { const r = await save(); setX(v => v && { ...v, doneStepIds: r.doneStepIds }); onNext(r.doneStepIds); }
    catch (e) { toast(errMsg(e)); } finally { setBusy(''); }
  };
  return (
    <>
      <StepTitle no={no} title={st.title} />
      <RecordView x={x} />
      {st.content.intro && <div className="mb-2 rounded-xl bg-purple-50 p-3">🧠 {st.content.intro}</div>}
      {items.map((it, j) => (
        <div key={it.id} className="my-5">
          <div className="stem mb-2 font-medium">{j + 1}. {it.prompt} <span className="text-sm font-normal text-muted">（{it.multi ? '可複選' : '單選'}）</span></div>
          <div className="grid gap-2 sm:grid-cols-2">
            {it.options.map((o, k) => {
              const on = (picks[it.id] || []).includes(k);
              return (
                <button key={k} type="button" disabled={ro} onClick={() => toggle(it, k)}
                  className={cx('flex min-h-12 items-center gap-2 rounded-xl border px-3 py-2 text-left', on ? 'border-brand bg-brand-soft font-medium text-brand' : 'border-line bg-white hover:bg-slate-50', o.exclusive && !on && 'text-muted', ro && 'cursor-default')}>
                  <span className={cx('grid h-5 w-5 shrink-0 place-items-center border text-xs', it.multi ? 'rounded' : 'rounded-full', on ? 'border-brand bg-brand text-white' : 'border-slate-300')}>{on && '✓'}</span>
                  {o.text}
                </button>
              );
            })}
          </div>
          <textarea className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2" rows={2} maxLength={500} disabled={ro}
            placeholder={ro ? '' : '也可以自己寫你的看法（選填）'} value={texts[it.id] || ''} onChange={e => write(it.id, e.target.value)} />
          <HintBox hint={st.hints?.[it.id]} label={`第 ${j + 1} 題`} onOpen={onHint && (have => onHint(it.id, have, { picks, texts }))} />
        </div>
      ))}
      {rs.feedback.length > 0 && (
        <div className="my-4 grid gap-2">
          {rs.feedback.map((f, k) => (
            <div key={k} className="rounded-xl bg-blue-50 p-3"><b>🤖 AI 回饋{rs.feedback.length > 1 ? `（第 ${k + 1} 次）` : ''}：</b>{f.text}</div>
          ))}
        </div>
      )}
      {!ro && <>
        <p className="mb-2 h-5 text-sm text-muted">{saved}</p>
        {st.content.aiFeedback && (
          <Btn kind="ghost" className="mb-2 w-full" disabled={rs.aiLeft <= 0} onClick={askAi}>
            {rs.aiLeft > 0 ? `🤖 請 AI 看看我的推論（對照我的紀錄頁，還可以用 ${rs.aiLeft} 次）` : '🤖 AI 回饋已用完，可以依回饋修改後完成'}
          </Btn>
        )}
        {isLast ? <Btn className="w-full bg-ok" onClick={finish}>確認送出全部作答並查看分析 ✅</Btn>
          : <Btn className="w-full" onClick={finish}>完成推論，前往下一步 ➔</Btn>}
      </>}
    </>
  );
}

// ---------------- 數據紀錄 ----------------
interface DataState { x: number[]; values: (number | null)[][]; deltas?: (number | null)[][] }
const toNum = (v: string) => (v.trim() === '' || !isFinite(Number(v)) ? null : Number(v));
const str = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v));
const unitOf = (label: string) => /[（(]([^（）()]+)[）)]\s*$/.exec(label || '')?.[1] || '';
const nameOf = (label: string) => (label || '').replace(/[（(][^（）()]+[）)]\s*$/, '').trim();

/** 有「手繪圖對照」步驟時，手繪圖還沒上傳就先不給看電腦畫的圖（避免照抄）；回傳還沒上傳的那一步 */
const drawFirst = (x: Exp) => (x.submitted ? undefined : x.steps.find(s => s.type === 'photo' && s.content.compare && !s.photo?.rounds.length));
const ChartLocked = ({ st }: { st: Step }) => <p className="my-3 rounded-xl bg-slate-50 p-4 text-center text-muted">🔒 先自己在紀錄簿畫圖。完成「{st.title}」、上傳手繪圖後，就能看到電腦依你的數據畫的圖。</p>;

/** 診斷步驟看的是前面最近的數據紀錄 */
const dataOf = (x: Exp, diag: Step) => x.steps.slice(0, x.steps.indexOf(diag)).filter(s => s.type === 'data').at(-1);
/** 有診斷步驟時：上傳手繪圖或診斷過後數據就鎖住，要在診斷步驟選更正／重做才能改（後端 diagnose.ts dataLock 同規則） */
function dataLock(x: Exp, data: Step) {
  const dg = x.steps.find(s => s.type === 'diagnose' && dataOf(x, s)?.id === data.id);
  if (!dg?.diagnose) return null;
  const d = dg.diagnose;
  const drawn = x.steps.some(s => s.type === 'photo' && s.content.compare && s.photo?.rounds.length);
  return { dg, revise: d.finished ? null : d.revise, locked: d.finished || (!d.revise && (d.runs.length > 0 || drawn)) };
}
function DiagnoseChart({ x, st }: { x: Exp; st: Step }) {
  const s = dataOf(x, st);
  if (!s?.data) return null;
  if (drawFirst(x)) return <ChartLocked st={drawFirst(x)!} />;
  return <div className="mx-auto my-3 max-w-xl"><CompareChart cfg={dataCfg(s, s.data)} deltaLabel={s.content.delta ? s.content.deltaLabel : ''} /></div>;
}

/** 數據步驟 → 圖表設定（學生畫面、推論頁共用） */
function dataCfg(st: Step, d: DataState): ChartCfg {
  return { xLabel: st.content.xLabel, yLabel: st.content.yLabel, x: d.x, series: st.content.series.map((se: any, k: number) => ({
    name: se.name, color: se.color, values: d.values[k] || [], ...(st.content.delta ? { deltas: d.deltas?.[k] || [] } : {}) })) };
}

/**
 * 數據紀錄：表格（列＝X 軸各點、欄＝資料線；開了變化量就每條線多一欄讓學生自己算「這格 − 第一格」）
 * ＋即時畫圖；自動暫存；全部填完、變化量算對才能下一步。
 */
function DataStep({ st, no, x, setX, isLast, setBusy, onNext, onSubmit }: {
  st: Step; no: number; x: Exp; setX: (f: (v: Exp | null) => Exp | null) => void; isLast: boolean; setBusy: (s: string) => void;
  onNext: (done: string[]) => void; onSubmit: (before: () => Promise<unknown>) => void;
}) {
  const { toast } = useUi();
  const c = st.content, series: { name: string; color: string }[] = c.series, delta = !!c.delta;
  const init: DataState = st.data || { x: c.x, values: series.map(() => c.x.map(() => null)) };
  const grid = (g: (number | null)[][] | undefined) => series.map((_, k) => init.x.map((_v, i) => str(g?.[k]?.[i])));
  const [xs, setXs] = useState<string[]>(init.x.map(str));
  const [vals, setVals] = useState<string[][]>(grid(init.values));
  const [dels, setDels] = useState<string[][]>(grid(init.deltas));
  const [saved, setSaved] = useState('');
  const timer = useRef(0);
  const team = !!c.team;
  const dl = dataLock(x, st);
  const ro = x.submitted || (team && !x.team?.group) || !!dl?.locked;
  const custom = !!c.allowCustomX && !ro;
  const lock = drawFirst(x);
  const lastEdit = useRef(0);
  const state = (a: string[], v: string[][], d: string[][]): DataState => ({ x: a.map(t => toNum(t) ?? NaN), values: v.map(row => row.map(toNum)), deltas: d.map(row => row.map(toNum)) });
  const args = (a: string[], v: string[][], d: string[][]) => ({ expId: x.expId, stepId: st.id, ...(c.allowCustomX ? { x: a } : {}), values: v, ...(delta ? { deltas: d } : {}) });
  const keep = (d: DataState) => setX(e => e && { ...e, steps: e.steps.map(s => (s.id === st.id ? { ...s, data: d } : s)) });
  /** 變化量算錯（這格 − 第一格，誤差 0.05 內算對）；還沒填的不算錯 */
  const wrong = (k: number, i: number) => {
    const d = toNum(dels[k]?.[i] ?? ''), v = toNum(vals[k][i]), v0 = toNum(vals[k][0]);
    return d !== null && v !== null && v0 !== null && Math.abs(d - (v - v0)) > 0.05 + 1e-9;
  };
  const change = (a: string[], v: string[][], d: string[][]) => {
    lastEdit.current = Date.now();
    setXs(a); setVals(v); setDels(d); keep(state(a, v, d));
    setSaved('儲存中…');
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      // 打到一半（例如只打了「-」）先不存，等打完
      if ([...a, ...v.flat(), ...(delta ? d.flat() : [])].some(t => t.trim() !== '' && toNum(t) === null)) return setSaved('有格子不是數字，請修正');
      call('saveData', args(a, v, d)).then(() => setSaved('已自動儲存 ' + new Date().toTimeString().slice(0, 5)), e => setSaved('沒有存到：' + errMsg(e)));
    }, 1000);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  // 整組交：每 10 秒看組員有沒有改數據（自己正在打字的 8 秒內不更新，避免蓋掉）
  useEffect(() => {
    if (!team || x.submitted) return;
    const t = window.setInterval(async () => {
      if (document.hidden || Date.now() - lastEdit.current < 8000) return;
      try {
        const e = await call<Exp>('getExp', { expId: x.expId });
        const d = e.steps.find(s => s.id === st.id)?.data;
        if (!d || Date.now() - lastEdit.current < 8000) return;
        const g = (src: (number | null)[][] | undefined) => series.map((_, k) => d.x.map((_v, i) => str(src?.[k]?.[i])));
        setXs(d.x.map(str)); setVals(g(d.values)); setDels(g(d.deltas));
        setX(v => v && { ...v, team: e.team, doneStepIds: e.doneStepIds, steps: v.steps.map(s => (s.id === st.id ? { ...s, data: d, teamBy: e.steps.find(z => z.id === st.id)?.teamBy } : s)) });
      } catch { /* 下次再試 */ }
    }, 10_000);
    return () => clearInterval(t);
  }, [team, x.submitted, x.expId, st.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  const put = (g: string[][], k: number, i: number, t: string) => g.map((row, kk) => (kk === k ? row.map((o, ii) => (ii === i ? t : o)) : row));
  const setCell = (k: number, i: number, t: string) => change(xs, put(vals, k, i, t), dels);
  const setDel = (k: number, i: number, t: string) => change(xs, vals, put(dels, k, i, t));
  const setXv = (i: number, t: string) => change(xs.map((o, ii) => (ii === i ? t : o)), vals, dels);
  const addRow = () => change([...xs, ''], vals.map(row => [...row, '']), dels.map(row => [...row, '']));
  const drop = (g: string[][], i: number) => g.map(row => row.filter((_, ii) => ii !== i));
  const delRow = (i: number) => (xs.length <= 2 ? toast('至少要 2 個點') : change(xs.filter((_, ii) => ii !== i), drop(vals, i), drop(dels, i)));
  const wrongCount = delta ? series.reduce((t, _s, k) => t + xs.filter((_x, i) => wrong(k, i)).length, 0) : 0;
  const finish = async () => {
    if ([...xs, ...vals.flat(), ...(delta ? dels.flat() : [])].some(t => toNum(t) === null)) return toast('還有格子沒填或不是數字，全部填完才能前往下一步');
    if (wrongCount) return toast(`「${nameOf(c.deltaLabel)}」有 ${wrongCount} 格算錯了（紅框），請再算一次`);
    clearTimeout(timer.current);
    const save = () => call<{ doneStepIds: string[]; data: DataState }>('saveData', { ...args(xs, vals, dels), complete: true });
    if (isLast) return onSubmit(save);
    setBusy('儲存中…');
    try { const r = await save(); setX(v => v && { ...v, doneStepIds: r.doneStepIds }); keep(r.data); onNext(r.doneStepIds); }
    catch (e) { toast(errMsg(e)); } finally { setBusy(''); }
  };
  const cell = 'h-11 w-full min-w-[4.5rem] rounded-lg border border-slate-300 bg-white px-2 text-center text-base disabled:bg-slate-50';
  const bad = (t: string) => t.trim() !== '' && toNum(t) === null;
  const dn = nameOf(c.deltaLabel) || c.deltaLabel, x0 = (xs[0] || '') + (unitOf(c.xLabel) ? ' ' + unitOf(c.xLabel) : '');
  return (
    <>
      <StepTitle no={no} title={st.title} />
      {c.intro && <div className="mb-3 rounded-xl bg-sky-50 p-3">📊 {c.intro}</div>}
      {!x.submitted && dl?.locked && <p className="mb-3 rounded-xl bg-slate-100 p-3">🔒 原始數據已保留，這裡不能直接改。{dl.dg.diagnose?.finished ? '診斷已經完成。' : `要更正或重做，請到「${dl.dg.title}」選擇做法並寫下原因。`}</p>}
      {!x.submitted && dl?.revise && <p className="mb-3 rounded-xl border border-amber-300 bg-amber-50 p-3">{dl.revise.kind === 'redo' ? '🔁 重做實驗：請填入新的數據' : '✏️ 更正數字：只改抄錯或算錯的格子'}。改好後回到「{dl.dg.title}」再診斷一次。</p>}
      {delta && <p className="mb-2 text-center text-sm text-muted">🧮 {dn}＝這一格的{nameOf(c.yLabel) || '數值'} − 第一格（{x0}）的{nameOf(c.yLabel) || '數值'}；第一格填 0</p>}
      <div className="overflow-x-auto">
        <table className="mx-auto border-separate border-spacing-1">
          <thead>
            <tr>
              <th rowSpan={delta ? 2 : 1} className="px-2 text-sm font-medium text-muted">{c.xLabel || 'X'}</th>
              {series.map((se, k) => <th key={k} colSpan={delta ? 2 : 1} className="px-2 text-sm font-bold" style={{ color: se.color }}>{se.name}{!delta && c.yLabel ? <span className="block text-xs font-normal text-muted">{c.yLabel}</span> : null}</th>)}
              {custom && <th rowSpan={delta ? 2 : 1} />}
            </tr>
            {delta && <tr>{series.map((_se, k) => <Fragment key={k}><th className="px-1 text-xs font-normal text-muted">{c.yLabel || '數值'}</th><th className="px-1 text-xs font-normal text-muted">{c.deltaLabel}</th></Fragment>)}</tr>}
          </thead>
          <tbody>
            {xs.map((xv, i) => (
              <tr key={i}>
                <td>{custom ? <input className={cx(cell, bad(xv) && 'border-red-400 bg-red-50')} inputMode="decimal" value={xv} aria-label={`${c.xLabel} 第 ${i + 1} 列`} onChange={e => setXv(i, e.target.value)} />
                  : <div className="px-2 text-center font-medium">{xv}</div>}</td>
                {series.map((se, k) => (
                  <Fragment key={k}>
                    <td><input className={cx(cell, bad(vals[k][i]) && 'border-red-400 bg-red-50')} inputMode="decimal" disabled={ro}
                      value={vals[k][i]} aria-label={`${se.name} ${xv}`} onChange={e => setCell(k, i, e.target.value)} /></td>
                    {delta && <td><input className={cx(cell, 'bg-amber-50/60', (bad(dels[k][i]) || wrong(k, i)) && '!border-2 !border-red-500 !bg-red-50')} inputMode="decimal" disabled={ro}
                      value={dels[k][i]} aria-label={`${se.name} ${xv} ${dn}`} onChange={e => setDel(k, i, e.target.value)} /></td>}
                  </Fragment>
                ))}
                {custom && <td><Btn small kind="plain" aria-label="刪除這一列" onClick={() => delRow(i)}>✕</Btn></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {wrongCount > 0 && <p className="mt-1 text-center text-red-700">紅框的{dn}好像算錯了，再算一次：這格 − 第一格</p>}
      {custom && xs.length < 30 && <div className="mt-1 text-center"><Btn small kind="plain" onClick={addRow}>＋ 加一列</Btn></div>}
      {lock ? <ChartLocked st={lock} /> : <DataCharts cfg={dataCfg(st, state(xs, vals, dels))} deltaLabel={delta ? c.deltaLabel : ''} />}
      {!x.submitted && dl?.locked && !isLast && x.doneStepIds.includes(st.id) && <Btn className="w-full" onClick={() => onNext(x.doneStepIds)}>前往下一步 ➔</Btn>}
      {!ro && <>
        <p className="mb-2 h-5 text-sm text-muted">{saved}</p>
        {isLast ? <Btn className="w-full bg-ok" onClick={finish}>確認送出全部作答並查看分析 ✅</Btn>
          : <Btn className="w-full" onClick={finish}>{dl?.revise ? '改好了，回到診斷 ➔' : team ? '數據填好了（全組都算完成），前往下一步 ➔' : '數據填好了，前往下一步 ➔'}</Btn>}
      </>}
    </>
  );
}

/** 推論頁上方：學生自己的折線圖、趨勢圖與最近一次上傳的紀錄頁照片 */
function RecordView({ x }: { x: Exp }) {
  const data = x.steps.filter(s => s.type === 'data' && s.data && s.data.values.some(r => r.some(v => v !== null)));
  const photos = x.steps.filter(s => s.type === 'photo').flatMap(s => { const r = s.photo?.rounds.at(-1); return r ? [{ title: s.title, r }] : []; });
  if (!data.length && !photos.length) return null;
  const lock = drawFirst(x);
  return (
    <details open className="mb-4 rounded-xl border border-line bg-slate-50/60 p-3">
      <summary className="cursor-pointer font-bold">📊 我的數據與紀錄頁（看著它們回答）</summary>
      {lock && data.length > 0 ? <ChartLocked st={lock} /> : data.map(s => <DataCharts key={s.id} cfg={dataCfg(s, s.data!)} deltaLabel={s.content.delta ? s.content.deltaLabel : ''} />)}
      {photos.map(({ title, r }) => <div key={r.uploadId} className="mt-2"><div className="mb-1 text-sm font-bold text-muted">📷 {title}（第 {r.round} 次上傳）</div><LatestPhotos uploadId={r.uploadId} at={r.uploadedAt} /></div>)}
    </details>
  );
}

/** 最近一次上傳的照片直接顯示（換照片後 at 會變，重新載入） */
function LatestPhotos({ uploadId, at, wide }: { uploadId: string; at: string; wide?: boolean }) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useMemo(() => () => photosOf(uploadId), [uploadId, at]);
  return <PhotoStrip load={load} wide={wide} />;
}

function PhotoStep({ st, no, x, isLast, setBusy, onUploaded, onNext, onSubmit }: {
  st: Step; no: number; x: Exp; isLast: boolean; setBusy: (s: string) => void; onUploaded: (r: unknown) => Promise<void>; onNext: () => void; onSubmit: () => void;
}) {
  const { toast } = useUi();
  const c = st.content, ph = st.photo || { rounds: [], canUpload: false, replace: false, roundsLeft: 0, reason: '' };
  const [picks, setPicks] = useState<(Pick | undefined)[]>([]);
  const [view, setView] = useState<(() => Promise<string[]>) | null>(null);
  const pick = async (k: number, f: File | undefined) => {
    if (!f) return;
    try { const p = await compressImage(f); setPicks(v => { const n = [...v]; n[k] = p; return n; }); } catch (e) { toast(errMsg(e)); }
  };
  const upload = async () => {
    setBusy(c.gradingMode !== 'manual' ? '上傳中，完成後 AI 會馬上批改，約 10～40 秒，請不要關閉畫面…' : '上傳中…');
    try {
      const res: any = await uploadPhotos(x.expId, st.id, picks as Pick[]);
      setPicks([]);
      await onUploaded(res);
      toast(res.ai?.retake ? '⚠️ AI 看不清楚這張照片，請看提示重拍。' : res.ai?.published ? '上傳成功！AI 已批改完成，結果在下方。' : res.ai ?'上傳成功！這次要等老師確認後才會顯示結果。' : '上傳成功！等老師批改後會顯示結果。');
    } catch (e) { toast(errMsg(e)); } finally { setBusy(''); }
  };
  const ready = picks.filter(Boolean).length === c.photoCount;
  const done = x.doneStepIds.includes(st.id);
  const compare = c.compare ? x.steps.filter(s => s.type === 'data' && s.data?.values.some(row => row.some(v => v !== null))) : [];
  // 最近一次上傳放最上面、照片直接顯示；下面是上傳區，更早的上傳排在最後
  const latest = ph.rounds[ph.rounds.length - 1];
  const older = ph.rounds.slice(0, -1).reverse();
  const roundCard = (r: Round, isLatest: boolean) => (
    <div key={r.uploadId} className={cx('mt-3 rounded-xl border p-3', r.retake ? 'border-amber-300 bg-amber-50/40' : 'border-line')}>
      <div className="flex flex-wrap items-center gap-2">
        <b>第 {r.round} 次上傳</b><span className="text-sm text-muted">{fmtTime(r.uploadedAt)}</span>
        {r.status === 'published' ? <Tag color="green">{r.result?.gradedBy === 'AI' ? '🤖 AI 已批改' : '已批改'}</Tag>
          : r.retake ? <Tag color="red">📸 請重拍</Tag> : <Tag color="yellow">等待老師批改</Tag>}
        {!isLatest && <Btn small kind="plain" className="ml-auto" onClick={() => setView(() => () => photosOf(r.uploadId))}>🖼️ 看照片</Btn>}
      </div>
      {r.retake && (
        <div className="mt-2 rounded-lg bg-amber-100 p-3 text-amber-900">
          <b>🤖 AI 看不清楚你的照片，請重拍後在下方「換一張照片」上傳：</b>
          <p className="mt-1">{r.retake.message}</p>
          {r.retake.items.length > 0 && <ul className="mt-1 list-disc pl-5 text-sm">{r.retake.items.map((it, k) => <li key={k}><b>{it.name}</b>：{it.comment}</li>)}</ul>}
        </div>
      )}
      {isLatest && (compare.length ? (
        <div className="mt-2 rounded-xl bg-sky-50 p-3">
          <b>🔍 對照看看：你畫的圖和電腦畫的圖一樣嗎？</b>
          <div className="mt-2 grid gap-3 lg:grid-cols-2">
            <div className="min-w-0"><div className="mb-1 text-sm font-bold text-muted">✏️ 我的手繪圖</div><LatestPhotos wide uploadId={r.uploadId} at={r.uploadedAt} /></div>
            <div className="grid min-w-0 gap-3">{compare.map(s => <div key={s.id} className="min-w-0"><div className="mb-1 text-sm font-bold text-muted">💻 電腦依我的數據畫的圖</div><CompareChart cfg={dataCfg(s, s.data!)} deltaLabel={s.content.delta ? s.content.deltaLabel : ''} /></div>)}</div>
          </div>
          <ul className="mt-2 list-disc pl-5 text-[15px]"><li>兩個軸的名稱、單位和刻度對不對？</li><li>每個點的位置和電腦的一樣嗎？</li><li>哪一條線比較陡？直線的走向一樣嗎？</li></ul>
        </div>
      ) : <div className="mt-2"><LatestPhotos uploadId={r.uploadId} at={r.uploadedAt} /></div>)}
      {r.status === 'published' ? <GradeBox g={r.result} /> : !r.retake && <Muted className="mt-1">已上傳成功，老師批改後會在這裡顯示結果。</Muted>}
    </div>
  );
  return (
    <>
      <StepTitle no={no} title={st.title} />
      {c.prompt && <div className="mb-2 rounded-xl bg-amber-50 p-3">📸 {c.prompt}</div>}
      <Muted>
        評分項目：{c.rubric.map((r: any) => `${r.name}（${r.points} 分）`).join('、')}｜需上傳 {c.photoCount} 張｜批改後可重新上傳 {c.maxRetries} 次
        {c.gradingMode === 'ai' ? '｜🤖 上傳後 AI 會立即批改' : c.gradingMode === 'ai_review' ? '｜🤖 AI 初評後由老師確認' : ''}
      </Muted>
      {latest && roundCard(latest, true)}
      {ph.canUpload ? (
        <div className="mt-4 rounded-xl border-2 border-dashed border-brand/40 p-3">
          <h3 className="font-bold">{ph.rounds.length ? (ph.replace ? `🔄 換一張照片（取代第 ${ph.rounds[ph.rounds.length - 1].round} 次）` : `🔁 修正後重新上傳（第 ${ph.rounds.length + 1} 次）`) : '⬆️ 上傳照片'}</h3>
          {ph.reason && <Muted>{ph.reason}</Muted>}
          <div className="my-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {Array.from({ length: c.photoCount }, (_, k) => (
              <label key={k} className="relative grid aspect-[3/4] cursor-pointer place-items-center overflow-hidden rounded-xl border border-line bg-slate-50 text-center text-muted">
                {picks[k] ? <img src={picks[k]!.preview} alt="" className="h-full w-full object-contain" /> : <span>📷 第 {k + 1} 張<br /><small>點這裡拍照或選照片</small></span>}
                <input type="file" accept="image/*" capture="environment" className="hidden" onChange={e => { pick(k, e.target.files?.[0]); e.target.value = ''; }} />
              </label>
            ))}
          </div>
          <Btn className="w-full" disabled={!ready} onClick={upload}>上傳 {c.photoCount} 張照片</Btn>
        </div>
      ) : ph.reason ? <Muted className="mt-3">{ph.reason}</Muted> : null}
      {older.map(r => roundCard(r, false))}
      {!x.submitted && done && (
        isLast ? <Btn className="mt-4 w-full bg-ok" onClick={onSubmit}>確認送出全部作答並查看分析 ✅</Btn>
          : <Btn className="mt-4 w-full" onClick={() => { setPicks([]); onNext(); }}>前往下一步 ➔</Btn>
      )}
      <PhotoModal load={view} onClose={() => setView(null)} />
    </>
  );
}

function Result({ r }: { r: any }) {
  const ch: number | null = r.change;
  return (
    <>
      <h2 className="text-xl font-bold">🎉 已送出！學習分析如下</h2>
      <p className="my-2 font-medium">{r.comment}</p>
      <div className="my-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(r.photos || []).map((p: any) => <Stat key={p.stepId} k={'📷 ' + p.title} v={p.status === 'published' ? `${p.score} / ${p.max}` : <span className="text-amber-700">待批改</span>} />)}
        {r.pages.map((p: any) => <Stat key={p.stepId} k={p.title} v={`${p.score} / ${p.max}`} />)}
        <Stat k="總分" v={`${r.total} / ${r.max}`} strong />
        {ch !== null && <Stat k={<>前後測變化<br /><small>{r.changeLabel}</small></>} v={<span className={ch < 0 ? 'text-amber-700' : 'text-green-700'}>{ch > 0 ? '+' + ch : ch} 題</span>} />}
      </div>
      {(r.photos || []).map((p: any) => (
        <div key={p.stepId}>
          <h3 className="mb-1 mt-5 font-bold">📷 {p.title} 批改結果</h3>
          {p.adjusted && p.status === 'published' && <div className="mb-1 rounded-lg bg-amber-50 p-2 text-amber-900">{p.adjusted === '請假' ? '你這次請假，整組照片不計分。' : `老師調整你的得分為 ${p.score} 分：${p.adjusted}`}</div>}
          {p.status === 'published' ? <><GradeBox g={p.adjusted ? { ...p, score: p.items.reduce((t: number, it: any) => t + Number(it.score || 0), 0) } : p} />{p.waitingNewer && <Muted className="mt-1">⏳ 新上傳的照片還在等老師批改。</Muted>}</> : <Muted>⏳ 照片已上傳，等老師批改後這裡會顯示結果。</Muted>}
        </div>
      ))}
      {r.pages.map((p: any, n: number) => (
        <div key={p.stepId}>
          <h3 className="mb-1 mt-5 font-bold">{n + 1}、{p.title} 結果與解析</h3>
          {p.items.map((it: any) => (
            <div key={it.no} className={cx('my-2 rounded-xl border-l-4 p-3', it.correct ? 'border-green-500 bg-green-50' : 'border-red-500 bg-red-50')}>
              <b>第 {it.no} 題：{it.correct ? '✅ 答對' : '❌ 答錯'}</b>（作答：{it.chosen === null ? '未作答' : LETTERS[it.chosen]}｜正解：{LETTERS[it.answer]}）
              <div className="stem mt-1 text-[15px]">{it.stem}</div>
              {it.explanation && <div className="mt-1 text-[15px]">💡 {it.explanation}</div>}
            </div>
          ))}
        </div>
      ))}
    </>
  );
}
const Stat = ({ k, v, strong }: { k: React.ReactNode; v: React.ReactNode; strong?: boolean }) => (
  <div className={cx('rounded-xl p-3', strong ? 'bg-brand-soft' : 'bg-slate-50')}><div className="text-sm text-muted">{k}</div><div className="text-xl font-bold">{v}</div></div>
);
