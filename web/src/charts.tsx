// 圖表：折線圖（點相連）、趨勢圖（最適合直線＋斜率＋離線太遠的點用該線顏色圈起來）、兩張並排（數據紀錄、推論頁、老師批改頁共用）
import type { ReactNode } from 'react';

export interface Series { name: string; color?: string; values: (number | null | undefined)[]; deltas?: (number | null | undefined)[] }
export interface ChartCfg { title?: string; xLabel: string; yLabel: string; x: (number | null)[]; series: Series[] }

export const PALETTE = ['#2563eb', '#dc2626', '#059669', '#d97706', '#7c3aed', '#0891b2'];
const colorOf = (s: Series, k: number) => s.color || PALETTE[k % PALETTE.length];
const ok = (v: unknown): v is number => typeof v === 'number' && isFinite(v);
const r2 = (v: number) => Math.round(v * 100) / 100;
/** 顯示用：最多 3 位有效小數，去掉多餘的 0 */
export const fmt = (v: number) => String(Number(Math.abs(v) >= 10 ? v.toFixed(1) : v.toPrecision(3)));

/** 「溫度（℃）」→ 單位「℃」、名稱「溫度」 */
export function unitOf(label: string) { const m = /[（(]([^（）()]+)[）)]\s*$/.exec(label || ''); return m ? m[1].trim() : ''; }
export function nameOf(label: string) { return (label || '').replace(/[（(][^（）()]+[）)]\s*$/, '').trim(); }

/** 每條線的有效點 [x, y] */
const pointsOf = (cfg: ChartCfg, s: Series) => cfg.x.map((x, i) => [x, s.values[i]]).filter((p): p is [number, number] => ok(p[0]) && ok(p[1]));

/** 最小平方法直線 y = a + b x；少於 2 點或 x 全相同回傳 null */
export function fitLine(pts: [number, number][], x0?: number) {
  const n = pts.length;
  if (n < 2) return null;
  // 變化量（如上升溫度）的直線一定從起點 (x0, 0) 出發，和紀錄簿「直線要通過原點」一致
  if (x0 !== undefined) {
    const d = pts.reduce((t, p) => t + (p[0] - x0) ** 2, 0);
    if (!d) return null;
    const b = pts.reduce((t, p) => t + (p[0] - x0) * p[1], 0) / d;
    return { a: -b * x0, b };
  }
  const mx = pts.reduce((t, p) => t + p[0], 0) / n, my = pts.reduce((t, p) => t + p[1], 0) / n;
  const sxx = pts.reduce((t, p) => t + (p[0] - mx) ** 2, 0);
  if (!sxx) return null;
  const b = pts.reduce((t, p) => t + (p[0] - mx) * (p[1] - my), 0) / sxx;
  return { a: my - b * mx, b };
}

/**
 * 離趨勢線特別遠的點：拿掉這個點、用其他點畫直線，看它離線多遠。
 * 超過「其他點的離散程度 × 3」而且超過整張圖 Y 範圍的 8% 才算（避免數據很整齊時一點點偏差就被圈）。至少 4 個點才判斷。
 */
export function outliers(pts: [number, number][], yRange: number, x0?: number) {
  if (pts.length < 4) return pts.map(() => false);
  return pts.map((p, i) => {
    const rest = pts.filter((_, k) => k !== i);
    const f = fitLine(rest, x0);
    if (!f) return false;
    const res = rest.map(q => q[1] - (f.a + f.b * q[0]));
    const sd = rest.length > 2 ? Math.sqrt(res.reduce((t, r) => t + r * r, 0) / (rest.length - 2)) : 0;
    return Math.abs(p[1] - (f.a + f.b * p[0])) > Math.max(3 * sd, 0.08 * (yRange || 1));
  });
}

