// 本機假資料後端（npm run dev:mock）：PGlite 套正式 migration，直接呼叫闖關系統資料夾裡的 lab handle()。
// 後端程式在 F:\數位差異化教學系統\新版（可用環境變數 LAB_BACKEND 指到別處）。
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const BACKEND = process.env.LAB_BACKEND || path.resolve(import.meta.dirname, '../../../數位差異化教學系統/新版');
const imp = (p: string) => import(pathToFileURL(path.join(BACKEND, p)).href);

const DOMAIN = 'school.test';
const SECRET = 'mock-secret';
export const ACCOUNTS = [
  { email: 'owner@' + DOMAIN, label: '管理老師（系統管理者）' },
  { email: 'teacher@' + DOMAIN, label: '王老師' },
  { email: 's1@' + DOMAIN, label: '810 1 號 陳小明' },
  { email: 's2@' + DOMAIN, label: '810 2 號 林小華' },
  { email: 's3@' + DOMAIN, label: '810 3 號 張小美' },
  { email: 'new@' + DOMAIN, label: '還沒綁定座號的學生' },
];

let ready: Promise<void> | null = null;
let handle: (ctx: unknown, email: string, call: unknown) => Promise<unknown>;
let ctx: () => unknown;
let relayMod: { sign: (s: string, p: object) => Promise<string>; verify: (s: string, t: string) => Promise<any> };
const files: Record<string, { mime: string; data: string; name: string }> = {};
const usedPut = new Set<string>();
let seq = 0;

/** 假 AI：第 1、3、5… 次批改當作照片看不清楚（測「請重拍」），其他次給個像樣的結果，信心 0.85 */
let aiCalls = 0;
function fakeAi(body: any) {
  const props = body.output_config?.format?.schema?.properties || {};
  const json = (x: unknown) => ({ model: body.model, stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(x) }], usage: { input_tokens: 800, output_tokens: 150 } });
  if (props.feedback) return json({ feedback: '（假 AI）你的圖中沙拉油那條線比較陡，推論和數據一致，很好！誤差原因可以再對照一下：你的水在 90 秒那點偏低，可能是讀數時間延遲。' });
  if (props.level1) return json({ level1: '（假 AI）偏高可能和「怎麼加熱」或「怎麼量」有關，你覺得是哪一個？', level2: '（假 AI）看水 1.5 分鐘那一點，讀溫度前有沒有攪拌均勻？', level3: '（假 AI）我們在＿＿的時候沒有＿＿，所以溫度會＿＿。' });
  // AI 老師診斷：照可疑點的數目回
  if (props.graph) return json({ good: ['（假 AI）甘油的點都很靠近直線，讀數很穩定。'], points: [...String(body.messages[0].content.at(-1).text).matchAll(/^(\d+)\. .*偏[高低]$/gm)].map(m => ({ no: Number(m[1]), say: '（假 AI）回想一下，讀這一點的時候發生了什麼事？', factors: ['溫度計碰到杯底', '火力突然變大', '計時和讀溫度沒有同時'] })),
    graph: [{ ok: true, text: '（假 AI）兩條線都通過原點。' }, { ok: false, text: '（假 AI）縱軸沒有寫單位。' }], question: '（假 AI）水和甘油加熱時，火力都一樣嗎？', overall: '（假 AI）整體做得不錯。' });
  // 課前檢核填空：含「種類」「溫度」就算意思相同
  if (props.results) {
    const asks = [...String(body.messages[0].content.at(-1).text).matchAll(/【(\d+)】[\s\S]*?學生答案：(.*)/g)];
    return json({ results: asks.map(m => ({ no: Number(m[1]), ok: /種類|溫度/.test(m[2]) })) });
  }
  // 課前檢核出題：照【題目安排】逐題的題型回
  if (props.questions) return json({ questions: [...String(body.messages[0].content.at(-1).text).matchAll(/^第 (\d+) 題｜題型：(\w+)/gm)].map(([, no, kind]) => ({
    no: Number(no), kind, stem: kind === 'fill' ? '（假 AI）操縱變因是＿＿＿＿。' : kind === 'order' ? '（假 AI）步驟排序' : '（假 AI）操縱變因是什麼？', answer: 0, hint: '看實驗名稱',
    options: kind === 'single' ? ['物質種類', '液體的重量', '燒杯的大小'] : [], accepts: kind === 'fill' ? ['物質種類', '液體種類'] : [], items: kind === 'order' ? ['量取液體', '量初溫', '加熱並記錄', '畫圖'] : [],
  })) });
  if (props.items?.items?.properties?.prompt) return json({ items: [
    { prompt: '（假 AI）從數據可以推論出什麼？', multi: true, options: [{ text: '甘油升溫比水快', exclusive: false }, { text: '水的比熱較大', exclusive: false }, { text: '無法判斷', exclusive: true }] },
    { prompt: '（假 AI）結果符合預期嗎？', multi: false, options: [{ text: '符合', exclusive: false }, { text: '不符合', exclusive: false }, { text: '無法判斷', exclusive: true }] },
  ] });
  const text: string = body.messages[0].content.at?.(-1)?.text || '';
  const names = [...text.matchAll(/^\d+\. ([^：\n]+)/gm)].map(m => m[1]);
  if (names.length && ++aiCalls % 2 === 1) {
    const reply = { items: names.map((n, i) => ({ name: n, result: i === 0 ? '需修正' : '無法判讀', comment: i === 0 ? '（假 AI）照片反光、紀錄頁只拍到一半。' : '（假 AI）看不到這一項的內容。' })), summary: '（假 AI）看不清楚', overall: '（假 AI）照片反光看不清楚，請在光線充足的地方直拍整張紀錄頁再上傳。', confidence: 0.2 };
    return { model: body.model, stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(reply) }], usage: { input_tokens: 1500, output_tokens: 300 } };
  }
  const reply = names.length
    ? { items: names.map((n, i) => ({ name: n, result: i === 0 ? '正確' : i === 1 ? '需修正' : '正確', comment: i === 1 ? '（假 AI）有一個數據和標準答案差太多，請再檢查。' : '（假 AI）這一項做得很好。' })), summary: '（假 AI）讀到：水 0→15℃、沙拉油 0→30℃', overall: '（假 AI）整體不錯，修正第 2 項會更好。', confidence: 0.85 }
    : null;
  return { model: body.model, stop_reason: 'end_turn', content: [{ type: 'text', text: reply ? JSON.stringify(reply) : '連線成功' }], usage: { input_tokens: 1500, output_tokens: 300 } };
}

