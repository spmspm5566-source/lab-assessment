// 實驗編輯器：基本資料、開放時段、指派班級、步驟（說明頁／數據紀錄／題目頁＋參考圖／照片上傳＋評分規準＋AI 試批／實驗推論＋選項）
import { useEffect, useId, useState } from 'react';
import { call, compressImage } from '../api.ts';
import { Btn, Card, Input, Muted, Select, cx, errMsg, useLoad, useUi } from '../ui.tsx';
import { AiBox, GradeBox, LETTERS, LineChart, MODE_TEXT, STRICT_TEXT, type AiResult } from '../lab.tsx';
import { blankQuestion } from './Teacher.tsx';
import { PALETTE } from '../charts.tsx';
import { Flow, Pic, PIC_OPTIONS, TOOL_OPTIONS } from '../pics.tsx';

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface EditExp {
  expId?: string; title: string; tag: string; description: string; status: string; unlockMode: string; openFrom: string; openTo: string;
  classes: string[]; config: any; steps: any[]; hasAttempts?: boolean;
}

const STEP_NAME: Record<string, string> = { info: '📄 說明頁', prelab: '✅ 課前檢核', data: '📊 數據紀錄', quiz: '📝 題目頁', photo: '📷 照片上傳', reflect: '🧠 實驗推論', diagnose: '🩺 AI 老師診斷' };
const blankRubric = () => ({ name: '', check: '', points: 1 });
const blankPhoto = () => ({ type: 'photo', title: '拍照上傳紀錄', content: { prompt: '請把整張紀錄頁拍清楚：資料直的長就直拍，橫的寬就橫拍；字要清楚、不要反光。', photoCount: 1, maxRetries: 1, gradingMode: 'manual', strictness: 'normal', referenceData: '', rubric: [blankRubric()] } });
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
/** 新的課前檢核：四個面向的題目骨架，老師填答案；或按「AI 產生題目草稿」 */
const blankPrelab = () => ({ type: 'prelab', title: '課前檢核', content: {
  intro: '開始實驗前，先確認你知道這個實驗要做什麼。全部答對才算通過，可以一直重答；同組的人都通過後，才能開始做實驗。',
  remindAfter: 3, aiFill: true, questions: [
    { kind: 'single', stem: '這個實驗主要想探討什麼？', options: ['', '', '', ''], answer: -1, hint: '看看實驗名稱和注意事項。' },
    { kind: 'fill', stem: '這個實驗的操縱變因（刻意改變的條件）是＿＿＿＿。', accepts: [''], hint: '' },
    { kind: 'fill', stem: '這個實驗的應變變因（要測量、會跟著改變的結果）是＿＿＿＿。', accepts: [''], hint: '' },
    { kind: 'order', stem: '請把實驗步驟排成正確的順序。', items: [{ text: '' }, { text: '' }, { text: '' }, { text: '' }], hint: '' },
    { kind: 'single', stem: '這個實驗要記錄什麼數據？', options: ['', '', '', ''], answer: -1, hint: '看注意事項的紀錄方式。' },
  ] } });
const blankDiagnose = () => ({ type: 'diagnose', title: 'AI 老師診斷', content: { intro: '請 AI 老師看看你的數據、紀錄和關係圖：哪裡做得正確、哪些點比較可疑、可能是什麼原因。做實驗有誤差很正常，重點是找出原因，不是把數字改漂亮。' } });
const blankPQ = (kind: string) => kind === 'single' ? { kind, stem: '', options: ['', '', '', ''], answer: -1, hint: '' }
  : kind === 'fill' ? { kind, stem: '', accepts: [''], hint: '' }
  : kind === 'equip' ? { kind, stem: '做這個實驗需要哪些器材？把需要的全部選起來。', items: [], hint: '' }
  : kind === 'mix' ? { kind, stem: '每個容器各要放什麼？放多少？', items: [], cups: [{ name: '燒杯一', item: -1, amount: '', unit: 'g' }], swap: true, hint: '' } : { kind, stem: '', items: [{ text: '' }, { text: '' }, { text: '' }], hint: '' };
const blankChart = () => ({ title: '', xLabel: '', yLabel: '', x: [0, 1, 2, 3, 4], series: [{ name: '', values: [null, null, null, null, null], color: PALETTE[0] }] });
const blankData = () => ({ type: 'data', title: '數據紀錄', content: { delta: false, deltaLabel: '',
  intro: '把實驗量到的數據填進表格，下方會馬上畫出折線圖和趨勢圖。每一格都填完才能前往下一步。',
  xLabel: '時間（秒）', yLabel: '溫度（℃）', x: [0, 30, 60, 90, 120, 150], series: [{ name: '', color: PALETTE[0] }], allowCustomX: false } });
