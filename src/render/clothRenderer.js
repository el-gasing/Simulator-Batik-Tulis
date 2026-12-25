// Merender mesh kain 3D dengan tekstur hasil batik.
// Shading (Modul 7): kain = Lambert + sheen; malam = lapisan tembus pandang dengan
// specular microfacet GGX (Walter dkk. 2007), Fresnel Schlick, masking Smith-Schlick.

import { createProgram } from '../gl/gl.js';

const VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNor;
layout(location = 2) in vec2 aUv;
uniform mat4 uViewProj;
uniform float uScale;
out vec3 vPos;
out vec3 vNor;
out vec2 vUv;
void main() {
  vPos = aPos * uScale;
  vNor = aNor;
  vUv = aUv;
  gl_Position = uViewProj * vec4(vPos, 1.0);
}`;

const FS = `#version 300 es
precision highp float;
in vec3 vPos;
in vec3 vNor;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uColor;
uniform sampler2D uWax;
uniform sampler2D uCrack;
uniform vec3 uEye;
uniform vec3 uLightDir;
uniform float uRoughness;
uniform float uSheen;
uniform float uShowWax;

const float PI = 3.14159265;

float ggxD(float NdotH, float a) {
  float a2 = a * a;
  float d = NdotH * NdotH * (a2 - 1.0) + 1.0;
  return a2 / (PI * d * d);
}
float smithG1(float NdotX, float a) {
  float k = a * 0.5;  // Schlick-GGX
  return NdotX / (NdotX * (1.0 - k) + k);
}

void main() {
  vec3 base = texture(uColor, vUv).rgb;
  float H = texture(uWax, vUv).r * uShowWax;
  float crack = texture(uCrack, vUv).r;
  float waxCover = clamp(H / 0.08, 0.0, 1.0);

  vec3 N = normalize(vNor);
  vec3 V = normalize(uEye - vPos);
  if (dot(N, V) < 0.0) N = -N;          // dua sisi kain
  vec3 L = normalize(uLightDir);
  float NdotL = max(dot(N, L), 0.0);
  float NdotV = max(dot(N, V), 1e-4);

  // Malam: menguningkan dan sedikit menggelapkan kain di bawahnya; retak terlihat lebih gelap.
  vec3 waxTint = vec3(0.92, 0.78, 0.48);
  vec3 albedo = mix(base, base * waxTint, waxCover * 0.75);
  albedo *= 1.0 - 0.45 * crack * waxCover;

  vec3 diffuse = albedo / PI * NdotL * 3.0;
  vec3 ambient = albedo * 0.28;
  // Sheen kain: hamburan di sudut pandang landai (serat kain).
  vec3 sheen = uSheen * albedo * pow(1.0 - NdotV, 5.0) * 0.8;

  // Specular GGX hanya di area bermalam.
  vec3 Hh = normalize(L + V);
  float NdotH = max(dot(N, Hh), 0.0);
  float VdotH = max(dot(V, Hh), 0.0);
  float a = uRoughness * uRoughness;
  float F = 0.033 + (1.0 - 0.033) * pow(1.0 - VdotH, 5.0); // malam n ≈ 1.44
  float spec = ggxD(NdotH, a) * smithG1(NdotL, a) * smithG1(NdotV, a) * F / (4.0 * NdotV + 1e-4);
  vec3 specular = vec3(spec) * waxCover * 2.0;

  vec3 col = ambient + diffuse + sheen + specular;
  col = col / (1.0 + col * 0.15);       // tonemap ringan
  outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}`;

export class ClothRenderer {
  constructor(gl, sim) {
    this.gl = gl;
    this.sim = sim;
    this.prog = createProgram(gl, VS, FS);
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    this.posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, sim.pos.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    this.norBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.norBuf);
    gl.bufferData(gl.ARRAY_BUFFER, sim.normal.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
    const uvBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
    gl.bufferData(gl.ARRAY_BUFFER, sim.uv, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);
    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, sim.tris, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
  }

  /**
   * @param cam   hasil OrbitCamera.matrices()
   * @param tex   { color, wax, crack } tekstur kain
   * @param opts  { roughness, sheen, showWax, background }
   */
  draw(cam, tex, opts = {}) {
    const gl = this.gl, sim = this.sim, u = this.prog.uniforms;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, sim.pos);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.norBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, sim.normal);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    const bg = opts.background || [0.09, 0.075, 0.06];
    gl.clearColor(bg[0], bg[1], bg[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);

    gl.useProgram(this.prog.prog);
    gl.uniformMatrix4fv(u.uViewProj.loc, false, cam.viewProj);
    gl.uniform1f(u.uScale.loc, 1);
    gl.uniform3fv(u.uEye.loc, cam.eye);
    gl.uniform3fv(u.uLightDir.loc, opts.lightDir || [0.4, 0.9, 0.5]);
    gl.uniform1f(u.uRoughness.loc, opts.roughness ?? 0.15);
    gl.uniform1f(u.uSheen.loc, opts.sheen ?? 0.2);
    gl.uniform1f(u.uShowWax.loc, opts.showWax ?? 1);
    [['uColor', tex.color], ['uWax', tex.wax], ['uCrack', tex.crack]].forEach(([name, t], i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      gl.uniform1i(u[name].loc, i);
    });
    gl.bindVertexArray(this.vao);
    gl.drawElements(gl.TRIANGLES, sim.tris.length, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
  }
}
