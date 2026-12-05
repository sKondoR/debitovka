// Собирает main-процесс Electron и preload в dist/electron. Интерфейс собирает Vite в dist/ui.
import { cp, rm } from 'node:fs/promises'
import { build } from 'esbuild'

const out = 'dist/electron'
await rm(out, { recursive: true, force: true })

await build({
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  sourcemap: true,
  logLevel: 'info',
  entryPoints: { main: 'src/electron/main.ts', preload: 'src/electron/preload.ts' },
  outdir: out,
  outExtension: { '.js': '.cjs' },
  external: ['electron'],
})
await cp('src/electron/icon.png', `${out}/icon.png`)
