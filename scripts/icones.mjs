// Gera resources/icon.png (256x256) e resources/tray.png (32x32): "B" branco sobre fundo roxo #7c5cff.
// Uso: npx electron scripts/icones.mjs   (janela oculta, fecha sozinha; os PNGs vão para o repositório)
import { app, BrowserWindow } from 'electron'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..')
const desenhar = (tam) => `(() => {
  const c = document.createElement('canvas'); c.width = c.height = ${tam}
  const g = c.getContext('2d'), r = ${tam} * 0.2
  g.fillStyle = '#7c5cff'
  g.beginPath(); g.roundRect(0, 0, ${tam}, ${tam}, r); g.fill()
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'
  g.font = '700 ' + Math.round(${tam} * 0.66) + 'px "Segoe UI", Arial, sans-serif'
  g.fillText('B', ${tam} / 2, ${tam} * 0.54)
  return c.toDataURL('image/png')
})()`

app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, webPreferences: { offscreen: false } })
  try {
    await w.loadURL('data:text/html,<meta charset=utf-8>')
    mkdirSync(join(raiz, 'resources'), { recursive: true })
    for (const [nome, tam] of [['icon.png', 256], ['tray.png', 32]]) {
      const url = await w.webContents.executeJavaScript(desenhar(tam))
      writeFileSync(join(raiz, 'resources', nome), Buffer.from(url.split(',')[1], 'base64'))
      console.log(`resources/${nome} (${tam}x${tam})`)
    }
    app.exit(0)
  } catch (e) { console.error('FALHOU:', e); app.exit(1) }
})
