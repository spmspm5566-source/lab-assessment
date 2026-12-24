// 實驗評量共用：型別、圖表（charts.tsx）、批改結果、AI 建議框、照片檢視、標籤
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { cx, errMsg, Modal, Btn, Loading } from './ui.tsx';
import type { ChartCfg } from './charts.tsx';

export const LETTERS = 'ABCDEF';
export interface Chart { title: string; xLabel: string; yLabel: string; x: number[]; series: { name: string; values: number[]; color: string }[] }
export interface GradeItem { name: string; result: string; comment: string; score: number; points: number }
export interface Grade { items: GradeItem[]; comment: string; score: number; max: number; gradedBy?: string; gradedAt?: string }
export interface AiOther { model: string; score: number; max: number; confidence: number; summary: string; overall: string; items: { name: string; result: string; comment: string }[] }
/** 兩次批改的比對：cross＝主、副模型交叉比對；same＝同一個模型批兩次；single＝只批了一次 */
export interface AiCheck { kind?: 'cross' | 'same' | 'single'; agree: boolean; ratio: number; note?: string; other?: AiOther | null }
export interface AiResult { ok: boolean; error?: string; model?: string; items?: GradeItem[]; summary?: string; overall?: string; confidence?: number; score?: number; max?: number; review?: boolean; reasons?: string[]; check?: AiCheck }
export interface Student { key: string; cls: string; seat: string; name: string }
/** 數據步驟的一份數據（values[資料線][X 點]） */
export interface DataGrid { x: number[]; values: (number | null)[][]; deltas: (number | null)[][] }
/** AI 老師診斷：每次診斷存下當時的數據、程式找到的可疑點、AI 的說明 */
export interface DiagnoseRun {
  at: string; by: string; data: DataGrid; suspects: { series: number; i: number; text: string }[]; error: string; from: { kind: string; reason: string } | null;
  ai: { good: string[]; points: { no: number; say: string; factors: string[] }[]; graph: { ok: boolean; text: string }[]; question: string; overall: string } | null;
}
export interface DiagnoseState {
  runs: DiagnoseRun[]; revise: { kind: string; reason: string; at: string; by: string } | null; explain: { missed: string; variable: string } | null; finished: boolean; runsLeft: number;
}
export interface Me { email: string; isTeacher: boolean; isOwner: boolean; teacherName: string; impersonating: boolean; student: Student | null }

export const MODE_TEXT: Record<string, string> = { manual: '人工批改', ai: 'AI 立即批改（沒把握才給老師）', ai_review: 'AI 初評＋老師覆核' };
export const STRICT_TEXT: Record<string, string> = { strict: '嚴格', normal: '一般', lenient: '寬鬆' };

// ---------- 標籤 ----------
const TAG: Record<string, string> = {
  green: 'bg-green-100 text-green-800', yellow: 'bg-amber-100 text-amber-800', red: 'bg-red-100 text-red-700',
  gray: 'bg-slate-100 text-slate-600', blue: 'bg-blue-100 text-blue-800',
};
export function Tag({ color = 'gray', children, title }: { color?: keyof typeof TAG | string; children: ReactNode; title?: string }) {
  return <span title={title} className={cx('inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-medium', TAG[color] || TAG.gray)}>{children}</span>;
}
export const RES_COLOR: Record<string, string> = { 正確: 'green', 需修正: 'yellow', 無法判讀: 'gray' };
export const StatusTag = ({ s }: { s: string }) => s === 'open' ? <Tag color="green">開放中</Tag> : s === 'closed' ? <Tag color="red">已關閉</Tag> : <Tag>草稿</Tag>;
export const GradeTag = ({ s }: { s: string }) => s === 'pending' ? <Tag color="yellow">待批改</Tag> : s === 'draft' ? <Tag color="blue">已批改・未發佈</Tag> : <Tag color="green">已發佈</Tag>;

// ---------- 折線圖：見 charts.tsx ----------
export { LineChart, DataCharts, CompareChart } from './charts.tsx';

