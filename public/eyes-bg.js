/* Turbo Games - ASCII eyes background player.
   Data eyes-data.js e ache (python tools/ascii_eyes.py diye banano). Eyes blink kore,
   edik-odik dekhe, ar mouse/touch follow kore. */
(function () {
  var D = window.EYES_DATA;
  var canvas = document.getElementById('eyesBg');
  if (!D || !canvas) return;
  var ctx = canvas.getContext('2d');
  var cols = D.cols, rows = D.rows, N = cols * rows;
  var raw = atob(D.data), frames = [];
  for (var f = 0; f < raw.length / N; f++) {
    var a = new Uint8Array(N);
    for (var i = 0; i < N; i++) a[i] = raw.charCodeAt(f * N + i);
    frames.push(a);
  }
  var G = D.gazeSteps, MID = (G - 1) / 2, BL = D.blinkLevels;
  var BASE_W = 8, BASE_H = 16;               // cell aspect 1:2
  var atlas, cw, ch, ox, oy, dpr, W, H;

  function rgb(hex) { return [parseInt(hex.substr(1, 2), 16), parseInt(hex.substr(3, 2), 16), parseInt(hex.substr(5, 2), 16)]; }

  function layout() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.max(1, Math.round(window.innerWidth * dpr));
    H = Math.max(1, Math.round(window.innerHeight * dpr));
    canvas.width = W; canvas.height = H;
    var s = Math.max(W / (cols * BASE_W), H / (rows * BASE_H));   // "cover"
    cw = Math.max(3, Math.ceil(BASE_W * s)); ch = Math.max(6, Math.ceil(BASE_H * s));
    ox = Math.round((W - cols * cw) / 2); oy = Math.round((H - rows * ch) / 2);
    // glyph atlas: 16 chars x 16 colours
    atlas = document.createElement('canvas');
    atlas.width = cw * 16; atlas.height = ch * 16;
    var a = atlas.getContext('2d');
    a.font = '600 ' + Math.round(ch * 0.92) + 'px "DejaVu Sans Mono", Consolas, Menlo, monospace';
    a.textBaseline = 'middle'; a.textAlign = 'center';
    for (var p = 0; p < 16; p++) {
      var c = rgb(D.palette[p]);
      for (var l = 1; l < 16; l++) {
        var k = 0.28 + 0.72 * l / 15;
        a.fillStyle = 'rgb(' + Math.round(c[0] * k) + ',' + Math.round(c[1] * k) + ',' + Math.round(c[2] * k) + ')';
        a.fillText(D.ramp[l], l * cw + cw / 2, p * ch + ch / 2 + 1);
      }
    }
    last = -1; draw(cur);
  }

  var last = -1;
  function draw(fi) {
    if (fi === last) return; last = fi;
    var d = frames[fi];
    ctx.clearRect(0, 0, W, H);
    for (var y = 0; y < rows; y++) {
      var py = oy + y * ch; if (py > H || py + ch < 0) continue;
      for (var x = 0; x < cols; x++) {
        var v = d[y * cols + x], l = v >> 4;
        if (l) ctx.drawImage(atlas, l * cw, (v & 15) * ch, cw, ch, ox + x * cw, py, cw, ch);
      }
    }
  }

  // ---------- animation state ----------
  var cur = Math.round(MID), gi = MID, target = MID, blinkSeq = null, blinkIdx = 0, blinkAt = 0;
  var nextLook = 0, nextBlink = 0, stepAt = 0, pointerUntil = 0;
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function rnd(a, b) { return a + Math.random() * (b - a); }

  function startBlink(now) {
    var g = Math.round(gi), side = g <= 2 ? 0 : (g >= G - 3 ? 2 : 1);
    var base = G + side * BL, seq = [];
    for (var k = 0; k < BL; k++) seq.push(base + k);       // closing
    for (var k2 = BL - 2; k2 >= 0; k2--) seq.push(base + k2); // opening
    blinkSeq = seq; blinkIdx = 0; blinkAt = now;
  }

  function tick(now) {
    if (now >= nextBlink) {
      startBlink(now);
      nextBlink = now + (Math.random() < 0.2 ? 330 : rnd(2200, 5200));   // sometimes a quick double blink
    }
    if (now >= nextLook && now >= pointerUntil) {
      var t; do { t = Math.random() < 0.25 ? MID : Math.floor(rnd(0, G)); } while (Math.abs(t - target) < 2);
      target = t; nextLook = now + rnd(1400, 3200);
    }
    if (now >= stepAt && Math.round(gi) !== target) {          // fast eye movement
      gi += gi < target ? 1 : -1; stepAt = now + 48;
    }
    var fi = Math.round(gi);
    if (blinkSeq) {
      if (now - blinkAt > 48) { blinkIdx++; blinkAt = now; }
      if (blinkIdx >= blinkSeq.length) blinkSeq = null; else fi = blinkSeq[blinkIdx];
    }
    cur = fi; draw(fi);
    requestAnimationFrame(tick);
  }

  // mouse / touch: eyes cursor ke follow kore
  function follow(x) {
    target = Math.max(0, Math.min(G - 1, Math.round((x / window.innerWidth) * (G - 1))));
    pointerUntil = performance.now() + 2500; nextLook = pointerUntil + 500;
  }
  window.addEventListener('pointermove', function (e) { follow(e.clientX); }, { passive: true });
  window.addEventListener('touchstart', function (e) { follow(e.touches[0].clientX); }, { passive: true });

  var rt; window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(layout, 150); });
  layout();
  if (!reduce) { requestAnimationFrame(function (n) { nextBlink = n + 1500; nextLook = n + 1200; tick(n); }); }
})();
