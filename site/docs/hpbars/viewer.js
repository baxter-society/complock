// HP Bar Builder: the 3D stage. A hero standing in the hideout's practice range with a bar over their head; drag to
// turn, scroll or pinch to zoom, and all the way in is the bar's close-up for editing. Plain WebGL2, no library. It
// knows nothing about styles: the page hands it the bar as a canvas.
//
// The room is the game's own: the triangles the camera can ever see (tools/hpscene/worldbake.py), the game's textures
// and its baked lightmap. One frame: what is outside the windows (a blurred cube), the room (a draw per texture),
// decals and glass, the hero's contact shadow, the hero, the bar (a camera-facing panel, like the game's world panel).
// Frames are drawn only when something changes. Scene data is scene.js (tools/hpscene/build.py). World units are the
// game's, Z up, the hero's feet at 0.
var HpViewer = (function () {
  "use strict";

  // ---------- small math, no allocation per frame ----------
  function m4() { return new Float32Array(16); }
  function perspective(o, fovy, aspect, near, far) {
    var f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    o.fill(0); o[0] = f / aspect; o[5] = f; o[10] = (far + near) * nf; o[11] = -1; o[14] = 2 * far * near * nf;
    return o;
  }
  function lookAt(o, e, c, r, u, f) {   // r, u, f: the camera's right, up and forward (unit), from e towards c
    o[0] = r[0]; o[1] = u[0]; o[2] = -f[0]; o[3] = 0;
    o[4] = r[1]; o[5] = u[1]; o[6] = -f[1]; o[7] = 0;
    o[8] = r[2]; o[9] = u[2]; o[10] = -f[2]; o[11] = 0;
    o[12] = -(r[0] * e[0] + r[1] * e[1] + r[2] * e[2]);
    o[13] = -(u[0] * e[0] + u[1] * e[1] + u[2] * e[2]);
    o[14] = f[0] * e[0] + f[1] * e[1] + f[2] * e[2]; o[15] = 1;
    return o;
  }
  function mul(o, a, b) {
    for (var i = 0; i < 4; i++) for (var j = 0; j < 4; j++)
      o[j * 4 + i] = a[i] * b[j * 4] + a[4 + i] * b[j * 4 + 1] + a[8 + i] * b[j * 4 + 2] + a[12 + i] * b[j * 4 + 3];
    return o;
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  var RAD = Math.PI / 180;

  function mix(a, b, t) { return a + (b - a) * t; }
  function smooth(t) { return t * t * (3 - 2 * t); }

  // ---------- shaders ----------
  var HEAD = "#version 300 es\nprecision highp float;\n";
  var SRGB = "vec3 toSrgb(vec3 c){c=max(c,0.0);return mix(c*12.92,1.055*pow(c,vec3(1.0/2.4))-0.055,step(0.0031308,c));}\n"
    // game direction -> cube map direction (the faces are stored for this: see tools/hpscene/env.py)
    + "vec3 cubeDir(vec3 g){return vec3(g.x,g.z,g.y);}\n";
  // the game's filmic curve with the numbers of its post-processing file (scene.js "tone": shoulder, linear, angle,
  // toe, toe denominator, white): written into the shaders when they are compiled
  var TONE = "/*TONE*/";
  function toneSrc(c) {
    function f(v) { return Number(v).toFixed(5); }
    return "vec3 hable(vec3 x){return(x*(" + f(c[0]) + "*x+" + f(c[2] * c[1]) + "))/(x*(" + f(c[0]) + "*x+" + f(c[1]) + ")+" + f(c[3] * c[4]) + ");}\n"
      + "vec3 tone(vec3 x){return hable(x)/hable(vec3(" + f(c[5]) + "));}\n";
  }

  var SKY_VS = HEAD + "out vec2 vNdc;void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2))*2.0-1.0;vNdc=p;gl_Position=vec4(p,0.0,1.0);}";
  // uTan: tan of the half field of view across and up, and the lens shift (the picture moved up, in NDC)
  // behind everything: the room's own light from that direction, blurred (it fills what the room's triangles leave)
  var SKY_FS = HEAD + SRGB + TONE
    + "in vec2 vNdc;out vec4 o;uniform samplerCube uCube;uniform vec3 uR,uU,uF,uTan;uniform float uGain;"
    + "void main(){vec3 d=normalize(uF+vNdc.x*uTan.x*uR+(vNdc.y-uTan.z)*uTan.y*uU);o=vec4(toSrgb(tone(textureLod(uCube,cubeDir(d),2.0).rgb*uGain)),1.0);}";

  // the room: position in its box, texture coordinates, lightmap coordinates, colour with the second layer's share
  // in alpha
  var WORLD_VS = HEAD
    + "layout(location=0) in vec3 aPos;layout(location=1) in vec2 aUv;layout(location=2) in vec2 aLm;layout(location=3) in vec4 aColor;"
    + "uniform mat4 uVP;out vec2 vUv,vLm;out vec4 vColor;"
    + "void main(){vUv=aUv;vLm=aLm;vColor=vec4(pow(aColor.rgb,vec3(2.2)),aColor.a);gl_Position=uVP*vec4(aPos,1.0);}";
  // uKind: 0 lit, 1 lit by itself, 2 cut out, 3 decal, 4 glass. uP: the lightmap's white, exposure, self light, glass alpha
  var WORLD_FS = HEAD + SRGB + TONE
    + "in vec2 vUv,vLm;in vec4 vColor;out vec4 o;uniform sampler2D uTex,uTex2,uLight;uniform vec3 uTint,uTint2;uniform vec4 uP;uniform int uKind;uniform bool uHas2;"
    + "void main(){vec4 t=texture(uTex,vUv);if(uKind==2&&t.a<0.5)discard;"
    + "vec3 a=t.rgb*uTint;if(uHas2)a=mix(a,texture(uTex2,vUv).rgb*uTint2,vColor.a);a*=vColor.rgb;"
    + "vec3 l=texture(uLight,vLm).rgb;l=l*l*uP.x;if(uKind==1)l=vec3(uP.z);"
    + "o=vec4(toSrgb(tone(a*l*uP.y)),uKind==3?t.a:uKind==4?uP.w:1.0);}";

  var SHADOW_VS = HEAD + "uniform mat4 uVP;uniform vec4 uRect;uniform vec4 uPlace;out vec2 vUv;"
    // uRect: the patch's middle and size in the hero's own space; uPlace: the hero's position and cos, sin of their yaw
    + "void main(){vec2 c=vec2(float(gl_VertexID&1),float((gl_VertexID>>1)&1));vUv=c;vec2 q=uRect.xy+(c-0.5)*uRect.zw;"
    + "q=vec2(q.x*uPlace.z-q.y*uPlace.w,q.x*uPlace.w+q.y*uPlace.z)+uPlace.xy;gl_Position=uVP*vec4(q,1.0,1.0);}";
  var SHADOW_FS = HEAD + "in vec2 vUv;out vec4 o;uniform sampler2D uTex;uniform float uStrength;"
    + "void main(){o=vec4(0.0,0.0,0.0,texture(uTex,vUv).r*uStrength);}";

  var HERO_VS = HEAD
    + "layout(location=0) in vec3 aPos;layout(location=1) in vec2 aNrm;layout(location=2) in vec2 aUv;layout(location=3) in vec4 aTan;"
    + "uniform mat4 uVP,uModel;uniform mat3 uRot;out vec3 vPos,vN,vT;out vec2 vUv;out float vSign;"
    + "vec3 oct(vec2 e){vec3 v=vec3(e,1.0-abs(e.x)-abs(e.y));float t=max(-v.z,0.0);v.xy+=vec2(v.x>=0.0?-t:t,v.y>=0.0?-t:t);return normalize(v);}"
    + "void main(){vec4 w=uModel*vec4(aPos,1.0);vPos=w.xyz;vN=uRot*oct(aNrm);vT=uRot*oct(aTan.xy);vSign=aTan.z<0.0?-1.0:1.0;vUv=aUv;gl_Position=uVP*w;}";
  var HERO_FS = HEAD + SRGB + TONE
    + "in vec3 vPos,vN,vT;in vec2 vUv;in float vSign;out vec4 o;"
    + "uniform sampler2D uColor,uNormal,uOrm;uniform samplerCube uSpec;uniform vec3 uEye,uSh[9],uKeyDir,uKeyColor,uRim;uniform vec3 uLight;uniform vec2 uGloss;"
    // uLight: exposure, specular cube's last mip, how much of the key light's diffuse part is added
    // uGloss: how much of the reflections and highlights is kept, and the least roughness (the game's heroes are matte)
    + "vec3 sh(vec3 n){vec3 g=vec3(n.x,n.y,n.z);"   // irradiance / pi from 9 coefficients, game axes
    + "return max(uSh[0]+uSh[1]*g.y+uSh[2]*g.z+uSh[3]*g.x+uSh[4]*(g.x*g.y)+uSh[5]*(g.y*g.z)+uSh[6]*(3.0*g.z*g.z-1.0)+uSh[7]*(g.x*g.z)+uSh[8]*(g.x*g.x-g.y*g.y),0.0);}"
    + "vec3 envBrdf(vec3 f0,float r,float nv){vec4 c0=vec4(-1.0,-0.0275,-0.572,0.022),c1=vec4(1.0,0.0425,1.04,-0.04);"
    + "vec4 q=r*c0+c1;float a=min(q.x*q.x,exp2(-9.28*nv))*q.x+q.y;vec2 ab=vec2(-1.04,1.04)*a+q.zw;return f0*ab.x+ab.y;}"
    + "void main(){vec4 base=texture(uColor,vUv);vec3 orm=texture(uOrm,vUv).rgb;"
    + "vec3 nt=texture(uNormal,vUv).xyz*2.0-1.0;vec3 N=normalize(vN),T=normalize(vT-N*dot(N,vT)),B=cross(N,T)*vSign;"
    + "N=normalize(T*nt.x+B*nt.y+N*max(nt.z,0.05));if(!gl_FrontFacing)N=-N;"
    + "vec3 V=normalize(uEye-vPos);float nv=max(dot(N,V),1e-3),r=clamp(orm.g,uGloss.y,1.0),m=orm.b;"
    + "vec3 albedo=base.rgb*(1.0-m),f0=mix(vec3(0.04),base.rgb,m);"
    + "vec3 R=reflect(-V,N);vec3 spec=textureLod(uSpec,cubeDir(R),r*uLight.y).rgb;"
    + "vec3 col=(albedo*sh(N)+spec*envBrdf(f0,r,nv)*uGloss.x)*orm.r;"
    + "vec3 L=uKeyDir,Hh=normalize(L+V);float nl=max(dot(N,L),0.0),nh=max(dot(N,Hh),0.0),a2=r*r*r*r;"
    + "float dd=nh*nh*(a2-1.0)+1.0;float D=a2/(3.14159*dd*dd);float k=(r+1.0)*(r+1.0)/8.0;float G=1.0/((nl*(1.0-k)+k)*(nv*(1.0-k)+k));"
    + "vec3 F=f0+(1.0-f0)*pow(1.0-max(dot(Hh,V),0.0),5.0);"
    + "col+=(albedo/3.14159*uLight.z+D*G*F*0.25*uGloss.x)*uKeyColor*nl*mix(1.0,orm.r,0.5);"
    + "col+=uRim*pow(1.0-nv,5.0)*clamp(dot(N,uKeyDir)*0.6+0.4,0.0,1.0)*orm.r;"                                    // the game's heroes carry a rim of light
    + "o=vec4(toSrgb(tone(col*uLight.x)),1.0);}";

  var BAR_VS = HEAD + "uniform mat4 uVP;uniform vec3 uA,uRx,uUy;uniform vec4 uRect;out vec2 vUv;"
    // uRect: the canvas's left, top, width, height in world units from the anchor (x right, y down)
    + "void main(){vec2 c=vec2(float(gl_VertexID&1),float((gl_VertexID>>1)&1));vUv=c;"
    + "vec2 q=uRect.xy+c*uRect.zw;gl_Position=uVP*vec4(uA+uRx*q.x-uUy*q.y,1.0);}";
  var BAR_FS = HEAD + "in vec2 vUv;out vec4 o;uniform sampler2D uTex;void main(){o=texture(uTex,vUv);}";

  function compile(gl, vs, fs) {
    var p = gl.createProgram();
    [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(function (s) {
      var sh = gl.createShader(s[0]);
      gl.shaderSource(sh, s[1]); gl.compileShader(sh); gl.attachShader(p, sh);
    });
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      var log = gl.getProgramInfoLog(p);
      gl.getAttachedShaders(p).forEach(function (sh) { log += "\n" + gl.getShaderInfoLog(sh); });
      throw new Error("shader: " + log);
    }
    var u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < n; i++) { var a = gl.getActiveUniform(p, i), name = a.name.replace(/\[0\]$/, ""); u[name] = gl.getUniformLocation(p, a.name); }
    return { p: p, u: u };
  }

  // ---------- loading ----------
  function fetchOk(url) { return fetch(url).then(function (r) { if (!r.ok) throw new Error(url + ": " + r.status); return r; }); }
  function bitmap(url) {
    return fetchOk(url).then(function (r) { return r.blob(); }).then(function (b) {
      return createImageBitmap(b, { premultiplyAlpha: "none", colorSpaceConversion: "none" });
    });
  }

  function inflate(resp) {   // world.bin is gzip whatever the server sends it as
    return new Response(resp.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  }

  var KINDS = { opaque: 0, emissive: 1, alphatest: 2, overlay: 3, glass: 4 };

  // ---------- the viewer ----------
  function create(el, S, opts) {
    opts = opts || {};
    var dir = S.dir || "";
    var reduced = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    var saveData = navigator.connection && navigator.connection.saveData;
    var canvas = document.createElement("canvas");
    canvas.className = "hv-canvas";
    var gl = !saveData && !opts.noWebgl && S.world && "DecompressionStream" in window && canvas.getContext("webgl2", { antialias: true, alpha: false,
      depth: true, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: "high-performance" });
    var poster = document.createElement("img");
    poster.className = "hv-poster";
    poster.alt = "";
    poster.decoding = "async";
    if (S.poster) poster.src = dir + S.poster.file;
    el.appendChild(poster);
    if (!gl) return posterOnly(el, S, poster, false);
    el.appendChild(canvas);
    var flat = posterOnly(el, S, poster, true);   // the 2D bar on the poster until the stage is drawn, or if it fails

    var C = S.camera, E = S.env, Hh = S.hero, B = S.bar, Wd = S.world;
    // camera state: what is shown (cur) eases towards what was asked (to)
    var to = { yaw: C.yaw * RAD, pitch: C.pitch * RAD, dist: C.dist }, cur = { yaw: to.yaw, pitch: to.pitch, dist: to.dist };
    var edit = { on: false, z: 0, ext: [70, 60, 130, 110] };   // the bar's close-up: z eases 0..1, ext is what to frame (window px)
    var lim = 0;                                               // the eased limit on the distance (things in the room)
    var touched = false, spin = !reduced && opts.spin !== false, spun = 0;
    // The slow turn starts 1.3 s after the page arrived and eases in. Chrome frees the previous page's compositor 1 s
    // after a navigation, on this page's thread (DelayLayerTreeViewDeletionOnLocalSwap: 17 ms or more), and the ad
    // scripts run in that first second too: on a still picture those pauses don't show, on a turning one they stutter.
    var navEntry = performance.getEntriesByType ? performance.getEntriesByType("navigation")[0] : null;
    var spinAt = (navEntry ? navEntry.responseStart : 0) + 1300;
    var eye = new Float32Array(3), focus = new Float32Array(3), rx = new Float32Array(3), uy = new Float32Array(3), fw = new Float32Array(3);
    var proj = m4(), view = m4(), vp = m4(), model = m4(), rot = new Float32Array(9);
    var res = { w: 0, h: 0, scale: 1, cssW: 0, cssH: 0 };
    var R = {};            // GL resources
    var barSrc = null, barRect = [0, 0, 200, 210], barDirty = false;
    var visible = true, frame = 0, last = 0, slow = 0, minDt = 1000, dragging = false, lost = false, failed = false;
    var gen = 0;                                  // bumped by each setup(): work from an earlier one (before a lost context) is dropped
    var fixed = null, fovY = C.fov * RAD;   // fixed: a camera pose set from outside (checks against the game)
    var shift = 0;                          // lens shift: the picture moves up (NDC)
    var aniso = gl.getExtension("EXT_texture_filter_anisotropic");

    // hero placement: model matrix = translate(pos) * rotZ(yaw) * translate(bboxMin) * scale(bboxSize)
    function placeHero() {
      if (!Hh) return;
      var c = Math.cos(Hh.yaw || 0), s = Math.sin(Hh.yaw || 0), lo = Hh.bboxMin, sz = [Hh.bboxMax[0] - lo[0], Hh.bboxMax[1] - lo[1], Hh.bboxMax[2] - lo[2]];
      var p = Hh.pos || [0, 0, 0];
      model.fill(0);
      model[0] = c * sz[0]; model[1] = s * sz[0];
      model[4] = -s * sz[1]; model[5] = c * sz[1];
      model[10] = sz[2];
      model[12] = p[0] + c * lo[0] - s * lo[1]; model[13] = p[1] + s * lo[0] + c * lo[1]; model[14] = p[2] + lo[2]; model[15] = 1;
      rot[0] = c; rot[1] = s; rot[2] = 0; rot[3] = -s; rot[4] = c; rot[5] = 0; rot[6] = 0; rot[7] = 0; rot[8] = 1;
    }

    // the specular cube: one 3 by 2 atlas per mip level, stacked
    function specCube(img, g) {
      var t = gl.createTexture(), n = E.specLevels, size = E.specSize, jobs = [], y = 0;
      for (var l = 0; l < n; l++) {
        var s = size >> l;
        for (var i = 0; i < 6; i++) jobs.push(createImageBitmap(img, (i % 3) * s, y + Math.floor(i / 3) * s, s, s, { premultiplyAlpha: "none", colorSpaceConversion: "none" }));
        y += 2 * s;
      }
      return Promise.all(jobs).then(function (bms) {
        img.close();
        if (lost || g !== gen) { bms.forEach(function (b) { b.close(); }); throw new Error("stale"); }
        gl.bindTexture(gl.TEXTURE_CUBE_MAP, t);
        gl.texStorage2D(gl.TEXTURE_CUBE_MAP, n, gl.SRGB8_ALPHA8, size, size);
        bms.forEach(function (b, k) { gl.texSubImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + k % 6, Math.floor(k / 6), 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, b); b.close(); });
        gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        return t;
      });
    }

    function tex2d(bm, srgb, mips, wrap, sharp) {
      var t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      var levels = mips ? Math.floor(Math.log2(Math.max(bm.width, bm.height))) + 1 : 1;
      gl.texStorage2D(gl.TEXTURE_2D, levels, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, bm.width, bm.height);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, bm);
      if (mips) gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      if (sharp && aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
      if (bm.close) bm.close();
      return t;
    }
    function pixel(r, g, b, a) {
      var t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([r, g, b, a]));
      return t;
    }

    function setup() {
      var g = ++gen;
      R = { ready: false, hero: null, world: null };
      var tn = toneSrc(S.tone || [0.15, 0.5, 0.1, 0.2, 0.3, 4]);
      R.sky = compile(gl, SKY_VS, SKY_FS.replace(TONE, tn));
      R.worldP = compile(gl, WORLD_VS, WORLD_FS.replace(TONE, tn));
      R.shadowP = compile(gl, SHADOW_VS, SHADOW_FS);
      R.heroP = compile(gl, HERO_VS, HERO_FS.replace(TONE, tn));
      R.barP = compile(gl, BAR_VS, BAR_FS);
      R.vao = gl.createVertexArray();      // attribute-less draws (sky, shadow, bar)
      R.bar = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, R.bar);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      barDirty = !!barSrc;
      var jobs = [];
      function ok(b) { if (lost || g !== gen) { if (b && b.close) b.close(); throw new Error("stale"); } return b; }
      jobs.push(bitmap(dir + E.spec).then(function (img) { return specCube(img, g); }).then(function (t) { R.spec = t; }));
      if (S.shadow) jobs.push(bitmap(dir + S.shadow.file).then(ok).then(function (b) { R.shadow = tex2d(b, false, false); }));
      if (Hh) jobs.push(loadHero(ok));
      jobs.push(loadWorld(ok));
      return Promise.all(jobs).then(function () {
        ok();
        R.ready = true;
        poster.style.opacity = "0";
        flat.hide();
        invalidate();
        if (spin) setTimeout(invalidate, Math.max(0, spinAt - performance.now()));   // the turn's start
        if (opts.onReady) opts.onReady();
      });
    }

    function loadHero(ok) {
      var h = { vao: gl.createVertexArray(), mats: {} };
      var mesh = fetchOk(dir + Hh.file).then(function (r) { return r.arrayBuffer(); }).then(function (buf) {
        ok();
        gl.bindVertexArray(h.vao);
        var vb = gl.createBuffer(), ib = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, vb);
        gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(buf, 0, Hh.vertexCount * 16), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.UNSIGNED_SHORT, true, 16, 0);
        gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.BYTE, true, 16, 6);
        gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.HALF_FLOAT, false, 16, 8);
        gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.BYTE, true, 16, 12);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
        var n = Hh.indexCount, wide = Hh.indexType === "uint32";
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, wide ? new Uint32Array(buf, Hh.indexOffset, n) : new Uint16Array(buf, Hh.indexOffset, n), gl.STATIC_DRAW);
        gl.bindVertexArray(null);
        h.type = wide ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
        h.size = wide ? 4 : 2;
      });
      var texs = Object.keys(Hh.materials).map(function (name) {
        var m = Hh.materials[name], t = {};
        h.mats[name] = t;
        return Promise.all([
          // the hero's UVs go past 1 in places: textures repeat
          bitmap(dir + m.color).then(ok).then(function (b) { t.color = tex2d(b, true, true, true); }),
          bitmap(dir + m.normal).then(ok).then(function (b) { t.normal = tex2d(b, false, true, true); }),
          bitmap(dir + m.orm).then(ok).then(function (b) { t.orm = tex2d(b, false, true, true); })
        ]);
      });
      return Promise.all([mesh].concat(texs)).then(function () { ok(); R.hero = h; });
    }

    // the room: geometry and lightmap before the first frame, its textures as they arrive (grey until then)
    function loadWorld(ok) {
      var w = { vao: gl.createVertexArray(), tex: {}, grey: pixel(150, 150, 150, 255), clear: pixel(0, 0, 0, 0) };
      var mesh = fetchOk(dir + Wd.file).then(inflate).then(function (buf) {
        ok();
        // the file holds zigzag differences in byte planes (worldbake.py write()): back to plain arrays
        var n = Wd.vertexCount, m = Wd.indexCount, bytes = new Uint8Array(buf), at = 0;
        function plane(count, comps, make) {   // comps * 4 planes of count bytes: component by component, low byte first
          var out = make(count * comps);
          for (var c = 0; c < comps; c++) {
            var p0 = at + c * 4 * count, p1 = p0 + count, p2 = p1 + count, p3 = p2 + count, acc = 0;
            for (var i = 0; i < count; i++) {
              var z = bytes[p0 + i] | bytes[p1 + i] << 8 | bytes[p2 + i] << 16 | bytes[p3 + i] << 24;
              acc += (z >>> 1) ^ -(z & 1);
              out[i * comps + c] = acc;
            }
          }
          at += 4 * comps * count;
          return out;
        }
        // positions are 16 bits of asinh(p / posK): fine by the hero, coarse at the skyline
        var pq = plane(n, 3, function (k) { return new Uint16Array(k); }), pos = new Float32Array(pq.length), pk = Wd.posK, pr = Wd.posReach / 32767.5, i;
        for (i = 0; i < pos.length; i++) pos[i] = pk * Math.sinh((pq[i] - 32767.5) * pr);
        var uvq = plane(n, 2, function (k) { return new Int32Array(k); }), uv = new Float32Array(uvq.length), step = 1 / Wd.uvStep;
        for (i = 0; i < uv.length; i++) uv[i] = uvq[i] * step;
        var lm = plane(n, 2, function (k) { return new Uint16Array(k); });
        var color = bytes.subarray(at, at + n * 4);
        at += n * 4;
        var idx = plane(m, 1, function (k) { return new Uint32Array(k); });
        gl.bindVertexArray(w.vao);
        [[pos, 3, gl.FLOAT, false], [uv, 2, gl.FLOAT, false], [lm, 2, gl.UNSIGNED_SHORT, true], [color, 4, gl.UNSIGNED_BYTE, true]].forEach(function (a, loc) {
          gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
          gl.bufferData(gl.ARRAY_BUFFER, a[0], gl.STATIC_DRAW);
          gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, a[1], a[2], a[3], 0, 0);
        });
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
        gl.bindVertexArray(null);
      });
      var light = bitmap(dir + Wd.light.file).then(ok).then(function (b) { w.light = tex2d(b, false, false, false); });
      var names = {};
      Wd.batches.forEach(function (b) { names[b.tex] = b.kind; if (b.tex2) names[b.tex2] = b.kind; });
      Object.keys(names).forEach(function (name) {
        bitmap(dir + name).then(ok).then(function (b) { w.tex[name] = tex2d(b, true, true, true, true); invalidate(); }).catch(function () {});
      });
      return Promise.all([mesh, light]).then(function () { ok(); R.world = w; });
    }

    // ---------- camera ----------
    // how far out the camera can sit for a direction: the room's table, between its cells
    function limitAt(yaw, pitch) {
      var L = Wd && Wd.limit;
      if (!L) return C.max;
      var n = L.yaw, rows = L.dist.length, fy = ((yaw / (2 * Math.PI) * n) % n + n) % n, y0 = Math.floor(fy), ty = fy - y0, y1 = (y0 + 1) % n;
      var fp = clamp((pitch / RAD - L.pitch0) / L.pitchStep, 0, rows - 1), p0 = Math.floor(fp), tp = fp - p0, p1 = Math.min(rows - 1, p0 + 1);
      return mix(mix(L.dist[p0][y0], L.dist[p0][y1], ty), mix(L.dist[p1][y0], L.dist[p1][y1], ty), tp);
    }
    function focusZ(d) { return mix(C.barFocus, C.chest, clamp((d - C.min) / (C.far - C.min), 0, 1)); }
    function barScaleAt(d) { return B.scale[0] + B.scale[1] * Math.min(d, 800); }
    // the close-up's field of view: the part of the bar to frame fills a set share of the stage
    function editFov() {
      var ew = Math.max(20, edit.ext[2] - edit.ext[0]), eh = Math.max(12, edit.ext[3] - edit.ext[1]);
      var s = clamp(Math.min(res.cssW * (res.cssW < 700 ? 0.8 : 0.44) / ew, res.cssH * 0.42 / eh), 3, 12);   // CSS px per window px
      return clamp(2 * Math.atan(res.cssH * barScaleAt(C.min) / (2 * C.min * s)), 8 * RAD, C.fov * RAD);
    }

    function camera() {
      if (fixed) return fixedCamera();
      var z = smooth(edit.z);
      var d0 = Math.min(cur.dist, lim || C.max), dist = mix(d0, C.min, z);
      fovY = mix(C.fov * RAD, editFov(), z);
      focus[0] = C.focus[0]; focus[1] = C.focus[1];
      focus[2] = mix(focusZ(d0), B.at[2] - (edit.ext[1] + edit.ext[3] - 2 * B.anchor[1]) / 2 * barScaleAt(C.min), z);
      var pitch = mix(cur.pitch, Math.min(cur.pitch, 14 * RAD), z);
      var cp = Math.cos(pitch), sp = Math.sin(pitch), cy = Math.cos(cur.yaw), sy = Math.sin(cur.yaw);
      eye[0] = focus[0] + dist * cp * cy; eye[1] = focus[1] + dist * cp * sy; eye[2] = Math.max(6, focus[2] + dist * sp);
      fw[0] = focus[0] - eye[0]; fw[1] = focus[1] - eye[1]; fw[2] = focus[2] - eye[2];
      var l = Math.hypot(fw[0], fw[1], fw[2]); fw[0] /= l; fw[1] /= l; fw[2] /= l;
      rx[0] = fw[1]; rx[1] = -fw[0]; rx[2] = 0;                       // forward x up(Z)
      l = Math.hypot(rx[0], rx[1]); rx[0] /= l; rx[1] /= l;
      uy[0] = rx[1] * fw[2] - rx[2] * fw[1]; uy[1] = rx[2] * fw[0] - rx[0] * fw[2]; uy[2] = rx[0] * fw[1] - rx[1] * fw[0];
      // overview: the picture moves up by the page's bottom inset; close-up: the bar sits a little above the middle
      var s0 = opts.inset ? clamp(opts.inset() / Math.max(1, res.cssH), 0, 0.4) : 0;
      shift = mix(s0, opts.editShift ? opts.editShift() : 0.12, z);
      perspective(proj, fovY, res.w / res.h, 4, 40000);
      proj[9] = -shift;
      lookAt(view, eye, focus, rx, uy, fw);
      mul(vp, proj, view);
    }
    function fixedCamera() {
      shift = 0;
      var y = fixed.yaw * RAD, p = fixed.pitch * RAD;
      fovY = fixed.fovY * RAD;
      eye[0] = fixed.eye[0]; eye[1] = fixed.eye[1]; eye[2] = fixed.eye[2];
      fw[0] = Math.cos(p) * Math.cos(y); fw[1] = Math.cos(p) * Math.sin(y); fw[2] = -Math.sin(p);
      rx[0] = Math.sin(y); rx[1] = -Math.cos(y); rx[2] = 0;
      uy[0] = rx[1] * fw[2] - rx[2] * fw[1]; uy[1] = rx[2] * fw[0] - rx[0] * fw[2]; uy[2] = rx[0] * fw[1] - rx[1] * fw[0];
      focus[0] = eye[0] + fw[0]; focus[1] = eye[1] + fw[1]; focus[2] = eye[2] + fw[2];
      perspective(proj, fovY, res.w / res.h, 4, 40000);
      lookAt(view, eye, focus, rx, uy, fw);
      mul(vp, proj, view);
    }

    // eases the camera; true while it still moves
    function step(dt) {
      var moving = false;
      // a slow turn until the first touch, for half a minute at most (frames cost battery)
      var since = (performance.now() - spinAt) / 1000;
      if (spin && !touched && !edit.on && since > 0) {
        spun += dt; to.yaw += dt * 0.1 * smooth(Math.min(1, since / 1.5)); moving = true;
        if (spun > 30) spin = false;
      }
      var k = 1 - Math.exp(-dt * 12);
      ["yaw", "pitch", "dist"].forEach(function (key) {
        var d = to[key] - cur[key];
        if (Math.abs(d) > (key === "dist" ? 0.05 : 0.0005)) { cur[key] += d * k; moving = true; } else cur[key] = to[key];
      });
      var want = limitAt(cur.yaw, cur.pitch);
      if (!lim) lim = want;
      if (Math.abs(want - lim) > 0.05) { lim += (want - lim) * (1 - Math.exp(-dt * 8)); moving = true; } else lim = want;
      var ez = edit.on ? 1 : 0;
      if (Math.abs(ez - edit.z) > 0.002) { edit.z = reduced ? ez : edit.z + (ez - edit.z) * (1 - Math.exp(-dt * 7)); moving = true; } else edit.z = ez;
      return moving;
    }

    // ---------- drawing ----------
    function draw() {
      var w = res.w, h = res.h, p, i;
      gl.viewport(0, 0, w, h);
      camera();
      gl.depthMask(true);
      gl.clearColor(0.02, 0.02, 0.03, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
      gl.bindVertexArray(R.vao);
      var tanY = Math.tan(fovY / 2);
      if (R.spec) {
        p = R.sky;
        gl.useProgram(p.p);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_CUBE_MAP, R.spec); gl.uniform1i(p.u.uCube, 0);
        gl.uniform3fv(p.u.uR, rx); gl.uniform3fv(p.u.uU, uy); gl.uniform3fv(p.u.uF, fw);
        gl.uniform3f(p.u.uTan, tanY * w / h, tanY, shift);
        gl.uniform1f(p.u.uGain, E.exposure);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
      if (R.world) {
        var wd = R.world, blending = false;
        p = R.worldP;
        gl.useProgram(p.p);
        gl.uniformMatrix4fv(p.u.uVP, false, vp);
        gl.uniform4f(p.u.uP, Wd.light.white, Wd.exposure, Wd.light.emissive, Wd.light.glass);
        gl.uniform1i(p.u.uTex, 0); gl.uniform1i(p.u.uTex2, 1); gl.uniform1i(p.u.uLight, 2);
        gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, wd.light);
        gl.bindVertexArray(wd.vao);
        gl.cullFace(gl.BACK);
        for (i = 0; i < Wd.batches.length; i++) {
          var b = Wd.batches[i], kind = KINDS[b.kind];
          if (kind >= 3 && !blending) {   // decals and glass: over what is drawn, without hiding anything
            blending = true;
            gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
            gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-2, -2);
          }
          if (b.two || kind >= 3) gl.disable(gl.CULL_FACE); else gl.enable(gl.CULL_FACE);
          gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, wd.tex[b.tex] || (kind >= 2 ? wd.clear : wd.grey));
          if (b.tex2) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, wd.tex[b.tex2] || wd.grey); }
          gl.uniform1i(p.u.uKind, kind); gl.uniform1i(p.u.uHas2, b.tex2 ? 1 : 0);
          gl.uniform3fv(p.u.uTint, b.tint); gl.uniform3fv(p.u.uTint2, b.tint2 || b.tint);
          gl.drawElements(gl.TRIANGLES, b.count, gl.UNSIGNED_INT, b.first * 4);
        }
        gl.disable(gl.CULL_FACE);
        if (!blending) { gl.enable(gl.BLEND); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-2, -2); gl.depthMask(false); }
      } else { gl.enable(gl.BLEND); gl.depthMask(false); }

      gl.bindVertexArray(R.vao);
      if (R.shadow) {
        p = R.shadowP;
        gl.useProgram(p.p);
        gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, R.shadow); gl.uniform1i(p.u.uTex, 0);
        gl.uniformMatrix4fv(p.u.uVP, false, vp);
        gl.uniform4f(p.u.uRect, S.shadow.center[0], S.shadow.center[1], S.shadow.size[0], S.shadow.size[1]);
        var hp = (Hh && Hh.pos) || [0, 0, 0], hy = (Hh && Hh.yaw) || 0;
        gl.uniform4f(p.u.uPlace, hp[0], hp[1], Math.cos(hy), Math.sin(hy));
        gl.uniform1f(p.u.uStrength, S.shadow.strength);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      gl.disable(gl.BLEND); gl.disable(gl.POLYGON_OFFSET_FILL);

      if (R.hero) {
        var hh = R.hero;
        p = R.heroP;
        gl.depthMask(true); gl.depthFunc(gl.LESS);
        if (Hh.cull) { gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); }
        gl.useProgram(p.p);
        gl.uniformMatrix4fv(p.u.uVP, false, vp); gl.uniformMatrix4fv(p.u.uModel, false, model); gl.uniformMatrix3fv(p.u.uRot, false, rot);
        gl.uniform3fv(p.u.uEye, eye);
        gl.uniform3fv(p.u.uSh, E.sh); gl.uniform3fv(p.u.uKeyDir, E.key.dir); gl.uniform3f(p.u.uKeyColor, E.key.color[0] * E.keyGain, E.key.color[1] * E.keyGain, E.key.color[2] * E.keyGain);
        gl.uniform3f(p.u.uLight, E.exposure, E.specLevels - 1, E.keyDiffuse === undefined ? 1 : E.keyDiffuse);
        gl.uniform2f(p.u.uGloss, E.gloss === undefined ? 1 : E.gloss, E.roughMin === undefined ? 0.04 : E.roughMin);
        var km = Math.max(E.key.color[0], E.key.color[1], E.key.color[2]) || 1, rim = (E.rim || 0) / km;
        if (E.rimColor) gl.uniform3fv(p.u.uRim, E.rimColor);
        else gl.uniform3f(p.u.uRim, E.key.color[0] * rim, E.key.color[1] * rim, E.key.color[2] * rim);
        gl.uniform1i(p.u.uColor, 0); gl.uniform1i(p.u.uNormal, 1); gl.uniform1i(p.u.uOrm, 2); gl.uniform1i(p.u.uSpec, 3);
        gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_CUBE_MAP, R.spec);
        gl.bindVertexArray(hh.vao);
        Hh.submeshes.forEach(function (sm) {
          var t = hh.mats[sm.material];
          gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t.color);
          gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, t.normal);
          gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, t.orm);
          gl.drawElements(gl.TRIANGLES, sm.count, hh.type, sm.first * hh.size);
        });
        gl.bindVertexArray(R.vao);
        gl.disable(gl.CULL_FACE);
      }
      gl.disable(gl.DEPTH_TEST); gl.depthMask(false);

      if (barSrc) {
        if (barDirty) upload();
        p = R.barP;
        gl.useProgram(p.p);
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, R.bar); gl.uniform1i(p.u.uTex, 0);
        gl.uniformMatrix4fv(p.u.uVP, false, vp);
        gl.uniform3f(p.u.uA, B.at[0], B.at[1], B.at[2]); gl.uniform3fv(p.u.uRx, rx); gl.uniform3fv(p.u.uUy, uy);
        var u = barScale();
        gl.uniform4f(p.u.uRect, (barRect[0] - B.anchor[0]) * u, (barRect[1] - B.anchor[1]) * u, barRect[2] * u, barRect[3] * u);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.disable(gl.BLEND);
      }
      gl.bindVertexArray(null);
      if (opts.onFrame) opts.onFrame();
    }

    function upload() {
      barDirty = false;
      gl.bindTexture(gl.TEXTURE_2D, R.bar);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);   // row 0 (the canvas's top) is the panel's top
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, barSrc);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }

    function invalidate() { if (!frame && visible && !lost) frame = requestAnimationFrame(tick); }
    function tick(now) {
      frame = 0;
      if (!R.ready || !visible || lost) return;
      var dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      // while dragging, slow frames lower the resolution; one sharp frame follows when it stops
      // slow: well over the shortest interval seen (the display's), so a 30 Hz screen alone doesn't count
      if (last) minDt = Math.min(minDt, now - last);
      if (dragging && last && now - last > Math.max(20, minDt * 1.4)) { if (++slow > 3 && res.scale > 0.55) { res.scale = Math.max(0.5, res.scale - 0.2); slow = 0; size(); } }
      else slow = 0;
      last = now;
      var moving = step(dt);
      draw();
      // the page may have asked for the next frame already while this one was drawn (a repainted bar): one loop only
      if (moving || (opts.animating && opts.animating())) invalidate();
      else if (!frame) { last = 0; if (res.scale < 1 && !dragging) { res.scale = 1; size(); invalidate(); } }
    }

    function size() {
      var dpr = Math.min(2, window.devicePixelRatio || 1), r = el.getBoundingClientRect();
      res.cssW = r.width; res.cssH = r.height;
      var w = Math.max(1, Math.round(r.width * dpr * res.scale)), h = Math.max(1, Math.round(r.height * dpr * res.scale));
      if (w !== res.w || h !== res.h) { res.w = canvas.width = w; res.h = canvas.height = h; }
    }

    // ---------- input: drags turn the camera, the wheel and pinches zoom; taps and hovers go to the page ----------
    var pointers = new Map(), downAt = null, pinch = 0, held = null;
    function stopSpin() { touched = true; }
    function zoom(f) {
      stopSpin();
      var top = Math.min(C.max, lim || C.max);
      if (edit.on) { if (f > 1.04 && opts.onZoomOut) opts.onZoomOut(); return; }
      if (f < 1 && to.dist <= C.min + 0.5 && opts.onZoomIn) { opts.onZoomIn(); return; }
      to.dist = clamp(Math.min(to.dist, top) * f, C.min, top);
      invalidate();
    }
    function orbit(dx, dy) {
      var k = 2.6 / Math.max(240, res.cssH) * mix(1, 0.45, edit.z);
      to.yaw -= dx * k; to.pitch = clamp(to.pitch + dy * k, C.pitchMin * RAD, C.pitchMax * RAD);
      stopSpin(); invalidate();
    }
    canvas.addEventListener("pointerdown", function (e) {
      if (e.button > 0) return;
      // the page may take the press for itself (a handle on the bar)
      if (pointers.size === 0 && opts.onPress && opts.onPress(e)) { held = e.pointerId; canvas.setPointerCapture(e.pointerId); e.preventDefault(); return; }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      canvas.setPointerCapture(e.pointerId);
      if (pointers.size === 1) downAt = { x: e.clientX, y: e.clientY, moved: false };
      else { downAt = null; pinch = 0; }
    });
    canvas.addEventListener("pointermove", function (e) {
      if (held === e.pointerId) { if (opts.onHold) opts.onHold(e); return; }
      var p = pointers.get(e.pointerId);
      if (!p) { if (opts.onHover) opts.onHover(e); return; }
      var dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (pointers.size === 1) {
        if (downAt && !downAt.moved && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < 5) return;
        if (downAt) downAt.moved = true;
        dragging = true; canvas.classList.add("hv-drag");
        orbit(dx, e.pointerType === "touch" ? 0 : dy);
      } else if (pointers.size === 2) {
        var a = Array.from(pointers.values()), d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
        if (pinch) zoom(pinch / d);
        pinch = d;
        orbit(0, dy / 2);
      }
    });
    function up(e) {
      if (held === e.pointerId) { held = null; if (opts.onRelease) opts.onRelease(e); return; }
      var tap = downAt && !downAt.moved && pointers.size === 1 && e.type === "pointerup";
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = 0;
      if (pointers.size === 0) { dragging = false; canvas.classList.remove("hv-drag"); invalidate(); }
      downAt = null;
      if (tap && opts.onTap) opts.onTap(e);
    }
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("pointerleave", function (e) { if (opts.onHover) opts.onHover(null); });
    var wheelAt = 0;
    canvas.addEventListener("wheel", function (e) {
      e.preventDefault();
      var step = e.deltaY * (e.deltaMode === 1 ? 16 : 1), now = performance.now();
      // into and out of the close-up once per gesture, not once per wheel tick
      if (edit.on || to.dist <= C.min + 0.5) { if (now - wheelAt < 350) { wheelAt = now; return; } if (Math.abs(step) < 12) return; wheelAt = now; }
      zoom(Math.exp(clamp(step, -120, 120) * 0.0016));
    }, { passive: false });

    // is a screen point on the hero? a ray against an upright cylinder around them
    function onHero(e) {
      if (!Hh) return false;
      var r = canvas.getBoundingClientRect(), nx = (e.clientX - r.left) / r.width * 2 - 1, ny = 1 - (e.clientY - r.top) / r.height * 2 - shift;
      var tanY = Math.tan(fovY / 2), tanX = tanY * r.width / r.height;
      var d = [fw[0] + nx * tanX * rx[0] + ny * tanY * uy[0], fw[1] + nx * tanX * rx[1] + ny * tanY * uy[1], fw[2] + nx * tanX * rx[2] + ny * tanY * uy[2]];
      var p = Hh.pos || [0, 0, 0], ox = eye[0] - p[0], oy = eye[1] - p[1], rad = Hh.radius;
      var a = d[0] * d[0] + d[1] * d[1], b = 2 * (ox * d[0] + oy * d[1]), c = ox * ox + oy * oy - rad * rad, disc = b * b - 4 * a * c;
      if (disc < 0) return false;
      var t = (-b - Math.sqrt(disc)) / (2 * a), z = eye[2] + d[2] * t - p[2];
      return t > 0 && z > 0 && z < Hh.height;
    }

    // the first distance, further out when the page covers the bottom of a short stage
    function fitDist() {
      var free = res.cssH - (opts.inset ? opts.inset() : 0);
      return clamp(C.dist * res.cssH / Math.max(free, res.cssH * 0.6), C.min, C.max);
    }

    function reset() {
      to.yaw = C.yaw * RAD + Math.round((cur.yaw - C.yaw * RAD) / (2 * Math.PI)) * 2 * Math.PI; to.pitch = C.pitch * RAD; to.dist = fitDist();
      stopSpin(); invalidate();
    }

    // ---------- page life ----------
    new ResizeObserver(function () { size(); if (R.ready && !lost && visible) draw(); invalidate(); }).observe(el);
    if ("IntersectionObserver" in window)
      new IntersectionObserver(function (es) { visible = es[es.length - 1].isIntersecting && !document.hidden; if (visible) invalidate(); }).observe(el);
    document.addEventListener("visibilitychange", function () { visible = !document.hidden; if (visible) invalidate(); });
    canvas.addEventListener("webglcontextlost", function (e) { e.preventDefault(); lost = true; if (frame) cancelAnimationFrame(frame); frame = 0; poster.style.opacity = "1"; });
    canvas.addEventListener("webglcontextrestored", function () { lost = false; start(); });

    function start() {
      size(); placeHero();
      if (!touched) to.dist = cur.dist = fitDist();
      try { return setup().catch(fail); } catch (e) { fail(e); }
    }
    // a file or the GPU let us down: the poster with the 2D bar stays
    function fail(e) {
      if (lost || (e && e.message === "stale")) return;
      failed = true; R.ready = false;
      canvas.remove(); poster.style.opacity = "1"; flat.show();
      if (opts.onError) opts.onError(e);
    }
    start();

    // world units per pixel of the bar's window: the game's world panel grows with the distance from the camera
    function barScale() { return barScaleAt(Math.hypot(eye[0] - B.at[0], eye[1] - B.at[1], eye[2] - B.at[2])); }

    // where a world point lands on the stage (CSS px), and the stage px per world unit there
    function project(p) {
      camera();
      var x = vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12], y = vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13];
      var w = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
      return { x: (x / w + 1) / 2 * res.cssW, y: (1 - y / w) / 2 * res.cssH, pxPerUnit: res.cssH / (2 * Math.tan(fovY / 2) * w) };
    }
    // the bar's window on the stage: where its pixel (0, 0) is and how many CSS px one of its pixels takes
    function barFrame() {
      var q = project(B.at), s = q.pxPerUnit * barScale();
      return { x: q.x - B.anchor[0] * s, y: q.y - B.anchor[1] * s, s: s };
    }

    return {
      setBar: function (src, rect) { barSrc = src; barRect = rect; barDirty = true; flat.setBar(src, rect); invalidate(); },
      invalidate: invalidate,
      reset: reset,
      project: project,
      barScale: function () { camera(); return barScale(); },
      barFrame: barFrame,
      // a point of the page (clientX, clientY) in the bar's window pixels
      toBar: function (cx, cy) { var r = canvas.getBoundingClientRect(), f = barFrame(); return [(cx - r.left - f.x) / f.s, (cy - r.top - f.y) / f.s]; },
      onHero: onHero,
      orbit: orbit,
      zoom: zoom,
      // the bar's close-up, framing ext = [x0, y0, x1, y1] of its window
      edit: function (on, ext) { edit.on = !!on; if (ext) edit.ext = ext; stopSpin(); invalidate(); },
      editing: function () { return edit.on; },
      moving: function () { return edit.z > 0.002 && edit.z < 0.998; },
      // a fixed camera {eye, yaw, pitch (positive looks down), fovY} in degrees, or null for the orbit again
      pose: function (p) { fixed = p; spin = false; invalidate(); },
      // where the camera is, for checks
      state: function () { camera(); return { eye: Array.from(eye), focus: Array.from(focus), fov: fovY / RAD, yaw: cur.yaw / RAD, pitch: cur.pitch / RAD, dist: cur.dist, limit: lim, shift: shift }; },
      canvas: canvas,
      webgl: true
    };
  }

  // without WebGL2 (or with Save-Data): the poster, with the bar laid over it where the 3D bar would be
  // overlay: shown over the loading poster and hidden once the stage draws (or shown for good if it fails)
  function posterOnly(el, S, poster, overlay) {
    var c = document.createElement("canvas"), src = null, rect = null, on = true;
    c.className = "hv-bar2d";
    el.appendChild(c);
    if (!overlay) el.classList.add("hv-static");
    function place() {
      if (!src || !on) return;
      var P = S.poster, r = el.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
      if (!P) {   // no poster: the bar alone in the middle
        var z = Math.min(r.width / rect[2], r.height / rect[3]) * 0.9;
        P = { w: r.width, h: r.height, at: [r.width / 2, r.height / 2], pxPerBarPx: z };
        S = { bar: { anchor: [rect[0] + rect[2] / 2, rect[1] + rect[3] / 2] }, poster: null };
      }
      // the poster covers the stage (object-fit: cover): poster px -> stage px
      var k = Math.max(r.width / P.w, r.height / P.h), ox = (r.width - P.w * k) / 2, oy = (r.height - P.h * k) / 2;
      var pxPer = P.pxPerBarPx * k;                           // stage px per bar px
      var w = rect[2] * pxPer, h = rect[3] * pxPer;
      c.style.width = w + "px"; c.style.height = h + "px";
      c.style.left = ox + P.at[0] * k + (rect[0] - S.bar.anchor[0]) * pxPer + "px";
      c.style.top = oy + P.at[1] * k + (rect[1] - S.bar.anchor[1]) * pxPer + "px";
      c.width = Math.max(1, Math.round(w * dpr)); c.height = Math.max(1, Math.round(h * dpr));
      c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
    }
    new ResizeObserver(place).observe(el);
    return {
      setBar: function (s, r) { src = s; rect = r; place(); },
      hide: function () { on = false; c.style.display = "none"; },
      show: function () { on = true; c.style.display = ""; place(); },
      invalidate: function () {},
      reset: function () {},
      webgl: false
    };
  }

  // the scene with one of its spots: that spot's room, light and poster, and the way the hero faces there
  function spot(S, i) {
    var sp = S.spots[i] || S.spots[0], out = {}, k;
    for (k in S) out[k] = S[k];
    out.env = sp.env; out.shadow = sp.shadow; out.poster = sp.poster; out.world = sp.world;
    out.hero = S.hero && Object.assign({}, S.hero, { yaw: sp.heroYaw * RAD });
    out.camera = Object.assign({}, S.camera, { yaw: sp.heroYaw + S.camera.yawFromHero });
    return out;
  }

  return { create: create, spot: spot };
})();