/** 常用軸名稱（下拉選，也可以自己打） */
const AXIS_NAMES = ['時間（秒）', '時間（分鐘）', '加熱時間（秒）', '加熱時間（分鐘）', '溫度（℃）', '上升溫度（℃）', '質量（g）', '體積（mL）', '長度（cm）',
  '伸長量（cm）', '距離（m）', '速率（m/s）', '拉力（gw）', '電壓（V）', '電流（A）', '濃度（%）', '高度（cm）', '次數（次）'];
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
  const addStep = (type: string) => type === 'diagnose' && !e.steps.some(s => s.type === 'data') ? toast('要先有「數據紀錄」步驟，AI 老師才有數據可以看') : (type === 'prelab' && e.steps.some(s => s.type === 'prelab')) ? toast('課前檢核每個實驗只能有一個') : setE(v => {
    const n = v.steps.filter(s => s.type === type).length + 1;
    if (type === 'prelab') { const k = v.steps.findIndex(s => s.type !== 'info'); const steps = [...v.steps]; steps.splice(k < 0 ? steps.length : k, 0, blankPrelab()); return { ...v, steps }; }
    if (type === 'diagnose') {
      // 放在還沒有診斷的數據紀錄後面：有手繪圖就排在手繪圖之後
      const steps = [...v.steps], d = steps.findLastIndex(s => s.type === 'data'), g = steps.findLastIndex(s => s.type === 'photo' && s.content.compare);
      steps.splice(Math.max(d, g) + 1, 0, blankDiagnose());
      return { ...v, steps };
    }
    const st = type === 'info' ? { type: 'info', title: '說明', content: { text: '' } } : type === 'photo' ? blankPhoto() : type === 'reflect' ? blankReflect() : type === 'data' ? blankData()
      : { type: 'quiz', title: `題目（第 ${n} 頁）`, content: { intro: '', chart: null }, questions: [blankQuestion()] };
    return { ...v, steps: [...v.steps, st] };
  });
  const save = async () => {
    const num = (v: unknown) => typeof v === 'number' && isFinite(v);
    for (const st of e.steps) {
      const ch = st.content?.chart;
      if (ch && (!ch.x.every(num) || ch.series.some((s: any) => ch.x.some((_: unknown, i: number) => !num(s.values[i]))))) return toast(`「${st.title}」的參考圖還有空格或不是數字的值`);
      if (st.type === 'info' && st.content.cards?.some((c: any) => !c.text.trim())) return toast(`「${st.title}」的流程圖有一格沒寫說明`);
      if (st.type === 'photo' && st.content.compare && !e.steps.slice(0, e.steps.indexOf(st)).some(s => s.type === 'data')) return toast(`「${st.title}」是手繪關係圖，前面要有「數據紀錄」步驟`);
      if (st.type === 'diagnose' && !e.steps.slice(0, e.steps.indexOf(st)).some(s => s.type === 'data')) return toast(`「${st.title}」要放在「數據紀錄」後面`);
      if (st.type === 'data' && !st.content.x.every(num)) return toast(`「${st.title}」的 X 軸還有空格`);
      if (st.type === 'data' && st.content.series.some((s: any) => !s.name.trim())) return toast(`「${st.title}」有資料線沒寫名稱`);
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
        <Card key={st.id || 'new' + i} className={cx('border-l-4', st.type === 'info' ? 'border-amber-400' : st.type === 'quiz' ? 'border-blue-400' : st.type === 'reflect' ? 'border-purple-400' : st.type === 'diagnose' ? 'border-teal-500' : st.type === 'prelab' ? 'border-rose-400' : st.type === 'data' ? 'border-sky-400' : 'border-green-500')}
          title={`步驟 ${i}｜${STEP_NAME[st.type]}`}
          right={<div className="flex gap-1">
            <Btn small kind="plain" disabled={i === 0} onClick={() => move(i, -1)}>↑</Btn>
            <Btn small kind="plain" disabled={i === e.steps.length - 1} onClick={() => move(i, 1)}>↓</Btn>
            <Btn small kind="danger" onClick={async () => { if (await ask(`確定刪除「${st.title || '步驟 ' + i}」？`, '刪除', true)) setE(v => ({ ...v, steps: v.steps.filter((_, k) => k !== i) })); }}>刪除</Btn>
          </div>}>
          <label className={label}>標題</label><Input value={st.title} onChange={x => setStep(i, s => ({ ...s, title: x.target.value }))} />
          {st.type === 'info' && <InfoEditor st={st} setStep={f => setStep(i, f)} />}
          {st.type === 'quiz' && <QuizEditor st={st} i={i} setStep={f => setStep(i, f)} />}
          {st.type === 'photo' && <PhotoEditor st={st} setStep={f => setStep(i, f)} />}
          {st.type === 'data' && <DataEditor st={st} setStep={f => setStep(i, f)} />}
          {st.type === 'diagnose' && <>
            <label className={label}>頁首說明（顯示給學生）</label>
            <textarea className={area} rows={3} value={st.content.intro} onChange={x => setStep(i, s => ({ ...s, content: { ...s.content, intro: x.target.value } }))} />
            <HintSwitch on={st.content.hints !== false} where="寫說明的兩格" set={v => setStep(i, s => ({ ...s, content: { ...s.content, hints: v } }))} />
            <Muted className="mt-1">不計分。放在「數據紀錄」和手繪圖後面。系統先用趨勢線找出可疑的點，AI 老師說明哪裡正確、可能的原因。有可疑點時學生要三選一：更正抄錯或算錯的數字、重做實驗、時間不夠寫說明（必填）；最多診斷 3 次（每次用 1 次 AI 額度）。學生上傳手繪圖後數據就鎖住，要寫原因才能改，每一版數據都會留給你看（實驗清單的「🩺 診斷」）。數據紀錄設成整組交時，診斷也是整組一份。</Muted>
          </>}
          {st.type === 'reflect' && <ReflectEditor st={st} exp={e} setStep={f => setStep(i, f)} />}
          {st.type === 'prelab' && <PrelabEditor st={st} i={i} exp={e} setStep={f => setStep(i, f)} />}
        </Card>
      ))}
      <div className="flex flex-wrap gap-2">
        <Btn kind="ghost" onClick={() => addStep('info')}>＋ 說明頁</Btn>
        <Btn kind="ghost" onClick={() => addStep('prelab')}>＋ 課前檢核</Btn>
        <Btn kind="ghost" onClick={() => addStep('data')}>＋ 數據紀錄</Btn>
        <Btn kind="ghost" onClick={() => addStep('quiz')}>＋ 題目頁</Btn>
        <Btn kind="ghost" onClick={() => addStep('photo')}>＋ 照片上傳</Btn>
        <Btn kind="ghost" onClick={() => addStep('diagnose')}>＋ AI 老師診斷</Btn>
        <Btn kind="ghost" onClick={() => addStep('reflect')}>＋ 實驗推論</Btn>
        <Btn className="ml-auto" disabled={saving} onClick={save}>💾 儲存</Btn>
      </div>
    </div>
  );
}