/** 學生數據小表格（老師對照手繪圖、看每一版數據）；mark＝要標出來的格子 */
export function DataTable({ cfg, deltaLabel, mark }: { cfg: ChartCfg; deltaLabel?: string; mark?: (k: number, i: number) => boolean }) {
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="text-sm">
        <thead><tr><th className="border border-line bg-white px-2 py-1">{cfg.xLabel || 'X'}</th>{cfg.x.map((v, i) => <th key={i} className="border border-line bg-white px-2 py-1">{v}</th>)}</tr></thead>
        <tbody>{cfg.series.map((s, k) => (
          <Fragment key={k}>
            <tr><td className="border border-line px-2 py-1 font-bold" style={{ color: s.color }}>{s.name}</td>{cfg.x.map((_, i) => <td key={i} className={cx('border border-line px-2 py-1 text-center', mark?.(k, i) && 'bg-amber-200 font-bold text-red-700')}>{s.values[i] ?? '—'}</td>)}</tr>
            {deltaLabel && <tr><td className="border border-line px-2 py-1 text-xs" style={{ color: s.color }}>{s.name} {deltaLabel}</td>{cfg.x.map((_, i) => <td key={i} className="border border-line bg-amber-50/60 px-2 py-1 text-center">{s.deltas?.[i] ?? '—'}</td>)}</tr>}
          </Fragment>
        ))}</tbody>
      </table>
    </div>
  );
}

// ---------- 批改結果 ----------
export function GradeBox({ g }: { g: Grade | null | undefined }) {
  if (!g) return null;
  return (
    <div className="mt-2 rounded-xl border border-line bg-slate-50 p-3">
      <div className="mb-2 text-lg">得分 <b>{g.score} / {g.max}</b></div>
      {(g.items || []).map((it, i) => (
        <div key={i} className="border-t border-line py-2 first:border-t-0">
          <Tag color={RES_COLOR[it.result]}>{it.result}</Tag> <b>{it.name}</b> <span className="text-sm text-muted">{it.score} / {it.points} 分</span>
          {it.comment && <div className="mt-1 text-[15px]">💬 {it.comment}</div>}
        </div>
      ))}
      {g.comment && <div className="mt-2 rounded-lg bg-white p-2">{g.gradedBy === 'AI' ? '🤖 AI 評語：' : '👩‍🏫 老師的話：'}{g.comment}</div>}
      {g.gradedBy === 'AI' && <p className="mt-1 text-sm text-muted">這次由 AI 批改；有疑問可以問老師。</p>}
    </div>
  );
}

export function AiBox({ ai }: { ai: AiResult | null | undefined }) {
  if (!ai) return null;
  if (!ai.ok) return <div className="my-2 rounded-xl bg-slate-100 p-3 text-[15px]">🤖 AI 批改沒有成功：{ai.error}</div>;
  return (
    <div className="my-2 rounded-xl bg-blue-50 p-3 text-[15px]">
      <div className="flex flex-wrap items-center gap-2">
        <b>🤖 AI 建議 {ai.score} / {ai.max}</b>
        <Tag color={(ai.confidence ?? 0) >= 0.6 ? 'green' : 'yellow'}>信心 {Number(ai.confidence).toFixed(2)}</Tag>
        {ai.review ? <Tag color="yellow">需老師確認</Tag> : <Tag color="green">可直接發佈</Tag>}
      </div>
      {!!ai.reasons?.length && <div className="mt-1 text-sm text-muted">原因：{ai.reasons.join('；')}</div>}
      {ai.summary && <div className="mt-1 text-sm text-muted">AI 讀到：{ai.summary}</div>}
      {ai.check?.note && <div className="mt-1 text-sm text-muted">備援：{ai.check.note}</div>}
      {ai.check?.other && <AiCompare ai={ai} other={ai.check.other} cross={ai.check.kind === 'cross'} ratio={ai.check.ratio} />}
    </div>
  );
}

