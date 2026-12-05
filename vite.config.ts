import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Окно Electron открывает dist/ui/index.html с диска, поэтому пути к файлам относительные (base './').
export default defineConfig({
  root: 'src/ui',
  base: './',
  plugins: [react()],
  build: { outDir: '../../dist/ui', emptyOutDir: true },
})
