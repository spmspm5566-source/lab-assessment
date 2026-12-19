// 共用畫面元件（由闖關系統 src/ui.tsx 精簡而來）：按鈕、卡片、選單、彈窗、提示、確認框、圖片放大、載入狀態
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError } from './api.ts';

export const errMsg = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : String(e));
export const cx = (...xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join(' ');

export function fmtTime(t: number | string | null | undefined) {
  if (t === null || t === undefined || t === '') return '';
  const d = new Date(typeof t === 'number' ? t : Date.parse(t));
  if (isNaN(d.getTime())) return String(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// ---------- 按鈕、卡片 ----------
type BtnKind = 'primary' | 'ghost' | 'warn' | 'danger' | 'plain';
const BTN: Record<BtnKind, string> = {
  primary: 'bg-brand text-white hover:brightness-110',
  ghost: 'bg-brand-soft text-brand hover:bg-indigo-100',
  warn: 'bg-amber-50 text-amber-700 hover:bg-amber-100',
  danger: 'bg-red-50 text-red-700 hover:bg-red-100',
  plain: 'bg-white border border-line text-ink hover:bg-slate-50',
};
export function Btn({ kind = 'primary', small, className, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: BtnKind; small?: boolean }) {
  return (
    <button
      type="button"
      {...p}
      className={cx(
        'inline-flex items-center justify-center gap-1 rounded-xl text-center font-medium transition disabled:cursor-default disabled:bg-slate-200 disabled:text-slate-400 disabled:border-transparent',
        small ? 'min-h-9 px-3 py-1.5 text-sm' : 'min-h-11 px-4 py-2.5 text-base',
        BTN[kind], className,
      )}
    />
  );
}
export function Card({ title, right, children, className }: { title?: ReactNode; right?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <section className={cx('mb-4 rounded-2xl bg-white p-4 shadow-sm sm:p-5', className)}>
      {(title || right) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-lg font-bold">{title}</h2>}
          {right}
        </div>
      )}
      {children}
    </section>
  );
}
export const Muted = ({ children, className }: { children?: ReactNode; className?: string }) => <p className={cx('text-sm text-muted', className)}>{children}</p>;
export const H3 = ({ children }: { children?: ReactNode }) => <h3 className="mb-2 mt-4 font-bold">{children}</h3>;
// ---------- 選單 ----------
export function Select({ value, onChange, options, className, label }: {
  value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; className?: string; label?: string;
}) {
  return (
    <label className={cx('inline-flex items-center gap-2', className)}>
      {label && <span className="whitespace-nowrap text-sm text-muted">{label}</span>}
      <select value={value} onChange={e => onChange(e.target.value)} className="min-h-11 max-w-full rounded-xl border border-slate-300 bg-white px-3 py-2">
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}
export function Input(p: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...p} className={cx('min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2', p.className)} />;
}

// ---------- 彈窗 ----------
export function Modal({ open = true, onClose, title, children, wide, footer }: {
  open?: boolean; onClose?: () => void; title?: ReactNode; children?: ReactNode; wide?: boolean; footer?: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && onClose) onClose(); };
    window.addEventListener('keydown', k);
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', k); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 sm:items-start sm:p-6" onClick={onClose}>
      <div
        role="dialog"
        className={cx('flex max-h-[92dvh] w-full flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl', wide ? 'sm:max-w-5xl' : 'sm:max-w-xl')}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h2 className="text-lg font-bold">{title}</h2>
          {onClose && <button type="button" aria-label="關閉" onClick={onClose} className="grid h-10 w-10 place-items-center rounded-full text-2xl text-muted hover:bg-slate-100">×</button>}
        </div>
        <div className="overflow-y-auto px-4 py-4">{children}</div>
        {footer && <div className="safe-bottom flex flex-wrap justify-end gap-2 border-t border-line px-4 pt-3">{footer}</div>}
      </div>
    </div>
  );
}

// ---------- 提示訊息、確認框（整個 App 共用） ----------
interface Ask { msg: ReactNode; ok: string; danger?: boolean; resolve: (v: boolean) => void }
const UiCtx = createContext<{ toast: (m: string) => void; ask: (msg: ReactNode, ok?: string, danger?: boolean) => Promise<boolean>; zoom: (src: string) => void }>({
  toast: () => {}, ask: async () => false, zoom: () => {},
});
export const useUi = () => useContext(UiCtx);

const isTextField = (el: EventTarget | null) => el instanceof HTMLTextAreaElement
  || (el instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'range', 'date', 'file'].includes(el.type));

/**
 * 手機、平板打字時（2026-12-17 老師回報：填空時螢幕鍵盤把格子遮住）：
 * 文字框取得焦點＝鍵盤打開 → <html> 加 kb-open（隱藏底部作答列、頂部不固定，見 index.css），
 * 再把格子捲到「鍵盤上方可見區」的中間（iOS 鍵盤只縮小 visualViewport，所以用它來算）。
 */
