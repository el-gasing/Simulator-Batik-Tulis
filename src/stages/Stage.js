// Antarmuka bersama semua tahap. main.js hanya bicara lewat method-method ini,
// jadi tiap orang bisa mengubah isi tahapnya tanpa menyentuh file orang lain.

export class Stage {
  /**
   * @param {WebGL2RenderingContext} gl
   * @param {import('../fabric.js').Fabric} fabric
   */
  constructor(gl, fabric) {
    this.gl = gl;
    this.fabric = fabric;
  }

  /** id pendek, label tombol, pemilik, dan teks bantuan di panel. */
  static id = 'stage';
  static label = 'Tahap';
  static owner = '-';
  static help = '';

  /**
   * Parameter yang muncul sebagai slider. Nilainya dibaca lewat this.p[key].
   * Contoh: [{ key: 'tau', label: 'Waktu dingin τ (s)', min: 1, max: 30, step: 0.5, value: 8 }]
   */
  params() { return []; }

  /** Tombol aksi tahap: [{ label, run: () => void }]. */
  actions() { return []; }

  /** Teks status singkat di HUD (misalnya suhu malam). */
  info() { return ''; }

  /** Dipanggil saat tab tahap ini dipilih / ditinggalkan. */
  onEnter() {}
  onLeave() {}

  /** Scroll mouse di kanvas (deltaY dalam piksel). */
  onWheel(deltaY) {}

  /**
   * Input pointer. uv = posisi di kanvas [0,1]^2 (u ke kanan, v ke bawah). Untuk tahap 2D
   * kanvas menampilkan kain penuh, jadi uv kanvas = UV kain. pressure 0..1, t = waktu (ms).
   */
  onPointerDown(uv, pressure, t) {}
  onPointerMove(uv, pressure, t) {}
  onPointerUp(uv, t) {}

  /** Dipanggil tiap frame selama tahap ini aktif dan "Jalankan simulasi" dicentang. dt dalam detik. */
  update(dt) {}

  /**
   * Gambar ke kanvas. Kembalikan true jika tahap ini menggambar sendiri
   * (misalnya viewer 3D); false agar main.js menampilkan tekstur pilihan panel.
   */
  render() { return false; }

  /** Kembalikan tahap ke keadaan awal (tidak wajib menghapus tekstur kain). */
  reset() {}
}