export function init() {
  return (ready ||= (async () => {
    const { newPg, pgliteDb } = await imp('tests/api/pgliteDb.ts');
    ({ handle } = await imp('supabase/functions/lab/handler.ts'));
    relayMod = await imp('supabase/functions/lab/relay.ts');
    const db = pgliteDb(await newPg());
    const orgId = crypto.randomUUID();
    await db.insert('organizations', [{ id: orgId, name: '測試國中', email_domain: DOMAIN }]);
    await db.insert('org_members', [{ org_id: orgId, email: 'owner@' + DOMAIN, name: '管理老師', role: 'owner' }, { org_id: orgId, email: 'teacher@' + DOMAIN, name: '王老師', role: 'teacher' }]);
    await db.insert('roster', [
      { org_id: orgId, cls: '810', seat: '1', name: '陳小明', email: 's1@' + DOMAIN },
      { org_id: orgId, cls: '810', seat: '2', name: '林小華', email: 's2@' + DOMAIN },
      { org_id: orgId, cls: '810', seat: '3', name: '張小美', email: 's3@' + DOMAIN },
      { org_id: orgId, cls: '810', seat: '4', name: '黃小傑' },
      { org_id: orgId, cls: '811', seat: '1', name: '李大同' },
    ]);
    const relay = {
      url: '/__mock/relay', secret: SECRET,
      async get(ids: string[]) { return ids.map(id => ({ id, ...files[id] })); },
      async trash() {},
    };
    const ai = { hasKey: true, hasGemini: true, async create(body: unknown) { await new Promise(r => setTimeout(r, 800)); return fakeAi(body); } };
    ctx = () => ({ db, now: Date.now(), relay, ai });
    // 預先建一個開放給 810 的「實驗 5-1」（範本：流程圖→檢測→數據→拍數據表→畫圖對照→分析→題目）
    const T = 'teacher@' + DOMAIN;
    const id = await call(T, 'fromTemplate', { id: 'glycerin51' });
    const e = await call(T, 'getExpT', { expId: id });
    const ph = e.steps.find((s: any) => s.type === 'photo');
    ph.content.referenceData = '水 25,28,31,34,37,40℃；甘油 25,30,35,40,45,50℃';
    await call(T, 'saveExp', { exp: { ...e, classes: ['810'], status: 'open' } });
    console.log('[mock] 假資料已就緒');
  })());
}

async function call(email: string, action: string, args: object = {}) {
  const r: any = await handle(ctx(), email, { action, args });
  if (!r.ok) throw new Error(action + '：' + r.error);
  return r.data;
}

export async function api(email: string, c: unknown) {
  await init();
  return handle(ctx(), email || '', c);
}

/** 假中繼站：照 relay/Relay.gs 的規則 */
export async function relay(body: string) {
  await init();
  try {
    const b = JSON.parse(body);
    const p = await relayMod.verify(SECRET, b.ticket);
    if (!p || p.op !== b.op) throw new Error('憑證不正確');
    if (!(p.exp > Date.now())) throw new Error('憑證已過期');
    if (p.op === 'put') {
      if (usedPut.has(p.t)) throw new Error('這張憑證已經用過');
      if ((b.files || []).length !== p.n) throw new Error('照片張數不對');
      usedPut.add(p.t);
      const out = b.files.map((f: any, k: number) => { const id = 'mock' + ++seq; files[id] = { mime: f.mime, data: f.data, name: p.names[k] }; return { id, mime: f.mime }; });
      return { ok: true, files: out, receipt: await relayMod.sign(SECRET, { t: p.t, files: out }) };
    }
    if (p.op === 'get') return { ok: true, files: p.ids.map((id: string) => ({ id, ...files[id] })) };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
