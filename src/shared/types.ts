import { FPS_PADRAO } from './fps'
import type { ModuloPokeIdle } from './modulos'
import { RELATORIO_PADRAO, type ConfigRelatorio } from './sessao-jogo'
import type { SeletoresReset } from './zerar-sessao'
import type { TipoBuff } from './buffs'
import type { ObjetivosJogo } from './objetivos'

export type Plataforma = 'twitch' | 'kick'

export interface Game {
  id: string
  nome: string
  url: string
  icone: string
  heartbeat?: { urlPattern: string; maxSilencioMin: number }
  urlVinculo?: { twitch?: string; kick?: string }
  login?: { email: string; senha: string; botao: string } // seletores CSS
  /** Sessão de hunt que o jogo guarda no localStorage (estatísticas do relatório; ver shared/sessao-jogo.ts). */
  /** `seletorNivel`: elemento da página com o nível da conta (o Resumo mostra o nível e quantos subiram na sessão). */
  sessao?: { prefixo: string; seletorNick?: string; seletorNivel?: string; plataformas?: boolean; reset?: SeletoresReset }
}

export interface AbaExtra { titulo: string; url: string }

export interface Profile {
  id: string
  gameId: string
  apelido: string
  cor: string
  partition: string // "persist:game-<uuid>"
  twitchId?: string
  kickId?: string
  extensoes: string[]
  abasExtras: AbaExtra[]
  vinculoConfirmado: { twitch: boolean; kick: boolean }
  autoRelogin: boolean
  ligado: boolean
  /** Módulos PokeIdle ligados/desligados nesta conta (só perfis do PokeIdle); o que falta usa o padrão do módulo. */
  modulos?: Partial<Record<ModuloPokeIdle, boolean>>
}

/** parceiro: entrou (ou foi reconhecido) pela sincronização com os parceiros do PokeIdle; sai quando deixar de ser. */
export interface CanalFarm { slug: string; ativo: boolean; parceiro?: boolean }

export interface RegraTroca {
  id: string
  canal: string
  rewardId: string
  rewardTitulo: string
  modo: 'sempre' | 'manter_reserva'
  reserva?: number
  maxPorDia?: number
  /** Buff do jogo que esta recompensa dá (PokeIdle): com `manterHoras`, só troca enquanto o buff tiver menos que isso. */
  buff?: TipoBuff
  manterHoras?: number
  /** Buff XP: só troca durante um evento de XP com AutoBoost (até cobrir o fim do evento). */
  soEvento?: boolean
  ativa: boolean
}

export interface StreamAccount {
  id: string
  plataforma: Plataforma
  usuario: string
  userId?: string
  partition: string // "persist:twitch-<uuid>" | "persist:kick-<uuid>"
  canais: CanalFarm[] // ordem = prioridade
  regras: RegraTroca[]
  /** Mantém os canais em dia com os parceiros do PokeIdle (lidos do jogo): entra quem virou parceiro, sai quem deixou. */
  seguirParceiros?: boolean
}

export type EstadoConta = 'desligada' | 'conectada' | 'sem_conexao' | 'recarregando' | 'voltou_sozinha' | 'precisa_atencao'
export type EstadoStream = 'parado' | 'farmando' | 'sem_live' | 'relogar' | 'precisa_atencao'

export type TipoEvento =
  | 'conectada' | 'caiu' | 'recarregou' | 'voltou' | 'precisa_atencao'
  | 'pontos' | 'bonus' | 'raid' | 'troca_ok' | 'troca_falhou' | 'troca_pulada'
  | 'relogar' | 'ext' | 'info' | 'erro'

export interface EventoHub {
  ts: number
  tipo: TipoEvento
  texto: string
  perfilId?: string
  contaId?: string
  canal?: string
  valor?: number
  /** Regra de troca que gerou o evento (troca_ok): base do contador "máx. por dia". */
  regraId?: string
  /** Detalhe técnico (troca_falhou: pedido e resposta bruta, sem tokens), para o "Exportar .txt". */
  detalhe?: string
}

