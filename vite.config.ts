import babel from '@rolldown/plugin-babel'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Окно Electron открывает dist/ui/index.html с диска, поэтому пути к файлам относительные (base './').
export default defineConfig({
  root: 'src/ui',
  base: './',
  plugins: [
    react(),
    // React Compiler. panicThreshold 'all_errors': компонент, который компилятор не может
    // скомпилировать (нарушены правила React), роняет сборку, а не пропускается молча.
    babel({ presets: [reactCompilerPreset({ panicThreshold: 'all_errors' })] }),
  ],
  build: { outDir: '../../dist/ui', emptyOutDir: true },
})