/** 說明頁：文字＋流程圖（一格一個步驟，可選內建裝置圖） */
function InfoEditor({ st, setStep }: { st: any; setStep: (f: (s: any) => any) => void }) {
  const cards: any[] = st.content.cards || [];
  const [preview, setPreview] = useState(false);
  const setCards = (f: (c: any[]) => void) => setStep(s => { s.content.cards ||= []; f(s.content.cards); return s; });
  return <>
    <label className={label}>內容（學生需勾選「我已閱讀」）</label>
    <textarea className={area} rows={cards.length ? 5 : 9} value={st.content.text} onChange={x => setStep(s => ({ ...s, content: { ...s.content, text: x.target.value } }))} />
    <label className={label}>實驗流程圖（選填，一格一個步驟，顯示在文字下方）</label>
    {cards.map((c, k) => (
      <div key={k} className="mb-2 flex flex-wrap items-start gap-3 rounded-xl bg-slate-50 p-3 sm:flex-nowrap">
        <div className="w-36 shrink-0"><b>第 {k + 1} 格</b>
          <Select value={c.pic || ''} onChange={v => setCards(cc => { cc[k].pic = v; })} options={PIC_OPTIONS} />
          <Pic id={c.pic} className="mt-1 w-full rounded-lg bg-white" />
        </div>
        <div className="min-w-0 flex-1 basis-60">
          <textarea className={area} rows={2} value={c.text} placeholder="這一步要做什麼" onChange={x => setCards(cc => { cc[k].text = x.target.value; })} />
          <Input className="mt-1" value={c.note || ''} placeholder="⚠️ 提醒（選填）" onChange={x => setCards(cc => { cc[k].note = x.target.value; })} />
          <div className="mt-2 flex gap-1">
            <Btn small kind="plain" disabled={k === 0} onClick={() => setCards(cc => { cc.splice(k - 1, 0, cc.splice(k, 1)[0]); })}>↑</Btn>
            <Btn small kind="plain" disabled={k === cards.length - 1} onClick={() => setCards(cc => { cc.splice(k + 1, 0, cc.splice(k, 1)[0]); })}>↓</Btn>
            <Btn small kind="danger" onClick={() => setCards(cc => { cc.splice(k, 1); })}>刪除</Btn>
          </div>
        </div>
      </div>
    ))}
    <div className="flex flex-wrap gap-2">
      {cards.length < 12 && <Btn small kind="plain" onClick={() => setCards(cc => { cc.push({ pic: '', text: '', note: '' }); })}>＋ 流程圖一格</Btn>}
      {cards.length > 0 && <Btn small kind="plain" onClick={() => setPreview(v => !v)}>{preview ? '收起預覽' : '👀 預覽學生看到的流程圖'}</Btn>}
    </div>
    {preview && cards.length > 0 && <Flow cards={cards} />}
  </>;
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
        <label className={label}>圖標題</label><Input value={ch.title} onChange={x => setCh(c => { c.title = x.target.value; })} placeholder="加熱時間與上升溫度" />
        <ChartEditor cfg={ch} setCfg={setCh} withValues />
        {ch.x.length ? <LineChart cfg={ch} /> : null}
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
    <HintSwitch on={c.hints !== false} where="每一題" set={v => setC(cc => { cc.hints = v; })} />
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

/** 課前檢核：選擇／填空（多個可接受答案）／排序（依正確順序輸入），每題答錯提示；AI 產生題目草稿 */
function PrelabEditor({ st, i, exp, setStep }: { st: any; i: number; exp: EditExp; setStep: (f: (s: any) => any) => void }) {
  const { toast, ask } = useUi();
  const [drafting, setDrafting] = useState(false);
  const c = st.content;
  const setC = (f: (c: any) => void) => setStep(s => { f(s.content); return s; });
  const setQ = (j: number, f: (q: any) => void) => setC(cc => { f(cc.questions[j]); });
  const draft = async () => {
    const isPic = (q: any) => q.kind === 'equip' || q.kind === 'mix' || (q.kind === 'order' && q.items.some((o: any) => o.pic));
    const words = c.questions.filter((q: any) => !isPic(q));
    if (!words.length) return toast('AI 只能出文字題，圖形題要自己設定');
    const plan = KIND.map(k => [k.label, words.filter((q: any) => q.kind === k.value).length] as const).filter(x => x[1]).map(x => `${x[0]} ${x[1]} 題`).join('、');
    if (!await ask(`請 AI 照下面每一題目前的題型重新出題（${plan}）？會取代這些題目的內容${words.length < c.questions.length ? '，圖形題保持不變' : ''}（用 1 次 AI 額度）。`, '產生')) return;
    setDrafting(true);
    try {
      const qs = await call<any[]>('prelabDraft', { exp });
      const kept = qs.map((q, k) => (q.kept === true ? k + 1 : 0)).filter(Boolean);
      setC(cc => { qs.forEach(q => { delete q.kept; }); cc.questions = qs; });
      toast(kept.length ? `第 ${kept.join('、')} 題 AI 沒出好，保留原本的；其他題已更新，請檢查後再儲存` : '已產生草稿，請檢查答案後再儲存');
    }
    catch (x) { toast(errMsg(x)); } finally { setDrafting(false); }
  };
  const KIND = [{ value: 'single', label: '單選' }, { value: 'fill', label: '填空' }, { value: 'order', label: '排序' }, { value: 'equip', label: '選器材' }, { value: 'mix', label: '配物質與用量' }];
  return <>
    <Muted className="mt-1">學生全部答對才通過（可一直重答，答錯會標出錯題和提示，重答時題目與選項重新打亂）；同組的人都通過，後面的步驟才會解鎖。不計分。實驗「開放」但還沒到開放時間時，學生也可以先做。老師在實驗清單的「👥 課前檢核」監看、核可、標缺席。</Muted>
    <label className={label}>頁首說明（顯示給學生）</label>
    <textarea className={area} rows={2} value={c.intro} onChange={x => setC(cc => { cc.intro = x.target.value; })} />
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
      <label className="flex items-center gap-2">重答超過 <Input type="number" min={1} max={20} className="w-20" value={c.remindAfter} onChange={x => setC(cc => { cc.remindAfter = Number(x.target.value) || 3; })} /> 次還沒過，在監看頁提醒我</label>
      <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={c.aiFill !== false} onChange={x => setC(cc => { cc.aiFill = x.target.checked; })} /> 填空答案比對不到時請 AI 判斷意思是否相同</label>
    </div>
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <Btn small kind="plain" disabled={drafting} onClick={draft}>{drafting ? '🤖 AI 產生中，約 10～30 秒…' : '🤖 AI 產生題目草稿（用 1 次額度）'}</Btn>
      <span className="text-sm text-muted">AI 會照下面每一題的題型和題數出題；想換題型，先改該題的選單（例如填空改單選）再按。圖形題（選器材、配物質、有圖的排序）不會動</span>
    </div>
    {c.questions.map((q: any, j: number) => (
      <div key={q.id || 'p' + j} className="mt-4 rounded-xl border border-line p-3">
        <div className="flex flex-wrap items-center gap-2"><b>第 {j + 1} 題</b>
          <Select value={q.kind} onChange={v => setC(cc => { cc.questions[j] = { ...blankPQ(v), ...(q.stem ? { stem: q.stem } : {}), hint: q.hint }; })} options={KIND} />
          <Btn small kind="danger" className="ml-auto" onClick={() => (c.questions.length <= 1 ? toast('至少要有一題') : setC(cc => { cc.questions.splice(j, 1); }))}>刪除此題</Btn></div>
        <label className={label}>題目{q.kind === 'fill' && '（空格用「＿＿＿＿」表示）'}</label>
        <textarea className={area} rows={2} value={q.stem} onChange={x => setQ(j, qq => { qq.stem = x.target.value; })} />
        {q.kind === 'single' && <>
          <label className={label}>選項（點左邊圓圈設為正確答案）</label>
          {q.options.map((o: string, k: number) => (
            <div key={k} className="mb-2 flex items-center gap-2">
              <input type="radio" className="h-5 w-5 shrink-0" name={`pre_${i}_${j}`} checked={Number(q.answer) === k} onChange={() => setQ(j, qq => { qq.answer = k; })} />
              <span className="w-5 font-bold">{LETTERS[k]}.</span>
              <Input value={o} onChange={x => setQ(j, qq => { qq.options[k] = x.target.value; })} />
              {q.options.length > 2 && <Btn small kind="plain" onClick={() => setQ(j, qq => { qq.options.splice(k, 1); if (qq.answer === k) qq.answer = -1; else if (qq.answer > k) qq.answer--; })}>✕</Btn>}
            </div>
          ))}
          {q.options.length < 6 && <Btn small kind="plain" onClick={() => setQ(j, qq => { qq.options.push(''); })}>＋ 選項</Btn>}
        </>}
        {q.kind === 'fill' && <>
          <label className={label}>可接受的答案（一行一個；比對時忽略空白、全半形與標點）</label>
          <textarea className={area} rows={3} value={(q.accepts || []).join('\n')} placeholder={'物質種類\n液體種類'} onChange={x => setQ(j, qq => { qq.accepts = x.target.value.split('\n'); })} />
        </>}
        {q.kind === 'order' && <>
          <label className={label}>項目（照「正確順序」由上往下排；學生看到的會打亂）</label>
          {q.items.map((o: any, k: number) => (
            <div key={o.id || k} className="mb-2 flex flex-wrap items-center gap-2 sm:flex-nowrap">
              <span className="w-6 text-right font-bold">{k + 1}.</span>
              <Pic id={o.pic || ''} className="w-14 shrink-0" />
              <div className="w-32 shrink-0"><Select className="w-full" value={o.pic || ''} onChange={v => setQ(j, qq => { qq.items[k].pic = v; })} options={PIC_OPTIONS} /></div>
              <div className="min-w-40 flex-1"><Input value={o.text} onChange={x => setQ(j, qq => { qq.items[k].text = x.target.value; })} /></div>
              <Btn small kind="plain" disabled={k === 0} onClick={() => setQ(j, qq => { qq.items.splice(k - 1, 0, qq.items.splice(k, 1)[0]); })}>↑</Btn>
              <Btn small kind="plain" disabled={k === q.items.length - 1} onClick={() => setQ(j, qq => { qq.items.splice(k + 1, 0, qq.items.splice(k, 1)[0]); })}>↓</Btn>
              {q.items.length > 3 && <Btn small kind="plain" onClick={() => setQ(j, qq => { qq.items.splice(k, 1); })}>✕</Btn>}
            </div>
          ))}
          {q.items.length < 8 && <Btn small kind="plain" onClick={() => setQ(j, qq => { qq.items.push({ text: '' }); })}>＋ 項目</Btn>}
        </>}
        {(q.kind === 'equip' || q.kind === 'mix') && <CardsEditor q={q} set={f => setQ(j, f)} />}
        {q.kind === 'mix' && <CupsEditor q={q} set={f => setQ(j, f)} />}
        <label className={label}>答錯時的提示（不要直接給答案，選填）</label>
        <Input value={q.hint || ''} onChange={x => setQ(j, qq => { qq.hint = x.target.value; })} placeholder="看看注意事項的「實驗流程」" />
      </div>
    ))}
    {c.questions.length < 20 && <div className="mt-3 flex flex-wrap gap-2">
      {KIND.map(k => <Btn key={k.value} kind="ghost" onClick={() => setC(cc => { cc.questions.push(blankPQ(k.value)); })}>＋ {k.label}題</Btn>)}
    </div>}
  </>;
}

/** 圖卡清單（選器材的器材、配物質的物質）：從圖庫加或自己打名稱 */
function CardsEditor({ q, set }: { q: any; set: (f: (q: any) => void) => void }) {
  const equip = q.kind === 'equip', what = equip ? '器材' : '物質', max = equip ? 20 : 8;
  const add = (o: object) => set(qq => { if (qq.items.length < max) qq.items.push({ ...o, ...(equip ? { need: true } : {}) }); });
  // 容器用索引記物質，刪掉一個後面的要往前移
  const remove = (k: number) => set(qq => { qq.items.splice(k, 1); (qq.cups || []).forEach((c: any) => { if (c.item === k) c.item = -1; else if (c.item > k) c.item--; }); });
  return <>
    <label className={label}>{equip ? '器材（勾「需要」的是答案，也要放幾樣不需要的）' : '可以選的物質（也放幾種不需要的）'}</label>
    <div className="grid gap-2 sm:grid-cols-2">
      {q.items.map((o: any, k: number) => (
        <div key={o.id || k} className="flex items-center gap-2 rounded-xl bg-slate-50 p-2">
          <div className="w-14 shrink-0"><Pic id={o.pic || ''} className="w-full rounded bg-white" /></div>
          <Input value={o.text} placeholder="名稱" onChange={x => set(qq => { qq.items[k].text = x.target.value; })} />
          {equip && <label className="flex shrink-0 items-center gap-1 text-sm"><input type="checkbox" className="h-5 w-5" checked={!!o.need} onChange={x => set(qq => { qq.items[k].need = x.target.checked; })} /> 需要</label>}
          <Btn small kind="plain" aria-label={'刪除' + (o.text || what)} onClick={() => remove(k)}>✕</Btn>
        </div>
      ))}
    </div>
    {q.items.length < max && <div className="mt-2 flex flex-wrap items-center gap-2">
      <Select value="" onChange={v => { const t = TOOL_OPTIONS.find(p => p.value === v); if (t) add({ pic: v, text: t.label }); }}
        options={[{ value: '', label: `＋ 從圖庫加${what}…` }, ...TOOL_OPTIONS.filter(p => !q.items.some((o: any) => o.pic === p.value))]} />
      <Btn small kind="plain" onClick={() => add({ pic: '', text: '' })}>＋ 自己打名稱（沒有圖）</Btn>
    </div>}
  </>;
}

/** 配物質的答案：每個容器放什麼、多少、什麼單位 */
function CupsEditor({ q, set }: { q: any; set: (f: (q: any) => void) => void }) {
  return <>
    <label className={label}>正確答案（每個容器放什麼、放多少）</label>
    {q.cups.map((c: any, k: number) => (
      <div key={k} className="mb-2 flex flex-wrap items-center gap-2">
        <div className="w-28 shrink-0"><Input aria-label="容器名稱" value={c.name} placeholder="燒杯一" onChange={x => set(qq => { qq.cups[k].name = x.target.value; })} /></div>
        <Select value={String(c.item)} onChange={v => set(qq => { qq.cups[k].item = Number(v); })} options={[{ value: '-1', label: '選物質…' }, ...q.items.map((o: any, i: number) => ({ value: String(i), label: o.text || `第 ${i + 1} 種` }))]} />
        <div className="w-24 shrink-0"><Input aria-label="用量" inputMode="decimal" value={c.amount} placeholder="用量" onChange={x => set(qq => { qq.cups[k].amount = x.target.value; })} /></div>
        <Select value={c.unit} onChange={v => set(qq => { qq.cups[k].unit = v; })} options={['g', 'mL'].map(u => ({ value: u, label: u }))} />
        {q.cups.length > 1 && <Btn small kind="plain" aria-label={'刪除' + (c.name || '容器')} onClick={() => set(qq => { qq.cups.splice(k, 1); })}>✕</Btn>}
      </div>
    ))}
    {q.cups.length < 4 && <Btn small kind="plain" onClick={() => set(qq => { qq.cups.push({ name: '燒杯' + '一二三四'[qq.cups.length], item: -1, amount: '', unit: 'g' }); })}>＋ 容器</Btn>}
    {q.cups.length > 1 && <label className="mt-2 flex items-center gap-2"><input type="checkbox" className="h-5 w-5 shrink-0" checked={q.swap !== false} onChange={x => set(qq => { qq.swap = x.target.checked; })} /> 容器對調也算對（例如燒杯一、二的內容互換）</label>}
  </>;
}

/** 數字格：打字時保留原文字（可打「2.」「-」），空白＝null */
function NumCell({ value, onChange, className, ariaLabel }: { value: number | null | undefined; onChange: (v: number | null) => void; className?: string; ariaLabel?: string }) {
  const show = (v: number | null | undefined) => (typeof v === 'number' && isFinite(v) ? String(v) : '');
  const [text, setText] = useState(show(value));
  // 外部改了值（產生 X 軸、互換、刪欄）就跟著更新
  useEffect(() => { setText(t => (t.trim() !== '' && Number(t) === value) || (t.trim() === '' && (value === null || value === undefined)) ? t : show(value)); }, [value]);
  const bad = text.trim() !== '' && !isFinite(Number(text));
  return <input inputMode="decimal" aria-label={ariaLabel} value={text}
    className={cx('h-10 w-[4.5rem] rounded-lg border bg-white px-1 text-center', bad ? 'border-red-400 bg-red-50' : 'border-slate-300', className)}
    onChange={x => { const t = x.target.value; setText(t); onChange(t.trim() === '' || !isFinite(Number(t)) ? null : Number(t)); }} />;
}

/**
 * 圖表設定（題目頁參考圖、數據紀錄共用）：軸名稱（常用下拉＋自訂、X／Y 互換）、X 軸快速產生、
 * 資料線對應表格（列＝資料線、欄＝X 軸各點；withValues＝老師自己填數值，否則只設名稱與顏色、由學生填）。
 */
function ChartEditor({ cfg, setCfg, withValues }: { cfg: any; setCfg: (f: (c: any) => void) => void; withValues: boolean }) {
  const listId = useId();
  const [gen, setGen] = useState({ start: '0', step: '30', count: '6' });
  const n = cfg.x.length;
  const resize = (c: any, len: number) => { if (withValues) c.series.forEach((s: any) => { s.values = Array.from({ length: len }, (_, i) => s.values[i] ?? null); }); };
  const generate = () => {
    const a = Number(gen.start), d = Number(gen.step), k = Math.round(Number(gen.count));
    if (![a, d].every(isFinite) || !(k >= 2 && k <= 30)) return;
    setCfg(c => { c.x = Array.from({ length: k }, (_, i) => Math.round((a + d * i) * 1e6) / 1e6); resize(c, k); });
  };
  const th = 'px-1 text-xs font-medium text-muted';
  return <>
    <datalist id={listId}>{AXIS_NAMES.map(a => <option key={a} value={a} />)}</datalist>
    <div className="mt-2 grid items-end gap-2 sm:grid-cols-[1fr_auto_1fr]">
      <div><label className={label}>X 軸名稱（單位寫在括號裡）</label><Input list={listId} value={cfg.xLabel} placeholder="點一下選常用名稱，或自己打" onChange={x => setCfg(c => { c.xLabel = x.target.value; })} /></div>
      <Btn small kind="plain" className="mb-1" title="X、Y 軸名稱互換" onClick={() => setCfg(c => { [c.xLabel, c.yLabel] = [c.yLabel, c.xLabel]; })}>⇄ 互換</Btn>
      <div><label className={label}>Y 軸名稱（單位寫在括號裡）</label><Input list={listId} value={cfg.yLabel} placeholder="點一下選常用名稱，或自己打" onChange={x => setCfg(c => { c.yLabel = x.target.value; })} /></div>
    </div>
    <div className="mt-3 flex flex-wrap items-end gap-2 rounded-xl bg-white p-2">
      <span className="self-center text-sm font-medium text-muted">X 軸快速產生：</span>
      {([['start', '起點'], ['step', '間隔'], ['count', '個數']] as const).map(([k, l]) => (
        <label key={k} className="flex items-center gap-1 text-sm">{l}<input inputMode="decimal" className="h-10 w-16 rounded-lg border border-slate-300 px-1 text-center" value={gen[k]} onChange={x => setGen(g => ({ ...g, [k]: x.target.value }))} /></label>
      ))}
      <Btn small kind="ghost" onClick={generate}>產生</Btn>
      <span className="self-center text-xs text-muted">例：起點 0、間隔 30、個數 6 → 0, 30, 60, 90, 120, 150</span>
    </div>
    <label className={label}>資料線{withValues ? '（每一格填數值）' : '（學生在表格填數值；這裡只設名稱與顏色）'}</label>
    <div className="overflow-x-auto rounded-xl bg-white p-1">
      <table className="border-separate border-spacing-1">
        <thead>
          <tr>
            <th className={th}>名稱（圖例）</th><th className={th}>顏色</th>
            {cfg.x.map((v: number, i: number) => <th key={i}><NumCell value={v} ariaLabel={`X 第 ${i + 1} 個`} className="font-bold" onChange={nv => setCfg(c => { c.x[i] = nv; })} /></th>)}
            <th className="whitespace-nowrap text-left">
              <Btn small kind="plain" disabled={n >= 30} title="多一個 X 點" onClick={() => setCfg(c => { const last = c.x[n - 1], prev = c.x[n - 2]; c.x.push(typeof last === 'number' && typeof prev === 'number' ? last + (last - prev) : null); resize(c, n + 1); })}>＋</Btn>
              <Btn small kind="plain" disabled={n <= 2} title="少一個 X 點" onClick={() => setCfg(c => { c.x.pop(); resize(c, n - 1); })}>－</Btn>
            </th>
          </tr>
          <tr><td colSpan={2} className={th}>↑ X 軸各點（{cfg.xLabel || 'X'}）</td></tr>
        </thead>
        <tbody>
          {cfg.series.map((se: any, k: number) => (
            <tr key={k}>
              <td><Input className="!min-h-10 w-28" value={se.name} placeholder={'第 ' + (k + 1) + ' 條'} onChange={x => setCfg(c => { c.series[k].name = x.target.value; })} /></td>
              <td><input type="color" className="h-10 w-11 rounded" value={se.color || PALETTE[k % PALETTE.length]} onChange={x => setCfg(c => { c.series[k].color = x.target.value; })} /></td>
              {withValues ? cfg.x.map((_: unknown, i: number) => <td key={i}><NumCell value={se.values[i]} ariaLabel={`${se.name} 第 ${i + 1} 格`} onChange={nv => setCfg(c => { c.series[k].values[i] = nv; })} /></td>)
                : <td colSpan={n} className="px-2 text-sm text-muted">學生填</td>}
              <td><Btn small kind="danger" disabled={cfg.series.length <= 1} onClick={() => setCfg(c => { c.series.splice(k, 1); })}>✕</Btn></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    {cfg.series.length < 6 && <Btn small kind="plain" className="mt-2" onClick={() => setCfg(c => { const len = c.series.length; c.series.push({ name: '', color: PALETTE[len % PALETTE.length], ...(withValues ? { values: c.x.map(() => null) } : {}) }); })}>＋ 資料線</Btn>}
  </>;
}

/** 數據紀錄：說明、軸與 X 點、資料線名稱；學生是否可自己增減時間點 */
function DataEditor({ st, setStep }: { st: any; setStep: (f: (s: any) => any) => void }) {
  const c = st.content;
  const setC = (f: (c: any) => void) => setStep(s => { f(s.content); return s; });
  return <>
    <label className={label}>頁首說明（顯示給學生）</label>
    <textarea className={area} rows={2} value={c.intro} onChange={x => setC(cc => { cc.intro = x.target.value; })} />
    <Muted className="mt-1">不計分。學生在表格填數字，會即時畫出折線圖與趨勢圖（最適合直線＋斜率，離線特別遠的點用該線顏色圈起來；開啟「計算變化量」時共三張圖）；每一格都填完才算完成。AI 批改照片時以這份數據為準（照片數字對不上會判需修正），回饋推論時也會讀它；推論頁、老師批改頁上方也會顯示這些圖。</Muted>
    <div className="mt-2 rounded-xl bg-slate-50 p-3"><ChartEditor cfg={c} setCfg={setC} withValues={false} /></div>
    <div className="mt-3 rounded-xl bg-amber-50/60 p-3">
      <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={!!c.delta} onChange={x => setC(cc => { cc.delta = x.target.checked; if (x.target.checked && !cc.deltaLabel) cc.deltaLabel = '上升溫度（℃）'; })} /> 讓學生計算變化量（每條線多一欄：這格 − 第一格，例如上升溫度）</label>
      {c.delta && <div className="mt-2 max-w-sm"><label className={label}>變化量名稱（單位寫在括號裡）</label>
        <Input list="delta-names" value={c.deltaLabel || ''} onChange={x => setC(cc => { cc.deltaLabel = x.target.value; })} />
        <datalist id="delta-names">{['上升溫度（℃）', '溫度變化（℃）', '伸長量（cm）', '增加的質量（g）', '增加的體積（mL）', '移動距離（cm）'].map(v => <option key={v} value={v} />)}</datalist></div>}
      <Muted className="mt-1">開啟後：學生自己算、填這一欄，算錯的格子會標紅框，全部算對才能下一步；圖會變成三張（原始數據折線圖、變化量折線圖、變化量趨勢圖）。</Muted>
    </div>
    <label className="mt-3 flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={!!c.allowCustomX} onChange={x => setC(cc => { cc.allowCustomX = x.target.checked; })} /> 允許學生自己增減、修改 X 軸的點（例如實驗多量了幾次）</label>
    <label className="mt-3 flex items-center gap-2 rounded-xl bg-violet-50 p-3"><input type="checkbox" className="h-5 w-5" checked={!!c.team} onChange={x => setC(cc => { cc.team = x.target.checked; })} /> <span>👥 整組交一份<span className="block text-sm text-muted">組內任一人都能填、改，全組看到同一份；組員都算完成這一步。分組和課前檢核同一套（闖關分組優先，沒有就學生自選，老師可在「👥 分組」改）。</span></span></label>
  </>;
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
    <label className="mt-3 flex items-center gap-2 rounded-xl bg-violet-50 p-3"><input type="checkbox" className="h-5 w-5" checked={!!c.team} onChange={x => setC(cc => { cc.team = x.target.checked; })} /> <span>👥 整組交一份<span className="block text-sm text-muted">組內任一人上傳、重拍，全組看到同一份；老師批一次套用全組，可在批改頁對個人改分；請假的組員不給分。</span></span></label>
    <label className="mt-2 flex items-center gap-2 rounded-xl bg-sky-50 p-3"><input type="checkbox" className="h-5 w-5" checked={!!c.compare} onChange={x => setC(cc => { cc.compare = x.target.checked; })} /> <span>✏️ 這一步是手繪關係圖<span className="block text-sm text-muted">學生上傳手繪圖之前，看不到電腦依數據畫的圖；上傳後兩張圖並排對照。要放在「數據紀錄」後面。</span></span></label>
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

/** 分層提示開關（診斷、推論共用） */
function HintSwitch({ on, where, set }: { on: boolean; where: string; set: (v: boolean) => void }) {
  return <label className="mt-3 flex items-center gap-2"><input type="checkbox" className="h-5 w-5 shrink-0" checked={on} onChange={x => set(x.target.checked)} /> 學生答不出來可以按「💡 給我提示」（{where}最多 3 層：給方向、縮小範圍、句子開頭；不給答案、不扣分，每題用 1 次 AI 額度，報表看得到用到第幾層）</label>;
}
