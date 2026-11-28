/* 사용법 페이지: 항목 선택과 그림. 그림은 앱과 같은 프리셋·일정 코드로 그린다. */
(function () {
  'use strict';

  var P = BW.presets;
  var S = BW.schedule;

  // ───────── SVG 도우미 ─────────

  function esc(t) {
    return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function svg(w, h, body, label) {
    return '<svg class="fig-svg" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="' + esc(label) + '">' + body + '</svg>';
  }
  function d(pts) {
    return pts.map(function (p, i) { return (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' ');
  }
  function line(pts, cls, extra) {
    return '<path d="' + d(pts) + '" class="' + cls + '"' + (extra || '') + '/>';
  }
  function text(x, y, t, cls, anchor) {
    return '<text x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" class="' + (cls || 'f-label') + '"' +
      (anchor ? ' text-anchor="' + anchor + '"' : '') + '>' + esc(t) + '</text>';
  }
  function rect(x, y, w, h, cls, r) {
    return '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + h.toFixed(1) + '"' +
      (r ? ' rx="' + r + '"' : '') + ' class="' + cls + '"/>';
  }
  function circle(x, y, r, cls) {
    return '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + r + '" class="' + cls + '"/>';
  }
  function badge(x, y, n) {
    return circle(x, y, 10, 'f-badge') + text(x, y + 4, n, 'f-badge-text', 'middle');
  }
  function sample(fn, x0, x1, n) {
    var out = [];
    for (var i = 0; i <= n; i++) {
      var x = x0 + (x1 - x0) * (i / n);
      out.push([x, fn(i / n)]);
    }
    return out;
  }

  var HZ = [0.5, 45];
  function logPos(hz, range) {
    range = range || HZ;
    return (Math.log(hz) - Math.log(range[0])) / (Math.log(range[1]) - Math.log(range[0]));
  }
  function fmtBeat(b) { return (b % 1 ? b.toFixed(1) : String(b)); }

  // ───────── 그림 ─────────

  var FIG = {};

  /** 처음 쓰는 법: 네 단계 */
  FIG.start = function () {
    var W = 640, H = 88, steps = ['프리셋 고르기', '이어폰 끼기', '볼륨 작게', '재생'];
    var gap = 28, bw = (W - gap * 3) / 4, out = '';
    steps.forEach(function (s, i) {
      var x = i * (bw + gap), last = i === steps.length - 1;
      out += rect(x + 0.5, 16.5, bw - 1, 56, last ? 'f-box-accent' : 'f-box', 12);
      out += text(x + 16, 40, String(i + 1), last ? 'f-num-ink' : 'f-num');
      out += text(x + 16, 60, s, last ? 'f-strong-ink' : 'f-strong');
      if (!last) out += line([[x + bw + 9, 38], [x + bw + 17, 44], [x + bw + 9, 50]], 'f-muted');
    });
    return svg(W, H, out, '프리셋 고르기, 이어폰 끼기, 볼륨 작게, 재생의 네 단계');
  };

  /** 대역 지도와 프리셋 위치 */
  FIG.bands = function () {
    var W = 640, H = 132, L = 24, R = 24, pw = W - L - R, out = '';
    function X(hz) { return L + logPos(hz) * pw; }
    P.BANDS.forEach(function (b, i) {
      var x0 = X(Math.max(HZ[0], b.min)), x1 = X(b.max);
      out += rect(x0, 52, x1 - x0, 32, i % 2 ? 'f-band-2' : 'f-band');
      out += text((x0 + x1) / 2, 73, b.sym + ' ' + b.name, 'f-strong', 'middle');
    });
    out += rect(L + 0.5, 52.5, pw - 1, 31, 'f-frame');
    [0.5, 4, 8, 13, 30].forEach(function (hz, i) {
      out += line([[X(hz), 84], [X(hz), 90]], 'f-grid');
      out += text(X(hz), 104, hz + (i === 0 ? ' Hz' : ''), 'f-label', i === 0 ? 'start' : 'middle');
    });
    // 같은 주파수의 프리셋은 묶어서 표시
    var groups = {};
    P.PRESETS.forEach(function (p) {
      if (p.program === 'descend') return;
      (groups[p.beat] = groups[p.beat] || []).push(p.name);
    });
    Object.keys(groups).map(Number).sort(function (a, b) { return a - b; }).forEach(function (hz, i) {
      var x = X(hz), y = i % 2 ? 30 : 14;
      out += line([[x, y + 6], [x, 46]], 'f-grid');
      out += circle(x, 46, 4, 'f-dot');
      out += text(x, y, groups[hz].join(', '), 'f-label-2', 'middle');
    });
    var sleep = P.PRESETS.filter(function (p) { return p.program === 'descend'; })[0];
    if (sleep) {
      var xa = X(sleep.beat), xb = X(S.DESCEND_TARGET);
      out += line([[xa, 118], [xb + 6, 118]], 'f-accent');
      out += line([[xb + 10, 113], [xb + 3, 118], [xb + 10, 123]], 'f-accent');
      out += text(xa + 8, 122, sleep.name + ' ' + fmtBeat(sleep.beat) + ' → ' + S.DESCEND_TARGET + ' Hz', 'f-label-accent');
    }
    return svg(W, H, out, '델타부터 감마까지 다섯 대역과 프리셋 주파수');
  };

  /** 세션 곡선 (앱과 같은 일정 계산) */
  function curve(points, total, span, W, H, opts) {
    opts = opts || {};
    var L = 28, R = 12, T = 10, B = 26, pw = W - L - R, ph = H - T - B, out = '';
    var range = opts.range || HZ;
    function X(t) { return L + (t / span) * pw; }
    function Y(hz) { return T + (1 - logPos(hz, range)) * ph; }
    P.BANDS.forEach(function (b, i) {
      var lo = Math.max(range[0], b.min), hi = Math.min(range[1], b.max);
      if (hi <= lo) return;
      var y0 = Y(hi), y1 = Y(lo);
      if (i % 2 === 0) out += rect(L, y0, pw, y1 - y0, 'f-band');
      if (y1 - y0 > 12) out += text(L / 2, (y0 + y1) / 2 + 4, b.sym, 'f-label', 'middle');
    });
    if (isFinite(total) && total > S.FADE_OUT) {
      out += rect(X(total - S.FADE_OUT), T, X(total) - X(total - S.FADE_OUT), ph, 'f-fade');
    }
    var step = span <= 1200 ? 300 : span <= 3600 ? 600 : 1800;
    for (var t = 0; t <= span + 1; t += step) {
      out += text(X(t), H - 8, t === 0 ? '0' : Math.round(t / 60) + '분', 'f-label', t === 0 ? 'start' : t >= span ? 'end' : 'middle');
    }
    var end = isFinite(total) ? total : span;
    var pts = sample(function (k) { return Y(S.beatAt(points, k * end)); }, X(0), X(end), 160);
    out += line(pts, 'f-accent-2');
    if (!isFinite(total)) {
      out += line([[X(end) - 40, pts[pts.length - 1][1]], [X(end), pts[pts.length - 1][1]]], 'f-accent-dash');
      out += text(X(end) - 4, pts[pts.length - 1][1] - 10, '멈출 때까지 계속', 'f-label-accent', 'end');
    }
    (opts.marks || []).forEach(function (m) {
      out += circle(X(m.t), Y(S.beatAt(points, m.t)), 3.5, 'f-dot-accent');
      out += text(X(m.t) + (m.anchor === 'end' ? -8 : 8), Y(S.beatAt(points, m.t)) - 8, m.label, 'f-label-2', m.anchor || 'start');
    });
    return out;
  }

  FIG.preset = function (el) {
    var p = P.PRESETS.filter(function (x) { return x.id === el.closest('[data-preset]').dataset.preset; })[0];
    var total = p.duration > 0 ? p.duration * 60 : Infinity;
    var plan = S.build({ program: p.program, beat: p.beat, start: 0, end: total });
    var span = isFinite(plan.total) ? plan.total : 1800;
    var marks = [{ t: 0, label: fmtBeat(p.beat) + ' Hz' }];
    if (p.program === 'descend') marks.push({ t: plan.total, label: S.DESCEND_TARGET + ' Hz', anchor: 'end' });
    var cap = el.closest('figure').querySelector('[data-caption]');
    if (cap) {
      cap.textContent = p.program === 'descend'
        ? p.duration + '분 동안의 주파수 변화. 앱의 세션 곡선과 같은 계산으로 그렸습니다.'
        : fmtBeat(p.beat) + ' Hz를 직접 멈출 때까지 유지합니다. 길이를 정하면 그 시간에 맞춰 끝납니다.';
    }
    return svg(640, 200, curve(plan.points, plan.total, span, 640, 200, { marks: marks }), p.name + ' 세션 곡선');
  };

  /** 유지와 하강 */
  FIG.programs = function () {
    var W = 640, H = 196, half = 304, out = '';
    var hold = S.build({ program: 'hold', beat: 10, end: 1800 });
    var desc = S.build({ program: 'descend', beat: 10, end: 1800 });
    var range = [1.5, 20];
    out += text(0, 14, '주파수 유지', 'f-strong');
    out += '<g transform="translate(0,22)">' + curve(hold.points, hold.total, 1800, half, 132, { range: range }) + '</g>';
    out += text(W - half, 14, '3 Hz까지 하강', 'f-strong');
    out += '<g transform="translate(' + (W - half) + ',22)">' + curve(desc.points, desc.total, 1800, half, 132, { range: range }) + '</g>';
    // 10% / 70% / 20% 구간 표시
    var L = 28, pw = half - 28 - 12, x0 = W - half + L;
    var cuts = [0, desc.points[1].t, desc.points[2].t, 1800];
    var names = ['유지', '하강', '유지'];
    function mins(sec) { return Math.round(sec / 60) + '분'; }
    for (var i = 0; i < 3; i++) {
      var a = x0 + (cuts[i] / 1800) * pw, b = x0 + (cuts[i + 1] / 1800) * pw;
      out += line([[a + 1, 172], [a + 1, 178], [b - 1, 178], [b - 1, 172]], 'f-muted');
      out += text((a + b) / 2, 194, names[i] + ' ' + mins(cuts[i + 1] - cuts[i]), 'f-label', i === 0 ? 'start' : i === 2 ? 'end' : 'middle');
    }
    return svg(W, H, out, '주파수 유지와 3 Hz까지 하강의 비교');
  };

  /** 합성 방식별 파형 (원리 설명용으로 느리게) */
  function wave(kind) {
    var W = 320, H = 72, out = '';
    if (kind === 'binaural') {
      out += text(0, 22, 'L', 'f-label');
      out += text(0, 58, 'R', 'f-label');
      out += line(sample(function (k) { return 18 - 10 * Math.sin(2 * Math.PI * 9 * k); }, 16, W, 300), 'f-main');
      out += line(sample(function (k) { return 54 - 10 * Math.sin(2 * Math.PI * 11 * k); }, 16, W, 300), 'f-soft');
    } else if (kind === 'monaural') {
      out += text(0, 40, 'L=R', 'f-label');
      var f1 = 18, f2 = 20;
      out += line(sample(function (k) { return 36 - 13 * (Math.sin(2 * Math.PI * f1 * k) + Math.sin(2 * Math.PI * f2 * k)); }, 32, W, 400), 'f-main');
      out += line(sample(function (k) { return 36 - 26 * Math.abs(Math.cos(Math.PI * (f2 - f1) * k)); }, 32, W, 200), 'f-accent-dash');
    } else {
      out += text(0, 40, 'L=R', 'f-label');
      var env = function (k) {
        var ph = (k * 3) % 1;
        var on = 0.4, edge = 0.06;
        if (ph < edge) return ph / edge;
        if (ph < on) return 1;
        if (ph < on + edge) return 1 - (ph - on) / edge;
        return 0;
      };
      out += line(sample(function (k) { return 36 - 26 * env(k) * Math.sin(2 * Math.PI * 30 * k); }, 32, W, 600), 'f-main');
      out += line(sample(function (k) { return 36 - 26 * env(k); }, 32, W, 300), 'f-accent-dash');
    }
    return out;
  }

  /** 맥놀이가 생기는 원리 */
  FIG.beat = function () {
    var W = 640, H = 200, X0 = 148, out = '';
    var f1 = 29, f2 = 31;
    out += text(0, 30, '왼쪽 귀', 'f-strong');
    out += text(0, 46, '145 Hz', 'f-label');
    out += line(sample(function (k) { return 34 - 14 * Math.sin(2 * Math.PI * f1 * k); }, X0, W, 600), 'f-soft');
    out += text(0, 86, '오른쪽 귀', 'f-strong');
    out += text(0, 102, '155 Hz', 'f-label');
    out += line(sample(function (k) { return 90 - 14 * Math.sin(2 * Math.PI * f2 * k); }, X0, W, 600), 'f-soft');
    out += line([[X0, 120], [W, 120]], 'f-grid');
    out += text(0, 152, '들리는 맥놀이', 'f-strong');
    out += text(0, 168, '155 − 145 = 10 Hz', 'f-label-accent');
    out += line(sample(function (k) { return 160 - 14 * (Math.sin(2 * Math.PI * f1 * k) + Math.sin(2 * Math.PI * f2 * k)); }, X0, W, 800), 'f-main');
    out += line(sample(function (k) { return 160 - 28 * Math.abs(Math.cos(Math.PI * (f2 - f1) * k)); }, X0, W, 300), 'f-accent-2');
    return svg(W, H, out, '왼쪽 145 Hz와 오른쪽 155 Hz가 만드는 10 Hz 맥놀이');
  };

  /** 펄스 길이 25% vs 75% */
  FIG.duty = function () {
    var W = 560, H = 112, X0 = 132, out = '';
    [[0.25, '25%', '똑똑 끊김', 28], [0.75, '75%', '부드럽게 출렁임', 84]].forEach(function (row) {
      var duty = row[0], y = row[3];
      var env = function (k) {
        var ph = (k * 4) % 1, edge = 0.05;
        if (ph < edge) return ph / edge;
        if (ph < duty) return 1;
        if (ph < duty + edge) return 1 - (ph - duty) / edge;
        return 0;
      };
      out += text(0, y - 2, row[1], 'f-strong');
      out += text(0, y + 14, row[2], 'f-label');
      out += line(sample(function (k) { return y - 18 * env(k) * Math.sin(2 * Math.PI * 56 * k); }, X0, W, 900), 'f-soft');
      out += line(sample(function (k) { return y - 18 * env(k); }, X0, W, 400), 'f-accent-2');
    });
    return svg(W, H, out, '펄스 길이 25%와 75%의 비교');
  };

  /** 노이즈 스펙트럼 */
  FIG.noise = function () {
    var W = 640, H = 200, L = 40, R = 64, T = 12, B = 28, pw = W - L - R, ph = H - T - B, out = '';
    var F = [20, 20000];
    function X(f) { return L + logPos(f, F) * pw; }
    function Y(db) { return T + (-db / 64) * ph; }
    var cut = 1600;
    out += rect(X(cut), T, X(F[1]) - X(cut), ph, 'f-fade');
    out += line([[X(cut), T], [X(cut), T + ph]], 'f-muted', ' stroke-dasharray="3 3"');
    out += text(X(cut) + 6, T + ph - 8, '밝기 1,600 Hz', 'f-label');
    [[20, '20 Hz'], [100, '100'], [1000, '1 kHz'], [10000, '10 kHz']].forEach(function (t) {
      out += line([[X(t[0]), T + ph], [X(t[0]), T + ph + 5]], 'f-grid');
      out += text(X(t[0]), H - 8, t[1], 'f-label', t[0] === 20 ? 'start' : 'middle');
    });
    out += line([[L, T + ph], [L + pw, T + ph]], 'f-grid');
    out += text(L - 8, T + 10, '크게', 'f-label', 'end');
    out += text(L - 8, T + ph, '작게', 'f-label', 'end');
    var lines = [['화이트', 0, 'f-soft'], ['핑크', -3, 'f-accent-2'], ['브라운', -6, 'f-main']];
    lines.forEach(function (l) {
      var slope = l[1];
      var pts = sample(function (k) {
        var f = Math.exp(Math.log(F[0]) + k * (Math.log(F[1]) - Math.log(F[0])));
        return Y(slope * Math.log2(f / F[0]) - 2);
      }, X(F[0]), X(F[1]), 60);
      out += line(pts, l[2]);
      out += text(X(F[1]) + 8, pts[pts.length - 1][1] + 4, l[0], l[2] === 'f-accent-2' ? 'f-label-accent' : 'f-label-2');
    });
    return svg(W, H, out, '화이트, 핑크, 브라운 노이즈의 높이별 세기');
  };

  /** 화면 각 부분 */
  FIG.screen = function () {
    var W = 640, H = 248, out = '';
    out += rect(0.5, 0.5, W - 1, H - 1, 'f-box', 16);
    // 왼쪽: 숫자와 재생
    out += text(24, 34, 'α 알파', 'f-label-accent');
    out += text(22, 84, '10.0', 'f-big');
    out += text(134, 84, 'Hz', 'f-label');
    out += text(24, 106, 'L 145.0 Hz · R 155.0 Hz', 'f-label');
    out += line([[24, 124], [212, 124]], 'f-grid');
    out += text(24, 144, '상태', 'f-label');
    out += text(24, 162, '재생 중', 'f-strong');
    out += text(124, 144, '남은 시간', 'f-label');
    out += text(124, 162, '24:31', 'f-strong');
    out += rect(24, 180, 136, 40, 'f-box-accent', 10);
    out += text(92, 205, '일시정지', 'f-strong-ink', 'middle');
    out += rect(168, 180, 44, 40, 'f-box', 10);
    out += rect(184, 194, 12, 12, 'f-dot', 2);
    // 오른쪽: 곡선과 파형
    var plan = S.build({ program: 'descend', beat: 10, end: 1800 });
    out += text(244, 34, '세션 곡선', 'f-label-2');
    out += '<g transform="translate(240,42)">' + curve(plan.points, plan.total, 1800, 380, 120, {}) + '</g>';
    var now = 330;
    var lx = 240 + 28 + (now / 1800) * (380 - 40);
    out += line(sample(function (k) { return 200 - 12 * Math.sin(2 * Math.PI * 9 * k); }, 244, 616, 200), 'f-main');
    out += line(sample(function (k) { return 200 - 12 * Math.sin(2 * Math.PI * 10 * k + 1); }, 244, 616, 200), 'f-soft');
    out += text(244, 180, '좌우 파형', 'f-label-2');
    out += line([[lx, 52], [lx, 136]], 'f-muted');
    // 번호
    out += badge(176, 68, 1);
    out += badge(612, 30, 2);
    out += badge(612, 180, 3);
    out += badge(196, 140, 4);
    return svg(W, H, out, '화면의 큰 숫자, 세션 곡선, 좌우 파형, 남은 시간 위치');
  };

  function drawFigures() {
    document.querySelectorAll('[data-fig]').forEach(function (el) {
      var fn = FIG[el.dataset.fig];
      if (fn) el.innerHTML = fn(el);
    });
    document.querySelectorAll('svg[data-wave]').forEach(function (el) {
      el.innerHTML = wave(el.dataset.wave);
    });
  }

  // ───────── 프리셋 사양표 ─────────

  function fillSpecs() {
    document.querySelectorAll('[data-preset]').forEach(function (topic) {
      var p = P.PRESETS.filter(function (x) { return x.id === topic.dataset.preset; })[0];
      var box = topic.querySelector('[data-spec]');
      if (!p || !box) return;
      var mode = P.MODES[p.mode];
      var noise = { off: '끄기', brown: '브라운', pink: '핑크', white: '화이트' }[p.noiseType];
      var rows = [
        ['주파수', p.program === 'descend'
          ? fmtBeat(p.beat) + ' → ' + S.DESCEND_TARGET + ' Hz (' + P.bandOf(p.beat).sym + ' → ' + P.bandOf(S.DESCEND_TARGET).sym + ')'
          : fmtBeat(p.beat) + ' Hz (' + P.bandOf(p.beat).sym + ' ' + P.bandOf(p.beat).name + ')'],
        ['방식', mode.name + ' · ' + mode.output],
        ['반송파', p.carrier.toLocaleString('ko-KR') + ' Hz']
      ];
      if (p.mode === 'isochronic') rows.push(['펄스 길이', p.duty + '%']);
      rows.push(['배경 노이즈', p.noiseType === 'off' ? '끄기' : noise + ' ' + Math.round(p.noiseLevel * 100) + '%']);
      rows.push(['세션', p.duration > 0 ? p.duration + '분 뒤 자동 종료' : '직접 멈출 때까지']);
      box.innerHTML = '<dl>' + rows.map(function (r) {
        return '<div><dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd></div>';
      }).join('') + '</dl>' +
        '<a class="btn btn-secondary try" href="index.html#preset=' + p.id + '">앱에서 이 프리셋 열기</a>';
    });
  }

  // ───────── 항목 선택 ─────────

  var topics = Array.prototype.slice.call(document.querySelectorAll('.topic'));
  var list = document.getElementById('topicList');
  var select = document.getElementById('topicSelect');
  var pager = document.getElementById('pager');
  var main = document.getElementById('guideMain');

  function buildNav() {
    var groups = [];
    topics.forEach(function (t) {
      var g = t.dataset.group;
      var last = groups[groups.length - 1];
      if (!last || last.name !== g) groups.push(last = { name: g, items: [] });
      last.items.push(t);
    });
    groups.forEach(function (g) {
      var box = document.createElement('div');
      box.className = 'nav-group';
      var h = document.createElement('p');
      h.className = 'nav-label';
      h.textContent = g.name;
      box.appendChild(h);
      var og = document.createElement('optgroup');
      og.label = g.name;
      g.items.forEach(function (t) {
        var a = document.createElement('a');
        a.href = '#' + t.id;
        a.dataset.id = t.id;
        var sym = t.querySelector('h2 .sym');
        a.innerHTML = '<span class="nav-sym">' + (sym ? esc(sym.textContent) : '') + '</span><span></span>';
        a.lastChild.textContent = t.dataset.label;
        box.appendChild(a);
        var o = document.createElement('option');
        o.value = t.id;
        o.textContent = t.dataset.label;
        og.appendChild(o);
      });
      list.appendChild(box);
      select.appendChild(og);
    });
    select.addEventListener('change', function () { location.hash = select.value; });
  }

  function pagerLink(t, dir) {
    if (!t) return '<span></span>';
    return '<a class="pager-link ' + dir + '" href="#' + t.id + '">' +
      '<small>' + (dir === 'prev' ? '이전' : '다음') + '</small>' +
      '<span>' + (dir === 'prev' ? '<svg class="icon"><use href="#i-back"/></svg>' : '') +
      esc(t.dataset.label) + (dir === 'next' ? '<svg class="icon"><use href="#i-next"/></svg>' : '') + '</span></a>';
  }

  function show(id, focus) {
    var idx = topics.findIndex(function (t) { return t.id === id; });
    if (idx < 0) idx = 0;
    var cur = topics[idx];
    topics.forEach(function (t) { t.hidden = t !== cur; });
    list.querySelectorAll('a').forEach(function (a) {
      if (a.dataset.id === cur.id) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    select.value = cur.id;
    document.title = cur.dataset.label + ' · 사용법 · NeuroWave Studio';
    pager.innerHTML = pagerLink(topics[idx - 1], 'prev') + pagerLink(topics[idx + 1], 'next');
    if (focus) {
      var top = main.getBoundingClientRect().top + window.scrollY - 16;
      if (window.scrollY > top) window.scrollTo(0, Math.max(0, top));
      main.focus({ preventScroll: true });
    }
  }

  buildNav();
  fillSpecs();
  drawFigures();
  document.body.classList.add('js');
  show(location.hash.slice(1), false);
  window.addEventListener('hashchange', function () { show(location.hash.slice(1), true); });
})();
