# Naskah video (10 sampai 15 menit)

Syarat dari soal: video 10 sampai 15 menit, menjelaskan metode, mendemokan aplikasi yang sedang berjalan, dan **semua anggota tampil**.

Rekam layar dengan QuickTime (File → New Screen Recording) atau OBS. Jalankan aplikasi di Chrome (`python3 -m http.server 8000`). Tiap bagian boleh direkam terpisah lalu digabung di iMovie.

| Bagian | Pembicara | Durasi | Yang ditampilkan |
| --- | --- | --- | --- |
| 1. Pembukaan dan ide | Yafi | 1,5 menit | Foto batik tulis asli (milik sendiri), lalu hasil akhir simulator |
| 2. Canting | Yafi | 2 menit | Tab 1: menggambar pelan dan cepat, HUD suhu, malam membeku, celup canting, Motif contoh |
| 3. Remas dan kelengkungan | Rafalah | 2,5 menit | Tab 2: seret titik kain, Remas 3× acak, Tampilan `fold.R` dan `fold.G` |
| 4. Retak | Rafalah | 2 menit | Tab 3: geser kadar parafin dan ε_c0, ganti Mode ke baseline acak |
| 5. Celup dan warna | Josiah | 2 menit | Tab 4: celup nila, rembesan di retak; Tab 5: nglorod |
| 6. Kain 3D | Naufal | 1 menit | Tab 6: putar, zoom, ubah kekasaran malam |
| 7. Evaluasi | Naufal | 2,5 menit | `eval.html` dan grafik dari laporan |
| 8. Penutup | Semua | 1 menit | Keterbatasan, pekerjaan lanjutan, pernyataan bantuan AI |

## Poin bicara

**1. Pembukaan.** Batik tulis: malam digambar dengan canting, kain dicelup, malam dilepas. Retak halus (remukan) muncul karena kain diremas sebelum dicelup. Metode lama menaruh retak dari titik acak. Ide kami: retak dihitung dari lipatan kain yang disimulasikan.

**2. Canting.** Titik mouse dihaluskan dengan spline Catmull-Rom (Modul 9). Suhu malam turun menurut hukum pendinginan Newton. Tebal malam = debit dibagi kecepatan dan lebar (kekekalan volume), jadi tangan pelan menghasilkan malam tebal. Malam dingin kurang meresap sehingga tidak menahan warna (tunjukkan Gambar canting di laporan).

**3. Remas.** Kain = grid 56×56 mass-spring dengan Euler simplektik (Modul 10). Pegas tekuk biasa tidak menahan pola papan catur, jadi kami memakai energi tekuk Laplacian. Kelengkungan utama dan arah lipatan tiap vertex dihitung dari bentuk fundamental kedua, yaitu turunan kedua posisi kain diproyeksikan ke normal (Modul 5). Hasilnya dirasterisasi ke ruang UV dengan interpolasi B-spline kubik (Modul 4). Versi pertama memakai arah edge mesh, sehingga retakan ikut arah grid; ceritakan ini sebagai temuan.

**4. Retak.** Regangan permukaan lapisan malam ε = κh/2. Retak jika melewati ε_c, yang turun bila kadar parafin naik. Garis retak diambil seperti deteksi tepi Canny: non-maximum suppression lalu histeresis. Bandingkan dengan baseline acak: baseline menutup semua malam dengan jaringan sel, sedangkan retak kami mengikuti lipatan.

**5. Celup.** Persamaan difusi anisotropik (lebih cepat searah lusi), Euler eksplisit dengan syarat stabil Δt ≤ Δx²/(2(D_u+D_v)). Warna Beer-Lambert. Temuan penting: dengan tekstur half-float, galat solver sampai 31% karena pembulatan, jadi tekstur pewarna kami pakai float32.

**6. Kain 3D.** Simulasi kain yang sama, digantung. Shading: Lambert dan sheen untuk kain, GGX untuk lapisan malam (Modul 7).

**7. Evaluasi.**
- 70,3% retak utama kami searah lipatan (selisih ≤15°), baseline 16,4% (acak murni 16,7%).
- Kontrol: retak yang sama dinilai terhadap lipatan remasan lain hanya 17,1%. Jadi skornya bukan dari bias grid. Di versi pertama kontrol ini 25,9%.
- Akui batasnya: retak memang diambil dari lipatan, jadi angka ini menguji pengambilan retak, bukan kemiripan dengan batik asli.
- Solver difusi: galat di bawah 0,07% sampai batas stabil, lalu meledak tepat setelahnya.
- Euler maju meledak sampai 64 substep; Euler simplektik stabil sejak 16 substep.
- Performa: angka dari Mac kami (tabel performa di laporan).

**8. Penutup.** Keterbatasan: tidak ada tabrakan kain dengan dirinya sendiri, grid 5,45 mm, retak berupa ambang (bukan simulasi patahan), dan belum dibandingkan dengan batik asli yang diremas terkontrol. Sampaikan juga bahwa kode dan draf laporan dibuat dengan bantuan asisten AI atas permintaan kelompok, sesuai yang tertulis di laporan.
