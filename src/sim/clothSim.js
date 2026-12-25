// Simulasi kain mass-spring (Modul 10) dengan batasan regangan Provot (1995),
// plus kelengkungan utama per vertex dari bentuk fundamental kedua (Modul 5).
// Satuan: milimeter, detik, massa per partikel = 1.

export class ClothSim {
  /**
   * @param {number} n          jumlah vertex per sisi (grid n x n)
   * @param {number} size       panjang sisi kain (mm)
   * @param {'flat'|'hanging'} layout  datar di meja (bidang y=0) atau tergantung (bidang z=0)
   */
  constructor(n, size, layout = 'flat') {
    this.n = n;
    this.size = size;
    this.L = size / (n - 1);
    this.layout = layout;
    const N = n * n;
    this.pos = new Float32Array(3 * N);
    this.vel = new Float32Array(3 * N);
    this.force = new Float32Array(3 * N);
    this.rest = new Float32Array(3 * N);   // posisi awal
    this.uv = new Float32Array(2 * N);
    this.pinned = new Uint8Array(N);
    this.target = new Float32Array(3 * N); // posisi kinematik untuk partikel yang dipin
    this.normal = new Float32Array(3 * N);

    const id = (i, j) => j * n + i; // i = kolom (u), j = baris (v)
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const k = id(i, j), u = i / (n - 1), v = j / (n - 1);
        this.uv[2 * k] = u; this.uv[2 * k + 1] = v;
        if (layout === 'flat') this.rest.set([u * size - size / 2, 0, v * size - size / 2], 3 * k);
        else this.rest.set([u * size - size / 2, (1 - v) * size + 40, 0], 3 * k);
      }
    }

    // Pegas: 0 struktural, 1 geser. Tekukan memakai energi Laplacian (lihat #bending).
    const springs = [];
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        if (i + 1 < n) springs.push(id(i, j), id(i + 1, j), 0);
        if (j + 1 < n) springs.push(id(i, j), id(i, j + 1), 0);
        if (i + 1 < n && j + 1 < n) springs.push(id(i, j), id(i + 1, j + 1), 1, id(i + 1, j), id(i, j + 1), 1);
      }
    }
    const S = springs.length / 3;
    this.sA = new Int32Array(S); this.sB = new Int32Array(S); this.sType = new Uint8Array(S); this.sRest = new Float32Array(S);
    for (let s = 0; s < S; s++) {
      this.sA[s] = springs[3 * s]; this.sB[s] = springs[3 * s + 1]; this.sType[s] = springs[3 * s + 2];
    }

    // Segitiga: tiap quad dibagi diagonal, arah diagonal berselang-seling agar tidak bias arah.
    const tris = [];
    for (let j = 0; j < n - 1; j++) {
      for (let i = 0; i < n - 1; i++) {
        const a = id(i, j), b = id(i + 1, j), c = id(i, j + 1), d = id(i + 1, j + 1);
        if ((i + j) % 2 === 0) tris.push(a, c, d, a, d, b);
        else tris.push(a, c, b, b, c, d);
      }
    }
    this.tris = new Uint32Array(tris);

    // Vertex interior beserta 4 tetangganya, untuk energi tekuk kuadratik.
    const inner = [];
    for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) inner.push(id(i, j), id(i - 1, j), id(i + 1, j), id(i, j - 1), id(i, j + 1));
    this.inner = new Int32Array(inner);
    this.tensor = new Float32Array(3 * N);  // bentuk fundamental kedua per vertex, dihaluskan terhadap waktu
    this.vertK = new Float32Array(N);       // kelengkungan utama maksimum sepanjang waktu (1/mm)
    this.vertA = new Float32Array(N);       // arah lipatan di ruang UV saat maksimum itu, [0, pi)
    this.recordCurvature = true;            // false = jangan perbarui vertK (mis. saat kain dibuka)
    this.noRecord = new Uint8Array(N);      // 1 = vertex dekat "tangan", lipatannya artefak pegangan
    this.reset();
  }

  reset() {
    this.pos.set(this.rest);
    this.tensor.fill(0);
    this.vel.fill(0);
    this.pinned.fill(0);
    const S = this.sA.length;
    for (let s = 0; s < S; s++) {
      const a = 3 * this.sA[s], b = 3 * this.sB[s];
      this.sRest[s] = Math.hypot(this.rest[b] - this.rest[a], this.rest[b + 1] - this.rest[a + 1], this.rest[b + 2] - this.rest[a + 2]);
    }
    this.updateNormals();
  }

  clearCurvature() { this.vertK.fill(0); this.vertA.fill(0); this.tensor.fill(0); }

  /**
   * Gangguan posisi halus arah normal (jumlah beberapa gelombang sinus acak), amplitudo dalam mm.
   * Tanpa gangguan, kain yang ditekan sempurna datar tidak tahu ke mana harus menekuk.
   */
  perturbSmooth(amplitude, rng = Math.random, waves = 6) {
    const n = this.n, S = this.size;
    const w = [];
    for (let i = 0; i < waves; i++) {
      const ang = rng() * Math.PI, lambda = S * (0.08 + 0.25 * rng());
      w.push([Math.cos(ang) * 2 * Math.PI / lambda, Math.sin(ang) * 2 * Math.PI / lambda, rng() * 2 * Math.PI, 0.5 + rng()]);
    }
    for (let k = 0; k < n * n; k++) {
      if (this.pinned[k]) continue;
      const x = this.pos[3 * k], z = this.pos[3 * k + 2];
      let h = 0;
      for (const [kx, kz, ph, a] of w) h += a * Math.sin(kx * x + kz * z + ph);
      this.pos[3 * k + (this.layout === 'flat' ? 1 : 2)] += amplitude * h / waves;
    }
  }

  /** Gangguan acak kecil arah normal agar tekukan (buckling) memilih arah. */
  perturb(amount, rng = Math.random) {
    const N = this.n * this.n;
    for (let k = 0; k < N; k++) {
      if (this.pinned[k]) continue;
      if (this.layout === 'flat') this.vel[3 * k + 1] += amount * rng();
      else this.vel[3 * k + 2] += amount * (rng() - 0.5);
    }
  }

  /**
   * Satu frame simulasi.
   * p: { k, kShear, kBend, damping, gravity, substeps, friction, maxStretch, provotIters,
   *      integrator: 'symplectic'|'forward', wind: [x,y,z] }
   */
  step(frameDt, p) {
    const h = frameDt / p.substeps;
    for (let s = 0; s < p.substeps; s++) this.#substep(h, p);
    this.updateNormals();
    this.updateCurvature();
  }

  #substep(h, p) {
    const { pos, vel, force, pinned, target } = this;
    const N = this.n * this.n;
    const kByType = [p.k, p.kShear, p.kBend];
    const cd = p.springDamping ?? 0.02;
    const wind = p.wind || [0, 0, 0];

    for (let k = 0; k < N; k++) {
      force[3 * k] = wind[0];
      force[3 * k + 1] = -p.gravity + wind[1];
      force[3 * k + 2] = wind[2];
    }
    const S = this.sA.length;
    for (let s = 0; s < S; s++) {
      const a = 3 * this.sA[s], b = 3 * this.sB[s];
      const dx = pos[b] - pos[a], dy = pos[b + 1] - pos[a + 1], dz = pos[b + 2] - pos[a + 2];
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
      const ux = dx / len, uy = dy / len, uz = dz / len;
      const kk = kByType[this.sType[s]];
      const relv = (vel[b] - vel[a]) * ux + (vel[b + 1] - vel[a + 1]) * uy + (vel[b + 2] - vel[a + 2]) * uz;
      const f = kk * (len - this.sRest[s]) + cd * Math.sqrt(kk) * relv;
      force[a] += f * ux; force[a + 1] += f * uy; force[a + 2] += f * uz;
      force[b] -= f * ux; force[b + 1] -= f * uy; force[b + 2] -= f * uz;
    }

    if (p.kBend > 0) this.#bending(p.kBend);

    const damp = Math.max(0, 1 - p.damping * h);
    const symplectic = p.integrator !== 'forward';
    for (let k = 0; k < N; k++) {
      const i = 3 * k;
      if (pinned[k]) {
        for (let c = 0; c < 3; c++) { vel[i + c] = (target[i + c] - pos[i + c]) / h; pos[i + c] = target[i + c]; }
        continue;
      }
      if (symplectic) {
        // v_{t+h} = v_t + h F(x_t);  x_{t+h} = x_t + h v_{t+h}
        for (let c = 0; c < 3; c++) { vel[i + c] = (vel[i + c] + h * force[i + c]) * damp; pos[i + c] += h * vel[i + c]; }
      } else {
        // x_{t+h} = x_t + h v_t;  v_{t+h} = v_t + h F(x_t)
        for (let c = 0; c < 3; c++) { pos[i + c] += h * vel[i + c]; vel[i + c] = (vel[i + c] + h * force[i + c]) * damp; }
      }
      if (p.floor !== false && this.layout === 'flat' && pos[i + 1] < 0) {
        pos[i + 1] = 0;
        if (vel[i + 1] < 0) vel[i + 1] = 0;
        vel[i] *= 1 - p.friction; vel[i + 2] *= 1 - p.friction;
      }
    }
    if (p.provotIters > 0) this.#provot(p.maxStretch, p.provotIters, h);
  }

  /**
   * Gaya tekuk dari energi kuadratik E = kb/2 * sum_i |L x_i|^2, dengan L x_i = x_i - rata-rata
   * 4 tetangga (operator Laplacian "umbrella"). Model ini setara dengan model tekuk kuadratik
   * Bergou dkk. (2006) untuk grid seragam yang datar saat istirahat: nol untuk gerak kaku dan
   * kompresi seragam, dan menolak semua panjang gelombang termasuk pola papan catur yang tidak
   * dilihat oleh pegas lompat-satu.
   */
  #bending(kb) {
    const { pos, force, inner } = this;
    for (let q = 0; q < inner.length; q += 5) {
      const i = 3 * inner[q];
      for (let c = 0; c < 3; c++) {
        const lap = pos[i + c] - 0.25 * (pos[3 * inner[q + 1] + c] + pos[3 * inner[q + 2] + c] + pos[3 * inner[q + 3] + c] + pos[3 * inner[q + 4] + c]);
        const f = kb * lap;
        force[i + c] -= f;
        for (let m = 1; m <= 4; m++) force[3 * inner[q + m] + c] += 0.25 * f;
      }
    }
  }

  /** Batasan regangan Provot: pegas struktural/geser yang terlalu panjang dipendekkan langsung. */
  #provot(maxStretch, iters, h) {
    const { pos, vel, pinned } = this;
    const S = this.sA.length;
    for (let it = 0; it < iters; it++) {
      for (let s = 0; s < S; s++) {
        if (this.sType[s] === 2) continue;
        const A = this.sA[s], B = this.sB[s], a = 3 * A, b = 3 * B;
        const dx = pos[b] - pos[a], dy = pos[b + 1] - pos[a + 1], dz = pos[b + 2] - pos[a + 2];
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const maxLen = this.sRest[s] * (1 + maxStretch);
        if (len <= maxLen) continue;
        const wa = pinned[A] ? 0 : 1, wb = pinned[B] ? 0 : 1;
        if (wa + wb === 0) continue;
        const corr = (len - maxLen) / len / (wa + wb);
        const cx = dx * corr, cy = dy * corr, cz = dz * corr;
        pos[a] += wa * cx; pos[a + 1] += wa * cy; pos[a + 2] += wa * cz;
        pos[b] -= wb * cx; pos[b + 1] -= wb * cy; pos[b + 2] -= wb * cz;
        // koreksi kecepatan agar konsisten dengan posisi baru
        vel[a] += wa * cx / h; vel[a + 1] += wa * cy / h; vel[a + 2] += wa * cz / h;
        vel[b] -= wb * cx / h; vel[b + 1] -= wb * cy / h; vel[b + 2] -= wb * cz / h;
      }
    }
  }

  updateNormals() {
    const { pos, normal, tris } = this;
    normal.fill(0);
    for (let t = 0; t < tris.length; t += 3) {
      const a = 3 * tris[t], b = 3 * tris[t + 1], c = 3 * tris[t + 2];
      const e1x = pos[b] - pos[a], e1y = pos[b + 1] - pos[a + 1], e1z = pos[b + 2] - pos[a + 2];
      const e2x = pos[c] - pos[a], e2y = pos[c + 1] - pos[a + 1], e2z = pos[c + 2] - pos[a + 2];
      const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
      for (const v of [a, b, c]) { normal[v] += nx; normal[v + 1] += ny; normal[v + 2] += nz; }
    }
    for (let i = 0; i < normal.length; i += 3) {
      const l = Math.hypot(normal[i], normal[i + 1], normal[i + 2]) || 1;
      normal[i] /= l; normal[i + 1] /= l; normal[i + 2] /= l;
    }
  }

  /**
   * Kelengkungan utama per vertex dari bentuk fundamental kedua (Modul 5):
   *   II = [x_uu.n  x_uv.n; x_uv.n  x_vv.n],  turunan dari beda hingga terpusat pada grid 3x3.
   * Koordinat (u,v) dalam mm kain saat datar, sehingga untuk kain yang hampir tidak meregang
   * nilai eigen II adalah kelengkungan utama. Nilai eigen terbesar (mutlak) = K, dan arah lipatan
   * tegak lurus arah eigennya. Arah ini kontinu, tidak terikat pada arah edge mesh.
   * Tensor (bukan K) yang dirata-ratakan terhadap waktu, agar getaran sesaat saling meniadakan.
   */
  updateCurvature(smoothing = 0.15) {
    const { pos: p, n, L: h, tensor, vertK, vertA } = this;
    const i2h = 1 / (2 * h), ih2 = 1 / (h * h), i4h2 = 0.25 * ih2;
    for (let j = 1; j < n - 1; j++) {
      for (let i = 1; i < n - 1; i++) {
        const v = j * n + i, o = 3 * v;
        const e = o + 3, w = o - 3, s = o + 3 * n, m = o - 3 * n;
        const ux = (p[e] - p[w]) * i2h, uy = (p[e + 1] - p[w + 1]) * i2h, uz = (p[e + 2] - p[w + 2]) * i2h;
        const vx = (p[s] - p[m]) * i2h, vy = (p[s + 1] - p[m + 1]) * i2h, vz = (p[s + 2] - p[m + 2]) * i2h;
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1e-9;
        nx /= len; ny /= len; nz /= len;
        const uu = ((p[e] + p[w] - 2 * p[o]) * nx + (p[e + 1] + p[w + 1] - 2 * p[o + 1]) * ny + (p[e + 2] + p[w + 2] - 2 * p[o + 2]) * nz) * ih2;
        const vv = ((p[s] + p[m] - 2 * p[o]) * nx + (p[s + 1] + p[m + 1] - 2 * p[o + 1]) * ny + (p[s + 2] + p[m + 2] - 2 * p[o + 2]) * nz) * ih2;
        const uv = ((p[s + 3] - p[s - 3] - p[m + 3] + p[m - 3]) * nx + (p[s + 4] - p[s - 2] - p[m + 4] + p[m - 2]) * ny
          + (p[s + 5] - p[s - 1] - p[m + 5] + p[m - 1]) * nz) * i4h2;
        if (!Number.isFinite(uu + uv + vv)) continue;
        const a = tensor[o] += smoothing * (uu - tensor[o]);
        const b = tensor[o + 1] += smoothing * (uv - tensor[o + 1]);
        const c = tensor[o + 2] += smoothing * (vv - tensor[o + 2]);
        if (!this.recordCurvature || this.#held(v)) continue;
        const mean = 0.5 * (a + c), dev = Math.hypot(0.5 * (a - c), b);
        const k = Math.abs(mean) + dev;
        if (k <= vertK[v]) continue;
        vertK[v] = k;
        let ang = 0.5 * Math.atan2(2 * b, a - c);   // arah eigen untuk mean + dev
        if (mean >= 0) ang += Math.PI / 2;          // arah lipatan tegak lurus arah lengkung
        vertA[v] = ((ang % Math.PI) + Math.PI) % Math.PI;
      }
    }
  }

  /** Stensil 3x3 menyentuh titik yang dipegang atau dekat tangan: lipatannya artefak pegangan. */
  #held(v) {
    const { pinned, noRecord, n } = this;
    for (let dj = -n; dj <= n; dj += n) for (let di = -1; di <= 1; di++) if (pinned[v + dj + di] || noRecord[v + dj + di]) return true;
    return false;
  }

  /** Energi untuk diagnosis kestabilan: kinetik + pegas. */
  energy(p) {
    const { pos, vel } = this;
    let ek = 0;
    for (let i = 0; i < vel.length; i++) ek += 0.5 * vel[i] * vel[i];
    let es = 0;
    const kByType = [p.k, p.kShear, p.kBend];
    for (let s = 0; s < this.sA.length; s++) {
      const a = 3 * this.sA[s], b = 3 * this.sB[s];
      const len = Math.hypot(pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]);
      es += 0.5 * kByType[this.sType[s]] * (len - this.sRest[s]) ** 2;
    }
    return { kinetic: ek, spring: es, total: ek + es };
  }

  /** Regangan maksimum pegas struktural (len/rest - 1). */
  maxStrain() {
    let m = 0;
    const { pos } = this;
    for (let s = 0; s < this.sA.length; s++) {
      if (this.sType[s] !== 0) continue;
      const a = 3 * this.sA[s], b = 3 * this.sB[s];
      const len = Math.hypot(pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]);
      m = Math.max(m, len / this.sRest[s] - 1);
    }
    return m;
  }

  isFinite() {
    for (let i = 0; i < this.pos.length; i += 97) if (!Number.isFinite(this.pos[i])) return false;
    return true;
  }
}
