// 實驗編輯器：基本資料、開放時段、指派班級、步驟（說明頁／題目頁＋參考圖／照片上傳＋評分規準＋AI 試批／實驗推論＋選項）
import { useState } from 'react';
import { call, compressImage } from '../api.ts';
import { Btn, Card, Input, Muted, Select, cx, errMsg, useLoad, useUi } from '../ui.tsx';
import { AiBox, GradeBox, LETTERS, LineChart, MODE_TEXT, STRICT_TEXT, type AiResult } from '../lab.tsx';
import { blankQuestion } from './Teacher.tsx';

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface EditExp {
  expId?: string; title: string; tag: string; description: string; status: string; unlockMode: string; openFrom: string; openTo: string;
  classes: string[]; config: any; steps: any[]; hasAttempts?: boolean;
}

const STEP_NAME: Record<string, string> = { info: '📄 說明頁', quiz: '📝 題目頁', photo: '📷 照片上傳', reflect: '🧠 實驗推論' };
const blankRubric = () => ({ name: '', check: '', points: 1 });
const blankPhoto = () => ({ type: 'photo', title: '拍照上傳紀錄', content: { prompt: '請把整張紀錄頁直拍，字要清楚、不要反光。', photoCount: 1, maxRetries: 1, gradingMode: 'manual', strictness: 'normal', referenceData: '', rubric: [blankRubric()] } });
const ex = (text: string) => ({ text, exclusive: true });
const op = (text: string) => ({ text, exclusive: false });
/** 新的推論步驟：通用選項；可按「AI 產生選項草稿」依實驗內容改寫 */
const blankReflect = () => ({ type: 'reflect', title: '實驗推論', content: {
  intro: '看著你剛剛的數據和圖表回答。每題可以勾選（可複選），也可以在下面自己寫。', aiFeedback: true, items: [
    { prompt: '從你的數據和圖表，可以推論出什麼？', multi: true, options: [ex('無法判斷')] },
    { prompt: '你的實驗結果符合預期嗎？', multi: false, options: [op('符合'), op('大致符合，但有幾個數據怪怪的'), op('不符合'), ex('無法判斷')] },
    { prompt: '如果有誤差，可能是哪裡造成的？', multi: true, options: [op('變因：控制變因沒有保持相同'), op('變因：測量工具不準確'), op('操作：讀刻度時沒有平視，或讀錯刻度'), op('操作：計時不準'), op('操作：記錄時寫錯數字'), ex('無明顯誤差'), ex('無法判斷')] },
    { prompt: '如果再做一次，要怎麼改進？', multi: true, options: [op('控制好變因再做一次'), op('分工合作，計時與讀數分開'), op('重複做幾次，取平均值'), ex('無'), ex('無法判斷')] },
  ] } });
const blankChart = () => ({ title: '', xLabel: '', yLabel: '', x: [], series: [{ name: '', values: [], color: '#2563eb' }] });
const parseNums = (s: string) => String(s || '').split(/[,，、\s]+/).filter(x => x !== '').map(Number);
const label = 'mb-1 mt-3 block text-sm font-medium text-muted';
const area = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2';

/** 日期時間欄位＋「清除」鈕（iPad 的日期選擇器常常沒有清除鍵，設了就清不掉） */
function TimeInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex items-center gap-2">
      <Input type="datetime-local" value={value} onChange={x => onChange(x.target.value)} className="min-w-0 flex-1" />
      {value && <Btn small kind="plain" onClick={() => onChange('')}>清除</Btn>}
    </div>
  );
}

