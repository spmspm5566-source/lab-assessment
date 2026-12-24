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
/** tri＝燒杯放在三腳架上、鐵架只夾溫度計；plain＝不標質量（檢測題用，免得洩題） */
const Heating = ({ fill, name, tri, plain }: { fill: string; name: string; tri?: boolean; plain?: boolean }) => (
  <>
    <rect x="34" y="138" width="124" height="7" rx="2" fill="#94a3b8" />
    <rect x="48" y="8" width="5" height="131" fill="#94a3b8" />
    <rect x="50" y="18" width="58" height="4" fill="#94a3b8" />
    {tri ? <path d="M74 93 L66 138 M136 93 L144 138" stroke="#64748b" strokeWidth="4" /> : <rect x="50" y="91" width="84" height="4" fill="#64748b" />}
    <rect x="72" y="86" width="66" height="5" rx="1" fill="#cbd5e1" stroke={LINE} strokeWidth="1" />
    <Beaker x={77} y={35} fill={fill} />
    <Thermo x={105} y={74} h={62} />
    <Lamp x={105} y={117} />
    <text x="150" y="66" fontSize="14" fontWeight="700" fill={LINE}>{name}</text>
    {!plain && <text x="150" y="84" fontSize="12" fill="#64748b">50 g</text>}
  </>
);
const Curve = ({ y, color }: { y: number; color: string }) => <><line x1="42" y1="122" x2="170" y2={y} stroke={color} strokeWidth="2.5" />
  {[0.2, 0.4, 0.6, 0.8].map((t, k) => <circle key={k} cx={42 + 128 * t} cy={122 + (y - 122) * t + (k % 2 ? 3 : -3)} r="3.5" fill={color} />)}</>;

const STEP_PICS: Record<string, { name: string; draw: ReactNode }> = {
  measure: { name: '測量初溫', draw: <><Beaker x={64} y={78} fill={WATER} /><Thermo x={92} y={114} h={96} /><path d="M100 40 H128" stroke={LINE} strokeDasharray="3 3" /><text x="132" y="45" fontSize="14" fontWeight="700" fill={LINE}>初溫 T₀</text><text x="132" y="112" fontSize="14" fontWeight="700" fill={LINE}>水</text></> },
  heat: { name: '加熱（水）', draw: <Heating fill={WATER} name="水" /> },
  heat2: { name: '加熱（甘油）', draw: <Heating fill={GLYC} name="甘油" /> },
  heat_tri: { name: '加熱（水，三腳架）', draw: <Heating fill={WATER} name="水" tri /> },
  heat2_tri: { name: '加熱（甘油，三腳架）', draw: <Heating fill={GLYC} name="甘油" tri /> },
  heat_q: { name: '加熱（水，不標質量）', draw: <Heating fill={WATER} name="水" tri plain /> },
  heat2_q: { name: '加熱（甘油，不標質量）', draw: <Heating fill={GLYC} name="甘油" tri plain /> },
  weigh: { name: '用天平量質量', draw: <><Beaker x={72} y={42} fill={WATER} /><rect x="56" y="93" width="88" height="6" rx="3" fill="#94a3b8" /><path d="M64 99 H136 L146 130 H54 Z" fill="#e2e8f0" stroke={LINE} strokeWidth="1.5" /><rect x="76" y="107" width="48" height="16" rx="2" fill="#1e293b" /><text x="100" y="119" fontSize="11" textAnchor="middle" fill="#86efac">50.0 g</text></> },
  timer: { name: '計時', draw: <><rect x="93" y="18" width="14" height="12" fill="#94a3b8" /><circle cx="100" cy="82" r="52" fill="#fff" stroke={LINE} strokeWidth="4" />{Array.from({ length: 12 }, (_, k) => <line key={k} x1="100" x2="100" y1="36" y2="43" stroke={LINE} strokeWidth="2" transform={`rotate(${k * 30} 100 82)`} />)}<path d="M100 82 V46 M100 82 V118" stroke="#dc2626" strokeWidth="3" /><text x="100" y="104" dx="24" fontSize="12" textAnchor="middle" fill="#64748b">30 秒</text></> },
  table: { name: '填寫表格', draw: <><rect x="24" y="30" width="152" height="90" fill="#fff" stroke={LINE} strokeWidth="1.5" /><rect x="24" y="30" width="152" height="22" fill="#dbeafe" /><path d="M24 52 H176 M24 75 H176 M24 97 H176 M80 30 V120 M112 30 V120 M144 30 V120" stroke={LINE} strokeWidth="1" />
    {[['時間', '0', '0.5', '1'], ['T', '25', '28', '31'], ['T－T₀', '0', '3', '6']].map((r, i) => r.map((t, k) => <text key={i + '-' + k} x={k ? 64 + k * 32 : 52} y={46 + i * 22.5} fontSize="12" textAnchor="middle" fill={i === 2 && k ? '#dc2626' : LINE}>{t}</text>))}<path d="M150 134 l20 -26 6 5 -20 26 -8 3 z" fill="#fb923c" stroke={LINE} strokeWidth="1" /></> },
  graph: { name: '畫關係圖', draw: <>{Array.from({ length: 8 }, (_, k) => <path key={k} d={`M${58 + k * 16} 18 V122 M42 ${106 - k * 13} H176`} stroke="#bae6fd" strokeWidth="1" />)}<path d="M42 12 V122 H182" fill="none" stroke={LINE} strokeWidth="2" /><Curve y={28} color="#dc2626" /><Curve y={66} color="#2563eb" /><text x="112" y="140" fontSize="12" textAnchor="middle" fill={LINE}>加熱時間</text><text transform="translate(30,70) rotate(-90)" fontSize="12" textAnchor="middle" fill={LINE}>上升溫度</text></> },
  photo: { name: '拍照上傳', draw: <><rect x="66" y="14" width="68" height="124" rx="10" fill="#1e293b" /><rect x="72" y="26" width="56" height="94" fill="#fff" /><path d="M80 38 H120 M80 48 H120 M80 58 H108" stroke="#94a3b8" strokeWidth="3" /><path d="M82 110 V74 M82 110 H120 M82 110 L118 78" stroke="#2563eb" strokeWidth="2" fill="none" /><circle cx="100" cy="129" r="5" fill="#fff" /></> },
};