/** 兩個模型（或同模型兩次）的判斷並排 */
function AiCompare({ ai, other, cross, ratio }: { ai: AiResult; other: AiOther; cross: boolean; ratio: number }) {
  const short = (m?: string) => String(m || '').replace(/-\d{8}$/, '');
  const first = cross ? short(ai.model) : '第 1 次', second = cross ? short(other.model) : '第 2 次';
  const same = (ai.items || []).every((x, i) => x.result === other.items[i]?.result);
  return (
    <details className="mt-2 rounded-lg bg-white p-2 text-sm" open={!same}>
      <summary className="cursor-pointer font-medium">
        {cross ? '🔀 兩個模型交叉比對' : '🔁 同一個模型批兩次'}：{same ? '各項結果一致' : '各項結果不同'}・讀到的數字相符 {Math.round(ratio * 100)}%
      </summary>
      <table className="tbl mt-1">
        <thead><tr><th>項目</th><th>{first}（{ai.score}/{ai.max}）</th><th>{second}（{other.score}/{other.max}）</th></tr></thead>
        <tbody>
          {(ai.items || []).map((x, i) => {
            const y = other.items[i];
            return (
              <tr key={i}>
                <td>{x.name}</td>
                <td><Tag color={RES_COLOR[x.result]}>{x.result}</Tag>{x.comment && <div className="text-muted">{x.comment}</div>}</td>
                <td>{y ? <><Tag color={RES_COLOR[y.result]}>{y.result}</Tag>{y.comment && <div className="text-muted">{y.comment}</div>}</> : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {other.summary && <div className="mt-1 text-muted">{second} 讀到：{other.summary}</div>}
    </details>
  );
}

// ---------- 照片 ----------
/** 照片（可旋轉、放大）。load＝取得 data URL 陣列的函式 */
export function PhotoStrip({ load, big, wide }: { load: () => Promise<string[]>; big?: boolean; wide?: boolean }) {
  const [urls, setUrls] = useState<string[] | null>(null);
  const [err, setErr] = useState('');
  const [rot, setRot] = useState<number[]>([]);
  const [zoom, setZoom] = useState('');
  useEffect(() => {
    let gone = false;
    setUrls(null); setErr('');
    load().then(u => { if (!gone) { setUrls(u); setRot(u.map(() => 0)); } }, e => { if (!gone) setErr(errMsg(e)); });
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);
  if (err) return <div className="rounded-xl bg-red-50 p-3 text-red-800">照片讀取失敗：{err}</div>;
  if (!urls) return <Loading text="照片載入中…" />;
  return (
    <div className="flex flex-wrap gap-3">
      {urls.map((u, k) => (
        <div key={k} className={cx('flex min-w-0 flex-col items-center gap-1', (big || wide) && 'w-full')}>
          <div className={cx('flex items-center justify-center overflow-hidden rounded-lg border border-line bg-slate-50', big ? 'h-[60vh] w-full' : wide ? 'h-72 w-full sm:h-96' : 'h-64 w-64')}>
            <img src={u} alt={'照片 ' + (k + 1)} onClick={() => setZoom(u)} style={{ transform: `rotate(${rot[k] || 0}deg)` }}
              className="max-h-full max-w-full cursor-zoom-in object-contain transition-transform" />
          </div>
          <div className="flex gap-2">
            <Btn small kind="plain" onClick={() => setRot(r => r.map((v, i) => (i === k ? (v + 90) % 360 : v)))}>↻ 旋轉</Btn>
            <Btn small kind="plain" onClick={() => setZoom(u)}>🔍 放大</Btn>
          </div>
        </div>
      ))}
      {zoom && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center overflow-auto bg-black/85 p-4" onClick={() => setZoom('')}>
          <img src={zoom} alt="" style={{ transform: `rotate(${rot[urls.indexOf(zoom)] || 0}deg)` }} className="max-h-[calc(100dvh-40px)] max-w-[96vw] rounded bg-white object-contain" />
        </div>
      )}
    </div>
  );
}

/** 用彈窗看照片（學生看自己某次上傳） */
export function PhotoModal({ load, onClose }: { load: (() => Promise<string[]>) | null; onClose: () => void }) {
  if (!load) return null;
  return <Modal wide title="🖼️ 照片" onClose={onClose}><PhotoStrip load={load} big /></Modal>;
}