export function Editor({ exp: init, onClose }: { exp: EditExp; onClose: (saved: boolean) => void }) {
  const { toast, ask } = useUi();
  const [e, setE] = useState<EditExp>(() => structuredClone({ ...init, openFrom: (init.openFrom || '').slice(0, 16), openTo: (init.openTo || '').slice(0, 16) }));
  const [saving, setSaving] = useState(false);
  const classes = useLoad(() => call<{ cls: string; count: number }[]>('classes'), []);
  const set = (patch: Partial<EditExp>) => setE(v => ({ ...v, ...patch }));
  const setStep = (i: number, f: (st: any) => any) => setE(v => ({ ...v, steps: v.steps.map((s, k) => (k === i ? f(structuredClone(s)) : s)) }));
  const move = (i: number, d: number) => setE(v => { const s = [...v.steps]; s.splice(i + d, 0, s.splice(i, 1)[0]); return { ...v, steps: s }; });
  const addStep = (type: string) => setE(v => {
    const n = v.steps.filter(s => s.type === type).length + 1;
    const st = type === 'info' ? { type: 'info', title: '說明', content: { text: '' } } : type === 'photo' ? blankPhoto() : type === 'reflect' ? blankReflect()
      : { type: 'quiz', title: `題目（第 ${n} 頁）`, content: { intro: '', chart: null }, questions: [blankQuestion()] };
    return { ...v, steps: [...v.steps, st] };
  });
  const save = async () => {
    for (const st of e.steps) {
      const ch = st.content?.chart;
      if (ch && (ch.x.some(isNaN) || ch.series.some((s: any) => s.values.some(isNaN)))) return toast(`「${st.title}」的參考圖有不是數字的值`);
    }
    setSaving(true);
    try { await call('saveExp', { exp: e }); toast('實驗已儲存'); onClose(true); } catch (x) { toast(errMsg(x)); } finally { setSaving(false); }
  };
  const quizSteps = e.steps.filter(s => s.type === 'quiz' && s.id);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="text-xl font-bold">{e.expId ? '✏️ 編輯實驗' : '➕ 新增實驗'}</h2>
        <div className="ml-auto flex gap-2">
          <Btn kind="plain" onClick={async () => { if (await ask('不儲存直接離開？', '離開')) onClose(false); }}>取消</Btn>
          <Btn disabled={saving} onClick={save}>💾 儲存</Btn>
        </div>
      </div>
      {e.hasAttempts && <p className="mb-3 rounded-xl bg-amber-50 p-3 text-amber-800">⚠️ 已經有學生開始作答。改題目或正解會影響已送出學生的分析；刪除步驟會讓那一步的作答失效。</p>}
      <Card title="基本資料">
        <label className={label}>實驗名稱</label><Input value={e.title} onChange={x => set({ title: x.target.value })} placeholder="物體受熱後溫度上升的比較" />
        <div className="grid gap-x-3 sm:grid-cols-2">
          <div><label className={label}>標籤</label><Input value={e.tag} onChange={x => set({ tag: x.target.value })} placeholder="國中自然 2 上｜實驗 5-1" /></div>
          <div><label className={label}>狀態</label><Select value={e.status} onChange={v => set({ status: v })} options={[{ value: 'draft', label: '草稿' }, { value: 'open', label: '開放' }, { value: 'closed', label: '關閉' }]} /></div>
        </div>
        <label className={label}>說明（學生清單上會顯示）</label><textarea className={area} rows={2} value={e.description} onChange={x => set({ description: x.target.value })} />
        <div className="grid gap-x-3 sm:grid-cols-3">
          <div className="min-w-0"><label className={label}>開放時間（空白＝不限）</label><TimeInput value={e.openFrom} onChange={v => set({ openFrom: v })} /></div>
          <div className="min-w-0"><label className={label}>結束時間（空白＝不限）</label><TimeInput value={e.openTo} onChange={v => set({ openTo: v })} /></div>
          <div><label className={label}>步驟解鎖</label><Select value={e.unlockMode} onChange={v => set({ unlockMode: v })} options={[{ value: 'sequential', label: '依序解鎖' }, { value: 'free', label: '自由切換' }]} /></div>
        </div>
        <label className={label}>指派班級</label>
        <div className="flex flex-wrap gap-2">
          {(classes.data || []).map(c => (
            <label key={c.cls} className={cx('flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3', e.classes.includes(c.cls) ? 'border-brand bg-brand-soft' : 'border-line')}>
              <input type="checkbox" className="h-4 w-4" checked={e.classes.includes(c.cls)} onChange={x => set({ classes: x.target.checked ? [...e.classes, c.cls] : e.classes.filter(k => k !== c.cls) })} />
              {c.cls} 班 <span className="text-xs text-muted">{c.count} 人</span>
            </label>
          ))}
          {classes.data && !classes.data.length && <Muted>名單裡還沒有班級（名單在闖關系統的「名單分組」維護）。</Muted>}
        </div>
        {quizSteps.length >= 2 && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">前後測比較：</span>
            <Select value={e.config?.compareFrom || ''} onChange={v => set({ config: { ...e.config, compareFrom: v } })} options={[{ value: '', label: '（預設第一個題目頁）' }, ...quizSteps.map(s => ({ value: s.id, label: s.title }))]} />
            <span>→</span>
            <Select value={e.config?.compareTo || ''} onChange={v => set({ config: { ...e.config, compareTo: v } })} options={[{ value: '', label: '（預設第二個題目頁）' }, ...quizSteps.map(s => ({ value: s.id, label: s.title }))]} />
          </div>
        )}
      </Card>

      {e.steps.map((st, i) => (
        <Card key={st.id || 'new' + i} className={cx('border-l-4', st.type === 'info' ? 'border-amber-400' : st.type === 'quiz' ? 'border-blue-400' : st.type === 'reflect' ? 'border-purple-400' : 'border-green-500')}
          title={`步驟 ${i}｜${STEP_NAME[st.type]}`}
          right={<div className="flex gap-1">
            <Btn small kind="plain" disabled={i === 0} onClick={() => move(i, -1)}>↑</Btn>
            <Btn small kind="plain" disabled={i === e.steps.length - 1} onClick={() => move(i, 1)}>↓</Btn>
            <Btn small kind="danger" onClick={async () => { if (await ask(`確定刪除「${st.title || '步驟 ' + i}」？`, '刪除', true)) setE(v => ({ ...v, steps: v.steps.filter((_, k) => k !== i) })); }}>刪除</Btn>
          </div>}>
          <label className={label}>標題</label><Input value={st.title} onChange={x => setStep(i, s => ({ ...s, title: x.target.value }))} />
          {st.type === 'info' && <>
            <label className={label}>內容（學生需勾選「我已閱讀」）</label>
            <textarea className={area} rows={9} value={st.content.text} onChange={x => setStep(i, s => ({ ...s, content: { text: x.target.value } }))} />
          </>}
          {st.type === 'quiz' && <QuizEditor st={st} i={i} setStep={f => setStep(i, f)} />}
          {st.type === 'photo' && <PhotoEditor st={st} setStep={f => setStep(i, f)} />}
          {st.type === 'reflect' && <ReflectEditor st={st} exp={e} setStep={f => setStep(i, f)} />}
        </Card>
      ))}
      <div className="flex flex-wrap gap-2">
        <Btn kind="ghost" onClick={() => addStep('info')}>＋ 說明頁</Btn>
        <Btn kind="ghost" onClick={() => addStep('quiz')}>＋ 題目頁</Btn>
        <Btn kind="ghost" onClick={() => addStep('photo')}>＋ 照片上傳</Btn>
        <Btn kind="ghost" onClick={() => addStep('reflect')}>＋ 實驗推論</Btn>
        <Btn className="ml-auto" disabled={saving} onClick={save}>💾 儲存</Btn>
      </div>
    </div>
  );
}

