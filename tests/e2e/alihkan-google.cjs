/**
 * Dimuat lewat NODE_OPTIONS ke server aplikasi saat E2E: setiap permintaan ke *.googleapis.com dibelokkan ke
 * Google tiruan. Aplikasi hasil `pnpm build` tidak pernah memuat berkas ini.
 */
const http = require('node:http')
const https = require('node:https')

const tujuan = process.env.E2E_GOOGLE_URL
const asli = https.request

https.request = function (url, options, callback) {
  const alamat = url instanceof URL ? url : new URL(typeof url === 'string' ? url : `https://${url.hostname ?? url.host}${url.path ?? '/'}`)
  if (!/(^|\.)googleapis\.com$/.test(alamat.hostname)) return asli.apply(this, arguments)
  // Alamat lama dibuang, bukan dikosongkan: nilai undefined menimpa alamat tujuan dan jatuh ke localhost:80.
  const { agent, protocol, host, hostname, port, path, ...opsi } = typeof options === 'object' ? options : url instanceof URL ? {} : Object(url)
  return http.request(new URL(alamat.pathname + alamat.search, tujuan), opsi, typeof options === 'function' ? options : callback)
}
