# Simulator Batik Tulis

Final Project CSCE604029 Grafika Komputer, Gasal 2026/2027.

Simulator batik tulis interaktif di browser. Pengguna menggambar malam dengan canting, meremas kain, mencelupnya ke pewarna, melepas malam (nglorod), lalu melihat kain jadi dalam 3D. Retakan malam dihitung dari lipatan kain yang disimulasikan (regangan lentur ε = κh/2), bukan dari titik acak.

## Menjalankan

Tidak perlu instalasi atau build: hanya HTML, CSS, dan JavaScript (ES module). Halaman harus dibuka lewat server lokal karena browser memblokir module dari `file://`.

```bash
cd simulasi-batik-tulis
python3 -m http.server 8000
```

Buka <http://localhost:8000> di **Google Chrome** (diuji di Chrome; butuh WebGL2 dan `EXT_color_buffer_float`). Jika lambat, pakai resolusi tekstur lebih kecil: <http://localhost:8000/?res=512>.

Cara cepat melihat semuanya: klik **Demo otomatis** di panel kanan. Demo menjalankan nyanting motif kawung, meremas kain tiga kali, menghitung retak, celup nila, malam kedua, celup soga, nglorod, lalu menampilkan kain 3D.

## Cara pakai

| Tab | Interaksi |
| --- | --- |
| 1 Canting | Seret di kanvas untuk menggambar malam. Suhu malam turun seiring waktu (lihat HUD); klik **Celup canting ke wajan** untuk memanaskannya lagi. **Motif contoh** menggambar kawung lewat model canting yang sama. |
| 2 Remas | Seret titik kain untuk mengangkatnya, atau klik **Remas** / **Remas 3× acak**. Kelengkungan maksimum tercatat di tekstur `fold`. |
| 3 Retak | Retakan dihitung langsung dari malam dan lipatan. Atur kadar parafin, regangan kritis, dan lainnya. Mode 1 = baseline retak acak. |
| 4 Celup | Pilih pewarna, lalu **Celup**. Pewarna masuk lewat retakan dan bagian tanpa malam, lalu merembes di serat. |
| 5 Nglorod | **Nglorod** melepas malam. Untuk celupan berulang: kembali ke Canting, tutup bagian yang ingin dipertahankan, celup lagi. |
| 6 Kain 3D | Kain jadi digantung dan tertiup angin. Seret untuk memutar, scroll untuk zoom. |

Panel **Tampilan** menampilkan isi tiap tekstur (tebal malam, kelengkungan, arah lipatan, retak, pewarna). **Ukur waktu per tahap** menampilkan milidetik per tahap di HUD. **Simpan PNG** menyimpan kanvas.

## Evaluasi

Buka <http://localhost:8000/eval.html>, lalu klik tombol eksperimen. Hasil tampil sebagai JSON dan bisa disimpan.

| Eksperimen | Isi |
| --- | --- |
| E1 | Galat solver difusi terhadap solusi analitik Gaussian, dan batas stabil Euler eksplisit |
| E2 | Keselarasan arah retak dengan arah lipatan: metode kita vs baseline retak acak, plus kontrol lipatan dari remasan lain (5 seed) |
| E3 | Luas retak terhadap kadar parafin dan tebal malam |
| E4 | Kestabilan simulasi kain: Euler maju vs Euler simplektik |
| E5 | Waktu per tahap pada resolusi 512, 1024, 2048 (jalankan di Mac yang dipakai) |
| E6 | Kelengkungan dan arah lipatan terhadap silinder yang diketahui, pada berbagai sudut |

Hasil yang dipakai di laporan ada di `results/`. Gambar laporan dibuat ulang dengan `tools/figures.py` (lihat bagian Mereproduksi).

## Struktur

```
index.html, style.css        Halaman aplikasi
eval.html                    Halaman eksperimen evaluasi
src/main.js                  Perakit: UI, input, loop render
src/fabric.js                Kontrak tekstur antartahap (UV kain, satuan mm)
src/presets.js               Urutan demo yang bisa diulang (seed)
src/stages/canting.js        1  Canting: Catmull-Rom, pendinginan Newton, kekekalan volume, splat
src/sim/clothSim.js          2  Mass-spring + tekuk kuadratik + batas regangan Provot, kelengkungan utama per vertex
src/stages/cloth.js          2  Remas kain, seret titik, perekaman kelengkungan
src/render/foldRaster.js     2  Rasterisasi kelengkungan ke ruang UV
src/stages/crack.js          3  Regangan lentur, NMS, histeresis, lebar retak, cabang, baseline acak
src/stages/dye.js            4  Difusi anisotropik (Euler eksplisit, ping-pong float32), serapan dari bak
src/stages/compose.js        5  Warna Beer-Lambert, nglorod
src/stages/viewer3d.js       6  Kain tergantung (simulasi yang sama), kamera orbit
src/render/clothRenderer.js  6  Shading: Lambert + sheen kain, GGX untuk malam
src/gl/gl.js                 Utilitas WebGL2 (program, tekstur float, pass layar penuh)
src/math/mat4.js             Matriks dan kamera orbit
src/glsl/noise.js            Value noise, fBm, jarak tepi Voronoi
src/debug/                   Pola uji dan penampil tekstur
src/eval/                    Eksperimen dan pengukur waktu
results/                     Hasil eksperimen (JSON) untuk laporan
report/                      Laporan (LaTeX acmart) dan gambar
tools/                       Skrip pembuat gambar laporan dan ZIP pengumpulan
```

