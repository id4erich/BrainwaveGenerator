/* 세션 곡선과 좌우 파형 캔버스. */
(function (root) {
  'use strict';

  var S = root.BW.schedule;
  var BANDS = root.BW.presets.BANDS;
  var HZ_MIN = 0.5;
  var HZ_MAX = 45;
  var colors = null;

  function readColors() {
    var cs = getComputedStyle(document.documentElement);
    function v(name) { return cs.getPropertyValue(name).trim(); }
    colors = {
      text: v('--text'),
      text2: v('--text-2'),
      text3: v('--text-3'),
      line: v('--line'),
      band: v('--band'),
      accent: v('--accent'),
      card: v('--card'),
      mono: v('--font-mono')
    };
  }

  function fit(canvas) {
    var dpr = Math.min(root.devicePixelRatio || 1, 2);
    var w = Math.round(canvas.clientWidth * dpr);
    var h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    var c = canvas.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { c: c, w: canvas.clientWidth, h: canvas.clientHeight };
  }

  /** 로그 축: 0..1 (아래가 0.5 Hz) */
  function hzPos(hz) {
    return (Math.log(hz) - Math.log(HZ_MIN)) / (Math.log(HZ_MAX) - Math.log(HZ_MIN));
  }

  function fmtMin(sec) {
    return Math.round(sec / 60) + '분';
  }

  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{points:Array, total:number, now:(number|null)}} m
   */
  function drawCurve(canvas, m) {
    if (!colors) readColors();
    var f = fit(canvas);
    var c = f.c, W = f.w, H = f.h;
    var padL = 32, padR = 12, padT = 8, padB = 24;
    var pw = W - padL - padR;
    var ph = H - padT - padB;
    c.clearRect(0, 0, W, H);

    var span = isFinite(m.total) ? m.total : Math.max(1800, (m.now || 0) * 1.2 + 300);
    function X(t) { return padL + (t / span) * pw; }
    function Y(hz) { return padT + (1 - hzPos(hz)) * ph; }

    // 대역 띠: 한 칸 건너 아주 옅게, 경계는 머리카락 선
    c.font = '12px ' + colors.mono;
    c.textBaseline = 'middle';
    BANDS.forEach(function (b, i) {
      var y0 = Y(b.max), y1 = Y(Math.max(HZ_MIN, b.min));
      if (i % 2 === 0) {
        c.fillStyle = colors.band;
        c.fillRect(padL, y0, pw, y1 - y0);
      }
      c.fillStyle = colors.text3;
      c.textAlign = 'center';
      c.fillText(b.sym, padL / 2, (y0 + y1) / 2);
      if (i > 0) {
        c.strokeStyle = colors.line;
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(padL, Math.round(y1) + 0.5);
        c.lineTo(padL + pw, Math.round(y1) + 0.5);
        c.stroke();
      }
    });

    // 시간 눈금
    var step = span <= 1200 ? 300 : span <= 3600 ? 600 : 1800;
    c.fillStyle = colors.text3;
    c.textBaseline = 'alphabetic';
    for (var t = 0; t <= span + 1; t += step) {
      c.textAlign = t === 0 ? 'left' : 'center';
      if (X(t) > padL + pw - 16 && t !== 0) c.textAlign = 'right';
      c.fillText(t === 0 ? '0' : fmtMin(t), X(t), H - 6);
    }

    var pts = m.points;
    if (!pts.length) return;
    var last = isFinite(m.total) ? m.total : span;

    function path(from, to) {
      c.beginPath();
      var res = Math.max(2, Math.round(pw / 3));
      for (var i = 0; i <= res; i++) {
        var tt = from + (to - from) * (i / res);
        var x = X(tt), y = Y(S.beatAt(pts, tt));
        if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
      }
    }

    var now = m.now;
    c.lineJoin = 'round';
    c.lineCap = 'round';
    if (now == null) {
      // 재생 전: 계획 전체를 한 선으로
      c.strokeStyle = colors.accent;
      c.lineWidth = 2;
      path(0, last);
      c.stroke();
      return;
    }

    var cut = Math.min(now, last);
    if (cut < last) {
      c.save();
      c.globalAlpha = 0.45;
      c.strokeStyle = colors.accent;
      c.lineWidth = 1.5;
      c.setLineDash([4, 4]);
      path(cut, last);
      c.stroke();
      c.restore();
    }
    if (cut > 0) {
      c.strokeStyle = colors.accent;
      c.lineWidth = 2;
      path(0, cut);
      c.stroke();
    }

    // 현재 위치
    var px = X(cut), py = Y(S.beatAt(pts, cut));
    c.strokeStyle = colors.line;
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(Math.round(px) + 0.5, padT);
    c.lineTo(Math.round(px) + 0.5, padT + ph);
    c.stroke();
    c.fillStyle = colors.card;
    c.beginPath();
    c.arc(px, py, 6, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = colors.accent;
    c.beginPath();
    c.arc(px, py, 4, 0, Math.PI * 2);
    c.fill();
  }

  var bufL = null, bufR = null;

  /** 좌우 채널 파형. an이 없으면 기준선만 그린다. */
  function drawScope(canvas, an) {
    if (!colors) readColors();
    var f = fit(canvas);
    var c = f.c, W = f.w, H = f.h;
    c.clearRect(0, 0, W, H);
    var mid = H / 2;

    c.strokeStyle = colors.line;
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(0, Math.round(mid) + 0.5);
    c.lineTo(W, Math.round(mid) + 0.5);
    c.stroke();
    if (!an) {
      c.fillStyle = colors.text3;
      c.font = '12px ' + colors.mono;
      c.textAlign = 'center';
      c.textBaseline = 'bottom';
      c.fillText('재생하면 표시됩니다', W / 2, mid - 6);
      return;
    }

    if (!bufL || bufL.length !== an.L.fftSize) {
      bufL = new Float32Array(an.L.fftSize);
      bufR = new Float32Array(an.R.fftSize);
    }
    an.L.getFloatTimeDomainData(bufL);
    an.R.getFloatTimeDomainData(bufR);

    // 약 20 ms만 보여 준다. 오른쪽 채널이 위로 올라가는 지점에 맞춰 화면을 고정한다
    var count = Math.min(Math.floor(bufL.length / 2), Math.round(an.L.context.sampleRate * 0.02));
    var start = 0;
    for (var i = 1; i < bufR.length - count; i++) {
      if (bufR[i - 1] < 0 && bufR[i] >= 0) { start = i; break; }
    }
    // 볼륨과 상관없이 모양이 보이도록 진폭을 맞춘다 (아주 작은 소리는 키우지 않는다)
    var peak = 0.02;
    for (var j = start; j < start + count; j++) {
      peak = Math.max(peak, Math.abs(bufL[j]), Math.abs(bufR[j]));
    }
    var amp = (H * 0.42) / peak;

    function line(buf, color, width) {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.beginPath();
      for (var k = 0; k < count; k++) {
        var x = (k / (count - 1)) * W;
        var v = buf[start + k] || 0;
        var y = mid - v * amp;
        if (k === 0) c.moveTo(x, y); else c.lineTo(x, y);
      }
      c.stroke();
    }
    line(bufR, colors.text3, 1.25);
    line(bufL, colors.text, 1.25);
  }

  root.BW = root.BW || {};
  root.BW.viz = { drawCurve: drawCurve, drawScope: drawScope, hzPos: hzPos, refreshColors: readColors };
})(typeof window !== 'undefined' ? window : globalThis);
