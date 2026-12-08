import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { resolve } from 'node:path'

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
    plugins: [externalizeDepsPlugin({ exclude: ['electron-chrome-extensions'] })],
    build: {
      // Preload com sandbox não carrega chunks: cada entrada (game, cockpit e idlehub dividem o shim) sai inteira.
      isolatedEntries: true,
      rollupOptions: {
        input: {
          hub: resolve('src/preload/hub.ts'),
          game: resolve('src/preload/game.ts'),
          cockpit: resolve('src/preload/cockpit.ts'),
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
