import { derived, writable } from 'svelte/store'

export type Idioma = 'pt-BR' | 'en'
type Dic = Record<string, string>

const ptBR: Dic = {
  'so.pt': 'Só em português',
  'app.nome': 'Bogo-Idle-Hub',
  'modo.grade': 'Grade', 'modo.painel': 'Painel', 'modo.foco': 'Foco',
  'topo.config': 'Configurações', 'topo.historico': 'Histórico',
  'topo.ram': 'RAM', 'topo.cpu': 'CPU',
  'em_breve': 'Em breve',
  'side.nova': '+ Nova conta', 'side.vazio': 'Nenhuma conta ainda.',
  'side.destacar': 'Destacar na grade (som e fps cheio para essa conta)',
  'side.editar': 'Editar',
  'estado.desligada': 'Desligada', 'estado.conectada': 'Conectada', 'estado.sem_conexao': 'Sem conexão',
  'estado.recarregando': 'Recarregando', 'estado.voltou_sozinha': 'Voltou sozinha', 'estado.precisa_atencao': 'Precisa de atenção',
  'stream.parado': 'parado', 'stream.farmando': 'farmando', 'stream.sem_live': 'sem live',
  'stream.relogar': 'precisa relogar', 'stream.precisa_atencao': 'precisa de atenção',
  'stream.sem_conta': 'sem conta vinculada',
  'resumo.titulo': 'Resumo do dia', 'resumo.ligadas': 'Contas ligadas', 'resumo.horas': 'Horas ligadas',
  'resumo.quedas': 'Quedas', 'resumo.memoria': 'Memória', 'resumo.pontos': 'Pontos', 'resumo.trocas': 'Trocas',
  'perfil.quedas': '{n} quedas hoje', 'perfil.queda_um': '1 queda hoje',
  'perfil.ligado': 'ligada há {tempo}', 'perfil.desligado': 'desligada',
  'perfil.proxima': 'Próxima troca', 'perfil.nenhuma': '—',
  'perfil.saldo': 'Saldo', 'perfil.sem_eventos': 'Sem eventos ainda.', 'perfil.eventos': 'Últimos eventos',
  'perfil.sem_contas': 'sem Twitch/Kick vinculados',
  'painel.vazio': 'Crie sua primeira conta pela barra lateral.',
  'foco.vazio': 'Escolha uma conta na barra lateral.',
  'grade.dica': 'Para destacar uma conta na grade, clique nela na barra lateral.',
  'barra.recarregar': 'Recarregar', 'barra.extensoes': 'Extensões', 'barra.abas': 'Abas extras',
  'barra.vinculo': 'Abrir vínculo', 'barra.devtools': 'DevTools',
  'editor.removido': 'Esta conta foi removida.', 'editor.titulo_novo': 'Nova conta', 'editor.titulo_editar': 'Editar conta',
  'editor.jogo': 'Jogo', 'editor.apelido': 'Apelido', 'editor.cor': 'Cor', 'editor.ligada': 'Ligada',
  'editor.twitch': 'Conta Twitch', 'editor.kick': 'Conta Kick', 'editor.nenhuma': '(nenhuma)', 'editor.nova_conta': '+ nova',
  'editor.ja_vinculei': 'Já vinculei no jogo', 'editor.abrir_vinculo': 'Abrir página de vínculo',
  'editor.sem_vinculo': 'Este jogo não tem página de vínculo cadastrada.',
  'editor.salvar_antes': 'Salve a conta antes de abrir a página de vínculo.',
  'editor.extensoes': 'Extensões ligadas', 'editor.sem_extensoes': 'Nenhuma extensão instalada.',
  'editor.abas': 'Abas extras', 'editor.aba_titulo': 'Título', 'editor.aba_url': 'Endereço (https://…)', 'editor.aba_add': '+ aba',
  'editor.relogin': 'Entrar sozinho quando a sessão cair', 'editor.email': 'E-mail', 'editor.senha': 'Senha',
  'editor.salvar': 'Salvar', 'editor.cancelar': 'Cancelar', 'editor.remover': 'Remover conta', 'editor.confirmar_remover': 'Confirmar remoção',
  'editor.apelido_obrigatorio': 'Dê um apelido à conta.',
  'twitch.conectar': 'Conectar Twitch', 'twitch.cancelar': 'Cancelar login', 'twitch.copiar': 'Copiar', 'twitch.copiado': 'Copiado',
  'twitch.digite': 'Digite este código na janela da Twitch que abriu:', 'twitch.restante': 'Expira em', 'twitch.aguardando': 'Aguardando o código…',
  'twitch.conectada': 'Conectada como', 'twitch.nova_nome': 'Nova conta Twitch', 'twitch.falhou': 'Falha no login',
  'kick.conectar': 'Conectar Kick', 'kick.nova_nome': 'Nova conta Kick',
  'kick.conectada': 'Conectada como',
  'kick.aguardando': 'Entre na sua conta na janela da Kick que abriu; ela fecha sozinha depois do login.',
  'perfil.resolver': 'Resolver', 'perfil.resolver_dica': 'Abre a janela da Kick desta conta para entrar de novo ou passar pelo Cloudflare',
  'hist.titulo': 'Histórico', 'hist.perfil': 'Conta', 'hist.tipo': 'Tipo', 'hist.todas': 'Todas', 'hist.todos': 'Todos',
  'hist.vazio': 'Nenhum evento.', 'hist.fechar': 'Fechar',
  'cfg.titulo': 'Configurações', 'cfg.idioma': 'Idioma', 'cfg.iniciar': 'Iniciar com o Windows',
  'cfg.bandeja': 'Fechar para a bandeja', 'cfg.notif': 'Notificações', 'cfg.notif_windows': 'Avisos do Windows',
  'cfg.notif_som': 'Som nos avisos', 'cfg.quedas': 'Avisar após N quedas em 1 h',
  'cfg.contas': 'Contas de streaming', 'cfg.conectar_twitch': 'Conectar Twitch', 'cfg.conectar_kick': 'Conectar Kick',
  'cfg.extensoes': 'Extensões do Chrome', 'cfg.instalar_ext': 'Instalar extensão',
  'cfg.dados': 'Dados', 'cfg.exportar': 'Exportar', 'cfg.importar': 'Importar', 'cfg.fechar': 'Fechar',
  'tipo.conectada': 'Conectada', 'tipo.caiu': 'Caiu', 'tipo.recarregou': 'Recarregou', 'tipo.voltou': 'Voltou',
  'tipo.precisa_atencao': 'Precisa de atenção', 'tipo.pontos': 'Pontos', 'tipo.bonus': 'Bônus', 'tipo.raid': 'Raid',
  'tipo.troca_ok': 'Troca feita', 'tipo.troca_falhou': 'Troca falhou', 'tipo.troca_pulada': 'Troca pulada',
  'tipo.relogar': 'Relogar', 'tipo.ext': 'Extensão', 'tipo.info': 'Info', 'tipo.erro': 'Erro'
}