function QuizEditor({ st, i, setStep }: { st: any; i: number; setStep: (f: (s: any) => any) => void }) {
  const { toast } = useUi();
  const ch = st.content.chart;
  const setQ = (j: number, f: (q: any) => void) => setStep(s => { f(s.questions[j]); return s; });
  const setCh = (f: (c: any) => void) => setStep(s => { f(s.content.chart); return s; });
  return <>
    <label className={label}>頁首說明（選填）</label>
    <textarea className={area} rows={2} value={st.content.intro} onChange={x => setStep(s => ({ ...s, content: { ...s.content, intro: x.target.value } }))} />
    <label className="mt-3 flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={!!ch} onChange={x => setStep(s => ({ ...s, content: { ...s.content, chart: x.target.checked ? blankChart() : null } }))} /> 附參考圖（折線圖）</label>
    {ch && (
      <div className="mt-2 rounded-xl bg-slate-50 p-3">
        <div className="grid gap-x-3 sm:grid-cols-2">
          <div><label className={label}>圖標題</label><Input value={ch.title} onChange={x => setCh(c => { c.title = x.target.value; })} /></div>
          <div><label className={label}>X 軸數值（逗號分隔）</label><NumsInput value={ch.x} onChange={v => setCh(c => { c.x = v; })} placeholder="0, 0.5, 1, 1.5, 2" /></div>
          <div><label className={label}>X 軸名稱</label><Input value={ch.xLabel} onChange={x => setCh(c => { c.xLabel = x.target.value; })} placeholder="加熱時間（分鐘）" /></div>
          <div><label className={label}>Y 軸名稱</label><Input value={ch.yLabel} onChange={x => setCh(c => { c.yLabel = x.target.value; })} placeholder="上升溫度（℃）" /></div>
        </div>
        <label className={label}>資料線（名稱／數值個數要和 X 軸一樣／顏色）</label>
        {ch.series.map((se: any, k: number) => (
          <div key={k} className="mb-2 flex min-w-0 gap-2">
            <Input className="shrink-0" style={{ width: "7rem" }} value={se.name} placeholder="名稱" onChange={x => setCh(c => { c.series[k].name = x.target.value; })} />
            <NumsInput value={se.values} onChange={v => setCh(c => { c.series[k].values = v; })} placeholder="0, 5, 10, 15, 20" />
            <input type="color" className="h-11 w-12 shrink-0 rounded" value={se.color || '#2563eb'} onChange={x => setCh(c => { c.series[k].color = x.target.value; })} />
            <Btn small kind="danger" onClick={() => setCh(c => { c.series.splice(k, 1); })}>✕</Btn>
          </div>
        ))}
        <Btn small kind="plain" onClick={() => setCh(c => { c.series.push({ name: '', values: [], color: '#dc2626' }); })}>＋ 資料線</Btn>
        {ch.x.length ? <LineChart cfg={ch} /> : <Muted className="mt-2">填好 X 軸數值後會顯示預覽</Muted>}
      </div>
    )}
    {st.questions.map((q: any, j: number) => (
      <div key={q.id || 'q' + j} className="mt-4 rounded-xl border border-line p-3">
        <div className="flex items-center justify-between"><b>第 {j + 1} 題</b>
          <Btn small kind="danger" onClick={() => (st.questions.length <= 1 ? toast('題目頁至少要有一題') : setStep(s => { s.questions.splice(j, 1); return s; }))}>刪除此題</Btn></div>
        <label className={label}>題目</label><textarea className={area} rows={2} value={q.stem} onChange={x => setQ(j, qq => { qq.stem = x.target.value; })} />
        <label className={label}>選項（點左邊圓圈設為正確答案）</label>
        {q.options.map((o: string, k: number) => (
          <div key={k} className="mb-2 flex items-center gap-2">
            <input type="radio" className="h-5 w-5 shrink-0" name={`ans_${i}_${j}`} checked={Number(q.answer) === k} onChange={() => setQ(j, qq => { qq.answer = k; })} />
            <span className="w-5 font-bold">{LETTERS[k]}.</span>
            <Input value={o} onChange={x => setQ(j, qq => { qq.options[k] = x.target.value; })} />
            {q.options.length > 2 && <Btn small kind="plain" onClick={() => setQ(j, qq => { qq.options.splice(k, 1); if (qq.answer === k) qq.answer = -1; else if (qq.answer > k) qq.answer--; })}>✕</Btn>}
          </div>
        ))}
        {q.options.length < 6 && <Btn small kind="plain" onClick={() => setQ(j, qq => { qq.options.push(''); })}>＋ 選項</Btn>}
        <div className="grid gap-x-3 sm:grid-cols-[1fr_8rem]">
          <div><label className={label}>解析（送出後顯示）</label><Input value={q.explanation} onChange={x => setQ(j, qq => { qq.explanation = x.target.value; })} /></div>
          <div><label className={label}>配分</label><Input type="number" min={0} step={0.5} value={q.points} onChange={x => setQ(j, qq => { qq.points = Number(x.target.value) || 0; })} /></div>
        </div>
      </div>
    ))}
    <Btn kind="ghost" className="mt-3" onClick={() => setStep(s => { s.questions.push(blankQuestion()); return s; })}>＋ 新增題目</Btn>
  </>;
}