/** X 軸的常用間隔（相鄰差最常出現的值），用來說「約每 30 秒 +2.5℃」 */
function stepOf(xs: number[]) {
  const s = [...new Set(xs)].sort((a, b) => a - b);
  const diffs = s.slice(1).map((v, i) => r2(v - s[i])).filter(d => d > 0);
  if (!diffs.length) return 1;
  const count = new Map<number, number>();
  diffs.forEach(d => count.set(d, (count.get(d) || 0) + 1));
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
}

/** 每條線的趨勢：直線、偏離點的圈、斜率文字 */
export function trends(cfg: ChartCfg, fromStart = false) {
  const all = cfg.series.flatMap(s => pointsOf(cfg, s).map(p => p[1]));
  const yRange = all.length ? Math.max(...all) - Math.min(...all) : 0;
  const xs = cfg.x.filter(ok);
  const step = stepOf(xs);
  const x0 = fromStart && ok(cfg.x[0]) ? cfg.x[0] : undefined;
  const xu = unitOf(cfg.xLabel), yu = unitOf(cfg.yLabel);
  return cfg.series.map((s, k) => {
    const pts = pointsOf(cfg, s);
    const fit = fitLine(pts, x0);
    const flags = outliers(pts, yRange, x0);
    const per = fit ? fit.b * step : 0;
    const text = fit ? `${s.name || '第 ' + (k + 1) + ' 條'}　約每 ${fmt(step)}${xu ? ' ' + xu : ''} ${per >= 0 ? '+' : '−'}${fmt(Math.abs(per))}${yu ? ' ' + yu : ''}` : '';
    return { name: s.name, color: colorOf(s, k), pts, fit, flags, text };
  });
}

