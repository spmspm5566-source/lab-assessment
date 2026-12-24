// 老師後台：實驗（清單、編輯、進度）／照片批改／以學生身分測試／AI 設定（系統管理者）
import { useState, type ReactNode } from 'react';
import { call } from '../api.ts';
import type { InitData } from '../App.tsx';
import { Btn, Card, ErrorBox, Loading, Modal, Muted, Select, Tab, copyTsv, errMsg, fmtTime, useLoad, useUi } from '../ui.tsx';
import { StatusTag, Tag } from '../lab.tsx';
import { Editor, type EditExp } from './Editor.tsx';
import { Grading } from './Grading.tsx';
import { AiSettings } from './AiSettings.tsx';
import { DiagnoseReport } from './DiagnoseReport.tsx';
import { ReflectReport } from './ReflectReport.tsx';
import { PrelabBoard } from './PrelabBoard.tsx';

export interface ExpRow { expId: string; title: string; tag: string; status: string; classes: string[]; owner: string; mine: boolean; started: number; submitted: number; pending: number; hasPrelab?: boolean; hasTeam?: boolean; hasDiagnose?: boolean }

export function Teacher({ init, shell, onImpersonate }: { init: InitData; shell: (tabs: ReactNode, body: ReactNode) => ReactNode; onImpersonate: (id: string) => void }) {
  const [tab, setTab] = useState<'exp' | 'grade' | 'test' | 'ai'>('exp');
  const [gradeExp, setGradeExp] = useState('');
  const tabs = <>
    <Tab on={tab === 'exp'} onClick={() => setTab('exp')}>🧪 實驗</Tab>
    <Tab on={tab === 'grade'} onClick={() => setTab('grade')}>📷 照片批改</Tab>
    <Tab on={tab === 'test'} onClick={() => setTab('test')}>🧑‍🎓 以學生身分測試</Tab>
    {init.me.isOwner && <Tab on={tab === 'ai'} onClick={() => setTab('ai')}>🤖 AI 設定</Tab>}
  </>;
  return <>{shell(tabs, <>
    {tab === 'exp' && <Experiments onGrade={id => { setGradeExp(id); setTab('grade'); }} />}
    {tab === 'grade' && <Grading initialExp={gradeExp} />}
    {tab === 'test' && <TestAs init={init} onImpersonate={onImpersonate} />}
    {tab === 'ai' && <AiSettings />}
  </>)}</>;
}

