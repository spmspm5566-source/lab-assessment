// 老師：課前檢核即時監看（每 10 秒更新）——各組是否解鎖、每人通過／重答次數、需要注意的學生；
// 可對個人「核可通過」（學生端一樣只顯示已通過）、標缺席（不算進整組）、換組；每題答錯人數。
// 實驗沒有課前檢核、只有整組交的步驟時，當「分組」頁用：只看組員、換組、請假（請假的整組照片不給分）。
import { useEffect, useState } from 'react';
import { call } from '../api.ts';
import { Btn, ErrorBox, Loading, Modal, Muted, Select, cx, errMsg, useLoad, useUi } from '../ui.tsx';
import { Tag } from '../lab.tsx';

interface Member {
  key: string; cls: string; seat: string; name: string; group: string; source: string; absent: boolean; approved: boolean;
  passedAuto: boolean; passed: boolean; tries: number; started: boolean; alert: boolean; done: boolean;
}
interface Board {
  title: string; classes: string[]; hasPrelab: boolean; stepTitle: string; remindAfter: number; max: number;
  groups: { cls: string; group: string; unlocked: boolean; members: Member[] }[];
  ungrouped: Member[];
  questions: { no: number; id: string; kind: string; stem: string; wrongStudents: number; wrongTotal: number }[];
}
const KIND: Record<string, string> = { single: '單選', fill: '填空', order: '排序', equip: '選器材', mix: '配物質' };
const SOURCE: Record<string, string> = { quest: '闖關分組', self: '學生自選', teacher: '老師指定' };

