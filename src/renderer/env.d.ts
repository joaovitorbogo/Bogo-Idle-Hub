/// <reference types="svelte" />
/// <reference types="vite/client" />

// svelte-check não resolveu o import de .svelte neste caminho (acentos/espaços); declaração de apoio.
declare module '*.svelte' {
  import type { Component } from 'svelte'
  const componente: Component<any>
  export default componente
}
