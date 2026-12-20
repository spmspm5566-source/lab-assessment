// AI 設定（系統管理者）：模型、每日上限、信心門檻、測試連線、用量。金鑰是 Supabase secret，畫面只顯示有沒有設定。
import { useEffect, useState } from 'react';
import { call } from '../api.ts';
import { Btn, Card, ErrorBox, Input, Loading, Muted, errMsg, useLoad, useUi } from '../ui.tsx';
import { Tag } from '../lab.tsx';

interface S { hasKey: boolean; hasClaude: boolean; hasGemini: boolean; defaults: { claude: string; gemini: string }; relay: boolean; model: string; dailyLimit: number; threshold: number; usage: { day: string; dayCalls: number; month: string; monthCalls: number; monthIn: number; monthOut: number } }

export function AiSettings() {
  const { toast } = useUi();
  const s = useLoad(() => call<S>('getAiSettings'), []);
  const [f, setF] = useState({ model: '', dailyLimit: '', threshold: '' });
  const [busy, setBusy] = useState(false);
  const [models, setModels] = useState<string[] | null>(null);
  useEffect(() => { if (s.data) setF({ model: s.data.model, dailyLimit: String(s.data.dailyLimit), threshold: String(s.data.threshold) }); }, [s.data]);
  if (s.error) return <ErrorBox error={s.error} retry={s.reload} />;
  if (!s.data) return <Loading />;
  const d = s.data;
  const gemini = /^gemini-/.test(f.model);
  const save = async () => {
    setBusy(true);
    try { await call('saveAiSettings', f); toast('已儲存'); s.reload(); } catch (e) { toast(errMsg(e)); } finally { setBusy(false); }
  };
  const test = async () => {
    setBusy(true);
    try { const r = await call<{ model: string; reply: string; seconds: number }>('testAi', { model: f.model }); toast(`連線成功（${r.model}，${r.seconds} 秒）：${r.reply}`); s.reload(); } catch (e) { toast(errMsg(e)); } finally { setBusy(false); }
  };
  const listModels = async () => {
    setBusy(true);
    try { setModels((await call<{ gemini: string[] }>('aiModels')).gemini); } catch (e) { toast(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="🤖 AI 批改設定" className="mb-0">
        <div className="mb-3 flex flex-wrap gap-2">
          {d.hasClaude ? <Tag color="green">Claude 金鑰已設定</Tag> : <Tag color="gray">Claude 金鑰未設定</Tag>}
          {d.hasGemini ? <Tag color="green">Gemini 金鑰已設定</Tag> : <Tag color="gray">Gemini 金鑰未設定</Tag>}
          {d.relay ? <Tag color="green">照片中繼站已設定</Tag> : <Tag color="red">照片中繼站還沒設定</Tag>}
        </div>
        {!d.hasKey && <Muted className="mb-3">目前選的模型還沒有金鑰：AI 模式的照片會自動進老師待批改清單。金鑰存在 Supabase 的 secret（ANTHROPIC_API_KEY 或 GEMINI_API_KEY，不進資料庫、不回傳網頁）。</Muted>}
        <label className="mb-1 block text-sm font-medium text-muted">AI 服務</label>
        <div className="mb-3 flex flex-wrap gap-2">
          <Btn small kind={gemini ? 'plain' : undefined} onClick={() => setF({ ...f, model: d.defaults.claude })}>Claude（付費）</Btn>
          <Btn small kind={gemini ? undefined : 'plain'} onClick={() => setF({ ...f, model: d.defaults.gemini })}>Gemini（有免費額度）</Btn>
        </div>
        {gemini && <Muted className="mb-3">⚠️ Gemini 免費版的內容可能被 Google 用來改善產品（學生照片與姓名會送過去）；免費版每分鐘、每天有次數限制，超過時照片會改由老師批改。</Muted>}
        <label className="mb-1 block text-sm font-medium text-muted">模型名稱</label>
        <Input value={f.model} onChange={e => setF({ ...f, model: e.target.value })} placeholder={gemini ? d.defaults.gemini : d.defaults.claude} />
        {gemini && d.hasGemini && <div className="mt-2">
          <Btn small kind="plain" disabled={busy} onClick={listModels}>📋 列出可用的 Gemini 模型（不用額度）</Btn>
          {models && <div className="mt-2 flex flex-wrap gap-1">
            {models.length ? models.map(m => <Btn key={m} small kind={m === f.model ? undefined : 'plain'} onClick={() => setF({ ...f, model: m })}>{m}</Btn>) : <Muted>沒有找到可用的模型</Muted>}
          </div>}
          <Muted className="mt-1">名稱有 lite 的通常比較快。點一個模型後先按「測試連線」看要幾秒，滿意再按「儲存」。</Muted>
        </div>}
        <div className="mt-3 grid grid-cols-2 gap-3">
          <div><label className="mb-1 block text-sm font-medium text-muted">每日上限（0＝停用 AI）</label><Input type="number" min={0} value={f.dailyLimit} onChange={e => setF({ ...f, dailyLimit: e.target.value })} /></div>
          <div><label className="mb-1 block text-sm font-medium text-muted">信心門檻（0～1）</label><Input type="number" min={0} max={1} step={0.05} value={f.threshold} onChange={e => setF({ ...f, threshold: e.target.value })} /></div>
        </div>
        <Muted className="mt-2">AI 信心低於門檻、或有項目「無法判讀」時，不會直接發佈，改進老師待批改清單。</Muted>
        <div className="mt-3 flex gap-2">
          <Btn disabled={busy} onClick={save}>💾 儲存</Btn>
          <Btn kind="plain" disabled={busy || !d.hasKey} onClick={test}>🔌 測試連線（測上面的模型，用 1 次額度）</Btn>
        </div>
      </Card>
      <Card title="📈 用量" className="mb-0">
        <table className="tbl">
          <tbody>
            <tr><th>今天（{d.usage.day}）</th><td>{d.usage.dayCalls} 次 ／ 上限 {d.dailyLimit}</td></tr>
            <tr><th>本月（{d.usage.month}）</th><td>{d.usage.monthCalls} 次</td></tr>
            <tr><th>本月 tokens</th><td>輸入 {d.usage.monthIn.toLocaleString()}・輸出 {d.usage.monthOut.toLocaleString()}</td></tr>
          </tbody>
        </table>
      </Card>
    </div>
  );
}
