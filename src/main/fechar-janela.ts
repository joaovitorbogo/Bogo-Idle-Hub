/** Fechar a janela principal esconde na bandeja? Sem bandeja não há como reabrir nem sair: fecha de verdade. */
export function fecharVaiParaBandeja(o: { saindo: boolean; temBandeja: boolean; fecharParaBandeja: boolean }): boolean {
  return !o.saindo && o.temBandeja && o.fecharParaBandeja
}
