import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [
    vue(),
    {
      name: 'extension-notices',
      generateBundle() {
        const dependencies = ['@phosphor-icons/vue', 'vue', 'dompurify', 'turndown', 'marked']
        const notices = dependencies.map(
          (name) => name + '\n\n' + readFileSync('node_modules/' + name + '/LICENSE', 'utf8'),
        )
        this.emitFile({
          type: 'asset',
          fileName: 'THIRD_PARTY_NOTICES.txt',
          source: [readFileSync('THIRD_PARTY_NOTICES.txt', 'utf8'), ...notices].join('\n\n'),
        })
      },
    },
    {
      name: 'classic-content-script',
      generateBundle(_, bundle) {
        const bridge = bundle['bridge.js']
        if (bridge?.type !== 'chunk' || bridge.imports.length || bridge.dynamicImports.length) {
          this.error('The content script must be a self-contained classic script.')
        }
        bridge.code = '(()=>{\n' + bridge.code + '\n})()'
      },
    },
  ],
  base: './',
  build: {
    target: 'chrome120',
    rollupOptions: {
      input: {
        main: 'index.html',
        background: 'src/browser/background.ts',
        bridge: 'src/browser/bridge.ts',
      },
      output: { entryFileNames: '[name].js' },
    },
  },
})
