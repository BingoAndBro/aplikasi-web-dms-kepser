/**
 * Memanggil rute API asli dari tes integrasi. `holder.tx` dipasang sebagai `db` aplikasi, dan
 * `holder.sesi` sebagai pengguna yang sedang login (null = belum login). Cara memakainya:
 *
 *   const holder = vi.hoisted(() => ({ tx: null as unknown, sesi: null as unknown }))
 *   vi.mock('#/db/client', async asli => (await import('../helpers/rute')).dbDari(holder, await asli()))
 *   vi.mock('#/lib/auth/local-server-auth', async asli => (await import('../helpers/rute')).sesiDari(holder, await asli()))
 */
export type Holder = { tx: unknown; sesi: unknown }
type Handler = (args: { request: Request; params: Record<string, string> }) => Promise<Response>

export const dbDari = (holder: Holder, asli: typeof import('#/db/client')) => ({
  ...asli,
  get db() {
    return holder.tx ?? asli.db
  },
})

export const sesiDari = (holder: Holder, asli: typeof import('#/lib/auth/local-server-auth')) => ({
  ...asli,
  getLocalServerSession: async () => holder.sesi,
})

export const sesi = (userId: string, ...roles: string[]) => ({
  userId, sessionId: 'sesi', user: { id: userId, username: 'uji', displayName: 'Uji' }, roles, activeRole: roles[0],
})

export async function panggilRute(
  modul: Promise<{ Route: unknown }>,
  method: string,
  { params = {}, query = '', body, origin = 'http://localhost' }: {
    params?: Record<string, string>; query?: string; body?: unknown; origin?: string
  } = {},
): Promise<Response> {
  const route = (await modul).Route as { options: { server: { handlers: Record<string, Handler> } } }
  return route.options.server.handlers[method]({
    params,
    request: new Request(`http://localhost/api/uji${query}`, {
      method,
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  })
}

/** Transaksi rute gagal tepat sebelum commit, setelah semua tulisannya dijalankan. */
export function gagalSebelumCommit<Tx extends object>(tx: Tx): Tx {
  return new Proxy(tx, {
    get(target, prop) {
      if (prop === 'transaction') {
        return (operasi: (inner: unknown) => Promise<unknown>) => (target as unknown as Pick<typeof import('#/db/client')['db'], 'transaction'>).transaction(async (inner) => {
          await operasi(inner)
          throw new Error('commit gagal')
        })
      }
      const nilai = Reflect.get(target, prop, target)
      return typeof nilai === 'function' ? nilai.bind(target) : nilai
    },
  })
}
