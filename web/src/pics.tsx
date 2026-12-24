// 流程圖用的實驗裝置圖（自己畫的 SVG，非取自教科書）；代號存在說明頁 content.cards[].pic
import type { ReactNode } from 'react';

const WATER = '#93c5fd', GLYC = '#fcd34d', LINE = '#475569', GLASS = '#7dd3fc';

/** 燒杯：左上角 (x, y)，寬 56 高 52 */
const Beaker = ({ x, y, fill }: { x: number; y: number; fill: string }) => (
  <g transform={`translate(${x},${y})`}>
    <path d="M4 22 V46 Q4 50 8 50 H48 Q52 50 52 46 V22 Z" fill={fill} opacity="0.75" />
    <path d="M0 0 L4 5 V46 Q4 50 8 50 H48 Q52 50 52 46 V5 L56 0" fill="none" stroke={GLASS} strokeWidth="2.5" strokeLinejoin="round" />
    <path d="M40 30 h8 M40 38 h8" stroke="#fff" strokeWidth="1.5" />
  </g>
);
/** 溫度計：液球中心 (x, y)，往上長 h */
const Thermo = ({ x, y, h }: { x: number; y: number; h: number }) => (
  <g>
    <rect x={x - 3} y={y - h} width="6" height={h} rx="3" fill="#fff" stroke={LINE} strokeWidth="1.5" />
    <line x1={x} x2={x} y1={y} y2={y - h * 0.55} stroke="#dc2626" strokeWidth="2.5" />
    <circle cx={x} cy={y} r="4" fill="#dc2626" />
  </g>
);
const Lamp = ({ x, y }: { x: number; y: number }) => (
  <g transform={`translate(${x},${y})`}>
    <path d="M0 -26 C9 -16 8 -8 0 -6 C-8 -8 -9 -16 0 -26 Z" fill="#fb923c" />
    <path d="M0 -17 C4 -12 4 -8 0 -7 C-4 -8 -4 -12 0 -17 Z" fill="#fde047" />
    <rect x="-5" y="-6" width="10" height="6" fill="#94a3b8" />
    <path d="M-7 0 H7 L18 15 Q20 21 13 21 H-13 Q-20 21 -18 15 Z" fill="#e0e7ff" stroke={LINE} strokeWidth="1.5" />
    <path d="M-15 12 H15 L18 16 Q19 20 13 20 H-13 Q-19 20 -18 16 Z" fill="#c4b5fd" />
  </g>
);
const Heating = ({ fill, name }: { fill: string; name: string }) => (
  <>
    <rect x="34" y="138" width="124" height="7" rx="2" fill="#94a3b8" />
    <rect x="48" y="8" width="5" height="131" fill="#94a3b8" />
    <rect x="50" y="18" width="58" height="4" fill="#94a3b8" />
    <rect x="50" y="91" width="84" height="4" fill="#64748b" />
    <rect x="72" y="86" width="66" height="5" rx="1" fill="#cbd5e1" stroke={LINE} strokeWidth="1" />
    <Beaker x={77} y={35} fill={fill} />
    <Thermo x={105} y={74} h={62} />
    <Lamp x={105} y={117} />
    <text x="150" y="66" fontSize="14" fontWeight="700" fill={LINE}>{name}</text>
    <text x="150" y="84" fontSize="12" fill="#64748b">50 g</text>
  </>
);
const Curve = ({ y, color }: { y: number; color: string }) => <><line x1="42" y1="122" x2="170" y2={y} stroke={color} strokeWidth="2.5" />
  {[0.2, 0.4, 0.6, 0.8].map((t, k) => <circle key={k} cx={42 + 128 * t} cy={122 + (y - 122) * t + (k % 2 ? 3 : -3)} r="3.5" fill={color} />)}</>;

