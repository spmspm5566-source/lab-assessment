// 老師看實驗推論：全班勾選統計（可篩班級）、自己寫的內容、逐人作答與 AI 回饋、複製到 Excel
import { Fragment, useState } from 'react';
import { call } from '../api.ts';
import { Btn, ErrorBox, Loading, Modal, Muted, Select, copyTsv, useLoad, useUi } from '../ui.tsx';
import { Tag } from '../lab.tsx';
import { HintList, type Hints } from '../student/HintBox.tsx';

interface Item { id: string; prompt: string; multi: boolean; options: { text: string; exclusive: boolean }[] }
interface Ans { picks: Record<string, number[]>; texts: Record<string, string>; feedback: string[]; hints: Hints; done: boolean }
interface Row { key: string; cls: string; seat: string; name: string; state: string; answers: Record<string, Ans> }
interface Report { title: string; classes: string[]; steps: { stepId: string; title: string; items: Item[] }[]; rows: Row[] }

const chosen = (it: Item, a?: Ans) => (a?.picks[it.id] || []).map(n => it.options[n]?.text).filter(Boolean);
const levels = (it: Item, a?: Ans) => a?.hints?.[it.id]?.shown.length || 0;
const answered = (it: Item, a?: Ans) => !!((a?.picks[it.id] || []).length || a?.texts[it.id]);