const en: Dic = {
  'modo.grade': 'Grid', 'modo.painel': 'Dashboard', 'modo.foco': 'Focus',
  'topo.config': 'Settings', 'topo.historico': 'History',
  'em_breve': 'Coming soon',
  'side.nova': '+ New account', 'side.vazio': 'No accounts yet.',
  'side.destacar': 'Highlight in the grid (full fps and sound for this account)',
  'side.editar': 'Edit',
  'estado.desligada': 'Off', 'estado.conectada': 'Connected', 'estado.sem_conexao': 'No connection',
  'estado.recarregando': 'Reloading', 'estado.voltou_sozinha': 'Recovered', 'estado.precisa_atencao': 'Needs attention',
  'stream.parado': 'idle', 'stream.farmando': 'farming', 'stream.sem_live': 'offline',
  'stream.relogar': 'needs login', 'stream.precisa_atencao': 'needs attention',
  'stream.sem_conta': 'no linked account',
  'resumo.titulo': 'Today', 'resumo.ligadas': 'Accounts on', 'resumo.horas': 'Hours on',
  'resumo.quedas': 'Drops', 'resumo.memoria': 'Memory', 'resumo.pontos': 'Points', 'resumo.trocas': 'Redeems',
  'perfil.quedas': '{n} drops today', 'perfil.queda_um': '1 drop today',
  'perfil.ligado': 'up for {tempo}', 'perfil.desligado': 'off',
  'perfil.proxima': 'Next redeem', 'perfil.saldo': 'Balance', 'perfil.sem_eventos': 'No events yet.', 'perfil.eventos': 'Latest events',
  'perfil.sem_contas': 'no Twitch/Kick linked',
  'painel.vazio': 'Create your first account from the sidebar.',
  'foco.vazio': 'Pick an account in the sidebar.',
  'grade.dica': 'To highlight an account in the grid, click it in the sidebar.',
  'barra.recarregar': 'Reload', 'barra.extensoes': 'Extensions', 'barra.abas': 'Extra tabs',
  'barra.vinculo': 'Open link page',
  'editor.removido': 'This account was removed.', 'editor.titulo_novo': 'New account', 'editor.titulo_editar': 'Edit account',
  'editor.jogo': 'Game', 'editor.apelido': 'Nickname', 'editor.cor': 'Color', 'editor.ligada': 'On',
  'editor.twitch': 'Twitch account', 'editor.kick': 'Kick account', 'editor.nenhuma': '(none)', 'editor.nova_conta': '+ new',
  'editor.ja_vinculei': 'Already linked in the game', 'editor.abrir_vinculo': 'Open link page',
  'editor.sem_vinculo': 'This game has no link page configured.',
  'editor.salvar_antes': 'Save the account before opening the link page.',
  'editor.extensoes': 'Enabled extensions', 'editor.sem_extensoes': 'No extensions installed.',
  'editor.abas': 'Extra tabs', 'editor.aba_titulo': 'Title', 'editor.aba_url': 'Address (https://…)', 'editor.aba_add': '+ tab',
  'editor.relogin': 'Sign in automatically when the session drops', 'editor.email': 'E-mail', 'editor.senha': 'Password',
  'editor.salvar': 'Save', 'editor.cancelar': 'Cancel', 'editor.remover': 'Remove account', 'editor.confirmar_remover': 'Confirm removal',
  'editor.apelido_obrigatorio': 'Give the account a nickname.',
  'twitch.conectar': 'Connect Twitch', 'twitch.cancelar': 'Cancel login', 'twitch.copiar': 'Copy', 'twitch.copiado': 'Copied',
  'twitch.digite': 'Enter this code in the Twitch window that opened:', 'twitch.restante': 'Expires in', 'twitch.aguardando': 'Waiting for the code…',
  'kick.conectar': 'Connect Kick', 'kick.nova_nome': 'New Kick account',
  'kick.conectada': 'Connected as',
  'kick.aguardando': 'Sign in to your account in the Kick window that opened; it closes by itself after login.',
  'perfil.resolver': 'Fix', 'perfil.resolver_dica': "Opens this account's Kick window to sign in again or pass Cloudflare",
  'twitch.conectada': 'Connected as', 'twitch.nova_nome': 'New Twitch account', 'twitch.falhou': 'Login failed',
  'hist.titulo': 'History', 'hist.perfil': 'Account', 'hist.tipo': 'Type', 'hist.todas': 'All', 'hist.todos': 'All',
  'hist.vazio': 'No events.', 'hist.fechar': 'Close',
  'cfg.titulo': 'Settings', 'cfg.idioma': 'Language', 'cfg.iniciar': 'Start with Windows',
  'cfg.bandeja': 'Close to tray', 'cfg.notif': 'Notifications', 'cfg.notif_windows': 'Windows alerts',
  'cfg.notif_som': 'Alert sound', 'cfg.quedas': 'Alert after N drops in 1 h',
  'cfg.contas': 'Streaming accounts', 'cfg.conectar_twitch': 'Connect Twitch', 'cfg.conectar_kick': 'Connect Kick',
  'cfg.extensoes': 'Chrome extensions', 'cfg.instalar_ext': 'Install extension',
  'cfg.dados': 'Data', 'cfg.exportar': 'Export', 'cfg.importar': 'Import', 'cfg.fechar': 'Close',
  'tipo.conectada': 'Connected', 'tipo.caiu': 'Dropped', 'tipo.recarregou': 'Reloaded', 'tipo.voltou': 'Recovered',
  'tipo.precisa_atencao': 'Needs attention', 'tipo.pontos': 'Points', 'tipo.bonus': 'Bonus', 'tipo.raid': 'Raid',
  'tipo.troca_ok': 'Redeemed', 'tipo.troca_falhou': 'Redeem failed', 'tipo.troca_pulada': 'Redeem skipped',
  'tipo.relogar': 'Relogin', 'tipo.ext': 'Extension', 'tipo.erro': 'Error'
}

const dicionarios: Record<Idioma, Dic> = { 'pt-BR': ptBR, en }

export type T = (chave: string, vars?: Record<string, string | number>) => string

/** Devolve a função de tradução: idioma → pt-BR → a própria chave. */
export function criarT(idioma: Idioma): T {
  return (chave, vars) => {
    const bruto = dicionarios[idioma]?.[chave] ?? ptBR[chave] ?? chave
    return vars ? bruto.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : bruto
  }
}

export const idioma = writable<Idioma>('pt-BR')
/** Store reativa: nos componentes use `$t('chave')`. */
export const t = derived(idioma, ($i) => criarT($i))
