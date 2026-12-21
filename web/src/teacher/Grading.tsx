// 照片批改：清單（依實驗／班級／狀態）→ 批改畫面（照片旋轉放大、規準按鈕、評語、AI 建議、鍵盤 1/2/3＋Enter）
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { call, loadPhotos } from '../api.ts';
import { Btn, Card, ErrorBox, Input, Loading, Muted, Select, cx, errMsg, fmtTime, useLoad, useUi } from '../ui.tsx';
import { AiBox, DataCharts, GradeBox, GradeTag, PhotoStrip, RES_COLOR, Tag, type AiResult, type Grade } from '../lab.tsx';
import type { ChartCfg } from '../charts.tsx';
import type { ExpRow } from './Teacher.tsx';

interface Row {
  uploadId: string; expId: string; expTitle: string; stepTitle: string; cls: string; seat: string; name: string; round: number; uploadedAt: string;
  team?: boolean; gradeStatus: string; score: number | null; max: number | null; gradedBy: string; ai: { ok: boolean; score?: number; max?: number; confidence?: number; review?: boolean; error?: string } | null;
}
interface Detail {
  uploadId: string; round: number; uploadedAt: string; gradeStatus: string; expTitle: string; stepTitle: string; prompt: string;
  student: { cls: string; seat: string; name: string }; rubric: { name: string; check: string; points: number }[]; resultOptions: string[];
  gradingMode: string; result: Grade | null; ai: AiResult | null; previous: { round: number; result: Grade | null }[];
  team?: Team | null; fileIds: string[]; data?: (ChartCfg & { title: string; deltaLabel?: string })[]; photos: { relayUrl: string; ticket: string; count: number };
}

interface TeamMember { key: string; seat: string; name: string; absent: boolean; adj: { score: number; reason: string } | null }
interface Team { cls: string; group: string; by: { name: string; at: string } | null; members: TeamMember[] }

