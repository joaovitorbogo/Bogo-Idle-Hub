/**
 * Cópia simples (JSON) do que vai pelo IPC. O `$state` do Svelte 5 é um Proxy e o structured clone do
 * Electron o recusa ("could not be cloned"); a cópia lê o Proxy e devolve objetos e listas comuns.
 * Só para dados que já são JSON (o storage dos módulos guarda JSON).
 */
export function dadosParaIpc<T>(v: T): T {
  return v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T)
}