/** 實驗推論：題目＋預測選項（可複選／單選、互斥選項），AI 回饋開關，AI 產生選項草稿 */
function ReflectEditor({ st, exp, setStep }: { st: any; exp: EditExp; setStep: (f: (s: any) => any) => void }) {
  const { toast, ask } = useUi();
  const [drafting, setDrafting] = useState(false);
  const c = st.content;
  const setC = (f: (c: any) => void) => setStep(s => { f(s.content); return s; });
  const draft = async () => {
    if (!await ask('請 AI 依這個實驗的說明、拍照提示與評分規準，重新產生推論題目和選項？會取代目前的題目（用 1 次 AI 額度）。', '產生')) return;
    setDrafting(true);
    try { const items = await call('reflectDraft', { exp }); setC(cc => { cc.items = items; }); toast('已產生草稿，請檢查後再儲存'); }
    catch (x) { toast(errMsg(x)); } finally { setDrafting(false); }
  };
  return <>
    <label className={label}>頁首說明（顯示給學生）</label>
    <textarea className={area} rows={2} value={c.intro} onChange={x => setC(cc => { cc.intro = x.target.value; })} />
    <label className="mt-3 flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={c.aiFeedback !== false} onChange={x => setC(cc => { cc.aiFeedback = x.target.checked; })} /> 學生可以按「請 AI 看看」（AI 對照他上傳的紀錄頁照片給回饋，每人最多 2 次）</label>
    <Muted className="mt-1">不計分。學生每題可勾選（可複選）也可自己寫；勾了「互斥」選項（如「無」「無法判斷」）就不能再勾別的。</Muted>
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <Btn small kind="plain" disabled={drafting} onClick={draft}>{drafting ? '🤖 AI 產生中，約 10～30 秒…' : '🤖 AI 產生選項草稿（用 1 次額度）'}</Btn>
      <span className="text-sm text-muted">依實驗說明、拍照提示與評分規準預測學生常見答案</span>
    </div>
    {c.items.map((it: any, j: number) => (
      <div key={it.id || 'r' + j} className="mt-4 rounded-xl border border-line p-3">
        <div className="flex flex-wrap items-center gap-2"><b>第 {j + 1} 題</b>
          <Select value={it.multi === false ? 'single' : 'multi'} onChange={v => setC(cc => { cc.items[j].multi = v === 'multi'; })} options={[{ value: 'multi', label: '可複選' }, { value: 'single', label: '單選' }]} />
          <Btn small kind="danger" className="ml-auto" onClick={() => (c.items.length <= 1 ? toast('至少要有一題') : setC(cc => { cc.items.splice(j, 1); }))}>刪除此題</Btn></div>
        <label className={label}>題目</label><Input value={it.prompt} onChange={x => setC(cc => { cc.items[j].prompt = x.target.value; })} />
        <label className={label}>預測選項（學生寫不出來時可以勾）</label>
        {it.options.map((o: any, k: number) => (
          <div key={k} className="mb-2 flex items-center gap-2">
            <Input value={o.text} onChange={x => setC(cc => { cc.items[j].options[k].text = x.target.value; })} />
            <label className="flex shrink-0 items-center gap-1 text-sm text-muted"><input type="checkbox" className="h-4 w-4" checked={!!o.exclusive} onChange={x => setC(cc => { cc.items[j].options[k].exclusive = x.target.checked; })} />互斥</label>
            <Btn small kind="plain" onClick={() => setC(cc => { cc.items[j].options.splice(k, 1); })}>✕</Btn>
          </div>
        ))}
        {it.options.length < 15 && <Btn small kind="plain" onClick={() => setC(cc => { cc.items[j].options.push({ text: '', exclusive: false }); })}>＋ 選項</Btn>}
      </div>
    ))}
    {c.items.length < 8 && <Btn kind="ghost" className="mt-3" onClick={() => setC(cc => { cc.items.push({ prompt: '', multi: true, options: [{ text: '無法判斷', exclusive: true }] }); })}>＋ 新增題目</Btn>}
  </>;
}

