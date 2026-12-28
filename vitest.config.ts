import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vitest/config'
// O plugin deixa um teste importar e desenhar um componente do painel (ver tests/renderer/onde-passar.test.ts).
export default defineConfig({ plugins: [svelte({ configFile: false })], test: { include: ['tests/**/*.test.ts'], environment: 'node' } })
