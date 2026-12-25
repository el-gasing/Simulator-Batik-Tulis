#!/usr/bin/env bash
# Membuat <NAMA KELOMPOK>-FinalProject.zip untuk diunggah ke SCeLE.
# Pakai: bash tools/make_zip.sh "NamaKelompok" path/ke/video.mp4
# Jika video terlalu besar untuk SCeLE, jangan sertakan videonya: tulis tautan Google Drive
# di VIDEO_LINK.txt (pastikan izin aksesnya "siapa saja yang punya tautan").
set -euo pipefail
GROUP="${1:?Nama kelompok wajib diisi}"
VIDEO="${2:-}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/../${GROUP}-FinalProject.zip"
STAGE="$(mktemp -d)"
DEST="$STAGE/${GROUP}-FinalProject"
mkdir -p "$DEST"

# Laporan
cp "$ROOT/report/report.pdf" "$DEST/report.pdf"

# Kode, aset, README, hasil eksperimen, sumber laporan
rsync -a --exclude '.git' --exclude '.DS_Store' --exclude 'report/*.aux' --exclude 'report/*.log' \
  --exclude 'report/*.bbl' --exclude 'report/*.blg' --exclude 'report/*.out' \
  "$ROOT/" "$DEST/code/"

# Video atau tautan
if [ -n "$VIDEO" ]; then cp "$VIDEO" "$DEST/"; fi
if [ -f "$ROOT/VIDEO_LINK.txt" ]; then cp "$ROOT/VIDEO_LINK.txt" "$DEST/"; fi

(cd "$STAGE" && zip -qr "$OUT" "${GROUP}-FinalProject")
rm -rf "$STAGE"
echo "Selesai: $OUT ($(du -h "$OUT" | cut -f1))"