export function ReflectReport({ expId, onClose }: { expId: string; onClose: () => void }) {
  const { toast } = useUi();
  const p = useLoad(() => call<Report>('reflectReport', { expId }), [expId]);
  const [cls, setCls] = useState('');
  const [open, setOpen] = useState('');
  const d = p.data;
  const rows = (d?.rows || []).filter(r => !cls || r.cls === cls);
  const copy = async () => {
    if (!d) return;
    const head = ['班級', '座號', '姓名', '狀態'];
    d.steps.forEach(st => st.items.forEach((_it, j) => head.push(`${st.title} 第${j + 1}題（勾選）`, `${st.title} 第${j + 1}題（自己寫）`, `${st.title} 第${j + 1}題（用到第幾層提示）`)));
    d.steps.forEach(st => head.push(`${st.title}（AI 回饋）`));
    const body = rows.map(r => {
      const line: (string | number)[] = [r.cls, r.seat, r.name, r.state === 'submitted' ? '已送出' : r.state === 'in_progress' ? '作答中' : '未開始'];
      d.steps.forEach(st => st.items.forEach(it => line.push(chosen(it, r.answers[st.stepId]).join('；'), r.answers[st.stepId]?.texts[it.id] || '', levels(it, r.answers[st.stepId]))));
      d.steps.forEach(st => line.push((r.answers[st.stepId]?.feedback || []).join(' ／ ')));
      return line;
    });
    await copyTsv([head, ...body]);
    toast('已複製，可貼到 Excel');
  };
  return (
    <Modal wide title={'🧠 實驗推論：' + (d?.title || '')} onClose={onClose}>
      {!!p.error && <ErrorBox error={p.error} retry={p.reload} />}
      {!d ? <Loading /> : !d.steps.length ? <Muted>這個實驗沒有「實驗推論」步驟。可以在編輯器按「＋ 實驗推論」加入。</Muted> : <>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Select value={cls} onChange={setCls} options={[{ value: '', label: '全部班級' }, ...d.classes.map(c => ({ value: c, label: c + ' 班' }))]} />
          <Btn small kind="plain" className="ml-auto" onClick={() => p.reload()}>🔄 重新整理</Btn>
          <Btn small kind="plain" onClick={copy}>📋 複製表格（含每人作答）</Btn>
        </div>
        {d.steps.map(st => {
          const done = rows.filter(r => st.items.some(it => answered(it, r.answers[st.stepId])));
          return (
            <div key={st.stepId} className="mb-5">
              <h3 className="mb-1 font-bold">{st.title}</h3>
              <Muted className="mb-2">已作答 {done.length} 人／共 {rows.length} 人（百分比以已作答人數計）</Muted>
              {st.items.map((it, j) => {
                const n = done.filter(r => answered(it, r.answers[st.stepId])).length;
                const writers = done.filter(r => r.answers[st.stepId]?.texts[it.id]);
                return (
                  <div key={it.id} className="mb-3 rounded-xl border border-line p-3">
                    <b>{j + 1}. {it.prompt}</b> <span className="text-sm text-muted">（{it.multi ? '複選' : '單選'}，{n} 人作答）</span>
                    <div className="mt-2 grid gap-1">
                      {it.options.map((o, k) => {
                        const c = done.filter(r => (r.answers[st.stepId]?.picks[it.id] || []).includes(k)).length;
                        const pct = n ? Math.round((c / n) * 100) : 0;
                        return (
                          <div key={k} className="grid grid-cols-[minmax(0,1fr)_7rem] items-center gap-2 text-sm">
                            <span className={o.exclusive ? 'text-muted' : ''}>{o.text}</span>
                            <span className="flex items-center gap-1"><span className="h-3 rounded bg-brand" style={{ width: pct * 0.6 + 'px' }} />{c} 人</span>
                          </div>
                        );
                      })}
                    </div>
                    {rows.some(r => levels(it, r.answers[st.stepId])) && <Muted className="mt-2">💡 用過提示：{[1, 2, 3].map(n => `到第 ${n} 層 ${rows.filter(r => levels(it, r.answers[st.stepId]) === n).length} 人`).join('、')}</Muted>}
                    {writers.length > 0 && (
                      <details className="mt-2">
                        <summary className="cursor-pointer text-sm text-brand">✍️ 自己寫的 {writers.length} 則</summary>
                        <ul className="mt-1 grid gap-1 text-sm">{writers.map(r => <li key={r.key}><b>{r.cls}-{r.seat} {r.name}</b>：{r.answers[st.stepId].texts[it.id]}</li>)}</ul>
                      </details>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
        <h3 className="mb-2 font-bold">逐人作答</h3>
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th>班級</th><th>座號</th><th>姓名</th><th>推論</th><th>AI 回饋</th><th>提示</th></tr></thead>
            <tbody>{rows.map(r => {
              const all = d.steps.flatMap(st => st.items.map(it => answered(it, r.answers[st.stepId])));
              const cnt = all.filter(Boolean).length, fb = d.steps.reduce((t, st) => t + (r.answers[st.stepId]?.feedback.length || 0), 0);
              const hn = d.steps.reduce((t, st) => t + st.items.reduce((n, it) => n + levels(it, r.answers[st.stepId]), 0), 0);
              const isOpen = open === r.key;
              return (
                <Fragment key={r.key}>
                  <tr className={cnt || hn ? 'cursor-pointer hover:bg-slate-50' : ''} onClick={() => (cnt || hn) && setOpen(isOpen ? '' : r.key)}>
                    <td>{r.cls}</td><td>{r.seat}</td><td>{r.name}</td>
                    <td>{cnt || hn ? <><Tag color={cnt === all.length ? 'green' : 'yellow'}>{cnt}/{all.length} 題</Tag> <span className="text-sm text-brand">{isOpen ? '收合 ▲' : '看作答 ▼'}</span></> : <span className="text-muted">—</span>}</td>
                    <td>{fb ? fb + ' 次' : '—'}</td><td>{hn ? '💡 ' + hn + ' 層' : '—'}</td>
                  </tr>
                  {isOpen && (
                    <tr><td colSpan={6} className="bg-slate-50">
                      {d.steps.map(st => (
                        <div key={st.stepId} className="mb-2">
                          {st.items.map((it, j) => (
                            <div key={it.id} className="mb-1 text-sm">
                              <b>{j + 1}. {it.prompt}</b><br />
                              勾選：{chosen(it, r.answers[st.stepId]).join('；') || '—'}{r.answers[st.stepId]?.texts[it.id] && <><br />自己寫：{r.answers[st.stepId].texts[it.id]}</>}
                              <HintList hint={r.answers[st.stepId]?.hints?.[it.id]} />
                            </div>
                          ))}
                          {(r.answers[st.stepId]?.feedback || []).map((f, k) => <div key={k} className="mt-1 rounded-lg bg-blue-50 p-2 text-sm">🤖 AI 回饋 {k + 1}：{f}</div>)}
                        </div>
                      ))}
                    </td></tr>
                  )}
                </Fragment>
              );
            })}</tbody>
          </table>
        </div>
      </>}
    </Modal>
  );
}