export function Grading({ initialExp }: { initialExp: string }) {
  const { toast, ask } = useUi();
  const exps = useLoad(() => call<ExpRow[]>('listExps'), []);
  const [expId, setExpId] = useState(initialExp);
  const [status, setStatus] = useState('todo');
  const list = useLoad(() => call<{ rows: Row[]; counts: Record<string, number> }>('listUploads', { filter: { expId, status } }), [expId, status]);
  const [open, setOpen] = useState<string | null>(null);
  const [checked, setChecked] = useState<string[]>([]);
  const rows = list.data?.rows || [];

  const publishChecked = async () => {
    if (!checked.length) return toast('請先勾選「已批改・未發佈」的項目');
    if (!await ask(`確定發佈 ${checked.length} 筆批改結果給學生？`, '發佈')) return;
    try { const n = await call('publishUploads', { uploadIds: checked }); toast(`已發佈 ${n} 筆`); setChecked([]); list.reload(); } catch (e) { toast(errMsg(e)); }
  };

  if (open) {
    return <Grader uploadId={open} rows={rows} onClose={() => { setOpen(null); list.reload(); }}
      onNext={async (fromId) => {
        const fresh = await call<{ rows: Row[] }>('listUploads', { filter: { expId, status } });
        const idx = fresh.rows.findIndex(r => r.uploadId === fromId);
        const nx = fresh.rows.slice(idx + 1).find(r => r.gradeStatus !== 'published') || fresh.rows.find(r => r.uploadId !== fromId && r.gradeStatus === 'pending');
        if (nx) setOpen(nx.uploadId); else { setOpen(null); toast('這份清單都批完了 👍'); list.reload(); }
      }} />;
  }
  const c = list.data?.counts || {};
  return (
    <Card title="📷 照片批改" right={<Btn small kind="plain" onClick={() => { exps.reload(); list.reload(); }}>🔄 重新整理</Btn>}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Select value={expId} onChange={setExpId} options={[{ value: '', label: '全部實驗' }, ...(exps.data || []).map(e => ({ value: e.expId, label: e.title }))]} />
        <Select value={status} onChange={setStatus} options={[{ value: 'todo', label: '待處理（未發佈）' }, { value: 'pending', label: '待批改' }, { value: 'draft', label: '已批改・未發佈' }, { value: 'published', label: '已發佈' }, { value: 'all', label: '全部' }]} />
        <span className="text-sm text-muted">待批改 <b>{c.pending || 0}</b>｜已批改未發佈 <b>{c.draft || 0}</b>｜已發佈 <b>{c.published || 0}</b></span>
        {rows.some(r => r.gradeStatus === 'draft') && <Btn small kind="ghost" className="ml-auto" onClick={publishChecked}>📤 發佈勾選的（{checked.length}）</Btn>}
      </div>
      {!!list.error && <ErrorBox error={list.error} retry={list.reload} />}
      {!list.data ? <Loading /> : !rows.length ? <Muted className="py-6 text-center">沒有符合的照片。</Muted> : (
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr>
              <th><input type="checkbox" aria-label="全選" onChange={e => setChecked(e.target.checked ? rows.filter(r => r.gradeStatus === 'draft').map(r => r.uploadId) : [])} /></th>
              <th>學生</th><th>實驗／步驟</th><th>次數</th><th>上傳</th><th>狀態</th><th>得分</th><th /></tr></thead>
            <tbody>{rows.map(u => (
              <tr key={u.uploadId}>
                <td>{u.gradeStatus === 'draft' && <input type="checkbox" checked={checked.includes(u.uploadId)} onChange={e => setChecked(v => e.target.checked ? [...v, u.uploadId] : v.filter(x => x !== u.uploadId))} />}</td>
                <td className="whitespace-nowrap">{u.team ? <>{u.cls} 班 <b>👥 {u.name}</b></> : <>{u.cls} 班 {u.seat} 號 <b>{u.name}</b></>}</td>
                <td>{u.expTitle}<br /><span className="text-sm text-muted">{u.stepTitle}</span></td>
                <td>第 {u.round} 次</td><td className="whitespace-nowrap">{fmtTime(u.uploadedAt)}</td>
                <td><div className="flex flex-wrap gap-1"><GradeTag s={u.gradeStatus} /><AiTag u={u} /></div></td>
                <td>{u.score === null ? '—' : `${u.score} / ${u.max}`}</td>
                <td><Btn small onClick={() => setOpen(u.uploadId)}>{u.gradeStatus === 'pending' ? '批改' : '查看／修改'}</Btn></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function AiTag({ u }: { u: Row }) {
  if (u.gradeStatus === 'published' && u.gradedBy === 'AI') return <Tag color="blue">🤖 AI 發佈</Tag>;
  if (!u.ai || u.gradeStatus === 'published') return null;
  if (!u.ai.ok) return <Tag title={u.ai.error}>AI 失敗</Tag>;
  return <Tag color="blue">🤖 建議 {u.ai.score}/{u.ai.max}・信心 {Number(u.ai.confidence).toFixed(2)}</Tag>;
}

function Grader({ uploadId, rows, onClose, onNext }: { uploadId: string; rows: Row[]; onClose: () => void; onNext: (fromId: string) => Promise<void> }) {
  const { toast } = useUi();
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [sel, setSel] = useState<string[]>([]);
  const [cmts, setCmts] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [focus, setFocus] = useState(0);
  const [fromAi, setFromAi] = useState(false);
  const [busy, setBusy] = useState('');

  const apply = useCallback((x: Detail) => {
    setD(x);
    const src = x.result || (x.ai?.ok ? { items: x.ai.items || [], comment: x.ai.overall || '' } : null);
    const s = x.rubric.map((_, k) => src?.items[k]?.result || '');
    setSel(s);
    setCmts(x.rubric.map((_, k) => src?.items[k]?.comment || ''));
    setComment(src?.comment || '');
    setFromAi(!x.result && !!src);
    setFocus(Math.max(0, s.findIndex(v => !v)));
  }, []);
  useEffect(() => { setD(null); call<Detail>('getUpload', { uploadId }).then(apply, setErr); window.scrollTo(0, 0); }, [uploadId, apply]);
  const loadImgs = useMemo(() => (d ? () => loadPhotos(d.photos) : null), [d?.uploadId, d?.photos.ticket]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = useCallback((k: number, o: string) => {
    setSel(v => {
      const n = v.map((x, i) => (i === k ? o : x));
      const nextEmpty = n.findIndex((x, i) => i > k && !x);
      setFocus(nextEmpty >= 0 ? nextEmpty : Math.min(k + 1, n.length - 1));
      return n;
    });
  }, []);
  const save = useCallback(async (publish: boolean, goNext: boolean) => {
    if (!d || busy) return;
    setBusy('儲存中…');
    try {
      const r = await call<{ score: number; max: number }>('gradeUpload', {
        uploadId: d.uploadId, publish, files: d.fileIds,
        input: { items: d.rubric.map((_, k) => ({ result: sel[k], comment: cmts[k] })), comment },
      });
      toast(`${publish ? '已發佈' : '已存草稿'}：${r.score} / ${r.max} 分`);
      if (goNext) await onNext(d.uploadId);
      else apply(await call<Detail>('getUpload', { uploadId: d.uploadId }));
    } catch (e) { toast(errMsg(e)); } finally { setBusy(''); }
  }, [d, sel, cmts, comment, busy, toast, onNext, apply]);

  useEffect(() => {
    const k = (ev: KeyboardEvent) => {
      if (!d || /^(INPUT|TEXTAREA|SELECT)$/.test((ev.target as HTMLElement)?.tagName || '') || document.querySelector('[role=dialog]')) return;
      const n = ['1', '2', '3'].indexOf(ev.key);
      if (n >= 0) { ev.preventDefault(); pick(focus, d.resultOptions[n]); }
      else if (ev.key === 'Enter') { ev.preventDefault(); save(true, true); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [d, focus, pick, save]);

  if (err) return <><ErrorBox error={err} /><Btn kind="plain" className="mt-3" onClick={onClose}>← 回清單</Btn></>;
  if (!d) return <Loading />;
  const idx = rows.findIndex(r => r.uploadId === d.uploadId);
  const score = d.rubric.reduce((t, r, k) => t + (sel[k] === '正確' ? Number(r.points) : 0), 0);
  const max = d.rubric.reduce((t, r) => t + Number(r.points), 0);
  const left = sel.filter(v => !v).length;
  const retryAi = async () => {
    setBusy('AI 批改中，約 10～40 秒…');
    try { apply(await call<Detail>('retryAi', { uploadId: d.uploadId })); toast('AI 建議已帶入，請確認後發佈'); } catch (e) { toast(errMsg(e)); } finally { setBusy(''); }
  };
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <button type="button" className="text-brand" onClick={onClose}>← 回清單</button>
        <h2 className="text-lg font-bold">📷 {d.team ? `${d.student.cls} 班 👥 ${d.student.name}` : `${d.student.cls} 班 ${d.student.seat} 號 ${d.student.name}`}｜第 {d.round} 次</h2>
        <GradeTag s={d.gradeStatus} />
      </div>
      <Muted className="mb-3">{d.expTitle}／{d.stepTitle}｜上傳 {fmtTime(d.uploadedAt)}{idx >= 0 && `｜清單第 ${idx + 1} / ${rows.length} 筆`}</Muted>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <Card className="mb-0">
          {loadImgs && <PhotoStrip load={loadImgs} big />}
          {(d.data || []).map((c, k) => (
            <details key={k} open className="mt-3 rounded-xl bg-slate-50 p-2">
              <summary className="cursor-pointer font-bold">📊 學生在系統輸入的數據（{c.title}）— 對照手繪圖</summary>
              <DataTable cfg={c} deltaLabel={c.deltaLabel} />
              <DataCharts cfg={{ ...c, title: '' }} deltaLabel={c.deltaLabel} />
            </details>
          ))}
        </Card>
        <Card className="mb-0">
          {d.prompt && <Muted>拍照提示：{d.prompt}</Muted>}
          <AiBox ai={d.ai} />
          {fromAi && <Muted>已帶入 AI 的建議，請確認或修改後發佈。</Muted>}
          {d.gradeStatus !== 'published' && <Btn small kind="plain" className="my-2" disabled={!!busy} onClick={retryAi}>🤖 {d.ai ? '重新請 AI 批改' : '請 AI 批改'}</Btn>}
          {d.previous.map(p => (
            <details key={p.round} className="my-2 rounded-xl bg-slate-50 p-2"><summary className="cursor-pointer">第 {p.round} 次的批改（{p.result ? `${p.result.score} / ${p.result.max}` : '未批改'}）</summary><GradeBox g={p.result} /></details>
          ))}
          {d.rubric.map((r, k) => (
            <div key={k} onClick={() => setFocus(k)} className={cx('my-2 rounded-xl border p-3', focus === k ? 'border-brand ring-2 ring-brand/20' : 'border-line')}>
              <div><b>{k + 1}. {r.name}</b> <span className="text-sm text-muted">{r.points} 分</span></div>
              {r.check && <Muted>{r.check}</Muted>}
              <div className="my-2 flex flex-wrap gap-2">
                {d.resultOptions.map((o, n) => {
                  const on = sel[k] === o, color = RES_COLOR[o];
                  return <button key={o} type="button" onClick={() => pick(k, o)}
                    className={cx('min-h-10 rounded-xl border px-3 text-sm font-medium', on ? (color === 'green' ? 'border-green-600 bg-green-600 text-white' : color === 'yellow' ? 'border-amber-500 bg-amber-500 text-white' : 'border-slate-500 bg-slate-500 text-white') : 'border-line bg-white')}>
                    {n + 1} {o}</button>;
                })}
              </div>
              <Input placeholder="這一項的評語（選填）" value={cmts[k] || ''} onChange={e => setCmts(v => v.map((x, i) => (i === k ? e.target.value : x)))} />
            </div>
          ))}
          <label className="mb-1 mt-3 block text-sm font-medium text-muted">給學生的話（選填）</label>
          <textarea className="w-full rounded-xl border border-slate-300 px-3 py-2" rows={2} value={comment} onChange={e => setComment(e.target.value)} />
          <div className="my-2 text-lg">目前得分：<b>{score} / {max}</b>{left > 0 && <span className="text-sm text-muted">（還有 {left} 項沒選）</span>}</div>
          <div className="flex flex-wrap gap-2">
            <Btn kind="plain" disabled={!!busy} onClick={() => save(false, false)}>💾 存草稿</Btn>
            <Btn kind="ghost" disabled={!!busy} onClick={() => save(true, false)}>📤 發佈</Btn>
            <Btn className="bg-ok" disabled={!!busy} onClick={() => save(true, true)}>📤 發佈，批改下一份 ➔</Btn>
          </div>
          <Muted className="mt-2">鍵盤：<b>1／2／3</b> 選目前項目的結果（自動跳下一項），<b>Enter</b> 發佈並批改下一份。</Muted>
          {busy && <p className="mt-2 text-brand">{busy}</p>}
          {d.team && <TeamPanel uploadId={d.uploadId} team={d.team} max={max} published={d.gradeStatus === 'published'} />}
        </Card>
      </div>
    </div>
  );
}

/** 整組交：組員清單（批一次套用全組）；可對個人改分＋原因，請假的不給分（在「👥 分組」標請假） */
function TeamPanel({ uploadId, team, max, published }: { uploadId: string; team: Team; max: number; published: boolean }) {
  const { toast } = useUi();
  const [members, setMembers] = useState(team.members);
  const [edit, setEdit] = useState<{ key: string; score: string; reason: string } | null>(null);
  useEffect(() => { setMembers(team.members); setEdit(null); }, [team]);
  const save = async (key: string, score: string, reason: string) => {
    try { setMembers(await call<TeamMember[]>('teamAdjust', { uploadId, key, score, reason })); setEdit(null); toast(score === '' ? '已取消個別改分' : '已改分'); }
    catch (e) { toast(errMsg(e)); }
  };
  return (
    <div className="mt-4 rounded-xl border border-violet-200 bg-violet-50/50 p-3">
      <b>👥 {team.cls} 班第 {team.group} 組・批一次套用全組</b>
      {team.by && <Muted>最後由 {team.by.name} 上傳（{fmtTime(team.by.at)}）</Muted>}
      {!published && <Muted>發佈後全組同分；下面可以先對個人改分。</Muted>}
      {members.map(m => (
        <div key={m.key} className="flex flex-wrap items-center gap-2 border-t border-violet-100 py-2 first:border-t-0">
          <span className="w-24 shrink-0">{m.seat} {m.name}</span>
          {m.absent ? <Tag>請假・不給分</Tag> : m.adj ? <Tag color="yellow">個別 {m.adj.score} / {max} 分：{m.adj.reason}</Tag> : <Tag color="green">全組同分</Tag>}
          {!m.absent && (edit?.key === m.key ? (
            <span className="flex w-full flex-wrap items-center gap-2">
              <span className="w-24"><Input inputMode="decimal" placeholder={`0～${max}`} value={edit.score} onChange={e => setEdit({ ...edit, score: e.target.value })} /></span>
              <Input className="min-w-40 flex-1" placeholder="原因（例如：沒有參與拍照與紀錄）" value={edit.reason} onChange={e => setEdit({ ...edit, reason: e.target.value })} />
              <Btn small onClick={() => save(m.key, edit.score.trim() || '0', edit.reason)}>儲存</Btn>
              <Btn small kind="plain" onClick={() => setEdit(null)}>取消</Btn>
            </span>
          ) : (
            <span className="ml-auto flex gap-1">
              <Btn small kind="plain" onClick={() => setEdit({ key: m.key, score: m.adj ? String(m.adj.score) : '', reason: m.adj?.reason || '' })}>個別改分</Btn>
              {m.adj && <Btn small kind="plain" onClick={() => save(m.key, '', '')}>取消改分</Btn>}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

/** 學生數據小表格（老師批改時對照手繪圖） */
function DataTable({ cfg, deltaLabel }: { cfg: ChartCfg; deltaLabel?: string }) {
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="text-sm">
        <thead><tr><th className="border border-line bg-white px-2 py-1">{cfg.xLabel || 'X'}</th>{cfg.x.map((v, i) => <th key={i} className="border border-line bg-white px-2 py-1">{v}</th>)}</tr></thead>
        <tbody>{cfg.series.map((s, k) => (
          <Fragment key={k}>
            <tr><td className="border border-line px-2 py-1 font-bold" style={{ color: s.color }}>{s.name}</td>{cfg.x.map((_, i) => <td key={i} className="border border-line px-2 py-1 text-center">{s.values[i] ?? '—'}</td>)}</tr>
            {deltaLabel && <tr><td className="border border-line px-2 py-1 text-xs" style={{ color: s.color }}>{s.name} {deltaLabel}</td>{cfg.x.map((_, i) => <td key={i} className="border border-line bg-amber-50/60 px-2 py-1 text-center">{s.deltas?.[i] ?? '—'}</td>)}</tr>}
          </Fragment>
        ))}</tbody>
      </table>
    </div>
  );
}
