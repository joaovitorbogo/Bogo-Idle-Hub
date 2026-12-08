/** User-Agent de Chrome puro: tira "Electron/x" e o "<app>/x" que o Electron acrescenta. */
export function uaChrome(ua: string): string {
  return ua.replace(/ (?!Mozilla\/|AppleWebKit\/|Chrome\/|Safari\/)[^\s()]+\/[^\s()]+/g, '')
}
