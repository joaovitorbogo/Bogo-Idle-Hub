import { Menu, Tray, nativeImage, type BaseWindow } from 'electron'

export interface DepsBandeja {
  janela: BaseWindow
  /** Pausa/retoma o farm (Twitch/Kick). */
  pausarFarm: (pausar: boolean) => void
  sair: () => void
  /** Caminho do PNG da bandeja (resources/tray.png). */
  icone: string
}

export interface BandejaHub extends Tray {
  /** Texto do tooltip: contas ligadas e farmando. */
  atualizarTooltip(ligadas: number, farmando: number): void
}

export function mostrarJanela(janela: BaseWindow): void {
  if (janela.isDestroyed()) return
  if (janela.isMinimized()) janela.restore()
  janela.show()
  janela.focus()
}

export function criarBandeja(d: DepsBandeja): BandejaHub {
  const tray = new Tray(nativeImage.createFromPath(d.icone)) as BandejaHub
  let pausado = false
  const montar = () => Menu.buildFromTemplate([
    { label: 'Mostrar Bogo-Idle-Hub', click: () => mostrarJanela(d.janela) },
    {
      label: pausado ? 'Retomar farm' : 'Pausar farm', type: 'checkbox', checked: pausado,
      click: (item) => { pausado = item.checked; d.pausarFarm(pausado); tray.setContextMenu(montar()) }
    },
    { type: 'separator' },
    { label: 'Sair', click: d.sair }
  ])
  tray.setContextMenu(montar())
  tray.setToolTip('Bogo-Idle-Hub')
  tray.on('click', () => mostrarJanela(d.janela))
  tray.atualizarTooltip = (ligadas, farmando) => {
    tray.setToolTip(`Bogo-Idle-Hub\n${ligadas} conta(s) ligada(s) · ${farmando} farmando${pausado ? ' (farm pausado)' : ''}`)
  }
  return tray
}
