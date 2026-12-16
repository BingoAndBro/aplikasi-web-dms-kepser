#!/bin/sh
# Menyalakan aplikasi contoh; port harus kosong supaya tidak tercampur dengan server lama.
if netstat -ano | grep -q ":3200 .*LISTEN"; then echo "Port 3200 masih dipakai."; exit 1; fi
rm -f "$PANDUAN_KERJA/siap.json"
exec npx tsx docs/buku-panduan/skrip/lingkungan.ts > "$PANDUAN_KERJA/server.log" 2>&1
