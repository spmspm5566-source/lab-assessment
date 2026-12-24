// 學生：課前檢核（選擇／填空／排序／選器材／配物質與用量）。全對才通過、可一直重答；同組都通過（老師標缺席的不算）才解鎖後面的步驟。
// 自己通過後顯示組員狀況，每 5 秒問一次，全組通過就可以開始實驗。
import { useEffect, useRef, useState } from 'react';
import { call } from '../api.ts';
import { Pic } from '../pics.tsx';
import { Btn, Select, cx, errMsg, useUi } from '../ui.tsx';

interface Mix { item: string; amount: string | number; unit: string }
const KIND_NOTE: Record<string, string> = { single: '單選', fill: '填空', order: '排序：用 ↑↓ 排成正確順序', equip: '點圖卡，可複選', mix: '每個容器都要選物質、填數字、選單位' };
export interface PaperQ { id: string; kind: 'single' | 'fill' | 'order' | 'equip' | 'mix'; cups?: string[]; units?: string[]; stem: string; options?: { k: number; text: string }[]; items?: { id: string; text: string; pic?: string }[] }
export interface PrelabState { paper: PaperQ[]; tries: number; passed: boolean; last: Record<string, any>; wrong: string[]; hints: Record<string, string>; notes?: Record<string, string> }
export interface GroupView {
  group: string; source: string; canChoose: boolean; max: number; unlocked: boolean; passed: boolean; done: boolean;
  members: { name: string; seat: string; me: boolean; passed: boolean; absent: boolean }[];
}
type Answers = Record<string, any>;

/** 父層（StudentApp）傳進來的實驗資料，只用到這幾個欄位 */
interface ExpLike { expId: string; open: boolean; openFrom?: string; submitted: boolean; doneStepIds: string[]; group?: GroupView | null }

const fmtOpen = (t?: string) => (t || '').replace('T', ' ');

