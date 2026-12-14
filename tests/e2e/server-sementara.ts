/** Server aplikasi sekali pakai untuk E2E. Pemanggil yang membuat dan menghapus basis data serta folder penyimpanannya. */
import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { request } from 'node:https'

const TUNGGU_SERVER_MS = 120_000

/** Tanpa `google`, env Google dikosongkan supaya `.env` tidak mengisinya: E2E tidak boleh memanggil Google asli. */
export function envServer({ port, databaseUrl, storageRoot, google }: {
  port: number
  databaseUrl: string
  storageRoot: string
  google?: { url: string; kunci: Buffer; kunciRobot: string }
}): NodeJS.ProcessEnv {
  return {
    ...process.env,
    DATABASE_URL: databaseUrl,
    DMS_LOCAL_STORAGE_ROOT: storageRoot,
    DMS_FILE_TOKEN_SECRET: randomBytes(32).toString('hex'),
    DMS_SESSION_COOKIE_SECURE: 'false',
    APP_URL: `https://127.0.0.1:${port}`,
    GOOGLE_OAUTH_CLIENT_ID: google ? 'tiruan.apps.googleusercontent.com' : '',
    GOOGLE_OAUTH_CLIENT_SECRET: google ? 'tiruan' : '',
    DMS_DRIVE_TOKEN_KEY: google ? google.kunci.toString('base64') : '',
    DMS_DRIVE_ROBOT_KEY_FILE: google?.kunciRobot ?? '',
    E2E_GOOGLE_URL: google?.url ?? '',
    HOST: '127.0.0.1',
    PORT: String(port),
  }
}

function serverMenjawab(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    // Sertifikat pengembangan ditandatangani sendiri; hanya untuk 127.0.0.1.
    const req = request(`https://127.0.0.1:${port}/login`, { rejectUnauthorized: false, timeout: 60_000 }, (res) => {
      res.resume()
      resolve(res.statusCode === 200)
    })
    req.on('error', () => resolve(false))
    req.on('timeout', () => { req.destroy(); resolve(false) })
    req.end()
  })
}

async function tungguServer(server: ChildProcess, port: number) {
  const batas = Date.now() + TUNGGU_SERVER_MS
  while (Date.now() < batas) {
    if (server.exitCode !== null) throw new Error(`Server berhenti lebih dulu. Apakah port ${port} sedang dipakai?`)
    if (await serverMenjawab(port)) return
    await new Promise(resolve => setTimeout(resolve, 1000))
  }
  throw new Error('Server tidak siap dalam 2 menit.')
}

/** Mengembalikan fungsi untuk mematikan server ini saja. */
export async function nyalakanServer(port: number, env: NodeJS.ProcessEnv): Promise<() => Promise<void>> {
  if (await serverMenjawab(port)) throw new Error(`Port ${port} sedang dipakai server lain.`)
  const server = spawn(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'dev', '--port', String(port), '--strictPort', '--host', '127.0.0.1'],
    {
      env: env.E2E_GOOGLE_URL ? { ...env, NODE_OPTIONS: `--require ${JSON.stringify(`${process.cwd()}/tests/e2e/alihkan-google.cjs`.replaceAll('\\', '/'))}` } : env,
      stdio: ['ignore', 'ignore', 'inherit'],
    },
  )
  const matikan = async () => {
    if (server.exitCode !== null) return
    const berhenti = new Promise(resolve => server.once('exit', resolve))
    server.kill()
    await berhenti
  }
  try {
    await tungguServer(server, port)
  } catch (error) {
    await matikan()
    throw error
  }
  return matikan
}
