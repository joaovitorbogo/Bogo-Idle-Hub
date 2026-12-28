import type { DadoDaFrase, Frase } from '../../shared/para-o-jogo'
import type { Idioma, T } from './i18n'

/** A frase do plano no idioma do painel: números com separador, listas por vírgula e nomes que também são textos. */
export function textoDaFrase(f: Frase, t: T, idioma: Idioma): string {
  const valor = (v: DadoDaFrase): string => typeof v === 'number' ? v.toLocaleString(idioma)
    : typeof v === 'string' ? v : Array.isArray(v) ? v.map(valor).join(', ') : textoDaFrase(v, t, idioma)
  return t(f.chave, Object.fromEntries(Object.entries(f.dados ?? {}).map(([k, v]) => [k, valor(v)])))
}
