// 實驗評量共用：型別、折線圖、批改結果、AI 建議框、照片檢視、標籤
import { useEffect, useState, type ReactNode } from 'react';
import { cx, errMsg, Modal, Btn, Loading } from './ui.tsx';

export const LETTERS = 'ABCDEF';
export interface Chart { title: string; xLabel: string; yLabel: string; x: number[]; series: { name: string; values: number[]; color: string }[] }
export interface GradeItem { name: string; result: string; comment: string; score: number; points: number }
export interface Grade { items: GradeItem[]; comment: string; score: number; max: number; gradedBy?: string; gradedAt?: string }
export interface AiResult { ok: boolean; error?: string; items?: GradeItem[]; summary?: string; overall?: string; confidence?: number; score?: number; max?: number; review?: boolean; reasons?: string[] }
export interface Student { key: string; cls: string; seat: string; name: string }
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

// ---------- 折線圖（SVG） ----------
function niceMax(v: number) {
  if (!(v > 0)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}
const r2 = (v: number) => Math.round(v * 100) / 100;

export function LineChart({ cfg }: { cfg: Chart | null | undefined }) {
  if (!cfg || !cfg.x?.length) return null;
  const W = 540, H = 340, L = 56, R = 20, T = cfg.title ? 40 : 20, B = 52;
  const xs = cfg.x.map(Number), xmin = Math.min(...xs), xmax = Math.max(...xs);
  const all = (cfg.series || []).flatMap(s => s.values.map(Number)).filter(v => !isNaN(v));
  const ymax = niceMax(Math.max(0, ...all)), ymin = Math.min(0, ...all);
  const px = (x: number) => L + (xmax === xmin ? 0 : (x - xmin) / (xmax - xmin)) * (W - L - R);
  const py = (y: number) => H - B - (y - ymin) / (ymax - ymin || 1) * (H - T - B);
  const xt = xs.length <= 13 ? xs : Array.from({ length: 7 }, (_, i) => xmin + (xmax - xmin) * i / 6);
  return (
    <div className="my-3 overflow-x-auto rounded-xl border border-line bg-white p-2">
      <svg viewBox={`0 0 ${W} ${H}`} className="mx-auto block w-full max-w-[540px]" role="img" aria-label={cfg.title || '折線圖'}>
        {Array.from({ length: 6 }, (_, i) => { const v = ymin + (ymax - ymin) * i / 5, y = py(v); return <g key={'y' + i}><line x1={L} x2={W - R} y1={y} y2={y} stroke="#e2e8f0" /><text x={L - 8} y={y + 4} textAnchor="end" fontSize="12" fill="#64748b">{r2(v)}</text></g>; })}
        {xt.map((v, i) => { const x = px(v); return <g key={'x' + i}><line x1={x} x2={x} y1={T} y2={H - B} stroke="#f1f5f9" /><text x={x} y={H - B + 18} textAnchor="middle" fontSize="12" fill="#64748b">{r2(v)}</text></g>; })}
        <line x1={L} x2={W - R} y1={H - B} y2={H - B} stroke="#334155" /><line x1={L} x2={L} y1={T} y2={H - B} stroke="#334155" />
        {(cfg.series || []).map((s, k) => {
          const color = s.color || ['#2563eb', '#dc2626', '#059669', '#d97706'][k % 4];
          const pts = xs.map((x, i) => [px(x), py(Number(s.values[i]))]).filter(p => !isNaN(p[1]));
          const last = pts[pts.length - 1];
          return <g key={'s' + k}>
            <polyline fill="none" stroke={color} strokeWidth="2.5" points={pts.map(p => p.join(',')).join(' ')} />
            {pts.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r="3.5" fill={color} />)}
            {last && <text x={Math.min(last[0], W - R - 4)} y={last[1] - 9} textAnchor="end" fontSize="13" fontWeight="700" fill={color}>{s.name}</text>}
          </g>;
        })}
        {cfg.title && <text x={W / 2} y="22" textAnchor="middle" fontSize="15" fontWeight="700" fill="#0f172a">{cfg.title}</text>}
        <text x={(L + W - R) / 2} y={H - 10} textAnchor="middle" fontSize="13" fill="#334155">{cfg.xLabel}</text>
        <text transform={`translate(16,${(T + H - B) / 2}) rotate(-90)`} textAnchor="middle" fontSize="13" fill="#334155">{cfg.yLabel}</text>
      </svg>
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
    </div>
  );
}

// ---------- 照片 ----------
/** 照片（可旋轉、放大）。load＝取得 data URL 陣列的函式 */
export function PhotoStrip({ load, big }: { load: () => Promise<string[]>; big?: boolean }) {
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
        <div key={k} className={cx('flex min-w-0 flex-col items-center gap-1', big && 'w-full')}>
          <div className={cx('flex items-center justify-center overflow-hidden rounded-lg border border-line bg-slate-50', big ? 'h-[60vh] w-full' : 'h-64 w-64')}>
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
