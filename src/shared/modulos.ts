// Módulos da PokeIdle Hub portados para dentro do Hub, com liga/desliga por conta.
// Os ids e os campos são contrato (Profile.modulos e a seção "Módulos PokeIdle" do editor).
import type { ExtensaoInfo, Profile } from './types'

export type ModuloPokeIdle = 'autoCaptura' | 'ondeCacar' | 'comparador' | 'treinador' | 'chocadeira' | 'rotomSniper' | 'potencial' | 'rate' | 'passe' | 'pvpQuests' | 'voto' | 'antiThrottle'

export const MODULOS_POKEIDLE: { id: ModuloPokeIdle; titulo: string; descricao: string; padrao: boolean; chaveAoVivo?: string }[] = [
  { id: 'autoCaptura', titulo: 'Auto capturar', descricao: 'Clica nos pokémon da lista "Proximidade para Capturar" (e captura pelo WebSocket com a aba oculta).', padrao: false, chaveAoVivo: 'enabled' },
  { id: 'ondeCacar', titulo: 'Onde caçar? + Auto Hunt', descricao: 'Ranking de hunts por XP/h ou ouro/h, troca automática de hunt, Modo Pokédex e reposição de itens (configurados aqui no Hub: "Só Outland" e o que comprar).', padrao: true },
  { id: 'comparador', titulo: 'Comparador PvE', descricao: 'Botão acima do Auto Hunt: compara o poder PvE de dois pokémon no mesmo nível (o em campo, um da conta ou uma ficha colada).', padrao: true },
  { id: 'treinador', titulo: 'Treinador de XP', descricao: 'Põe os pokémons nos postos das casas e no Exp. Share e, se quiser, troca as últimas vagas da equipe no Centro Pokémon, até o nível alvo, na ordem que você escolher.', padrao: false, chaveAoVivo: 'hub_treinador_ativo' },
  { id: 'chocadeira', titulo: 'Chocadeira automática', descricao: 'Põe os ovos da Bolsa nas chocadeiras livres (do mais valioso ao mais barato, só os tipos que você escolher) e fecha o aviso de ovo chocado.', padrao: false, chaveAoVivo: 'hub_chocadeira_ativo' },
  { id: 'rotomSniper', titulo: 'Rotom Sniper', descricao: 'Compra automática no Mercado da Comunidade por regras; Cockpit com regras, radar, mercado e anúncios.', padrao: false, chaveAoVivo: 'rotom_sniper_enabled' },
  { id: 'potencial', titulo: 'Potencial da evolução final', descricao: 'Selo com a nota da evolução final nos cards da coleção/depot e mover em massa.', padrao: true, chaveAoVivo: 'hub_potencial' },
  { id: 'rate', titulo: '/rate e /rate Mercado', descricao: 'Análise de status, golpes e tipos na ficha; comparativo e preço estimado varrendo o mercado.', padrao: true },
  { id: 'passe', titulo: 'Resgate do Passe de Batalha', descricao: 'Resgata o prêmio do passe quando aparece.', padrao: false, chaveAoVivo: 'hub_passe_auto' },
  { id: 'pvpQuests', titulo: 'Resgate das recompensas do PvP', descricao: 'Faz o "Resgatar tudo" da aba Quests do PvP (diárias, semanais e desafios de temporada) assim que uma quest fica pronta e fecha o aviso de prêmio.', padrao: false, chaveAoVivo: 'hub_pvp_auto' },
  { id: 'voto', titulo: 'Voto automático no IdleHub', descricao: 'Vota no idlehub.io quando o voto estiver disponível (exige login no idlehub.io nesta conta).', padrao: false, chaveAoVivo: 'hub_voto_auto' },
  { id: 'antiThrottle', titulo: 'Manter ativo em segundo plano', descricao: 'Reforços da extensão (Web Lock, áudio mudo, visibilidade forçada) além do que o Hub já faz.', padrao: true }
]

export type FlagsModulos = Record<ModuloPokeIdle, boolean>

/** Jogo do catálogo que recebe os módulos. */
export const JOGO_POKEIDLE = 'pokeidle'

/** O catálogo com o PokeIdle primeiro (é o jogo padrão de um perfil novo); os outros mantêm a ordem. */
export function jogosNaOrdem<T extends { id: string }>(jogos: T[]): T[] {
  return [...jogos.filter((j) => j.id === JOGO_POKEIDLE), ...jogos.filter((j) => j.id !== JOGO_POKEIDLE)]
}
/** Nome do manifesto da extensão original: ligada no perfil, o Hub não injeta os módulos (ela já faz isso). */
export const NOME_EXTENSAO_POKEIDLE = 'PokeIdle Hub'
/** O chrome.runtime.id que os scripts dos módulos veem (content_script.js só confere se existe). */
export const ID_EXTENSAO_MODULOS = 'bogo-modulos-pokeidle'

/** O que vale para o perfil: o salvo em Profile.modulos (só booleano; um import estranho não liga nada), senão o padrão. */
export function flagsEfetivas(salvo: Partial<Record<ModuloPokeIdle, boolean>> | undefined): FlagsModulos {
  return Object.fromEntries(MODULOS_POKEIDLE.map((m) => {
    const v = salvo?.[m.id]
    return [m.id, typeof v === 'boolean' ? v : m.padrao]
  })) as FlagsModulos
}

/** A extensão PokeIdle Hub (achada pelo nome do manifesto, não pelo id) está ligada no perfil. */
export function temExtensaoPokeIdle(perfil: Profile, extensoes: ExtensaoInfo[]): boolean {
  return extensoes.some((x) => x.nome === NOME_EXTENSAO_POKEIDLE && perfil.extensoes.includes(x.id))
}

/** Módulos que a view do perfil recebe: nenhum fora do PokeIdle ou com a extensão PokeIdle Hub ligada. */
export function flagsDoPerfil(perfil: Profile, extensoes: ExtensaoInfo[]): FlagsModulos {
  if (perfil.gameId !== JOGO_POKEIDLE || temExtensaoPokeIdle(perfil, extensoes)) return nenhumModulo()
  return flagsEfetivas(perfil.modulos)
}

export function nenhumModulo(): FlagsModulos {
  return Object.fromEntries(MODULOS_POKEIDLE.map((m) => [m.id, false])) as FlagsModulos
}

/**
 * O que fazer quando as flags de um perfil mudam.
 * - gravar: chaves "ao vivo" do storage dos módulos (o script já injetado reage pelo onChanged);
 * - recarregar: a página atual precisa de scripts que não tem, ou tem um que só sai recarregando
 *   (módulo sem chaveAoVivo). Só quando as flags do perfil mudaram: um 'mudou' qualquer do store não mexe na conta.
 *   `injetado` = o que a página atual recebeu; null = nenhuma página do jogo com módulos (ex.: view fora do pokeidle.io).
 */
export function planoDeMudanca(antes: FlagsModulos, depois: FlagsModulos, injetado: FlagsModulos | null): { gravar: Record<string, boolean>; recarregar: boolean } {
  const gravar: Record<string, boolean> = {}
  let recarregar = false
  const mudou = MODULOS_POKEIDLE.some((m) => antes[m.id] !== depois[m.id])
  for (const m of MODULOS_POKEIDLE) {
    if (m.chaveAoVivo && antes[m.id] !== depois[m.id]) gravar[m.chaveAoVivo] = depois[m.id]
    if (!injetado || !mudou) continue
    if (depois[m.id] && !injetado[m.id]) recarregar = true
    if (!depois[m.id] && injetado[m.id] && !m.chaveAoVivo) recarregar = true
  }
  return { gravar, recarregar }
}
