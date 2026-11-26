// Interactive off-axis projection demo.
//
// A small scene sits behind (and slightly in front of) a 14" laptop screen. Everything is in centimetres,
// with the screen centred at the origin: +x right, +y up, +z into the world behind the screen. The viewer's
// eye sits at (ex, ey, -ez), in front of the screen.
//
// "Window" mode projects every point onto the screen plane along the line through the eye, which is exactly
// what the off-axis frustum does. "Naive" mode moves the camera the same way but keeps a symmetric frustum
// centred on the camera, so the picture just slides around and nothing stays pinned to the glass.
(function () {
  'use strict';

  var W = 30.9 / 2;   // screen half-width, cm
  var H = 17.4 / 2;   // screen half-height, cm
  var D0 = 50;        // neutral viewing distance, cm
  var G = -13;        // ground height, cm

  var EX_MIN = -40, EX_MAX = 40;
  var EY_MIN = -15, EY_MAX = 15;
  var EZ_MIN = 22, EZ_MAX = 88;

  // Top-down map extent.
  var MAP_X0 = -101, MAP_X1 = 101, MAP_Z0 = -92, MAP_Z1 = 110;

  function box(x0, x1, y0, y1, z0, z1, color) {
    return { x0: x0, x1: x1, y0: y0, y1: y1, z0: z0, z1: z1, color: color };
  }

  var scene = [
    // A post with a pot on it, right at the glass: stays pinned to the screen.
    box(-2.2, 2.2, G, -5.5, 0.2, 4.6, '#8a5a2b'),
    box(-1.6, 1.6, -5.5, -2.2, 0.8, 4.0, '#c4553a'),
    // A pillar in front of the glass: pops out of the screen.
    box(9, 12.5, G, -3, -11, -7.5, '#8b949e'),
    // A tree.
    box(-34, -30, G, 4, 70, 74, '#8a5a2b'),
    box(-39, -25, 4, 16, 65, 79, '#3f9142'),
    // A house.
    box(22, 42, G, 2, 85, 105, '#b8743a'),
    box(21, 43, 2, 7, 84, 106, '#8e3b2e'),
    // Far away: another tree and a stone ridge.
    box(60, 64, G, 8, 180, 184, '#8a5a2b'),
    box(55, 69, 8, 22, 175, 189, '#3f9142'),
    box(-300, 200, G, 18, 500, 560, '#8f9a8c')
  ];

  var state = {
    ex: 0, ey: 0, ez: D0,
    naive: false,
    playing: true,
    t: 0
  };

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  // ---- Projection -------------------------------------------------------------------------------------

  // Screen-plane position (cm) of world point p as seen from the current eye, or null if behind the eye.
  function project(p) {
    var depth = p[2] + state.ez;
    if (depth < 1) {
      return null;
    }
    if (state.naive) {
      var f = D0 / depth;
      return [(p[0] - state.ex) * f, (p[1] - state.ey) * f, depth];
    }
    var s = state.ez / depth;
    return [state.ex + (p[0] - state.ex) * s, state.ey + (p[1] - state.ey) * s, depth];
  }

  function tangents() {
    if (state.naive) {
      return { l: -W / D0, r: W / D0, b: -H / D0, t: H / D0 };
    }
    return {
      l: (-W - state.ex) / state.ez,
      r: (W - state.ex) / state.ez,
      b: (-H - state.ey) / state.ez,
      t: (H - state.ey) / state.ez
    };
  }

  function shade(hex, f) {
    var n = parseInt(hex.slice(1), 16);
    var r = Math.min(255, Math.round(((n >> 16) & 255) * f));
    var g = Math.min(255, Math.round(((n >> 8) & 255) * f));
    var b = Math.min(255, Math.round((n & 255) * f));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  function boxFaces(b) {
    var x0 = b.x0, x1 = b.x1, y0 = b.y0, y1 = b.y1, z0 = b.z0, z1 = b.z1;
    return [
      { n: [0, 0, -1], f: 0.95, v: [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]] },
      { n: [0, 0, 1], f: 0.7, v: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]] },
      { n: [-1, 0, 0], f: 0.8, v: [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]] },
      { n: [1, 0, 0], f: 0.72, v: [[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]] },
      { n: [0, 1, 0], f: 1.15, v: [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]] },
      { n: [0, -1, 0], f: 0.6, v: [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]] }
    ];
  }

  // ---- Canvas helpers ---------------------------------------------------------------------------------

  function setupCanvas(canvas) {
    var rect = canvas.getBoundingClientRect();
    var dpr = window.devicePixelRatio || 1;
    var w = Math.max(1, Math.round(rect.width * dpr));
    var h = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx: ctx, w: rect.width, h: rect.height };
  }

  // ---- The rendered view ------------------------------------------------------------------------------

  function drawView(canvas) {
    var c = setupCanvas(canvas);
    var ctx = c.ctx;
    function toPx(q) {
      return [(q[0] + W) / (2 * W) * c.w, (H - q[1]) / (2 * H) * c.h];
    }

    var sky = ctx.createLinearGradient(0, 0, 0, c.h);
    sky.addColorStop(0, '#9cc7f0');
    sky.addColorStop(1, '#dcebf8');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, c.w, c.h);

    // Ground.
    var far = 2000;
    var ground = [[-far, G, -18], [far, G, -18], [far, G, far], [-far, G, far]].map(project);
    if (ground.every(Boolean)) {
      ctx.fillStyle = '#9fc48a';
      ctx.beginPath();
      ground.forEach(function (q, i) {
        var p = toPx(q);
        if (i === 0) { ctx.moveTo(p[0], p[1]); } else { ctx.lineTo(p[0], p[1]); }
      });
      ctx.closePath();
      ctx.fill();
    }

    // Ground grid: strong parallax cues.
    function groundLine(a, b, color, width) {
      var pa = project(a), pb = project(b);
      if (!pa || !pb) {
        return;
      }
      pa = toPx(pa);
      pb = toPx(pb);
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(pa[0], pa[1]);
      ctx.lineTo(pb[0], pb[1]);
      ctx.stroke();
    }
    var x, z;
    for (z = -10; z <= 200; z += 10) {
      groundLine([-400, G, z], [400, G, z], 'rgba(40,80,30,0.18)', 1);
    }
    for (x = -100; x <= 100; x += 10) {
      groundLine([x, G, -18], [x, G, 400], 'rgba(40,80,30,0.18)', 1);
    }
    // The line on the ground directly below the glass.
    groundLine([-400, G, 0], [400, G, 0], 'rgba(31,111,235,0.55)', 2);

    // Boxes: visible faces only, painted far to near.
    var eye = [state.ex, state.ey, -state.ez];
    var faces = [];
    scene.forEach(function (b) {
      boxFaces(b).forEach(function (face) {
        var v0 = face.v[0];
        var toEye = [eye[0] - v0[0], eye[1] - v0[1], eye[2] - v0[2]];
        if (toEye[0] * face.n[0] + toEye[1] * face.n[1] + toEye[2] * face.n[2] <= 0) {
          return;
        }
        var cx = 0, cy = 0, cz = 0;
        face.v.forEach(function (p) { cx += p[0] / 4; cy += p[1] / 4; cz += p[2] / 4; });
        var d = (cx - eye[0]) * (cx - eye[0]) + (cy - eye[1]) * (cy - eye[1]) + (cz - eye[2]) * (cz - eye[2]);
        faces.push({ face: face, color: b.color, d: d });
      });
    });
    faces.sort(function (a, b) { return b.d - a.d; });
    faces.forEach(function (item) {
      var pts = item.face.v.map(project);
      if (!pts.every(Boolean)) {
        return;
      }
      ctx.fillStyle = shade(item.color, item.face.f);
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      pts.forEach(function (q, i) {
        var p = toPx(q);
        if (i === 0) { ctx.moveTo(p[0], p[1]); } else { ctx.lineTo(p[0], p[1]); }
      });
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    });
  }

  // ---- The top-down map -------------------------------------------------------------------------------

  function drawTop(canvas) {
    var c = setupCanvas(canvas);
    var ctx = c.ctx;
    function toPx(x, z) {
      return [(x - MAP_X0) / (MAP_X1 - MAP_X0) * c.w, (MAP_Z1 - z) / (MAP_Z1 - MAP_Z0) * c.h];
    }

    var glass = toPx(0, 0);
    ctx.fillStyle = '#eef6ec';
    ctx.fillRect(0, 0, c.w, glass[1]);
    ctx.fillStyle = '#f6f1ea';
    ctx.fillRect(0, glass[1], c.w, c.h - glass[1]);

    // Box footprints.
    scene.forEach(function (b) {
      var a = toPx(b.x0, b.z1), d = toPx(b.x1, b.z0);
      ctx.fillStyle = b.color;
      ctx.globalAlpha = 0.85;
      ctx.fillRect(a[0], a[1], d[0] - a[0], d[1] - a[1]);
      ctx.globalAlpha = 1;
    });

    var e = toPx(state.ex, -state.ez);
    var color = state.naive ? '#8250df' : '#d1580a';

    // Frustum edges, extended to the top of the map.
    var lx, rx;
    if (state.naive) {
      lx = state.ex - W * state.ez / D0;
      rx = state.ex + W * state.ez / D0;
    } else {
      lx = -W;
      rx = W;
    }
    function extend(xAtGlass) {
      var t = (MAP_Z1 + state.ez) / state.ez;
      return toPx(state.ex + (xAtGlass - state.ex) * t, MAP_Z1);
    }
    var L = extend(lx), R = extend(rx);
    ctx.fillStyle = state.naive ? 'rgba(130,80,223,0.12)' : 'rgba(209,88,10,0.12)';
    ctx.beginPath();
    ctx.moveTo(e[0], e[1]);
    ctx.lineTo(L[0], L[1]);
    ctx.lineTo(R[0], R[1]);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(L[0], L[1]);
    ctx.lineTo(e[0], e[1]);
    ctx.lineTo(R[0], R[1]);
    ctx.stroke();

    // Forward axis.
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(31,35,40,0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(e[0], e[1]);
    ctx.lineTo(e[0], 0);
    ctx.stroke();
    ctx.setLineDash([]);

    // The screen.
    var s0 = toPx(-W, 0), s1 = toPx(W, 0);
    ctx.strokeStyle = '#1f2328';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(s0[0], s0[1]);
    ctx.lineTo(s1[0], s1[1]);
    ctx.stroke();
    ctx.lineCap = 'butt';

    // Neutral eye.
    var n = toPx(0, -D0);
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = '#1f6feb';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(n[0], n[1], 6, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.setLineDash([]);

    // Eye.
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(e[0], e[1], 8, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#59636e';
    ctx.font = '12px "Noto Sans", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('screen', s1[0] + 6, s1[1] + 4);
    ctx.textAlign = 'center';
    ctx.fillText('drag the eye', e[0], Math.min(c.h - 6, e[1] + 24));
  }

  // ---- Readout ----------------------------------------------------------------------------------------

  function fmt(v, digits) {
    var s = v.toFixed(digits);
    return (v >= 0 ? '+' : '') + s;
  }

  function drawReadout(el) {
    var t = tangents();
    el.textContent =
      'eye = (' + fmt(state.ex, 1) + ', ' + fmt(state.ey, 1) + ', ' + state.ez.toFixed(1) + ') cm    ' +
      'l = ' + fmt(t.l, 2) + '  r = ' + fmt(t.r, 2) + '  b = ' + fmt(t.b, 2) + '  t = ' + fmt(t.t, 2);
  }

  // ---- Wiring -----------------------------------------------------------------------------------------

  function init() {
    var view = document.getElementById('demo-view');
    var top = document.getElementById('demo-top');
    var slider = document.getElementById('demo-ey');
    var naive = document.getElementById('demo-naive');
    var play = document.getElementById('demo-play');
    var reset = document.getElementById('demo-reset');
    var readout = document.getElementById('demo-readout');
    if (!view || !top) {
      return;
    }

    var visible = true;
    var lastTime = null;

    function render() {
      drawView(view);
      drawTop(top);
      drawReadout(readout);
      slider.value = state.ey;
    }

    function setPlaying(p) {
      state.playing = p;
      play.textContent = p ? 'Pause' : 'Play';
    }

    function stopAuto() {
      if (state.playing) {
        setPlaying(false);
      }
    }

    function frame(now) {
      if (lastTime === null) {
        lastTime = now;
      }
      var dt = Math.min((now - lastTime) / 1000, 0.1);
      lastTime = now;
      if (state.playing && visible) {
        state.t += dt;
        state.ex = 24 * Math.sin(state.t * 0.7);
        state.ey = 5 * Math.sin(state.t * 0.9 + 1.0);
        state.ez = D0 + 14 * Math.sin(state.t * 0.43);
      }
      if (visible) {
        render();
      }
      window.requestAnimationFrame(frame);
    }

    // Drag on the map: move the eye to the pointer.
    function mapPointer(ev) {
      var rect = top.getBoundingClientRect();
      var x = MAP_X0 + (ev.clientX - rect.left) / rect.width * (MAP_X1 - MAP_X0);
      var z = MAP_Z1 - (ev.clientY - rect.top) / rect.height * (MAP_Z1 - MAP_Z0);
      state.ex = clamp(x, EX_MIN, EX_MAX);
      state.ez = clamp(-z, EZ_MIN, EZ_MAX);
    }
    var mapDrag = false;
    top.addEventListener('pointerdown', function (ev) {
      stopAuto();
      mapDrag = true;
      top.setPointerCapture(ev.pointerId);
      mapPointer(ev);
    });
    top.addEventListener('pointermove', function (ev) {
      if (mapDrag) {
        mapPointer(ev);
      }
    });
    top.addEventListener('pointerup', function () { mapDrag = false; });
    top.addEventListener('pointercancel', function () { mapDrag = false; });

    // Drag on the view: move the head sideways and up/down.
    var viewDrag = null;
    view.addEventListener('pointerdown', function (ev) {
      stopAuto();
      viewDrag = { x: ev.clientX, y: ev.clientY, ex: state.ex, ey: state.ey };
      view.setPointerCapture(ev.pointerId);
    });
    view.addEventListener('pointermove', function (ev) {
      if (!viewDrag) {
        return;
      }
      var rect = view.getBoundingClientRect();
      state.ex = clamp(viewDrag.ex + (ev.clientX - viewDrag.x) / rect.width * 60, EX_MIN, EX_MAX);
      state.ey = clamp(viewDrag.ey - (ev.clientY - viewDrag.y) / rect.height * 30, EY_MIN, EY_MAX);
    });
    view.addEventListener('pointerup', function () { viewDrag = null; });
    view.addEventListener('pointercancel', function () { viewDrag = null; });

    slider.min = EY_MIN;
    slider.max = EY_MAX;
    slider.addEventListener('input', function () {
      stopAuto();
      state.ey = parseFloat(slider.value);
    });
    naive.addEventListener('change', function () {
      state.naive = naive.checked;
    });
    play.addEventListener('click', function () {
      setPlaying(!state.playing);
    });
    reset.addEventListener('click', function () {
      setPlaying(false);
      state.ex = 0;
      state.ey = 0;
      state.ez = D0;
      state.t = 0;
    });

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        visible = entries[0].isIntersecting;
      }).observe(view);
    }

    setPlaying(true);
    window.requestAnimationFrame(frame);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