export function PrelabStep({ st, no, x, update, setBusy, onNext }: {
  st: { id: string; title: string; content: { intro?: string }; prelab?: PrelabState };
  no: number; x: ExpLike;
  update: (p: { prelab?: PrelabState; group?: GroupView | null; doneStepIds?: string[] }) => void;
  setBusy: (s: string) => void; onNext: (done: string[]) => void;
}) {
  const { toast } = useUi();
  const ps: PrelabState = st.prelab || { paper: [], tries: 0, passed: false, last: {}, wrong: [], hints: {} };
  const g = x.group || null;
  const done = x.doneStepIds.includes(st.id);
  const ro = x.submitted;
  const init = (p: PrelabState): Answers => Object.fromEntries(p.paper.map(q => [q.id,
    q.kind === 'equip' ? p.last[q.id] || [] : q.kind === 'mix' ? q.cups!.map((_, i) => p.last[q.id]?.[i] || { item: '', amount: '', unit: '' }) :
    q.kind === 'order' ? (Array.isArray(p.last[q.id]) ? p.last[q.id] : q.items!.map(o => o.id)) : p.last[q.id] ?? (q.kind === 'fill' ? '' : undefined)]));
  const [ans, setAns] = useState<Answers>(() => init(ps));
  const top = useRef<HTMLDivElement>(null);

  // 自己通過、還沒解鎖：每 5 秒看一次組員
  const waiting = ps.passed && !done && !ro;
  useEffect(() => {
    if (!waiting) return;
    const tick = async () => {
      try {
        const r = await call<{ group: GroupView; doneStepIds: string[] }>('prelabStatus', { expId: x.expId });
        update({ group: r.group, doneStepIds: r.doneStepIds });
        if (r.doneStepIds.includes(st.id)) toast('🎉 全組都通過了，可以開始實驗！');
      } catch { /* 網路不穩就等下一次 */ }
    };
    const t = window.setInterval(tick, 5000);
    return () => clearInterval(t);
  }, [waiting, x.expId, st.id]);   // eslint-disable-line react-hooks/exhaustive-deps

  const setA = (id: string, v: any) => setAns(a => ({ ...a, [id]: v }));
  const move = (q: PaperQ, i: number, d: number) => {
    const arr = [...ans[q.id]];
    const j = i + d;
    if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    setA(q.id, arr);
  };
  const blank = (q: PaperQ) => q.kind === 'fill' ? !String(ans[q.id] || '').trim() : q.kind === 'equip' ? !ans[q.id].length
    : q.kind === 'mix' ? (ans[q.id] as Mix[]).some(c => !c.item || String(c.amount).trim() === '' || !Number.isFinite(Number(c.amount)) || !c.unit) : ans[q.id] === undefined;
  const submit = async () => {
    const missing = ps.paper.map((q, i) => blank(q) ? i + 1 : 0).filter(Boolean);
    if (missing.length) return toast('還有第 ' + missing.join('、') + ' 題沒作答');
    setBusy('批改中…');
    try {
      const r = await call<{ prelab: PrelabState; group: GroupView | null; doneStepIds: string[] }>('prelabSubmit', { expId: x.expId, stepId: st.id, answers: ans });
      update(r);
      setAns(init(r.prelab));
      if (r.prelab.passed) toast(r.doneStepIds.includes(st.id) ? '🎉 全部答對，全組都通過了！' : '✅ 全部答對！等組員也通過就可以開始實驗');
      else toast('有 ' + r.prelab.wrong.length + ' 題要再想想，看一下提示再試一次');
      top.current?.scrollIntoView({ behavior: 'smooth' });
    } catch (e) { toast(errMsg(e)); } finally { setBusy(''); }
  };
  const choose = async (group: string) => {
    if (!group) return;
    setBusy('');
    try { const r = await call<{ group: GroupView; doneStepIds: string[] }>('prelabGroup', { expId: x.expId, group: Number(group) }); update(r); toast('已加入第 ' + group + ' 組'); }
    catch (e) { toast(errMsg(e)); }
  };

  const wrong = new Set(ps.passed ? [] : ps.wrong);
  return (
    <div ref={top}>
      <h2 className="mb-3 text-lg font-bold"><span className="mr-2 rounded-lg bg-brand-soft px-2 py-0.5 text-sm text-brand">步驟 {no}</span>{st.title}</h2>
      {!x.open && !ro && x.openFrom && <p className="mb-3 rounded-xl bg-amber-50 p-3 text-amber-800">⏰ 實驗 {fmtOpen(x.openFrom)} 開放，現在可以先完成課前檢核。</p>}
      <GroupBox g={g} ro={ro} onChoose={choose} />

      {done ? (
        <div className="my-4 rounded-xl bg-green-50 p-4 text-green-800">
          <div className="text-lg font-bold">🎉 全組通過課前檢核</div>
          {x.open || ro ? '可以開始做實驗了！' : `實驗 ${fmtOpen(x.openFrom)} 開放後就可以開始。`}
          {!ro && x.open && <Btn className="mt-3 w-full" onClick={() => onNext(x.doneStepIds)}>開始實驗，前往下一步 ➔</Btn>}
        </div>
      ) : ps.passed ? (
        <div className="my-4 rounded-xl bg-blue-50 p-4 text-blue-900">
          <div className="text-lg font-bold">✅ 你已經全部答對了</div>
          {g?.group ? '等同組的同學也通過，就可以開始實驗（畫面會自動更新）。可以去幫還沒通過的組員想一想！' : '請先在上面選擇你的組別。'}
        </div>
      ) : <>
        {st.content.intro && <div className="mb-2 rounded-xl bg-amber-50 p-3">📝 {st.content.intro}</div>}
        {ps.tries > 0 && <p className="mb-2 rounded-xl bg-red-50 p-3 text-red-800">還有 {ps.wrong.length} 題要再想想（標紅色的題目），看一下提示再試一次。題目和選項的順序已經重新打亂。</p>}
        {ps.paper.map((q, j) => (
          <div key={q.id} className={cx('my-4 rounded-xl border p-3', wrong.has(q.id) ? 'border-red-300 bg-red-50/50' : 'border-transparent')}>
            <div className="stem mb-2 font-medium">{j + 1}. {q.stem}
              <span className="ml-1 text-sm font-normal text-muted">（{KIND_NOTE[q.kind]}）</span></div>
            {q.kind === 'single' && (
              <div className="grid gap-2">
                {q.options!.map(o => {
                  const on = ans[q.id] === o.k;
                  return (
                    <button key={o.k} type="button" disabled={ro} onClick={() => setA(q.id, o.k)}
                      className={cx('flex min-h-12 items-center gap-2 rounded-xl border px-3 py-2 text-left', on ? 'border-brand bg-brand-soft font-medium text-brand' : 'border-line bg-white hover:bg-slate-50')}>
                      <span className={cx('grid h-5 w-5 shrink-0 place-items-center rounded-full border text-xs', on ? 'border-brand bg-brand text-white' : 'border-slate-300')}>{on && '✓'}</span>
                      {o.text}
                    </button>
                  );
                })}
              </div>
            )}
            {q.kind === 'fill' && (
              <input className="min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3" maxLength={60} disabled={ro}
                placeholder="在這裡填答案" value={ans[q.id] || ''} onChange={e => setA(q.id, e.target.value)} />
            )}
            {q.kind === 'order' && (
              <ol className="grid gap-2">
                {(ans[q.id] as string[]).map((id, i, arr) => {
                  const pic = q.items!.find(o => o.id === id)?.pic || '';
                  return (
                  <li key={id} className="flex min-h-12 items-center gap-2 rounded-xl border border-line bg-white px-2 py-1">
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-slate-100 text-sm font-bold">{i + 1}</span>
                    {/* 有圖時手機排成圖在上、文字在下，按鈕直放，文字才不會被擠成一直條 */}
                    <div className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
                      <Pic id={pic} className="w-32 shrink-0" />
                      <span>{q.items!.find(o => o.id === id)?.text}</span>
                    </div>
                    <div className={cx('flex shrink-0 gap-2', pic && 'flex-col sm:flex-row')}>
                      <Btn small kind="plain" disabled={ro || i === 0} aria-label="往上" onClick={() => move(q, i, -1)}>↑</Btn>
                      <Btn small kind="plain" disabled={ro || i === arr.length - 1} aria-label="往下" onClick={() => move(q, i, 1)}>↓</Btn>
                    </div>
                  </li>
                  );
                })}
              </ol>
            )}
            {q.kind === 'equip' && <>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-5">
                {q.items!.map(o => {
                  const on = ans[q.id].includes(o.id);
                  return <PicCard key={o.id} text={o.text} pic={o.pic} on={on} multi disabled={ro} onClick={() => setA(q.id, on ? ans[q.id].filter((v: string) => v !== o.id) : [...ans[q.id], o.id])} />;
                })}
              </div>
              <p className="mt-1 text-sm text-muted">已選 {ans[q.id].length} 樣</p>
            </>}
            {q.kind === 'mix' && (
              <div className="grid gap-3 md:grid-cols-2">
                {q.cups!.map((name, i) => {
                  const c: Mix = ans[q.id][i];
                  const set = (p: Partial<Mix>) => setA(q.id, ans[q.id].map((v: Mix, k: number) => (k === i ? { ...v, ...p } : v)));
                  return (
                    <fieldset key={name} className="min-w-0 rounded-xl border border-line bg-white p-3">
                      <legend className="px-1 font-bold">{name}</legend>
                      <div className="grid grid-cols-4 gap-1.5">{q.items!.map(o => <PicCard key={o.id} text={o.text} pic={o.pic} on={c.item === o.id} disabled={ro} onClick={() => set({ item: o.id })} />)}</div>
                      <div className="mt-2 flex items-center gap-2">
                        <input inputMode="decimal" aria-label={name + '的用量'} placeholder="用量" maxLength={8} disabled={ro} value={c.amount} onChange={e => set({ amount: e.target.value })}
                          className="min-h-11 w-24 rounded-xl border border-slate-300 bg-white px-3" />
                        {q.units!.map(u => (
                          <button key={u} type="button" disabled={ro} aria-pressed={c.unit === u} aria-label={name + '的單位 ' + u} onClick={() => set({ unit: u })}
                            className={cx('min-h-11 min-w-14 rounded-xl border px-3', c.unit === u ? 'border-brand bg-brand text-white' : 'border-line bg-white hover:bg-slate-50')}>{u}</button>
                        ))}
                      </div>
                    </fieldset>
                  );
                })}
              </div>
            )}
            {wrong.has(q.id) && <p className="mt-2 text-sm text-red-800">❌ 這題要再想想{ps.notes?.[q.id] && <b>：{ps.notes[q.id]}</b>}{ps.hints[q.id] && <>　💡 {ps.hints[q.id]}</>}</p>}
          </div>
        ))}
        {!ro && <Btn className="w-full" onClick={submit}>送出檢核 ✅</Btn>}
      </>}
    </div>
  );
}

