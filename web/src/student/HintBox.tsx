// 分層提示：依序打開 3 層（給方向 → 縮小範圍 → 句子開頭）。提示由後端產生、存起來；不扣分，老師看得到用到第幾層。
import { Btn } from '../ui.tsx';

export interface Hint { shown: string[]; total: number; by: string }
export type Hints = Record<string, Hint>;
/** 打開下一層：key＝後端的題目代號，have＝畫面上已經有幾層，draft＝學生目前寫的 */
export type OpenHint = (key: string, have: number, draft: object) => void;

export const HINT_NAME = ['給方向', '縮小範圍', '句子開頭'];

/** 已經打開的提示（學生、老師共用） */
export function HintList({ hint }: { hint?: Hint }) {
  if (!hint?.shown.length) return null;
  return <ol className="grid gap-1 rounded-xl bg-yellow-50 p-3 text-[15px]">{hint.shown.map((t, k) => <li key={k}><b>💡 {k + 1}. {HINT_NAME[k]}：</b>{t}</li>)}</ol>;
}

export function HintBox({ hint, label, onOpen }: { hint?: Hint; label: string; onOpen?: (have: number) => void }) {
  const have = hint?.shown.length || 0, total = hint?.total || 3;
  return (
    <div className="mt-2 grid justify-items-start gap-2 empty:hidden">
      <HintList hint={hint} />
      {onOpen && have < total && <Btn small kind="plain" aria-label={`${label}：${have ? '再給我一點提示' : '給我提示'}`} onClick={() => onOpen(have)}>{have ? `💡 再給我一點提示（${have}/${total}）` : '💡 給我提示'}</Btn>}
    </div>
  );
}
