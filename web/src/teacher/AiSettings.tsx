// AI 設定（系統管理者）：模型、每日上限、信心門檻、測試連線、用量。金鑰是 Supabase secret，畫面只顯示有沒有設定。
import { useEffect, useState } from 'react';
import { call } from '../api.ts';
import { Btn, Card, ErrorBox, Input, Loading, Muted, errMsg, useLoad, useUi } from '../ui.tsx';
import { Tag } from '../lab.tsx';

interface S { hasKey: boolean; relay: boolean; model: string; dailyLimit: number; threshold: number; usage: { day: string; dayCalls: number; month: string; monthCalls: number; monthIn: number; monthOut: number } }

export function AiSettings() {
  const { toast } = useUi();
  const s = useLoad(() => call<S>('getAiSettings'), []);
  const [f, setF] = useState({ model: '', dailyLimit: '', threshold: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (s.data) setF({ model: s.data.model, dailyLimit: String(s.data.dailyLimit), threshold: String(s.data.threshold) }); }, [s.data]);
  if (s.error) return <ErrorBox error={s.error} retry={s.reload} />;
  if (!s.data) return <Loading />;
  const d = s.data;
  const save = async () => {
    setBusy(true);
    try { await call('saveAiSettings', f); toast('已儲存'); s.reload(); } catch (e) { toast(errMsg(e)); } finally { setBusy(false); }
  };
  const test = async () => {
    setBusy(true);
    try { const r = await call<{ model: string; reply: string }>('testAi'); toast(`連線成功（${r.model}）：${r.reply}`); s.reload(); } catch (e) { toast(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="🤖 AI 批改設定" className="mb-0">
        <div className="mb-3 flex flex-wrap gap-2">
          {d.hasKey ? <Tag color="green">已設定 API 金鑰</Tag> : <Tag color="red">還沒設定 API 金鑰</Tag>}
          {d.relay ? <Tag color="green">照片中繼站已設定</Tag> : <Tag color="red">照片中繼站還沒設定</Tag>}
        </div>
        {!d.hasKey && <Muted className="mb-3">金鑰存在 Supabase 的 secret（不進資料庫、不回傳網頁）。設定方式見說明文件「部署步驟」。沒設定時，AI 模式的照片會自動進老師待批改清單。</Muted>}
        <label className="mb-1 block text-sm font-medium text-muted">模型</label>
        <Input value={f.model} onChange={e => setF({ ...f, model: e.target.value })} placeholder="claude-sonnet-5-5" />
        <div className="mt-3 grid grid-cols-2 gap-3">
          <div><label className="mb-1 block text-sm font-medium text-muted">每日上限（0＝停用 AI）</label><Input type="number" min={0} value={f.dailyLimit} onChange={e => setF({ ...f, dailyLimit: e.target.value })} /></div>
          <div><label className="mb-1 block text-sm font-medium text-muted">信心門檻（0～1）</label><Input type="number" min={0} max={1} step={0.05} value={f.threshold} onChange={e => setF({ ...f, threshold: e.target.value })} /></div>
        </div>
        <Muted className="mt-2">AI 信心低於門檻、或有項目「無法判讀」時，不會直接發佈，改進老師待批改清單。</Muted>
        <div className="mt-3 flex gap-2">
          <Btn disabled={busy} onClick={save}>💾 儲存</Btn>
          <Btn kind="plain" disabled={busy || !d.hasKey} onClick={test}>🔌 測試連線（用 1 次額度）</Btn>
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