const S = { stroke: LINE, strokeWidth: 2, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };
/** 裝液體的瓶子（物質圖卡） */
const Bottle = ({ fill }: { fill: string }) => (
  <g><rect x="86" y="12" width="28" height="14" rx="3" fill="#94a3b8" {...S} />
    <path d="M90 26 V44 Q66 52 66 74 V128 Q66 138 76 138 H124 Q134 138 134 128 V74 Q134 52 110 44 V26 Z" fill="#fff" {...S} />
    <path d="M69 76 V128 Q69 135 76 135 H124 Q131 135 131 128 V76 Z" fill={fill} opacity="0.85" />
    <path d="M78 86 V120" stroke="#fff" strokeWidth="4" strokeLinecap="round" /></g>
);
/** 器材與物質（課前檢核的選器材、配物質題用） */
const TOOL_PICS: Record<string, { name: string; draw: ReactNode }> = {
  beaker: { name: '燒杯', draw: <g transform="translate(44,24) scale(2)"><Beaker x={0} y={0} fill="#e0f2fe" /></g> },
  thermo: { name: '溫度計', draw: <g><rect x="93" y="10" width="14" height="116" rx="7" fill="#fff" {...S} /><line x1="100" x2="100" y1="124" y2="60" stroke="#dc2626" strokeWidth="5" /><circle cx="100" cy="128" r="11" fill="#dc2626" {...S} />{[24, 38, 52, 66, 80, 94].map(y => <line key={y} x1="109" x2="118" y1={y} y2={y} {...S} />)}</g> },
  lamp: { name: '酒精燈', draw: <g transform="translate(100,88) scale(2.4)"><Lamp x={0} y={0} /></g> },
  tripod: { name: '三腳架', draw: <g fill="none" stroke="#64748b" strokeWidth="6" strokeLinecap="round"><ellipse cx="100" cy="38" rx="50" ry="13" /><path d="M52 42 L36 136 M148 42 L164 136 M100 52 V136" /></g> },
  mesh: { name: '陶瓷纖維網', draw: <g><rect x="44" y="20" width="112" height="112" rx="4" fill="#e2e8f0" {...S} />{Array.from({ length: 9 }, (_, k) => <path key={k} d={`M${55 + k * 11} 20 V132 M44 ${31 + k * 11} H156`} stroke="#94a3b8" strokeWidth="1.2" />)}<circle cx="100" cy="76" r="34" fill="#f8fafc" stroke="#94a3b8" strokeWidth="2" /></g> },
  stand: { name: '鐵架', draw: <g><rect x="40" y="128" width="104" height="10" rx="3" fill="#64748b" /><rect x="60" y="10" width="7" height="120" fill="#94a3b8" {...S} /><rect x="54" y="36" width="19" height="14" rx="2" fill="#475569" /><path d="M72 43 H122 M122 43 L142 32 M122 43 L142 54" fill="none" stroke="#64748b" strokeWidth="5" strokeLinecap="round" /></g> },
  balance: { name: '天平', draw: <g><rect x="50" y="50" width="100" height="9" rx="4" fill="#94a3b8" {...S} /><path d="M94 59 h12 v14 h-12 z" fill="#94a3b8" /><path d="M56 73 H144 L160 124 H40 Z" fill="#e2e8f0" {...S} /><rect x="68" y="86" width="64" height="24" rx="3" fill="#1e293b" /><text x="100" y="104" fontSize="17" textAnchor="middle" fill="#86efac">0.0 g</text></g> },
  watch: { name: '碼錶', draw: <g><rect x="92" y="12" width="16" height="16" rx="3" fill="#94a3b8" {...S} /><rect x="136" y="30" width="12" height="12" rx="2" fill="#94a3b8" transform="rotate(45 142 36)" /><circle cx="100" cy="82" r="54" fill="#fff" stroke={LINE} strokeWidth="5" />{Array.from({ length: 12 }, (_, k) => <line key={k} x1="100" x2="100" y1="34" y2="43" {...S} transform={`rotate(${k * 30} 100 82)`} />)}<path d="M100 82 V46" stroke="#dc2626" strokeWidth="4" strokeLinecap="round" /><circle cx="100" cy="82" r="5" fill="#dc2626" /></g> },
  stir: { name: '攪拌棒', draw: <g transform="rotate(28 100 75)"><rect x="95" y="6" width="10" height="138" rx="5" fill="#e0f2fe" stroke="#0ea5e9" strokeWidth="2.5" /><path d="M99 16 V130" stroke="#fff" strokeWidth="2" /></g> },
  cylinder: { name: '量筒', draw: <g><path d="M82 14 L78 10 H122 L118 14 V126 H82 Z" fill="#f0f9ff" {...S} /><rect x="84" y="70" width="32" height="54" fill={WATER} />{[36, 50, 64, 78, 92, 106].map(y => <line key={y} x1="104" x2="117" y1={y} y2={y} {...S} />)}<rect x="66" y="126" width="68" height="10" rx="3" fill={GLASS} {...S} /></g> },
  tube: { name: '試管', draw: <g transform="rotate(14 100 75)"><path d="M84 12 V120 A16 16 0 0 0 116 120 V12" fill="#f0f9ff" {...S} /><path d="M86 76 V120 A14 14 0 0 0 114 120 V76 Z" fill={WATER} /><path d="M78 12 H122" {...S} strokeWidth="4" /></g> },
  dropper: { name: '滴管', draw: <g transform="rotate(20 100 75)"><rect x="86" y="8" width="28" height="42" rx="13" fill="#ef4444" {...S} /><path d="M92 50 H108 V104 L102 138 H98 L92 104 Z" fill="#f0f9ff" {...S} /></g> },
  microscope: { name: '顯微鏡', draw: <g><path d="M52 138 H148" stroke={LINE} strokeWidth="9" strokeLinecap="round" /><path d="M118 134 C156 112 150 62 114 48" fill="none" stroke="#64748b" strokeWidth="10" /><g transform="rotate(-24 96 54)"><rect x="84" y="20" width="24" height="58" rx="3" fill="#e2e8f0" {...S} /><rect x="88" y="6" width="16" height="16" fill="#475569" /><rect x="90" y="78" width="12" height="14" fill="#475569" /></g><rect x="66" y="104" width="66" height="7" rx="2" fill="#475569" /></g> },
  compass: { name: '指北針', draw: <g><circle cx="100" cy="76" r="58" fill="#fef3c7" stroke={LINE} strokeWidth="5" /><path d="M100 32 L110 76 H90 Z" fill="#dc2626" /><path d="M100 120 L110 76 H90 Z" fill="#2563eb" /><circle cx="100" cy="76" r="5" fill="#fff" {...S} /><text x="100" y="30" fontSize="13" fontWeight="700" textAnchor="middle" fill={LINE}>N</text></g> },
  spring: { name: '彈簧秤', draw: <g><circle cx="100" cy="13" r="7" fill="none" {...S} strokeWidth="3" /><rect x="82" y="22" width="36" height="84" rx="5" fill="#fff" {...S} /><path d="M100 26 l-7 5 l14 6 l-14 6 l14 6 l-14 6 l14 6 l-7 5 V106" fill="none" stroke="#64748b" strokeWidth="2.5" />{[72, 80, 88, 96].map(y => <line key={y} x1="108" x2="117" y1={y} y2={y} {...S} />)}<path d="M100 106 V120 A9 9 0 1 1 91 129" fill="none" {...S} strokeWidth="3" /></g> },
  prism: { name: '三稜鏡', draw: <g><path d="M78 28 L36 116 H112 Z" fill="#e0f2fe" {...S} /><path d="M78 28 L122 20 L158 100 L112 116 Z" fill="#bae6fd" {...S} /></g> },
  water: { name: '水', draw: <Bottle fill={WATER} /> },
  glycerin: { name: '甘油', draw: <Bottle fill={GLYC} /> },
  oil: { name: '沙拉油', draw: <Bottle fill="#f59e0b" /> },
  alcohol: { name: '酒精', draw: <Bottle fill="#ddd6fe" /> },
};
const PICS = { ...STEP_PICS, ...TOOL_PICS };
const optionsOf = (ps: typeof PICS) => Object.entries(ps).map(([value, p]) => ({ value, label: p.name }));
export const TOOL_OPTIONS = optionsOf(TOOL_PICS);
export const PIC_OPTIONS = [{ value: '', label: '（不放圖）' }, ...optionsOf(PICS)];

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