export function PrelabBoard({ expId, onClose }: { expId: string; onClose: () => void }) {
  const { toast, ask } = useUi();
  const [cls, setCls] = useState('');
  const b = useLoad(() => call<Board>('prelabBoard', { expId, cls }), [expId, cls]);
  const [at, setAt] = useState(() => new Date());
  const [auto, setAuto] = useState(true);
  const [moving, setMoving] = useState<string | null>(null);
  useEffect(() => { if (b.data) setAt(new Date()); }, [b.data]);
  useEffect(() => {
    if (!auto) return;
    const t = window.setInterval(() => b.reload(), 10_000);
    return () => clearInterval(t);
  }, [auto, b.reload]);   // eslint-disable-line react-hooks/exhaustive-deps

  const set = async (m: Member, patch: Record<string, unknown>, msg: string) => {
    try { await call('prelabSetMember', { expId, key: m.key, ...patch }); toast(msg); setMoving(null); b.reload(); } catch (e) { toast(errMsg(e)); }
  };
  const approve = async (m: Member) => {
    if (await ask(<>讓 <b>{m.name}</b> 直接算通過課前檢核？<br /><span className="text-sm text-muted">學生畫面只會顯示「已通過」，不會標示是老師核可。</span></>, '核可通過')) set(m, { approve: true }, '已核可 ' + m.name);
  };

  const d = b.data;
  const all = d ? [...d.groups.flatMap(g => g.members), ...d.ungrouped] : [];
  const alerts = all.filter(m => m.alert);
  const pre = d?.hasPrelab !== false;
  const status = (m: Member) => m.absent ? <Tag>請假</Tag>
    : !pre ? (m.started ? <Tag color="green">已進入實驗</Tag> : <Tag>未開始</Tag>)
    : m.approved && !m.passedAuto ? <Tag color="green">通過（老師核可）</Tag>
    : m.passed ? <Tag color="green">✅ 通過{m.tries > 1 ? `（${m.tries} 次）` : ''}</Tag>
    : m.tries ? <Tag color={m.alert ? 'red' : 'yellow'}>⏳ 已答 {m.tries} 次</Tag>
    : m.started ? <Tag color="yellow">作答中</Tag> : <Tag>未開始</Tag>;
  const groupOpts = d ? [{ value: '', label: '（回到闖關分組）' }, ...Array.from({ length: Math.max(d.max, 12) }, (_, i) => ({ value: String(i + 1), label: '第 ' + (i + 1) + ' 組' }))] : [];
  const row = (m: Member) => (
    <div key={m.key} className={cx('flex flex-wrap items-center gap-2 border-t border-line py-2 first:border-t-0', m.alert && 'bg-red-50')}>
      <span className="w-24 shrink-0">{m.seat} {m.name}</span>
      {status(m)}
      <span className="ml-auto flex flex-wrap gap-1">
        {moving === m.key
          ? <><Select value={m.source === 'quest' ? '' : m.group} onChange={v => set(m, { group: v }, '已換組')} options={groupOpts} /><Btn small kind="plain" onClick={() => setMoving(null)}>取消</Btn></>
          : <Btn small kind="plain" onClick={() => setMoving(m.key)}>換組</Btn>}
        {pre && !m.passedAuto && (m.approved
          ? <Btn small kind="plain" onClick={() => set(m, { approve: false }, '已取消核可')}>取消核可</Btn>
          : <Btn small kind="ghost" onClick={() => approve(m)}>核可通過</Btn>)}
        {m.absent
          ? <Btn small kind="plain" onClick={() => set(m, { absent: false }, m.name + ' 改為出席')}>改為出席</Btn>
          : (!m.passed || !pre) && <Btn small kind="plain" onClick={() => set(m, { absent: true }, m.name + (pre ? ' 標為請假，不算進整組' : ' 標為請假，整組照片不給分'))}>請假</Btn>}
      </span>
    </div>
  );

  return (
    <Modal wide title={(pre ? '👥 課前檢核監看：' : '👥 分組：') + (d?.title || '')} onClose={onClose}>
      {!!b.error && <ErrorBox error={b.error} retry={b.reload} />}
      {!d ? <Loading /> : <>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Select value={cls} onChange={setCls} options={[{ value: '', label: '全部班級' }, ...d.classes.map(c => ({ value: c, label: c + ' 班' }))]} />
          {pre ? <span className="text-sm text-muted">已解鎖 {d.groups.filter(g => g.unlocked).length}／{d.groups.length} 組・通過 {all.filter(m => m.passed).length}／{all.filter(m => !m.absent).length} 人</span> : <span className="text-sm text-muted">{d.groups.length} 組</span>}
          <label className="ml-auto flex items-center gap-1 text-sm"><input type="checkbox" checked={auto} onChange={e => setAuto(e.target.checked)} /> 每 10 秒自動更新</label>
          <span className="text-sm text-muted">{at.toTimeString().slice(0, 8)}</span>
          <Btn small kind="plain" onClick={() => b.reload()}>🔄</Btn>
        </div>

        {alerts.length > 0 && (
          <div className="mb-3 rounded-xl border border-red-200 bg-red-50 p-3">
            <b className="text-red-800">⚠️ 重答 {d.remindAfter} 次以上還沒通過（{alerts.length} 人）</b>
            {alerts.map(m => (
              <div key={m.key} className="mt-2 flex flex-wrap items-center gap-2">
                <span>{m.cls} 班 {m.group ? '第 ' + m.group + ' 組' : '（沒有組別）'}　{m.seat} {m.name}　已答 {m.tries} 次</span>
                <Btn small kind="ghost" className="ml-auto" onClick={() => approve(m)}>核可通過</Btn>
              </div>
            ))}
          </div>
        )}

        {d.ungrouped.length > 0 && (
          <div className="mb-3 rounded-xl border border-amber-300 bg-amber-50 p-3">
            <b>還沒有組別（{d.ungrouped.length} 人）</b>
            <Muted>{pre ? '學生進入課前檢核時可以自己選組' : '學生進入整組交的步驟時可以自己選組'}，也可以按「換組」幫他指定。</Muted>
            {d.ungrouped.map(row)}
          </div>
        )}

        <div className="grid gap-3 md:grid-cols-2">
          {d.groups.map(g => (
            <div key={g.cls + '-' + g.group} className={cx('rounded-xl border p-3', g.unlocked ? 'border-green-300 bg-green-50/40' : 'border-line')}>
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <b>{g.cls} 班　第 {g.group} 組</b>
                {!pre ? null : g.unlocked ? <Tag color="green">🔓 已開始實驗</Tag> : <Tag color="yellow">🔒 等待中 {g.members.filter(m => m.passed && !m.absent).length}／{g.members.filter(m => !m.absent).length}</Tag>}
                <span className="ml-auto text-xs text-muted">{[...new Set(g.members.map(m => SOURCE[m.source] || ''))].filter(Boolean).join('、')}</span>
              </div>
              {g.members.map(row)}
            </div>
          ))}
        </div>

        {pre && <>
        <h3 className="mb-2 mt-5 font-bold">各題答錯人數（累計）</h3>
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th>#</th><th>題型</th><th>題目</th><th>答錯過的人數</th><th>答錯次數</th></tr></thead>
            <tbody>{[...d.questions].sort((x, y) => y.wrongStudents - x.wrongStudents || x.no - y.no).map(q => (
              <tr key={q.id}><td>{q.no}</td><td>{KIND[q.kind]}</td><td>{q.stem}</td><td>{q.wrongStudents}</td><td>{q.wrongTotal}</td></tr>
            ))}</tbody>
          </table>
        </div>
        </>}
      </>}
    </Modal>
  );
}
