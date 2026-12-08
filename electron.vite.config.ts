import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'

/**
 * Preload com sandbox não consegue `require` de um chunk ao lado. Se o idlehub.cjs dividisse módulos com o
 * game.cjs (shim, canais), o Rollup criaria um chunk compartilhado e os dois preloads quebrariam. Os imports
 * locais do idlehub.ts ganham `?idlehub`: viram módulos próprios e ficam dentro do idlehub.cjs.
 */
const preloadIdlehubIsolado = (): Plugin => ({
  name: 'preload-idlehub-isolado',
  enforce: 'pre',
  async resolveId(source, importer, opcoes) {
    if (!importer || !source.startsWith('.')) return null
    if (!importer.includes('?idlehub') && !/preload[\\/]idlehub\.ts$/.test(importer)) return null
    const r = await this.resolve(source, importer.replace(/\?.*$/, ''), { ...opcoes, skipSelf: true })
    return r && !r.external ? { ...r, id: r.id.replace(/\?.*$/, '') + '?idlehub' } : null
  }
})

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: {
          index: resolve('src/main/index.ts'),
          farm: resolve('src/farm/index.ts')
        }
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: ['electron-chrome-extensions'] }), preloadIdlehubIsolado()],
    build: {
      rollupOptions: {
        input: {
          hub: resolve('src/preload/hub.ts'),
          game: resolve('src/preload/game.ts'),
          idlehub: resolve('src/preload/idlehub.ts'),
          'power-shim': resolve('src/preload/power-shim.ts')
        },
        output: { format: 'cjs', entryFileNames: '[name].cjs' }
      }
    }
  },
  renderer: {
    root: 'src/renderer',
    plugins: [svelte()],
    build: { rollupOptions: { input: resolve('src/renderer/index.html') } }
  }
})
