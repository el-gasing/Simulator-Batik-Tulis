// Utilitas WebGL2 bersama. Ini bagian NON-INTI (setara "graphics API wrapper"),
// jadi boleh dipakai semua tahap. Inti teknik grafika ada di src/stages/.

/** Buat konteks WebGL2 dan pastikan bisa render ke tekstur float. */
export function createGL(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true });
  if (!gl) throw new Error('Browser ini tidak mendukung WebGL2. Pakai Chrome terbaru.');
  if (!gl.getExtension('EXT_color_buffer_float')) {
    throw new Error('EXT_color_buffer_float tidak tersedia: tidak bisa render ke tekstur float. Coba Chrome.');
  }
  gl.getExtension('OES_texture_float_linear'); // opsional
  return gl;
}

/** Compile + link program. Pesan error menyertakan nomor baris shader. */
export function createProgram(gl, vsSource, fsSource) {
  const compile = (type, src) => {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const numbered = src.split('\n').map((l, i) => `${String(i + 1).padStart(3)}| ${l}`).join('\n');
      throw new Error(`Shader gagal di-compile:\n${gl.getShaderInfoLog(sh)}\n${numbered}`);
    }
    return sh;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, vsSource));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fsSource));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error('Program gagal di-link: ' + gl.getProgramInfoLog(prog));
  }
  const uniforms = {};
  const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(prog, i);
    uniforms[info.name.replace(/\[0\]$/, '')] = { loc: gl.getUniformLocation(prog, info.name), type: info.type };
  }
  return { prog, uniforms };
}

/** Vertex shader layar penuh: menghasilkan vUv di [0,1]^2. Dipakai semua pass 2D. */
export const FULLSCREEN_VS = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const quadVAOs = new WeakMap(); // satu VAO per konteks (VAO tidak bisa dipakai lintas konteks)
function getQuad(gl) {
  let vao = quadVAOs.get(gl);
  if (vao) return vao;
  vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  quadVAOs.set(gl, vao);
  return vao;
}

/** Program pass 2D: fragment shader ditempel ke FULLSCREEN_VS. */
export function createPass(gl, fsSource) {
  const p = createProgram(gl, FULLSCREEN_VS, fsSource);
  gl.bindAttribLocation(p.prog, 0, 'aPos');
  return p;
}

/**
 * Tekstur float yang bisa dirender (WebGL2 + EXT_color_buffer_float).
 * Default RGBA16F (bisa difilter). float32: true -> RGBA32F, dipakai untuk solver iteratif
 * karena pada half-float perubahan kecil per langkah hilang karena pembulatan.
 */
export function createTexture(gl, w, h, { filter = 'linear', data = null, float32 = false } = {}) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  const canLinear32 = !!gl.getExtension('OES_texture_float_linear');
  const f = filter === 'nearest' || (float32 && !canLinear32) ? gl.NEAREST : gl.LINEAR;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, float32 ? gl.RGBA32F : gl.RGBA16F, w, h, 0, gl.RGBA, gl.FLOAT, data);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (status !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Framebuffer tekstur float tidak lengkap: ' + status);
  return { tex, fbo, w, h };
}

/** Dua tekstur yang bergantian dibaca/ditulis (untuk solver iteratif dan akumulasi). */
export class PingPong {
  constructor(gl, w, h, opts) {
    this.a = createTexture(gl, w, h, opts);
    this.b = createTexture(gl, w, h, opts);
    this.w = w; this.h = h;
  }
  get read() { return this.a; }
  get write() { return this.b; }
  swap() { [this.a, this.b] = [this.b, this.a]; }
}

/**
 * Jalankan satu pass layar penuh.
 * @param target  tekstur tujuan ({fbo,w,h}) atau null untuk kanvas
 * @param uniforms { nama: number | number[] | {tex} } ; tekstur otomatis diberi unit
 */
export function runPass(gl, pass, target, uniforms = {}) {
  gl.useProgram(pass.prog);
  if (target) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, target.w, target.h);
  } else {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
  }
  let unit = 0;
  for (const [name, value] of Object.entries(uniforms)) {
    const u = pass.uniforms[name];
    if (!u) continue; // uniform tak terpakai dioptimasi compiler; abaikan
    if (value && value.tex) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, value.tex);
      gl.uniform1i(u.loc, unit++);
    } else if (typeof value === 'number' || typeof value === 'boolean') {
      if (u.type === gl.INT || u.type === gl.BOOL) gl.uniform1i(u.loc, Number(value));
      else gl.uniform1f(u.loc, value);
    } else if (Array.isArray(value) || ArrayBuffer.isView(value)) {
      const fn = { 2: 'uniform2fv', 3: 'uniform3fv', 4: 'uniform4fv', 9: 'uniformMatrix3fv', 16: 'uniformMatrix4fv' }[value.length];
      if (fn.startsWith('uniformMatrix')) gl[fn](u.loc, false, value);
      else gl[fn](u.loc, value);
    }
  }
  gl.bindVertexArray(getQuad(gl));
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindVertexArray(null);
}

/** Baca isi tekstur ke Float32Array (RGBA). Lambat: hanya untuk evaluasi/ekspor. */
export function readTexture(gl, target) {
  const out = new Float32Array(target.w * target.h * 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
  gl.readPixels(0, 0, target.w, target.h, gl.RGBA, gl.FLOAT, out);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return out;
}