const PICS: Record<string, { name: string; draw: ReactNode }> = {
  measure: { name: '測量初溫', draw: <><Beaker x={64} y={78} fill={WATER} /><Thermo x={92} y={114} h={96} /><path d="M100 40 H128" stroke={LINE} strokeDasharray="3 3" /><text x="132" y="45" fontSize="14" fontWeight="700" fill={LINE}>初溫 T₀</text><text x="132" y="112" fontSize="14" fontWeight="700" fill={LINE}>水</text></> },
  heat: { name: '加熱（水）', draw: <Heating fill={WATER} name="水" /> },
  heat2: { name: '加熱（甘油）', draw: <Heating fill={GLYC} name="甘油" /> },
  weigh: { name: '用天平量質量', draw: <><Beaker x={72} y={42} fill={WATER} /><rect x="56" y="93" width="88" height="6" rx="3" fill="#94a3b8" /><path d="M64 99 H136 L146 130 H54 Z" fill="#e2e8f0" stroke={LINE} strokeWidth="1.5" /><rect x="76" y="107" width="48" height="16" rx="2" fill="#1e293b" /><text x="100" y="119" fontSize="11" textAnchor="middle" fill="#86efac">50.0 g</text></> },
  timer: { name: '計時', draw: <><rect x="93" y="18" width="14" height="12" fill="#94a3b8" /><circle cx="100" cy="82" r="52" fill="#fff" stroke={LINE} strokeWidth="4" />{Array.from({ length: 12 }, (_, k) => <line key={k} x1="100" x2="100" y1="36" y2="43" stroke={LINE} strokeWidth="2" transform={`rotate(${k * 30} 100 82)`} />)}<path d="M100 82 V46 M100 82 V118" stroke="#dc2626" strokeWidth="3" /><text x="100" y="104" dx="24" fontSize="12" textAnchor="middle" fill="#64748b">30 秒</text></> },
  table: { name: '填寫表格', draw: <><rect x="24" y="30" width="152" height="90" fill="#fff" stroke={LINE} strokeWidth="1.5" /><rect x="24" y="30" width="152" height="22" fill="#dbeafe" /><path d="M24 52 H176 M24 75 H176 M24 97 H176 M80 30 V120 M112 30 V120 M144 30 V120" stroke={LINE} strokeWidth="1" />
    {[['時間', '0', '0.5', '1'], ['T', '25', '28', '31'], ['T－T₀', '0', '3', '6']].map((r, i) => r.map((t, k) => <text key={i + '-' + k} x={k ? 64 + k * 32 : 52} y={46 + i * 22.5} fontSize="12" textAnchor="middle" fill={i === 2 && k ? '#dc2626' : LINE}>{t}</text>))}<path d="M150 134 l20 -26 6 5 -20 26 -8 3 z" fill="#fb923c" stroke={LINE} strokeWidth="1" /></> },
  graph: { name: '畫關係圖', draw: <>{Array.from({ length: 8 }, (_, k) => <path key={k} d={`M${58 + k * 16} 18 V122 M42 ${106 - k * 13} H176`} stroke="#bae6fd" strokeWidth="1" />)}<path d="M42 12 V122 H182" fill="none" stroke={LINE} strokeWidth="2" /><Curve y={28} color="#dc2626" /><Curve y={66} color="#2563eb" /><text x="112" y="140" fontSize="12" textAnchor="middle" fill={LINE}>加熱時間</text><text transform="translate(30,70) rotate(-90)" fontSize="12" textAnchor="middle" fill={LINE}>上升溫度</text></> },
  photo: { name: '拍照上傳', draw: <><rect x="66" y="14" width="68" height="124" rx="10" fill="#1e293b" /><rect x="72" y="26" width="56" height="94" fill="#fff" /><path d="M80 38 H120 M80 48 H120 M80 58 H108" stroke="#94a3b8" strokeWidth="3" /><path d="M82 110 V74 M82 110 H120 M82 110 L118 78" stroke="#2563eb" strokeWidth="2" fill="none" /><circle cx="100" cy="129" r="5" fill="#fff" /></> },
};
export const PIC_OPTIONS = [{ value: '', label: '（不放圖）' }, ...Object.entries(PICS).map(([value, p]) => ({ value, label: p.name }))];

export function Pic({ id, className }: { id: string; className?: string }) {
  const p = PICS[id];
  return p ? <svg viewBox="0 0 200 150" className={className} role="img" aria-label={p.name}>{p.draw}</svg> : null;
}

export interface FlowCard { pic: string; text: string; note: string }
/** 流程圖：一格一步，手機由上往下、平板以上一排三格，中間用箭頭連起來 */
export function Flow({ cards }: { cards: FlowCard[] }) {
  return (
    <ol className="my-4 grid gap-x-7 gap-y-7 sm:grid-cols-3">
      {cards.map((c, i) => (
        <li key={i} className="relative flex flex-col rounded-xl border-2 border-sky-200 bg-white p-3">
          <div className="flex gap-2"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-amber-300 font-bold">{i + 1}</span><span className="leading-relaxed">{c.text}</span></div>
          <Pic id={c.pic} className="mx-auto my-2 w-full max-w-60" />
          {c.note && <p className="mt-auto text-sm font-medium text-pink-700">⚠️ {c.note}</p>}
          {i < cards.length - 1 && <>
            <span aria-hidden className="absolute -bottom-6 left-1/2 -translate-x-1/2 text-lg leading-none text-sky-500 sm:hidden">▼</span>
            {i % 3 < 2 && <span aria-hidden className="absolute -right-6 top-1/2 hidden -translate-y-1/2 text-lg leading-none text-sky-500 sm:block">▶</span>}
          </>}
        </li>
      ))}
    </ol>
  );
}
