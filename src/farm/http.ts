export interface Http {
  request(r: { method: string; url: string; headers?: Record<string, string>; body?: string; timeoutMs?: number }):
    Promise<{ status: number; text: string; headers: Record<string, string> }>
}

export const httpFetch: Http = {
  async request(r) {
    const res = await fetch(r.url, {
      method: r.method, headers: r.headers, body: r.body,
      signal: AbortSignal.timeout(r.timeoutMs ?? 20_000)
    })
    const headers: Record<string, string> = {}
    res.headers.forEach((v, k) => { headers[k] = v })
    return { status: res.status, text: await res.text(), headers }
  }
}
