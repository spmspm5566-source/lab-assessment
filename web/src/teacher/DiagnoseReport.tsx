// 老師看 AI 老師診斷：每位學生（整組交就是每組）的原始數據、每一版數據（改過的格子標出來）、修改原因、可疑點、說明；可複製到 Excel
import { Fragment, useState } from 'react';
import { call } from '../api.ts';
import { Btn, ErrorBox, Loading, Modal, Muted, Select, copyTsv, useLoad, useUi } from '../ui.tsx';
import { DataTable, Tag, type DataGrid, type DiagnoseState } from '../lab.tsx';
import { KIND_TEXT, RunView } from '../student/DiagnoseStep.tsx';
import { HintList, type Hints } from '../student/HintBox.tsx';

interface Row extends DiagnoseState { key: string; cls: string; seat: string; name: string; orig: DataGrid | null; hints: Hints }
interface StepRep { stepId: string; title: string; team: boolean; data: { title: string; xLabel: string; yLabel: string; deltaLabel: string; series: { name: string; color: string }[] }; rows: Row[] }

const same = (a: DataGrid, b: DataGrid) => JSON.stringify([a.x, a.values]) === JSON.stringify([b.x, b.values]);

/** 依時間排的數據版本：第一次填完（和第 1 次診斷不同才列）→ 每次診斷 */
function versions(r: Row) {
  const out: { name: string; data: DataGrid; why: string; run?: Row['runs'][number] }[] = [];
  if (r.orig && (!r.runs[0] || !same(r.orig, r.runs[0].data))) out.push({ name: '第一次填完的數據', data: r.orig, why: '' });
  r.runs.forEach((run, k) => out.push({ name: `第 ${k + 1} 次診斷時的數據`, data: run.data, run,
    why: run.from ? KIND_TEXT[run.from.kind] + '：' + run.from.reason : k === 0 && out.length ? '診斷前自己改的（沒有寫原因）' : '' }));
  return out;
}
const FIELD: Record<string, string> = { missed: '少考慮了什麼', variable: '哪個變因沒控制好' };
/** 用過的提示：key＝欄位#第幾次診斷 */
const hintsOf = (r: Row) => Object.entries(r.hints || {}).map(([k, h]) => { const [f, n] = k.split('#'); return { k, h, name: `${FIELD[f] || f}（第 ${n} 次診斷後）` }; });
const statusOf = (r: Row) => r.finished ? (r.explain ? '寫說明完成' : '完成') : r.revise ? (r.revise.kind === 'redo' ? '重做中' : '更正中') : r.runs.length ? '診斷中' : '還沒診斷';

