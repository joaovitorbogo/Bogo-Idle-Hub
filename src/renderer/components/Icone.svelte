<script lang="ts" module>
  // Ícones de traço (24×24, currentColor) desenhados para o Hub.
  export const ICONES = {
    inicio: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
    sino: 'M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0',
    peca: 'M9 3h3a2 2 0 1 1 4 0h3v5a2 2 0 1 1 0 4v7h-5a2 2 0 1 0-4 0H5v-5a2 2 0 1 0 0-4V3z',
    engrenagem: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2l2 3 3.5-.8.8 3.5 3 2-2 3 .8 3.5-3.5.8-2 3-3-2-3.5.8-.8-3.5-3-2 2-3-.8-3.5 3.5-.8z',
    mais: 'M12 5v14M5 12h14',
    seta: 'M9 6l6 6-6 6',
    grade: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
    colunas: 'M4 4h4.5v16H4zM9.75 4h4.5v16h-4.5zM15.5 4H20v16h-4.5z',
    foco: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
    resumo: 'M4 6h16M4 12h16M4 18h10',
    relatorio: 'M4 5h16v11H4zM8 20h8M12 16v4',
    objetivos: 'M4 6l2 2 3-3M4 13l2 2 3-3M12 7h8M12 14h8M4 19h16',
    recolher: 'M4 4h16v16H4zM9 4v16M15 10l-2 2 2 2',
    recarregar: 'M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5',
    lapis: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
    raio: 'M13 3 5 14h6l-1 7 8-11h-6z',
    memoria: 'M5 7h14v10H5zM8 7V4M12 7V4M16 7V4M8 20v-3M12 20v-3M16 20v-3',
    pontos: 'M12 6v.01M12 12v.01M12 18v.01'
  } as const
  export type NomeIcone = keyof typeof ICONES
</script>

<script lang="ts">
  let { nome, tamanho = 16 }: { nome: NomeIcone; tamanho?: number } = $props()
</script>

<svg class="ic" width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d={ICONES[nome]} />
</svg>

<style>
  .ic { flex: none; display: block; }
</style>