// ---------- 座標框 ----------
function niceStep(span: number) {
  const raw = span / 5, p = Math.pow(10, Math.floor(Math.log10(raw)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= raw) return m * p;
  return 10 * p;
}
function axis(vals: number[], from0: boolean) {
  let lo = vals.length ? Math.min(...vals) : 0, hi = vals.length ? Math.max(...vals) : 1;
  if (from0) lo = Math.min(0, lo);
  if (hi === lo) { hi = lo + 1; }
  const step = niceStep(hi - lo);
  lo = Math.floor(lo / step + 1e-9) * step; hi = Math.ceil(hi / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(r2(v));
  return { lo, hi, ticks };
}

const W = 540, H = 330, L = 56, R = 16, B = 50;

function Frame({ cfg, label, children, legend }: {
  cfg: ChartCfg; label: string; legend: ReactNode;
  children: (px: (x: number) => number, py: (y: number) => number) => ReactNode;
}) {
  const T = cfg.title ? 38 : 16;
  const xs = cfg.x.filter(ok);
  const ys = cfg.series.flatMap(s => s.values.filter(ok));
  const xa = axis(xs, false);
  // Y 軸一律從 0 開始（使用者要求：溫度 25 不要放在原點）
  const ya = axis(ys, true);
  const ux = new Set(xs);
  const xt = ux.size && ux.size <= 13 ? [...ux] : xa.ticks;
  const xlo = xs.length ? Math.min(...xs) : 0, xhi = xs.length ? Math.max(...xs) : 1;
  const px = (x: number) => L + (xhi === xlo ? 0.5 : (x - xlo) / (xhi - xlo)) * (W - L - R - 8) + 4;
  const py = (y: number) => H - B - (y - ya.lo) / (ya.hi - ya.lo || 1) * (H - T - B);
  return (
    <div className="min-w-0 rounded-xl border border-line bg-white p-2">
      <svg viewBox={`0 0 ${W} ${H}`} className="mx-auto block w-full" role="img" aria-label={label}>
        {ya.ticks.map((v, i) => { const y = py(v); return <g key={'y' + i}><line x1={L} x2={W - R} y1={y} y2={y} stroke="#e2e8f0" /><text x={L - 8} y={y + 4} textAnchor="end" fontSize="12" fill="#64748b">{v}</text></g>; })}
        {xt.map((v, i) => { const x = px(v); return <g key={'x' + i}><line x1={x} x2={x} y1={T} y2={H - B} stroke="#f1f5f9" /><text x={x} y={H - B + 18} textAnchor="middle" fontSize="12" fill="#64748b">{r2(v)}</text></g>; })}
        <line x1={L} x2={W - R} y1={H - B} y2={H - B} stroke="#334155" /><line x1={L} x2={L} y1={T} y2={H - B} stroke="#334155" />
        {children(px, py)}
        {cfg.title && <text x={W / 2} y="22" textAnchor="middle" fontSize="15" fontWeight="700" fill="#0f172a">{cfg.title}</text>}
        <text x={(L + W - R) / 2} y={H - 8} textAnchor="middle" fontSize="13" fill="#334155">{cfg.xLabel}</text>
        <text transform={`translate(15,${(T + H - B) / 2}) rotate(-90)`} textAnchor="middle" fontSize="13" fill="#334155">{cfg.yLabel}</text>
      </svg>
      <div className="flex flex-wrap gap-x-4 gap-y-1 px-2 pb-1 text-sm">{legend}</div>
    </div>
  );
}

const Swatch = ({ color, dashed }: { color: string; dashed?: boolean }) => (
  <svg width="22" height="12" className="shrink-0" aria-hidden><line x1="1" x2="21" y1="6" y2="6" stroke={color} strokeWidth="3" strokeDasharray={dashed ? '5 3' : undefined} /><circle cx="11" cy="6" r="3.5" fill={color} /></svg>
);

/** 折線圖：點依序相連（空格會斷開），線名放圖例 */
export function LineChart({ cfg, label = '折線圖' }: { cfg: ChartCfg | null | undefined; label?: string }) {
  if (!cfg || !cfg.x?.length) return null;
  const legend = cfg.series.map((s, k) => <span key={k} className="inline-flex items-center gap-1.5"><Swatch color={colorOf(s, k)} />{s.name || '（未命名）'}</span>);
  return (
    <div className="my-3"><Frame cfg={cfg} label={cfg.title || label} legend={legend}>{(px, py) => cfg.series.map((s, k) => {
      const color = colorOf(s, k);
      // 依 X 順序連線；遇到空格就斷成好幾段
      const segs: [number, number][][] = [[]];
      cfg.x.forEach((x, i) => { const y = s.values[i]; if (ok(x) && ok(y)) segs[segs.length - 1].push([px(x), py(y)]); else if (segs[segs.length - 1].length) segs.push([]); });
      return <g key={k}>
        {segs.filter(g => g.length > 1).map((g, j) => <polyline key={j} fill="none" stroke={color} strokeWidth="2.5" points={g.map(p => p.join(',')).join(' ')} />)}
        {segs.flat().map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r="3.5" fill={color} />)}
      </g>;
    })}</Frame></div>
  );
}

/** 趨勢圖：原始數據點＋每條線的最適合直線（虛線）＋斜率；離線特別遠的點用該線顏色圈起來 */
export function TrendChart({ cfg, fromStart }: { cfg: ChartCfg; fromStart?: boolean }) {
  const tr = trends(cfg, fromStart);
  const anyFlag = tr.some(t => t.flags.some(Boolean));
  const legend = <>
    {tr.map((t, k) => <span key={k} className="inline-flex items-center gap-1.5"><Swatch color={t.color} dashed />{t.text || (t.name || '（未命名）') + '　點不夠，還畫不出趨勢線'}</span>)}
    {anyFlag && <span className="inline-flex items-center gap-1.5 font-medium"><svg width="16" height="16" className="shrink-0" aria-hidden><circle cx="8" cy="8" r="6" fill="none" stroke="#334155" strokeWidth="2.5" /></svg>圈起來的點：離趨勢線特別遠，可能是誤差，想想原因（圈的顏色＝哪一條線）</span>}
  </>;
  return (
    <Frame cfg={cfg} label="趨勢圖" legend={legend}>{(px, py) => <>{tr.map((t, k) => {
      const xs = t.pts.map(p => p[0]);
      const x1 = Math.min(...xs), x2 = Math.max(...xs);
      return <g key={k}>
        {t.fit && <line x1={px(x1)} x2={px(x2)} y1={py(t.fit.a + t.fit.b * x1)} y2={py(t.fit.a + t.fit.b * x2)} stroke={t.color} strokeWidth="2" strokeDasharray="7 4" opacity="0.85" />}
        {t.pts.map((p, i) => <circle key={i} cx={px(p[0])} cy={py(p[1])} r="4" fill={t.color} />)}
      </g>;
    })}
      {/* 圈最後畫、用那條線的顏色，才不會被別條線的點蓋住，也看得出是哪條線的點 */}
      {tr.map((t, k) => t.pts.map((p, i) => t.flags[i] && <g key={k + '-' + i}>
        <circle cx={px(p[0])} cy={py(p[1])} r="11" fill="none" stroke="#fff" strokeWidth="5" />
        <circle cx={px(p[0])} cy={py(p[1])} r="11" fill="none" stroke={t.color} strokeWidth="2.5" />
        <circle cx={px(p[0])} cy={py(p[1])} r="4" fill={t.color} />
      </g>))}
    </>}</Frame>
  );
}

const Titled = ({ title, children, className }: { title: string; children: ReactNode; className?: string }) => (
  <div className={'min-w-0 ' + (className || '')}><div className="mb-1 text-sm font-bold text-muted">{title}</div>{children}</div>
);

/**
 * 學生數據的圖：沒有變化量 → 左折線圖、右趨勢圖；
 * 有變化量（例如上升溫度）→ 原始數據折線圖、變化量折線圖、變化量趨勢圖三張。寬螢幕兩欄，iPad 直向／手機上下排。
 */
export function DataCharts({ cfg, deltaLabel }: { cfg: ChartCfg; deltaLabel?: string }) {
  const filled = cfg.series.some(s => s.values.some(ok));
  if (!filled) return <p className="my-3 rounded-xl bg-slate-50 p-4 text-center text-muted">填入數據後，這裡會畫出圖形。</p>;
  const dl = deltaLabel || '';
  const dcfg: ChartCfg | null = dl && cfg.series.some(s => s.deltas?.some(ok))
    ? { ...cfg, title: '', yLabel: dl, series: cfg.series.map(s => ({ ...s, values: s.deltas || [] })) } : null;
  const base = { ...cfg, title: '' };
  if (!dcfg) return (
    <div className="my-3 grid gap-3 lg:grid-cols-2">
      <Titled title="📈 折線圖（點依序相連）"><LineChart cfg={base} /></Titled>
      <Titled title="📏 趨勢圖（最適合的直線）"><div className="my-3"><TrendChart cfg={base} /></div></Titled>
    </div>
  );
  const dn = nameOf(dl) || dl, yn = nameOf(cfg.yLabel) || '數據';
  return (
    <div className="my-3 grid gap-3 lg:grid-cols-2">
      <Titled title={`📈 ${yn}折線圖`}><LineChart cfg={base} /></Titled>
      <Titled title={`📈 ${dn}折線圖`}><LineChart cfg={dcfg} /></Titled>
      <Titled title={`📏 ${dn}趨勢圖（最適合的直線）`} className="lg:col-span-2 lg:mx-auto lg:w-1/2"><div className="my-3"><TrendChart cfg={dcfg} fromStart /></div></Titled>
    </div>
  );
}

/** 和手繪圖對照用的一張圖：數據點＋最適合直線；有變化量就畫變化量（直線從原點出發） */
export function CompareChart({ cfg, deltaLabel }: { cfg: ChartCfg; deltaLabel?: string }) {
  return deltaLabel ? <TrendChart fromStart cfg={{ ...cfg, title: '', yLabel: deltaLabel, series: cfg.series.map(s => ({ ...s, values: s.deltas || [] })) }} />
    : <TrendChart cfg={{ ...cfg, title: '' }} />;
}
