// AI 老師診斷：看可疑點與 AI 的說明 → 有可疑點時三選一（更正數字／重做實驗／時間不夠，寫說明）→ 完成
// 可疑點由後端算（和趨勢圖圈起來的點相同）；數據在這一步選更正／重做、寫原因後才能改，原始數據會留給老師看。
import { useState, type ReactNode } from 'react';
import { call } from '../api.ts';
import { Btn, Muted, cx, errMsg, fmtTime, useUi } from '../ui.tsx';
import { HintBox, type Hints, type OpenHint } from './HintBox.tsx';
import type { DiagnoseRun, DiagnoseState } from '../lab.tsx';

export const KIND_TEXT: Record<string, string> = { fix: '✏️ 更正抄錯或算錯的數字', redo: '🔁 重做實驗' };
const area = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2';
const MIN = 4;

/** 一次診斷的內容（學生、老師共用） */
export function RunView({ run }: { run: DiagnoseRun }) {
  const ai = run.ai;
  return (
    <div className="grid gap-3">
      {ai && ai.good.length > 0 && <div className="rounded-xl bg-green-50 p-3"><b>✅ 做得正確的地方</b><ul className="mt-1 list-disc pl-5">{ai.good.map((g, k) => <li key={k}>{g}</li>)}</ul></div>}
      {run.suspects.length ? (
        <div className="rounded-xl bg-amber-50 p-3">
          <b>🔎 比較可疑的點（{run.suspects.length} 個，就是圖上圈起來的點）</b>
          {run.suspects.map((s, k) => {
            const p = ai?.points.find(o => o.no === k + 1);
            return (
              <div key={k} className="mt-2 border-t border-amber-200 pt-2">
                <div className="font-medium">{k + 1}. {s.text}</div>
                {p && <p className="mt-1">🤖 {p.say}</p>}
                {!!p?.factors.length && <p className="mt-1 text-[15px]"><span className="text-muted">可能的因素：</span>{p.factors.join('；')}</p>}
              </div>
            );
          })}
        </div>
      ) : <div className="rounded-xl bg-green-50 p-3"><b>👍 沒有特別可疑的點</b><p>每條線的點都離趨勢線很近。</p></div>}
      {ai && ai.graph.length > 0 && <div className="rounded-xl bg-sky-50 p-3"><b>✏️ 紀錄和手繪圖</b><ul className="mt-1 grid gap-1">{ai.graph.map((g, k) => <li key={k}>{g.ok ? '✅' : '⚠️'} {g.text}</li>)}</ul></div>}
      {ai?.question && <div className="rounded-xl bg-purple-50 p-3"><b>💭 想一想：</b>{ai.question}</div>}
      {ai?.overall && <p>🤖 {ai.overall}</p>}
      {!ai && <p className="rounded-xl bg-slate-100 p-3">🤖 AI 老師這次沒有回應（{run.error}）。{run.suspects.length ? '上面是系統用趨勢線找到的可疑點，可以先自己想想原因。' : ''}</p>}
    </div>
  );
}