/** 圖卡：有圖顯示圖＋名稱，沒有圖就只顯示名稱 */
function PicCard({ text, pic, on, multi, disabled, onClick }: { text: string; pic?: string; on: boolean; multi?: boolean; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={on} disabled={disabled} onClick={onClick}
      className={cx('relative flex min-h-12 min-w-0 flex-col items-center justify-center gap-1 rounded-xl border-2 p-1.5 text-center text-sm leading-tight', on ? 'border-brand bg-brand-soft font-bold text-brand' : 'border-line bg-white hover:bg-slate-50')}>
      <Pic id={pic || ''} className="w-full max-w-28" />
      <span className="break-words">{text}</span>
      {on && <span aria-hidden className={cx('absolute right-1 top-1 grid h-5 w-5 place-items-center bg-brand text-xs text-white', multi ? 'rounded' : 'rounded-full')}>✓</span>}
    </button>
  );
}

/** 組別：還沒有就自選；有就列出組員是否通過 */
function GroupBox({ g, ro, onChoose }: { g: GroupView | null; ro: boolean; onChoose: (group: string) => void }) {
  const [pick, setPick] = useState('');
  if (!g) return null;
  const opts = [{ value: '', label: '選擇組別…' }, ...Array.from({ length: g.max }, (_, i) => ({ value: String(i + 1), label: '第 ' + (i + 1) + ' 組' }))];
  if (!g.group) return (
    <div className="mb-3 rounded-xl border-2 border-amber-300 bg-amber-50 p-3">
      <b>👥 你還沒有組別</b>：請選擇你這次實驗的組別（整組都通過檢核才能開始實驗）。
      {!ro && <div className="mt-2 flex flex-wrap gap-2"><Select value={pick} onChange={setPick} options={opts} /><Btn disabled={!pick} onClick={() => onChoose(pick)}>加入</Btn></div>}
    </div>
  );
  return (
    <div className="mb-3 rounded-xl bg-slate-50 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <b>👥 第 {g.group} 組</b>
        <span className="text-sm text-muted">已通過 {g.members.filter(m => m.passed && !m.absent).length}／{g.members.filter(m => !m.absent).length} 人</span>
        {g.canChoose && !ro && <span className="ml-auto flex items-center gap-1"><Select value={pick} onChange={setPick} options={[{ value: '', label: '換組…' }, ...opts.slice(1)]} />{pick && <Btn small onClick={() => onChoose(pick)}>換</Btn>}</span>}
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {g.members.map(m => (
          <span key={m.seat + m.name} className={cx('rounded-full px-3 py-1 text-sm', m.absent ? 'bg-slate-200 text-muted line-through' : m.passed ? 'bg-green-100 text-green-800' : 'bg-white text-slate-700 ring-1 ring-line', m.me && 'font-bold')}>
            {m.absent ? '請假' : m.passed ? '✅' : '⏳'} {m.seat} {m.name}{m.me && '（我）'}
          </span>
        ))}
      </div>
    </div>
  );
}