function useKeyboardFit() {
  useEffect(() => {
    if (!window.matchMedia('(pointer: coarse)').matches) return;
    const root = document.documentElement;
    let off = 0, fit = 0;
    const center = (el: Element) => {
      const vv = window.visualViewport, r = el.getBoundingClientRect();
      const top = vv ? vv.offsetTop : 0, h = vv ? vv.height : window.innerHeight;
      const dy = r.top - top - (h - r.height) / 2;
      if (Math.abs(dy) > 8) window.scrollBy(0, dy);
    };
    const onIn = (e: FocusEvent) => {
      if (!isTextField(e.target)) return;
      clearTimeout(off); clearTimeout(fit);
      root.classList.add('kb-open');
      fit = window.setTimeout(() => center(e.target as Element), 350);   // 等鍵盤動畫
    };
    const onOut = () => {
      clearTimeout(off);
      off = window.setTimeout(() => { if (!isTextField(document.activeElement)) root.classList.remove('kb-open'); }, 150);
    };
    const onResize = () => { if (root.classList.contains('kb-open') && isTextField(document.activeElement)) center(document.activeElement!); };
    document.addEventListener('focusin', onIn);
    document.addEventListener('focusout', onOut);
    window.visualViewport?.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('focusin', onIn);
      document.removeEventListener('focusout', onOut);
      window.visualViewport?.removeEventListener('resize', onResize);
      root.classList.remove('kb-open');
    };
  }, []);
}

export function UiProvider({ children }: { children: ReactNode }) {
  useKeyboardFit();
  const [msg, setMsg] = useState('');
  const [ask, setAsk] = useState<Ask | null>(null);
  const [img, setImg] = useState('');
  const timer = useRef<number>(0);
  const toast = useCallback((m: string) => {
    setMsg(m);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMsg(''), 3500);
  }, []);
  const askFn = useCallback((m: ReactNode, ok = '確定', danger = false) => new Promise<boolean>(resolve => setAsk({ msg: m, ok, danger, resolve })), []);
  const done = (v: boolean) => { ask?.resolve(v); setAsk(null); };
  return (
    <UiCtx.Provider value={{ toast, ask: askFn, zoom: setImg }}>
      {children}
      {msg && (
        <div className="fixed bottom-6 left-1/2 z-[60] max-w-[90vw] -translate-x-1/2 rounded-xl bg-ink px-4 py-3 text-white shadow-lg" role="status" onClick={() => setMsg('')}>{msg}</div>
      )}
      {ask && (
        <Modal title="請確認" onClose={() => done(false)} footer={<>
          <Btn kind="plain" onClick={() => done(false)}>取消</Btn>
          <Btn kind={ask.danger ? 'danger' : 'primary'} onClick={() => done(true)}>{ask.ok}</Btn>
        </>}>
          <div className="leading-relaxed">{ask.msg}</div>
        </Modal>
      )}
      {img && (
        <div className="fixed inset-0 z-[70] flex flex-col items-center justify-center gap-3 overflow-auto bg-black/85 p-4" onClick={() => setImg('')}>
          <img src={img} alt="" className="max-h-[calc(100dvh-120px)] w-[min(94vw,1000px)] rounded bg-white object-contain" />
          <button type="button" className="min-h-12 rounded-full bg-white px-7 text-lg font-semibold">關閉</button>
        </div>
      )}
    </UiCtx.Provider>
  );
}
// ---------- 載入 ----------
export function Loading({ text = '載入中…' }: { text?: string }) {
  return <div className="py-10 text-center text-muted">{text}</div>;
}
export function ErrorBox({ error, retry }: { error: unknown; retry?: () => void }) {
  return (
    <div className="rounded-xl bg-red-50 p-4 text-red-800">
      <p>{errMsg(error)}</p>
      {retry && <Btn small kind="plain" className="mt-2" onClick={retry}>再試一次</Btn>}
    </div>
  );
}

/** 載入資料：deps 改變時重新呼叫；reload() 手動重讀（保留舊資料直到新資料回來） */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data?: T; error?: unknown; loading: boolean }>({ loading: true });
  const seq = useRef(0);
  const run = useCallback(() => {
    const n = ++seq.current;
    setState(s => ({ ...s, loading: true, error: undefined }));
    fn().then(d => { if (n === seq.current) setState({ data: d, loading: false }); },
      e => { if (n === seq.current) setState(s => ({ ...s, error: e, loading: false })); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { run(); }, [run]);
  return { ...state, reload: run };
}
/** 複製表格到剪貼簿（貼到 Excel／成績系統） */
export async function copyTsv(rows: (string | number | null | undefined)[][]) {
  const text = rows.map(r => r.map(c => String(c ?? '').replace(/[\t\n]/g, ' ')).join('\t')).join('\n');
  await navigator.clipboard.writeText(text);
}

// ---------- 分頁 ----------
export function Tab({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick}
      className={'min-h-11 whitespace-nowrap border-b-[3px] px-3.5 text-base ' + (on ? 'border-brand font-semibold text-brand' : 'border-transparent text-muted')}>
      {children}
    </button>
  );
}

