// 前端呼叫後端：Google 登入（Supabase Auth，和闖關系統同一個專案）＋ Edge Function `lab`（body { action, args, as }）
// 照片：向 lab 拿憑證 → 直接送到雲端硬碟中繼站（Apps Script）→ 把收據交回 lab。
// 本機假資料模式（npm run dev:mock）改呼叫 /__mock/api、/__mock/relay。
import type { SupabaseClient } from '@supabase/supabase-js';

export const MOCK = import.meta.env.VITE_MOCK === '1';
const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const QUEST_URL = (import.meta.env.VITE_QUEST_URL as string | undefined) || '';

let sb: Promise<SupabaseClient> | null = null;
function client() {
  if (!URL_ || !KEY) return Promise.reject(new ApiError('沒有設定 Supabase 網址（.env.local 的 VITE_SUPABASE_URL、VITE_SUPABASE_ANON_KEY）'));
  return (sb ||= import('@supabase/supabase-js').then(m => m.createClient(URL_, KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } })));
}

export class ApiError extends Error {}

// ---------- 登入 ----------
const MOCK_KEY = 'mock-email';
export async function currentEmail(): Promise<string | null> {
  if (MOCK) return sessionStorage.getItem(MOCK_KEY);
  const { data } = await (await client()).auth.getSession();
  return data.session?.user.email ?? null;
}
export async function signIn(mockEmail?: string) {
  if (MOCK) { sessionStorage.setItem(MOCK_KEY, String(mockEmail || '').trim().toLowerCase()); return; }
  const redirectTo = location.origin + location.pathname;
  const { error } = await (await client()).auth.signInWithOAuth({ provider: 'google', options: { redirectTo, queryParams: { prompt: 'select_account' } } });
  if (error) throw new ApiError('Google 登入失敗：' + error.message);
}
export async function signOut() {
  setAs(null);
  if (MOCK) { sessionStorage.removeItem(MOCK_KEY); return; }
  await (await client()).auth.signOut();
}
export function onAuthChange(cb: () => void) {
  if (MOCK) return () => {};
  let off = () => {};
  let gone = false;
  client().then(c => { if (gone) return; const { data } = c.auth.onAuthStateChange(() => cb()); off = () => data.subscription.unsubscribe(); }, () => {});
  return () => { gone = true; off(); };
}

// ---------- 老師用學生身分測試（as＝roster.id），存在分頁 ----------
const AS_KEY = 'lab-as';
export const getAs = () => sessionStorage.getItem(AS_KEY);
export function setAs(id: string | null) { if (id) sessionStorage.setItem(AS_KEY, id); else sessionStorage.removeItem(AS_KEY); }

// ---------- 呼叫 API ----------
type Resp<T> = { ok: true; data: T } | { ok: false; error: string };

export async function call<T = any>(action: string, args: Record<string, unknown> = {}): Promise<T> {
  const as = getAs();
  const body = { action, args, ...(as ? { as } : {}) };
  let r: Resp<T>;
  try {
    if (MOCK) {
      const res = await fetch('/__mock/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: sessionStorage.getItem(MOCK_KEY), call: body }) });
      r = await res.json();
    } else {
      const { data } = await (await client()).auth.getSession();
      const jwt = data.session?.access_token;
      if (!jwt) throw new ApiError('請先用學校的 Google 帳號登入');
      const res = await fetch(URL_ + '/functions/v1/lab', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + jwt, apikey: KEY! },
        body: JSON.stringify(body),
      });
      r = await res.json().catch(() => ({ ok: false, error: '伺服器回應格式錯誤（' + res.status + '）' }));
    }
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError('連不上伺服器，請檢查網路後再試一次');
  }
  if (!r.ok) throw new ApiError(r.error);
  return r.data;
}

// ---------- 雲端硬碟中繼站 ----------
/** text/plain 送出：Apps Script 網頁應用程式不支援 CORS 預檢，用簡單請求才能跨網域 */
async function relayPost<T>(url: string, body: object): Promise<T> {
  let out: any;
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow' });
    out = await res.json();
  } catch {
    throw new ApiError('照片伺服器連不上，請檢查網路後再試一次');
  }
  if (!out?.ok) throw new ApiError(out?.error || '照片伺服器發生錯誤');
  return out;
}

export interface Pick { preview: string; mime: string; data: string; portrait: boolean }

/** 上傳照片：uploadStart → 中繼站 → uploadFinish；回傳 uploadFinish 的結果 */
export async function uploadPhotos(expId: string, stepId: string, picks: Pick[]) {
  const t = await call<{ relayUrl: string; ticket: string }>('uploadStart', { expId, stepId, count: picks.length });
  const r = await relayPost<{ receipt: string }>(t.relayUrl, { op: 'put', ticket: t.ticket, files: picks.map(p => ({ mime: p.mime, data: p.data })) });
  return call('uploadFinish', { ticket: t.ticket, receipt: r.receipt });
}

/** 讀照片：拿到 data URL 陣列 */
export async function loadPhotos(p: { relayUrl: string; ticket: string; count: number }) {
  if (!p.count) return [];
  const r = await relayPost<{ files: { mime: string; data: string }[] }>(p.relayUrl, { op: 'get', ticket: p.ticket });
  return r.files.map(f => 'data:' + f.mime + ';base64,' + f.data);
}
export const photosOf = async (uploadId: string) => loadPhotos(await call('photoTicket', { uploadId }));

/** 手機照片常 4～8 MB：上傳前縮到長邊 1600px 的 JPEG */
export function compressImage(file: File): Promise<Pick> {
  return new Promise((resolve, reject) => {
    if (file.type && !file.type.startsWith('image/')) return reject(new ApiError('請選擇圖片檔'));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const MAX = 1600, k = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      const dataUrl = c.toDataURL('image/jpeg', 0.82);
      resolve({ preview: dataUrl, mime: 'image/jpeg', data: dataUrl.split(',')[1], portrait: c.height >= c.width });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new ApiError('這張照片讀不出來，請改用相機直接拍照或換一張（JPG／PNG）')); };
    img.src = url;
  });
}