export function DiagnoseStep({ title, intro, team, expId, stepId, d, hints, onHint, readOnly, blocked, isLast, chart, setBusy, reload, onData, onDone }: {
  title: ReactNode; intro: string; team: boolean; expId: string; stepId: string; d: DiagnoseState; hints?: Hints; onHint?: OpenHint; readOnly: boolean; blocked: boolean; isLast: boolean; chart: ReactNode;
  setBusy: (s: string) => void; reload: () => Promise<void>; onData: () => Promise<void>; onDone: (finish: () => Promise<{ doneStepIds: string[] }>) => void;
}) {
  const { toast, ask } = useUi();
  const [kind, setKind] = useState('');
  const [reason, setReason] = useState('');
  const [missed, setMissed] = useState('');
  const [variable, setVariable] = useState('');
  const run = d.runs.at(-1);
  const ro = readOnly || blocked;
  const act = async (label: string, fn: () => Promise<void>) => { setBusy(label); try { await fn(); } catch (e) { toast(errMsg(e)); } finally { setBusy(''); } };
  const diagnose = () => act('AI 老師正在看你的數據和照片，約 10～40 秒，請不要關閉畫面…', async () => {
    await call('diagnoseRun', { expId, stepId }); setKind(''); setReason(''); await reload();
  });
  const revise = async () => {
    if (reason.trim().length < MIN) return toast(kind === 'fix' ? '請寫出哪一格抄錯或算錯' : '請寫出為什麼要重做');
    if (kind === 'redo' && !await ask('重做會清空表格，讓你填新的數據。原本的數據會留給老師看，確定要重做嗎？', '重做實驗')) return;
    await act('準備中…', async () => { await call('diagnoseRevise', { expId, stepId, kind, reason }); await onData(); });
  };
  const cancel = async () => {
    if (!await ask('不改了嗎？數據會回到上次診斷時的樣子。', '不改了')) return;
    await act('還原中…', async () => { await call('diagnoseRevise', { expId, stepId, cancel: true }); await reload(); });
  };
  const finish = () => {
    if (run?.suspects.length) {
      if (missed.trim().length < MIN) return toast('請寫出做實驗時少考慮了什麼');
      if (variable.trim().length < MIN) return toast('請寫出哪個變因沒控制好');
    }
    onDone(() => call('diagnoseFinish', { expId, stepId, missed, variable }));
  };
  // 每次診斷的數據不同，提示各自一份（後端 key＝欄位#第幾次）
  const hintBox = (key: string, label: string) => <HintBox hint={hints?.[key + '#' + d.runs.length]} label={label} onOpen={onHint && (have => onHint(key, have, { missed, variable }))} />;
  const finishBtn = <Btn className={cx('w-full', isLast && 'bg-ok')} onClick={finish}>{isLast ? '確認送出全部作答並查看分析 ✅' : '完成診斷，前往下一步 ➔'}</Btn>;
  const choices = [
    { id: 'fix', name: KIND_TEXT.fix, note: '紀錄簿寫對、但輸入錯了，或是算錯' },
    { id: 'redo', name: KIND_TEXT.redo, note: '還有時間，重新做一次、記錄新的數據' },
    { id: 'explain', name: '📝 時間不夠，寫說明', note: '數據不改，說明誤差可能怎麼來的' },
  ];
  return (
    <>
      {title}
      {intro && <div className="mb-3 rounded-xl bg-purple-50 p-3">🩺 {intro}</div>}
      {chart}
      {!run && !ro && <Btn className="mt-2 w-full" onClick={diagnose}>🩺 請 AI 老師看我的實驗</Btn>}
      {run && !d.revise && (
        <div className="mt-3">
          <h3 className="mb-2 font-bold">第 {d.runs.length} 次診斷 <span className="text-sm font-normal text-muted">{fmtTime(run.at)}{team && `・${run.by} 按的`}</span></h3>
          {run.from && <Muted className="mb-2">上次診斷後{run.from.kind === 'redo' ? '重做了實驗' : '更正了數字'}：{run.from.reason}</Muted>}
          <RunView run={run} />
          {!run.ai && !ro && !d.finished && <Btn kind="ghost" className="mt-2 w-full" onClick={diagnose}>🔄 再請 AI 老師看一次（不多算次數）</Btn>}
        </div>
      )}
      {d.revise && (
        <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3">
          <b>{KIND_TEXT[d.revise.kind]}・進行中</b>
          <p className="mt-1">原因：{d.revise.reason}{team && `（${d.revise.by}）`}</p>
          <p className="mt-1 text-[15px]">1. 到數據紀錄改好數字　2. 紀錄簿和關係圖也要跟著改，還能上傳的話就重新拍照　3. 回到這裡再診斷一次</p>
          {!ro && <div className="mt-3 grid gap-2">
            <Btn onClick={() => act('', onData)}>📊 前往修改數據</Btn>
            <Btn kind="ghost" onClick={diagnose}>🩺 改好了，再請 AI 老師看一次</Btn>
            <Btn kind="plain" onClick={cancel}>不改了</Btn>
          </div>}
        </div>
      )}
      {run && !d.revise && !ro && !d.finished && (
        <div className="mt-4">
          {run.suspects.length > 0 && <h3 className="mb-2 font-bold">接下來你要怎麼做？（請選一個）</h3>}
          {!run.suspects.length && finishBtn}
          <div className={cx('grid gap-2 sm:grid-cols-3', !run.suspects.length && 'mt-3')}>
            {choices.filter(c => (run.suspects.length || c.id !== 'explain') && (d.runsLeft > 0 || c.id === 'explain')).map(c => (
              <button key={c.id} type="button" aria-pressed={kind === c.id} onClick={() => setKind(kind === c.id && !run.suspects.length ? '' : c.id)}
                className={cx('min-h-16 rounded-xl border px-3 py-2 text-left', kind === c.id ? 'border-brand bg-brand-soft text-brand' : 'border-line bg-white hover:bg-slate-50')}>
                <b>{c.name}</b><span className="block text-sm text-muted">{c.note}</span>
              </button>
            ))}
          </div>
          {d.runsLeft > 0 ? <Muted className="mt-1">更正或重做後，還可以再診斷 {d.runsLeft} 次；原本的數據和你寫的原因都會留給老師看。</Muted> : <Muted className="mt-1">診斷次數用完了，不能再改數據。</Muted>}
          {(kind === 'fix' || kind === 'redo') && d.runsLeft > 0 && (
            <div className="mt-3">
              <label className="font-medium">{kind === 'fix' ? '哪一格抄錯或算錯？怎麼發現的？' : '為什麼要重做？這次要注意什麼？'}
                <textarea className={cx(area, 'mt-1 font-normal')} rows={2} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /></label>
              <Btn className="mt-2 w-full" onClick={revise}>{kind === 'fix' ? '寫好了，去更正數據 ➔' : '寫好了，開始重做 ➔'}</Btn>
            </div>
          )}
          {kind === 'explain' && run.suspects.length > 0 && (
            <div className="mt-3 grid gap-3">
              <div><label className="font-medium">做實驗時少考慮了什麼？
                <textarea className={cx(area, 'mt-1 font-normal')} rows={2} maxLength={500} value={missed} onChange={e => setMissed(e.target.value)} /></label>{hintBox('missed', '少考慮了什麼')}</div>
              <div><label className="font-medium">哪個變因沒有控制好？它怎麼影響你的數據？
                <textarea className={cx(area, 'mt-1 font-normal')} rows={2} maxLength={500} value={variable} onChange={e => setVariable(e.target.value)} /></label>{hintBox('variable', '哪個變因沒控制好')}</div>
              {finishBtn}
            </div>
          )}
        </div>
      )}
      {d.finished && d.explain && <div className="mt-3 rounded-xl border border-line p-3"><b>📝 我的說明</b><p className="mt-1">少考慮了：{d.explain.missed}</p><p>沒控制好的變因：{d.explain.variable}</p></div>}
    </>
  );
}
