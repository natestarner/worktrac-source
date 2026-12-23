import { defineConfig } from 'vite'

// Builds the link-preview function (README.md) into dist/share-preview, after the app itself: one
// self-contained CommonJS file, which is what Azure Functions loads without an install step.
export default defineConfig({
  root: import.meta.dirname,
  publicDir: 'public',
  build: {
    ssr: 'index.js',
    outDir: '../dist/share-preview',
    emptyOutDir: true,
    copyPublicDir: true,
    target: 'node22',
    rolldownOptions: {
      output: { format: 'cjs', entryFileNames: 'share-preview/index.js', codeSplitting: false, exports: 'default' },
    },
  },
  ssr: { noExternal: true },
})
