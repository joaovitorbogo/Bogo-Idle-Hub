import { describe, expect, it } from 'vitest'
import { rotearComando } from '../../src/main/modulos/cockpit'

const views = [{ perfilId: 'a', tabId: 10 }, { perfilId: 'b', tabId: 11 }]

describe('rotearComando', () => {
  it('entrega à view da própria conta do cockpit', () => { expect(rotearComando('a', 10, views)).toBe(10) })
  it('recusa a view de outra conta (evita compra duplicada)', () => { expect(rotearComando('a', 11, views)).toBeNull() })
  it('recusa cockpit de conta sem view', () => { expect(rotearComando('c', 10, views)).toBeNull() })
  it('recusa aba inexistente', () => { expect(rotearComando('a', 99, views)).toBeNull() })
})