export function DiagnoseReport({ expId, onClose }: { expId: string; onClose: () => void }) {
  const { toast } = useUi();
  const p = useLoad(() => call<{ title: string; classes: string[]; steps: StepRep[] }>('diagnoseReport', { expId }), [expId]);
  const [cls, setCls] = useState('');
  const [open, setOpen] = useState('');
  const d = p.data;
  const rowsOf = (st: StepRep) => st.rows.filter(r => !cls || r.cls === cls);
  const copy = async () => {
    if (!d) return;
    const body = d.steps.flatMap(st => rowsOf(st).map(r => [r.cls, r.seat, r.name, st.title, statusOf(r), r.runs.length, r.runs[0]?.suspects.length ?? '', r.runs.at(-1)?.suspects.length ?? '',
      versions(r).map(v => `${v.name}${v.why ? '（' + v.why + '）' : ''}：` + v.data.values.map((row, k) => st.data.series[k]?.name + ' ' + row.map(n => n ?? '空白').join(',')).join('；')).join(' ／ '), r.explain?.missed || '', r.explain?.variable || '', hintsOf(r).map(x => `${x.name}：${x.h.shown.length} 層`).join('；')]));
    await copyTsv([['班級', '座號', '姓名', '步驟', '狀態', '診斷次數', '第 1 次可疑點', '最後可疑點', '各版數據與修改原因', '少考慮了什麼', '沒控制好的變因', '用過的提示'], ...body]);
    toast('已複製，可貼到 Excel');
  };
  return (
    <Modal wide title={'🩺 AI 老師診斷：' + (d?.title || '')} onClose={onClose}>
      {!!p.error && <ErrorBox error={p.error} retry={p.reload} />}
      {!d ? <Loading /> : !d.steps.length ? <Muted>這個實驗沒有「AI 老師診斷」步驟。</Muted> : <>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Select value={cls} onChange={setCls} options={[{ value: '', label: '全部班級' }, ...d.classes.map(c => ({ value: c, label: c + ' 班' }))]} />
          <Btn small kind="plain" className="ml-auto" onClick={() => p.reload()}>🔄 重新整理</Btn>
          <Btn small kind="plain" onClick={copy}>📋 複製表格</Btn>
        </div>
        {d.steps.map(st => (
          <div key={st.stepId} className="mb-5">
            <h3 className="mb-1 font-bold">{st.title}{st.team && '（整組一份）'}</h3>
            {!rowsOf(st).length ? <Muted>還沒有學生填完數據。</Muted> : (
              <div className="overflow-x-auto"><table className="tbl">
                <thead><tr><th>班級</th><th>{st.team ? '組別' : '學生'}</th><th>狀態</th><th>可疑點</th><th>改過數據</th><th>提示</th><th /></tr></thead>
                <tbody>{rowsOf(st).map(r => {
                  const id = st.stepId + r.key, isOpen = open === id, vs = versions(r), last = r.runs.at(-1);
                  return (
                    <Fragment key={id}>
                      <tr className="cursor-pointer hover:bg-slate-50" onClick={() => setOpen(isOpen ? '' : id)}>
                        <td>{r.cls}</td><td className="whitespace-nowrap">{r.seat && r.seat + ' '}{r.name}</td>
                        <td><Tag color={r.finished ? 'green' : 'yellow'}>{statusOf(r)}</Tag></td>
                        <td>{!last ? '—' : r.runs.length > 1 ? `${r.runs[0].suspects.length} → ${last.suspects.length}` : last.suspects.length}</td>
                        <td>{vs.length > 1 ? <Tag color="yellow">{vs.length - 1} 次</Tag> : '沒有'}</td>
                        <td className="whitespace-nowrap">{hintsOf(r).length ? '💡 ' + hintsOf(r).reduce((n, x) => n + x.h.shown.length, 0) + ' 層' : '—'}</td>
                        <td className="whitespace-nowrap text-sm text-brand">{isOpen ? '收合 ▲' : '看過程 ▼'}</td>
                      </tr>
                      {isOpen && <tr><td colSpan={7} className="bg-slate-50">
                        {vs.map((v, k) => {
                          const prev = vs[k - 1]?.data;
                          return (
                            <div key={k} className="mb-4">
                              <b>{v.name}</b>{v.why && <span className="ml-2 text-sm text-amber-800">{v.why}</span>}
                              <DataTable cfg={{ xLabel: st.data.xLabel, yLabel: st.data.yLabel, x: v.data.x, series: st.data.series.map((s, i) => ({ ...s, values: v.data.values[i] || [], deltas: v.data.deltas[i] || [] })) }}
                                deltaLabel={st.data.deltaLabel} mark={prev && ((s, i) => prev.values[s]?.[i] !== v.data.values[s]?.[i])} />
                              {prev && <Muted>黃底紅字＝和上一版不同的數字</Muted>}
                              {v.run && <details className="mt-1"><summary className="cursor-pointer text-sm text-brand">🤖 這次的診斷（可疑點 {v.run.suspects.length} 個）</summary><div className="mt-2 text-sm"><RunView run={v.run} /></div></details>}
                            </div>
                          );
                        })}
                        {r.revise && <p className="mb-2 text-sm">⏳ 正在{r.revise.kind === 'redo' ? '重做實驗' : '更正數字'}：{r.revise.reason}</p>}
                        {r.explain && <div className="rounded-lg bg-white p-2 text-sm"><b>📝 學生的說明</b><br />少考慮了：{r.explain.missed}<br />沒控制好的變因：{r.explain.variable}</div>}
                        {hintsOf(r).map(x => <div key={x.k} className="mt-2 text-sm"><b>用過的提示・{x.name}</b>{st.team && x.h.by && <span className="text-muted">　最後由 {x.h.by} 打開</span>}<HintList hint={x.h} /></div>)}
                      </td></tr>}
                    </Fragment>
                  );
                })}</tbody>
              </table></div>
            )}
          </div>
        ))}
      </>}
    </Modal>
  );
}