/** 數字清單輸入：打字時保留原文字，離開欄位才整理成數字 */
function NumsInput({ value, onChange, placeholder }: { value: number[]; onChange: (v: number[]) => void; placeholder?: string }) {
  const [text, setText] = useState((value || []).join(', '));
  return <Input className="min-w-0 flex-1" value={text} placeholder={placeholder} onChange={x => { setText(x.target.value); onChange(parseNums(x.target.value)); }} onBlur={() => setText((value || []).join(', '))} />;
}

function PhotoEditor({ st, setStep }: { st: any; setStep: (f: (s: any) => any) => void }) {
  const { toast, ask } = useUi();
  const c = st.content;
  const [trial, setTrial] = useState<{ preview: string; ai?: AiResult; error?: string } | null>(null);
  const [trying, setTrying] = useState(false);
  const setC = (f: (c: any) => void) => setStep(s => { f(s.content); return s; });
  const range = (a: number, b: number, unit: string) => Array.from({ length: b - a + 1 }, (_, k) => ({ value: String(a + k), label: `${a + k} ${unit}` }));
  const total = c.rubric.reduce((t: number, r: any) => t + (Number(r.points) || 0), 0);
  const loadDefault = async () => {
    if (c.rubric.some((r: any) => r.name) && !await ask('要用系統預設規準取代目前的評分項目嗎？', '取代')) return;
    try { const r = await call('defaultRubric'); setC(cc => { cc.rubric = r; }); } catch (x) { toast(errMsg(x)); }
  };
  const runTrial = async (f: File | undefined) => {
    if (!f) return;
    let img;
    try { img = await compressImage(f); } catch (x) { return toast(errMsg(x)); }
    setTrying(true);
    setTrial({ preview: img.preview });
    try { setTrial({ preview: img.preview, ai: await call('trialGrade', { content: c, images: [{ mime: img.mime, data: img.data }] }) }); }
    catch (x) { setTrial({ preview: img.preview, error: errMsg(x) }); }
    finally { setTrying(false); }
  };
  return <>
    <label className={label}>拍照提示（顯示給學生）</label>
    <textarea className={area} rows={2} value={c.prompt} onChange={x => setC(cc => { cc.prompt = x.target.value; })} />
    <div className="mt-3 flex flex-wrap gap-3">
      <Select label="照片張數" value={String(c.photoCount)} onChange={v => setC(cc => { cc.photoCount = Number(v); })} options={range(1, 3, '張')} />
      <Select label="批改後可重新上傳" value={String(c.maxRetries)} onChange={v => setC(cc => { cc.maxRetries = Number(v); })} options={range(0, 3, '次')} />
      <Select label="批改方式" value={c.gradingMode} onChange={v => setC(cc => { cc.gradingMode = v; })} options={Object.entries(MODE_TEXT).map(([value, l]) => ({ value, label: l }))} />
    </div>
    {c.gradingMode !== 'manual' && (
      <div className="mt-2 grid gap-x-3 sm:grid-cols-[12rem_1fr]">
        <div><label className={label}>寬鬆度（給 AI 的標準）</label><Select value={c.strictness} onChange={v => setC(cc => { cc.strictness = v; })} options={Object.entries(STRICT_TEXT).map(([value, l]) => ({ value, label: l }))} /></div>
        <div><label className={label}>標準答案數據（選填，給 AI 比對，學生看不到）</label><textarea className={area} rows={2} value={c.referenceData} placeholder="例：水 0,5,10,15,20℃；甘油 0,9,18,27,35℃" onChange={x => setC(cc => { cc.referenceData = x.target.value; })} /></div>
      </div>
    )}
    <label className={label}>評分規準（每項結果：正確／需修正／無法判讀；選「正確」才得分）</label>
    <div className="hidden gap-2 px-1 text-xs text-muted sm:grid sm:grid-cols-[12rem_1fr_5rem_2.5rem]"><span>項目名稱</span><span>檢查內容（給老師／AI 看）</span><span>配分</span><span /></div>
    {c.rubric.map((r: any, k: number) => (
      <div key={k} className="mb-2 grid gap-2 rounded-xl bg-slate-50 p-2 sm:grid-cols-[12rem_1fr_5rem_2.5rem] sm:bg-transparent sm:p-0">
        <Input value={r.name} placeholder="紀錄 1 表格" onChange={x => setC(cc => { cc.rubric[k].name = x.target.value; })} />
        <Input value={r.check} placeholder="表格完整、ΔT＝T−T₀ 計算正確" onChange={x => setC(cc => { cc.rubric[k].check = x.target.value; })} />
        <Input type="number" min={0} step={0.5} value={r.points} onChange={x => setC(cc => { cc.rubric[k].points = Number(x.target.value) || 0; })} />
        <Btn small kind="danger" disabled={c.rubric.length <= 1} onClick={() => setC(cc => { cc.rubric.splice(k, 1); })}>✕</Btn>
      </div>
    ))}
    <div className="flex flex-wrap items-center gap-2">
      <Btn small kind="plain" onClick={() => setC(cc => { cc.rubric.push(blankRubric()); })}>＋ 評分項目</Btn>
      <Btn small kind="plain" onClick={loadDefault}>📋 載入系統預設規準</Btn>
      <span className="text-sm text-muted">滿分 {total} 分</span>
    </div>
    {c.gradingMode !== 'manual' && (
      <div className="mt-4 rounded-xl bg-blue-50/60 p-3">
        <b>🧪 試批</b> <span className="text-sm text-muted">用一張範例照片看 AI 會怎麼判（用目前畫面上的設定，不必先存檔；會用掉 1 次 AI 額度）</span>
        <label className={cx('mt-2 inline-flex min-h-9 cursor-pointer items-center rounded-xl bg-white px-3 text-sm font-medium shadow-sm', trying && 'pointer-events-none opacity-50')}>
          📷 {trying ? 'AI 試批中，約 10～40 秒…' : '選範例照片並試批'}
          <input type="file" accept="image/*" className="hidden" onChange={x => { runTrial(x.target.files?.[0]); x.target.value = ''; }} />
        </label>
        {trial && <div className="mt-3">
          <img src={trial.preview} alt="範例照片" className="max-h-56 rounded-lg" />
          {trial.error && <div className="mt-2 rounded-xl bg-slate-100 p-3">試批失敗：{trial.error}</div>}
          {trial.ai && <><AiBox ai={trial.ai} /><GradeBox g={{ items: trial.ai.items || [], score: trial.ai.score || 0, max: trial.ai.max || 0, comment: trial.ai.overall || '', gradedBy: 'AI' }} /></>}
        </div>}
      </div>
    )}
  </>;
}