function Experiments({ onGrade }: { onGrade: (expId: string) => void }) {
  const { toast, ask } = useUi();
  const list = useLoad(() => call<ExpRow[]>('listExps'), []);
  const tpls = useLoad(() => call<{ id: string; title: string; tag: string }[]>('templates'), []);
  const [edit, setEdit] = useState<EditExp | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [reflect, setReflect] = useState<string | null>(null);
  const [diagnose, setDiagnose] = useState<string | null>(null);
  const [board, setBoard] = useState<string | null>(null);
  // 刪除成功就先從畫面拿掉（重新抓清單要等一下，刪有照片的實驗還要等雲端硬碟）
  const [gone, setGone] = useState<string[]>([]);
  const rows = (list.data || []).filter(e => !gone.includes(e.expId));
  const act = async (fn: () => Promise<unknown>, msg: string) => {
    try { await fn(); toast(msg); list.reload(); } catch (e) { toast(errMsg(e)); }
  };
  const open = async (expId: string) => {
    try { setEdit(await call('getExpT', { expId })); window.scrollTo(0, 0); } catch (e) { toast(errMsg(e)); }
  };
  if (edit) return <Editor exp={edit} onClose={saved => { setEdit(null); if (saved) list.reload(); }} />;
  return (
    <Card title="我的實驗" right={
      <div className="flex flex-wrap gap-2">
        <Select value="" onChange={id => id && act(async () => open(await call('fromTemplate', { id })), '已從範本建立（草稿）')}
          options={[{ value: '', label: '從範本建立…' }, ...(tpls.data || []).map(t => ({ value: t.id, label: t.tag + '　' + t.title }))]} />
        <Btn onClick={() => setEdit(blankExp())}>＋ 新增實驗</Btn>
      </div>
    }>
      {!!list.error && <ErrorBox error={list.error} retry={list.reload} />}
      {!list.data ? <Loading /> : !rows.length ? <Muted className="py-6 text-center">還沒有實驗。可以按「從範本建立」，或「新增實驗」自己出題。</Muted> : (
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th>實驗</th><th>狀態</th><th>指派班級</th><th>送出／作答中</th><th>照片</th><th>操作</th></tr></thead>
            <tbody>
              {rows.map(e => (
                <tr key={e.expId}>
                  <td><b>{e.title}</b><br /><span className="text-sm text-muted">{e.tag}{!e.mine && '・' + e.owner}</span></td>
                  <td><StatusTag s={e.status} /></td>
                  <td>{e.classes.length ? e.classes.join('、') : <span className="text-muted">未指派</span>}</td>
                  <td><button type="button" className="text-brand underline" onClick={() => setProgress(e.expId)}>{e.submitted}／{e.started - e.submitted}</button></td>
                  <td>{e.pending ? <Btn small kind="warn" onClick={() => onGrade(e.expId)}>📷 {e.pending} 待批改</Btn> : <span className="text-muted">—</span>}</td>
                  <td>
                    <div className="flex flex-wrap gap-1">
                      <Btn small kind="ghost" onClick={() => open(e.expId)}>編輯</Btn>
                      {(e.hasPrelab || e.hasTeam) && <Btn small kind="warn" onClick={() => setBoard(e.expId)}>👥 {e.hasPrelab ? '課前檢核' : '分組'}</Btn>}
                      {e.hasDiagnose && <Btn small kind="plain" onClick={() => setDiagnose(e.expId)}>🩺 診斷</Btn>}
                      <Btn small kind="plain" onClick={() => setReflect(e.expId)}>🧠 推論</Btn>
                      {e.status === 'open'
                        ? <Btn small kind="plain" onClick={() => act(() => call('setStatus', { expId: e.expId, status: 'closed' }), '已關閉')}>關閉</Btn>
                        : <Btn small kind="plain" onClick={() => act(() => call('setStatus', { expId: e.expId, status: 'open' }), e.classes.length ? '已開放' : '已開放（還沒指派班級，學生看不到）')}>開放</Btn>}
                      <Btn small kind="plain" onClick={() => act(() => call('copyExp', { expId: e.expId }), '已複製（草稿）')}>複製</Btn>
                      <Btn small kind="danger" onClick={async () => { if (await ask(`確定刪除「${e.title}」？學生的作答草稿和照片也會一起刪除。`, '刪除', true)) act(async () => { await call('deleteExp', { expId: e.expId }); setGone(g => [...g, e.expId]); }, '已刪除'); }}>刪除</Btn>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {progress && <Progress expId={progress} onClose={() => setProgress(null)} />}
      {reflect && <ReflectReport expId={reflect} onClose={() => setReflect(null)} />}
      {diagnose && <DiagnoseReport expId={diagnose} onClose={() => setDiagnose(null)} />}
      {board && <PrelabBoard expId={board} onClose={() => setBoard(null)} />}
    </Card>
  );
}

export function blankQuestion() { return { stem: '', options: ['', '', '', ''], answer: -1, explanation: '', points: 1 }; }
function blankExp(): EditExp {
  return {
    title: '', tag: '', description: '', status: 'draft', unlockMode: 'sequential', openFrom: '', openTo: '', classes: [], config: {},
    steps: [{ type: 'info', title: '實驗注意事項', content: { text: '' } }, { type: 'quiz', title: '題目（第 1 頁）', content: { intro: '', chart: null }, questions: [blankQuestion()] }],
  };
}

interface ProgRow { key: string; cls: string; seat: string; name: string; bound: boolean; state: string; done: number; score: number | null; submittedAt: string; pendingPhotos: number }
function Progress({ expId, onClose }: { expId: string; onClose: () => void }) {
  const { toast } = useUi();
  const p = useLoad(() => call<{ title: string; totalSteps: number; classes: string[]; rows: ProgRow[] }>('expProgress', { expId }), [expId]);
  const [cls, setCls] = useState('');
  const rows = (p.data?.rows || []).filter(r => !cls || r.cls === cls);
  const label = (s: string) => (s === 'submitted' ? '已送出' : s === 'in_progress' ? '作答中' : '未開始');
  return (
    <Modal wide title={'📊 進度：' + (p.data?.title || '')} onClose={onClose}>
      {!!p.error && <ErrorBox error={p.error} retry={p.reload} />}
      {!p.data ? <Loading /> : <>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Select value={cls} onChange={setCls} options={[{ value: '', label: '全部班級' }, ...p.data.classes.map(c => ({ value: c, label: c + ' 班' }))]} />
          <span className="text-sm text-muted">已送出 {rows.filter(r => r.state === 'submitted').length}／作答中 {rows.filter(r => r.state === 'in_progress').length}／未開始 {rows.filter(r => r.state === 'not_started').length}</span>
          <Btn small kind="plain" className="ml-auto" onClick={() => p.reload()}>🔄 重新整理</Btn>
          <Btn small kind="plain" onClick={async () => { await copyTsv([['班級', '座號', '姓名', '狀態', '完成步驟', '總分', '送出時間'], ...rows.map(r => [r.cls, r.seat, r.name, label(r.state), r.done + '/' + p.data!.totalSteps, r.score, fmtTime(r.submittedAt)])]); toast('已複製，可貼到 Excel'); }}>📋 複製表格</Btn>
        </div>
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th>班級</th><th>座號</th><th>姓名</th><th>狀態</th><th>完成步驟</th><th>總分</th><th>送出時間</th></tr></thead>
            <tbody>{rows.map(r => (
              <tr key={r.key}>
                <td>{r.cls}</td><td>{r.seat}</td><td>{r.name}{!r.bound && <span className="ml-1 text-xs text-muted">（未綁定帳號）</span>}</td>
                <td>{r.state === 'submitted' ? <Tag color="green">已送出</Tag> : r.state === 'in_progress' ? <Tag color="yellow">作答中</Tag> : <Tag>未開始</Tag>}{r.pendingPhotos > 0 && <> <Tag color="blue">📷 {r.pendingPhotos} 待批改</Tag></>}</td>
                <td>{r.done}/{p.data!.totalSteps}</td><td>{r.score ?? '—'}</td><td>{fmtTime(r.submittedAt)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </>}
    </Modal>
  );
}

function TestAs({ init, onImpersonate }: { init: InitData; onImpersonate: (id: string) => void }) {
  const roster = init.roster || [];
  const classes = [...new Set(roster.map(r => r.cls))].sort((a, b) => a.localeCompare(b, 'zh-Hant', { numeric: true }));
  const [cls, setCls] = useState(classes[0] || '');
  return (
    <Card title="以學生身分測試">
      <Muted className="mb-3">選一位學生，就能用他的身分看學生畫面、作答、上傳照片（會寫入這位學生的紀錄）。建議用測試班的座號。</Muted>
      <Select label="班級" value={cls} onChange={setCls} options={classes.map(c => ({ value: c, label: c + ' 班' }))} />
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {roster.filter(r => r.cls === cls).sort((a, b) => Number(a.seat) - Number(b.seat)).map(r => (
          <Btn key={r.id} kind="plain" className="justify-start" onClick={() => onImpersonate(r.id)}>{r.seat} 號 {r.name}</Btn>
        ))}
      </div>
    </Card>
  );
}
