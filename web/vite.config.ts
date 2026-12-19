import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

/**
 * npm run dev:mock：在 dev server 上跑假資料版後端，不用部署就能看畫面。
 *   /__mock/api       PGlite＋闖關系統資料夾裡真正的 lab handle()（套正式 migration）
 *   /__mock/relay     假的雲端硬碟中繼站（照片存在記憶體）
 *   /__mock/accounts  登入畫面可選的假帳號
 */
function mockApi(): Plugin {
  return {
    name: 'mock-api',
    apply: 'serve',
    configureServer(server) {
      interface Mod { init(): Promise<void>; api(email: string, call: unknown): Promise<unknown>; relay(body: string): Promise<unknown>; ACCOUNTS: unknown }
      let mod: Promise<Mod> | null = null
      // 用 Node 原生載入（不經 Vite 打包）
      const load = () => (mod ||= import(/* @vite-ignore */ pathToFileURL(path.resolve(import.meta.dirname, 'scripts/mock-server.ts')).href) as Promise<Mod>)
      load().then(m => m.init()).catch(e => console.error('[mock]', e))
      server.middlewares.use(async (req, res, next) => {
        const url = req.url || ''
        if (!url.startsWith('/__mock/')) return next()
        try {
          const chunks: Buffer[] = []
          for await (const c of req) chunks.push(c as Buffer)
          const body = Buffer.concat(chunks).toString('utf8')
          const m = await load()
          let out: unknown
          if (url === '/__mock/api') { const { email, call } = JSON.parse(body); out = await m.api(email, call) }
          else if (url === '/__mock/relay') out = await m.relay(body)
          else if (url === '/__mock/accounts') out = m.ACCOUNTS
          else return next()
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify(out))
        } catch (e) {
          res.statusCode = 500
          res.end(JSON.stringify({ ok: false, error: '假資料伺服器錯誤：' + (e instanceof Error ? e.message : String(e)) }))
        }
      })
    },
  }
}

// GitHub Pages 放在 https://<帳號>.github.io/<repo>/，用相對路徑
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react(), tailwindcss(), ...(mode === 'mock' ? [mockApi()] : [])],
  define: { 'import.meta.env.VITE_MOCK': JSON.stringify(mode === 'mock' ? '1' : '') },
}))