## Mereproduksi hasil laporan

1. Jalankan server seperti di atas.
2. E1 sampai E4 dan E6: buka `eval.html?res=1024`, jalankan, salin JSON ke `results/`. Hasil di laporan sudah ada di `results/`.
3. E5 (performa): buka `eval.html`, klik **E5 Performa**. Hasil di Mac kelompok (Apple M2) ada di `results/e5.json`; baris kain, rasterisasi, dan retak diukur sebelum kode kelengkungan diganti, jadi perlu diulang. `results/e2_v1_edge.json` berisi E2 untuk versi pertama yang berbasis edge.
4. Gambar: `python3 tools/figures.py` (butuh `pip install playwright matplotlib pillow` dan Google Chrome) membuat ulang semua gambar di `report/figures/` dari demo dengan seed tetap dan dari `results/`.

## Laporan

`report/main.tex` (format ACM TOG, kelas `acmart.cls` sudah disertakan). Semua bagian sudah terisi. Gambar berpanel disimpan per panel (mis. `teaser_a.png`); labelnya ditulis di LaTeX. Pastikan bagian kontribusi anggota sesuai dengan yang benar-benar dikerjakan. Kompilasi:

```bash
cd report
pdflatex main && bibtex main && pdflatex main && pdflatex main
cp main.pdf report.pdf
```

Atau unggah folder `report/` ke Overleaf.

Versi bahasa Indonesia: `report/main_id.tex` → `report/report_id.pdf` (kompilasi sama, ganti `main` dengan `main_id`). Isinya sama dengan versi bahasa Inggris.

## Video dan pengumpulan

Naskah video ada di `docs/naskah-video.md`. Untuk membuat ZIP pengumpulan:

```bash
bash tools/make_zip.sh "NamaKelompok" path/ke/video.mp4
```

## Anggota

Kode diimplementasikan oleh Claude (lihat Penggunaan AI). Tiap anggota bertanggung jawab memverifikasi, menjelaskan, dan menyunting laporan untuk tahapnya.

| Nama | NPM | Tanggung jawab |
| --- | --- | --- |
| Yafi Alifuddin | 2406437155 | Ide, arah proyek, dan koordinasi; pengukuran performa (E5);  verifikasi tahap canting |
| Rafalah Izak | 2406417790 |  Verifikasi tahap remas dan retak (E2, E4, E6) |
| Josiah Naphta Simorangkir | 2406414593 |  Verifikasi tahap celup, difusi, dan warna (E1) |
| M Naufal Zhafran Rabiul B | 2406361694 |  Verifikasi tampilan 3D dan studi parameter (E3);  pencocokan angka laporan dengan `results/`; |

## Penggunaan AI

- **Kode.** Seluruh kode, termasuk algoritma inti dan skrip evaluasi, diimplementasikan oleh Claude (Anthropic).
- **Ide.** Topik, arah proyek, dan rancangan alur simulasi berasal dari kelompok, dengan bantuan AI saat brainstorming. Claude mengusulkan perbaikan taksiran kelengkungan, kontrol di E2, dan uji E6.
- **Laporan.** Didraf dan direvisi dengan Claude. Tiap anggota memeriksa dan menyunting bagian tahapnya, termasuk mencocokkan sitasi dengan papernya.
- **Verifikasi.** Kelompok menjalankan ulang aplikasi dan eksperimen E1 sampai E6 di Apple M2, lalu mencocokkan hasilnya dengan laporan.

## Sumber lain

- **Teknik dari literatur** (diimplementasikan ulang, tanpa menyalin kode): batasan regangan Provot (1995), energi tekuk kuadratik Bergou dkk. (2006), GGX/microfacet Walter dkk. (2007), jarak tepi Voronoi dua tahap (Inigo Quilez), ide retak batik Wyvill dkk. (2004) untuk baseline.
- **Library pihak ketiga:** tidak ada. Semua kode berjalan langsung di atas WebGL2.
- **Foto batik:** belum ada. Jika ditambahkan untuk evaluasi, tulis sumber dan izinnya di sini.
