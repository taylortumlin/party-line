/* A small 3D engine for the walk-in office (floor.js): coloured boxes, a few lights, WebGL 1, no libraries.
   The picture is drawn small and scaled up by whole pixels, so it looks like the pixel-art office does. */
(function () {
  'use strict';
  const VS = `attribute vec3 aP; attribute vec3 aC; attribute vec3 aN; attribute vec2 aM;
uniform mat4 uPV, uM; varying vec3 vP, vL, vC, vN; varying vec2 vM;
void main(){ vec4 p = uM * vec4(aP, 1.); vP = p.xyz; vL = aP; vC = aC; vN = mat3(uM[0].xyz, uM[1].xyz, uM[2].xyz) * aN; vM = aM; gl_Position = uPV * p; }`;
  const FS = `precision highp float; varying vec3 vP, vL, vC, vN; varying vec2 vM;
uniform vec3 uAmb; uniform vec4 uL[10]; uniform vec3 uLC[10]; uniform float uFlat;
float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec3 c = vC, q = floor(vL * 14. + .001), n = normalize(vN);
  if (vM.x > .5 && vM.x < 1.5) { float r = h(q.xz); c *= r > .9 ? 1.16 : r > .78 ? 1.07 : r < .1 ? .9 : 1.; }          // carpet
  else if (vM.x > 1.5 && vM.x < 2.5) { vec2 w = abs(n.x) > .5 ? q.zy : q.xy; if (mod(w.x + (mod(floor(w.y / 5.), 2.) * 3.), 6.) < 1. && mod(w.y, 5.) < 1.) c *= .93; }  // wallpaper
  else if (vM.x > 2.5) { c *= .94 + .1 * h(vec2(floor(vL.x * 3.), floor((vL.y + vL.z) * 22.))); }                         // wood
  float face = n.y > .5 ? 1. : n.y < -.5 ? .8 : abs(n.x) > .5 ? .74 : .87;
  vec3 light = uAmb * face;
  for (int i = 0; i < 10; i++) { if (uL[i].w <= 0.) continue; vec3 d = uL[i].xyz - vP; float a = dot(d, d); light += uLC[i] * uL[i].w * (n.y < -.5 ? .3 : 1.) * max(.25 + .75 * dot(n, normalize(d)), 0.) / (1. + a * 1.6); }
  float l = max(light.r, max(light.g, light.b)); light *= floor(l * 20. + .5) / 20. / max(l, .01);   // in steps, like a small palette; the hue stays
  gl_FragColor = vec4(mix(c * min(light, vec3(1.35)), c, max(vM.y, uFlat)), 1.);
}`;
  const rgb = {}, hex = c => rgb[c] || (rgb[c] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255));
  const FACES = [   // normal, then the four corners as 0/1 of w, h, d
    [[0, 0, 1], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]], [[0, 0, -1], [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]]],
    [[1, 0, 0], [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]]], [[-1, 0, 0], [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]]],
    [[0, 1, 0], [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]]], [[0, -1, 0], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]]]];
  /** Collects boxes: b(x, y, z, width, height, depth, '#colour', material, glow). x, y, z is the low corner. */
  class Boxes {
    constructor() { this.v = []; }
    b(x, y, z, w, h, d, colour, mat = 0, glow = 0) {
      const c = hex(colour);
      for (const [n, q] of FACES) for (const i of [0, 1, 2, 0, 2, 3]) this.v.push(x + q[i][0] * w, y + q[i][1] * h, z + q[i][2] * d, c[0], c[1], c[2], n[0], n[1], n[2], mat, glow);
      return this;
    }
  }
  const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
  const place = (x, y, z, yaw = 0, s = 1, tilt = 0) => {   // turn about y, then lean about its own x
    const c = Math.cos(yaw) * s, n = Math.sin(yaw) * s, ct = Math.cos(tilt), st = Math.sin(tilt);
    return new Float32Array([c, 0, -n, 0, n * st, ct * s, c * st, 0, n * ct, -st * s, c * ct, 0, x, y, z, 1]);
  };
  class World {
    constructor(canvas) {
      this.cv = canvas;
      const gl = this.gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
      if (!gl) throw new Error('This browser has no WebGL.');
      // The graphics can be taken away (the computer slept, the graphics process fell over). Everything drawn so far is
      // gone then: begin again once they are back, instead of staying black.
      canvas.addEventListener('webglcontextlost', e => e.preventDefault()); canvas.addEventListener('webglcontextrestored', () => location.reload());
      const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
      const p = this.p = gl.createProgram();
      gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      gl.useProgram(p);
      this.u = {}; for (const k of ['uPV', 'uM', 'uAmb', 'uL', 'uLC', 'uFlat']) this.u[k] = gl.getUniformLocation(p, k);
      ['aP', 'aC', 'aN', 'aM'].forEach((k, i) => { this[k] = gl.getAttribLocation(p, k); gl.enableVertexAttribArray(this[k]); });
      gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE);
    }
    mesh(boxes) { const gl = this.gl, m = { buf: gl.createBuffer(), n: boxes.v.length / 11 }; gl.bindBuffer(gl.ARRAY_BUFFER, m.buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(boxes.v), gl.STATIC_DRAW); return m; }
    drop(m) { if (m) this.gl.deleteBuffer(m.buf); }
    /** eye {x, y, z, yaw, pitch}; amb [r,g,b]; lights [[x,y,z,strength,'#colour'], …] at most ten count. */
    begin(eye, fov, amb, lights, sky) {
      const gl = this.gl, a = this.cv.width / this.cv.height, f = 1 / Math.tan(fov / 2), n = 0.05, r = 60;
      gl.viewport(0, 0, this.cv.width, this.cv.height);
      gl.clearColor(...sky, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      this.proj = new Float32Array([f / a, 0, 0, 0, 0, f, 0, 0, 0, 0, (r + n) / (n - r), -1, 0, 0, 2 * r * n / (n - r), 0]);
      const cy = Math.cos(eye.yaw), sy = Math.sin(eye.yaw), cp = Math.cos(eye.pitch), sp = Math.sin(eye.pitch);
      const X = [cy, 0, sy], F = [sy * cp, sp, -cy * cp], U = [-sy * sp, cp, cy * sp], dot = v => -(v[0] * eye.x + v[1] * eye.y + v[2] * eye.z);
      this.view = new Float32Array([X[0], U[0], -F[0], 0, X[1], U[1], -F[1], 0, X[2], U[2], -F[2], 0, dot(X), dot(U), -dot(F), 1]);
      this.pv = mul(this.proj, this.view); this.fwd = F; this.right = X; this.up = U;
      this.half = [a / f, 1 / f];
      gl.uniformMatrix4fv(this.u.uPV, false, this.pv);
      gl.uniform3fv(this.u.uAmb, amb); gl.uniform1f(this.u.uFlat, 0);
      const L = new Float32Array(40), C = new Float32Array(30);
      lights.map(l => [(l[0] - eye.x) ** 2 + (l[2] - eye.z) ** 2, l]).sort((p, q) => p[0] - q[0]).slice(0, 10).forEach(([, l], i) => { L.set(l.slice(0, 4), i * 4); C.set(hex(l[4]), i * 3); });
      gl.uniform4fv(this.u.uL, L); gl.uniform3fv(this.u.uLC, C);
    }
    draw(m, at) {
      const gl = this.gl; if (!m || !m.n) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, m.buf);
      [[this.aP, 3, 0], [this.aC, 3, 12], [this.aN, 3, 24], [this.aM, 2, 36]].forEach(([k, n, o]) => gl.vertexAttribPointer(k, n, gl.FLOAT, false, 44, o));
      gl.uniformMatrix4fv(this.u.uM, false, at || IDENTITY); gl.drawArrays(gl.TRIANGLES, 0, m.n);
    }
    /** What you hold: in front of everything, fixed to your eyes. */
    hand(m, at) { const gl = this.gl; gl.clear(gl.DEPTH_BUFFER_BIT); gl.uniformMatrix4fv(this.u.uPV, false, this.proj); gl.uniform1f(this.u.uFlat, 0.55); this.draw(m, at); }
    /** A point of the room on the screen, 0..1 each way, or null behind you. */
    spot(x, y, z) {
      const p = this.pv, w = p[3] * x + p[7] * y + p[11] * z + p[15]; if (w <= 0.05) return null;
      return [(p[0] * x + p[4] * y + p[8] * z + p[12]) / w / 2 + 0.5, 0.5 - (p[1] * x + p[5] * y + p[9] * z + p[13]) / w / 2, w];
    }
    /** The direction through a place on the screen (0..1), for pointing with a mouse or a finger. */
    ray(sx, sy) { const a = (sx * 2 - 1) * this.half[0], b = (1 - sy * 2) * this.half[1], v = [0, 1, 2].map(i => this.fwd[i] + this.right[i] * a + this.up[i] * b), n = Math.hypot(...v); return v.map(k => k / n); }
  }
  const IDENTITY = place(0, 0, 0);
  /** Goes `left` metres along p.path. Every turn of the loop either reaches a corner or is the last one, so it ends
      whatever the numbers round to. (Taking away what was walked, until nothing is left, can go on for ever.) */
  const stride = (p, left) => {
    while (p.path.length && left > 0) {
      const [x, z] = p.path[0], dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
      if (d > 0.02) p.yaw = Math.atan2(dx, dz);
      if (d > left) { p.x += dx * left / d; p.z += dz * left / d; p.step += left; return; }
      p.x = x; p.z = z; p.step += d; left -= d; p.path.shift();
    }
  };
  window.partyWorld = { World, Boxes, place, stride };
})();