export interface Recompensa {
  id: string
  titulo: string
  custo: number
  ativa: boolean
  pausada: boolean
  emEstoque: boolean
  cooldownAte?: number // epoch ms
  maxPorStream?: number
  maxPorUsuarioPorStream?: number
  resgatadasNoStream?: number
  resgatadasPorMimNoStream?: number
  pedeTexto: boolean
  /** Descrição da recompensa (Twitch): a troca precisa repetir igual, senão vem PROPERTIES_MISMATCH. */
  prompt?: string | null
}

export interface CanalStatus { slug: string; aoVivo: boolean; assistindo: boolean; saldo?: number }

export type ModoVisual = 'grade' | 'colunas' | 'foco' | 'painel'

export interface RegrasNotificacao {
  windows: boolean
  som: boolean
  /** Os segredos (webhook do Discord, token do bot) ficam só no cofre; aqui só o indicador. */
  discordConfigurado?: boolean
  telegramConfigurado?: boolean
  /** O chat ID não é segredo. */
  telegramChatId?: string
  tipos: Partial<Record<TipoEvento, boolean>>
  quedasPorHora: number // avisa quando uma conta cai >= N vezes em 1 h
}

export interface Configuracoes {
  modo: ModoVisual
  focoPerfilId?: string
  iniciarComWindows: boolean
  fecharParaBandeja: boolean
  idioma: 'pt-BR' | 'en'
  /** Teto de fps dos jogos (ver shared/fps.ts); config antiga sem o campo recebe o padrão do store. */
  fpsMaximo: number
  /** Aceleração de GPU do Chromium (main/gpu.ts); vale a partir do próximo início do Hub. */
  aceleracaoGpu: boolean
  /** Conta oculta há 2 min vai a 0 fps (main/perf/congelamento.ts). */
  economiaMaxima: boolean
  /** Recarga automática periódica, em minutos (shared/recarga.ts); 0 = desligada. */
  recargaMinutos: number
  /** Impede o repouso do Windows enquanto houver conta ligada. */
  impedirRepouso: boolean
  notificacoes: RegrasNotificacao
  /** O que o relatório mostra das estatísticas do jogo (ver shared/sessao-jogo.ts). */
  relatorio: ConfigRelatorio
  /** Objetivos (diárias/semanais) por jogo; jogo sem entrada usa objetivosPadrao (shared/objetivos.ts). */
  objetivos: Record<string, ObjetivosJogo>
}

export interface ExtensaoInfo { id: string; nome: string; versao: string; pasta: string }

export interface HubData {
  versao: 1
  perfis: Profile[]
  contas: StreamAccount[]
  extensoes: ExtensaoInfo[]
  config: Configuracoes
  /** Jogos fora da lista de sugeridos, criados pelo link em "Outros" (sem automação). */
  jogosExtras: Game[]
  /** Só na saída para o painel: false quando não há cofre (Discord/Telegram ficam desativados). */
  cofreOk?: boolean
}

export interface MoldeTroca {
  plataforma: Plataforma
  method: string
  url: string
  headers: Record<string, string>
  body: string // com marcadores {{rewardId}} {{cost}} {{transactionId}} {{channelId}} {{title}} {{prompt}}
}

export const CONFIG_PADRAO: Configuracoes = {
  modo: 'painel',
  iniciarComWindows: false,
  fecharParaBandeja: true,
  idioma: 'pt-BR',
  fpsMaximo: FPS_PADRAO,
  aceleracaoGpu: false,
  economiaMaxima: true,
  recargaMinutos: 0,
  impedirRepouso: false,
  relatorio: RELATORIO_PADRAO,
  objetivos: {},
  notificacoes: {
    windows: true,
    som: false,
    tipos: { precisa_atencao: true, relogar: true, troca_falhou: true },
    quedasPorHora: 3
  }
}
