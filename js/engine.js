/*
 * Web Audio 엔진.
 *
 *  oscL ─┬─► Merger L ┐
 *  oscR ─┼─► Merger R ┴─► mode[binaural] ──┐
 *        └─► monoSum ─────► mode[monaural] ─┤
 *  oscIso ─► am (gain = duty + 펄스 LFO) ─► mode[isochronic] ─┴─► tone ─┐
 *  noise(A/B 크로스페이드) ─► lowpass ─► noiseOut ───────────────────────┤
 *                                                    master ◄──────────┘
 *                                                      └─► limiter ─► destination
 *                                                                 └─► splitter ─► analyser L/R
 *
 * 세션 일정(주파수 하강, 종료 페이드, 종료 시점)은 모두 오디오 클럭에 미리 예약한다.
 * 탭이 백그라운드로 가도 타이머 없이 그대로 진행된다.
 */
(function (root) {
  'use strict';

  var S = root.BW.schedule;
  var NOISE = root.BW.noise;

  var MODE_LEVEL = { binaural: 1, monaural: 1, isochronic: 1.25 };
  var NOISE_SECONDS = 20;
  var NOISE_SEAM = 0.5;
  var LFO_HARMONICS = 12;

  var ctx = null;
  var n = null;            // 노드 모음
  var session = null;      // { t0, points, total, endNode }
  var state = null;        // 마지막으로 받은 설정
  var status = 'stopped';  // 'stopped' | 'playing' | 'paused'
  var noiseCache = {};     // 'type@rate' → [Float32Array L, Float32Array R]
  var listeners = { end: [], status: [] };
  var pauseTimer = null;

  function emit(name, arg) {
    listeners[name].forEach(function (fn) { fn(arg); });
  }

  function setStatus(s) {
    status = s;
    emit('status', s);
  }

  function volumeGain(v) { return v * v; }         // 슬라이더를 귀에 맞게 제곱 곡선으로
  function toneGain(v) { return v * 0.5; }
  function noiseGain(v) { return v * 1.2; }

  function freqs(beat, carrier) {
    return {
      L: Math.max(20, carrier - beat / 2),
      R: carrier + beat / 2,
      iso: carrier,
      lfo: beat
    };
  }

  /** 듀티 d의 둥근 펄스 (DC 제외). 진폭 = d + 출력 이 0..1 사이를 오간다. */
  function pulseWave(duty) {
    var N = LFO_HARMONICS;
    var real = new Float32Array(N + 1);
    var imag = new Float32Array(N + 1);
    for (var k = 1; k <= N; k++) {
      var x = Math.PI * k / (N + 1);
      var sigma = Math.sin(x) / x;               // 란초스 시그마: 깁스 현상의 출렁임을 줄인다
      real[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty) * sigma;
    }
    return ctx.createPeriodicWave(real, imag, { disableNormalization: true });
  }

  function gain(value) {
    var g = ctx.createGain();
    g.gain.value = value;
    return g;
  }

  /** ConstantSourceNode와 copyToChannel이 있는 표준 AudioContext만 지원한다 */
  function supported() {
    var AC = root.AudioContext;
    return !!(AC && AC.prototype.createConstantSource && root.AudioBuffer && root.AudioBuffer.prototype.copyToChannel);
  }

  function build(st) {
    ctx = new root.AudioContext({ latencyHint: 'playback' });
    n = { bufCache: {} };
    var t = ctx.currentTime;

    // 세션 끝 알림용 소스가 붙는 무음 출구 (하나만 둔다)
    n.endSink = gain(0);
    n.endSink.connect(ctx.destination);

    n.master = gain(0);
    n.limiter = ctx.createDynamicsCompressor();
    n.limiter.threshold.value = -6;
    n.limiter.knee.value = 0;
    n.limiter.ratio.value = 20;
    n.limiter.attack.value = 0.003;
    n.limiter.release.value = 0.25;
    n.master.connect(n.limiter);
    n.limiter.connect(ctx.destination);

    n.splitter = ctx.createChannelSplitter(2);
    n.anL = ctx.createAnalyser();
    n.anR = ctx.createAnalyser();
    n.anL.fftSize = n.anR.fftSize = 2048;
    n.limiter.connect(n.splitter);
    n.splitter.connect(n.anL, 0);
    n.splitter.connect(n.anR, 1);

    n.tone = gain(toneGain(st.toneLevel));
    n.tone.connect(n.master);
    n.mode = {};
    Object.keys(MODE_LEVEL).forEach(function (m) {
      n.mode[m] = gain(m === st.mode ? MODE_LEVEL[m] : 0);
      n.mode[m].connect(n.tone);
    });

    var f = freqs(st.beat, st.carrier);

    // 바이노럴 / 모노럴: 같은 발진기 두 개를 두 경로로 보낸다
    n.oscL = ctx.createOscillator();
    n.oscR = ctx.createOscillator();
    n.oscL.frequency.value = f.L;
    n.oscR.frequency.value = f.R;
    n.merger = ctx.createChannelMerger(2);
    n.oscL.connect(n.merger, 0, 0);
    n.oscR.connect(n.merger, 0, 1);
    n.merger.connect(n.mode.binaural);
    n.monoSum = gain(0.7);
    n.oscL.connect(n.monoSum);
    n.oscR.connect(n.monoSum);
    n.monoSum.connect(n.mode.monaural);

    // 아이소크로닉: 반송파 하나에 펄스 진폭 변조
    n.oscIso = ctx.createOscillator();
    n.oscIso.frequency.value = f.iso;
    n.am = gain(0);
    n.amOffset = ctx.createConstantSource();
    n.amOffset.offset.value = st.duty / 100;
    n.amOffset.connect(n.am.gain);
    n.lfo = ctx.createOscillator();
    n.lfo.setPeriodicWave(pulseWave(st.duty / 100));
    n.lfo.frequency.value = f.lfo;
    n.lfo.connect(n.am.gain);
    n.oscIso.connect(n.am);
    n.am.connect(n.mode.isochronic);

    // 노이즈
    n.noiseFilter = ctx.createBiquadFilter();
    n.noiseFilter.type = 'lowpass';
    n.noiseFilter.frequency.value = st.cutoff;
    n.noiseFilter.Q.value = 0.5;
    n.noiseOut = gain(noiseGain(st.noiseLevel));
    n.noiseFilter.connect(n.noiseOut);
    n.noiseOut.connect(n.master);
    n.noiseActive = null;

    [n.oscL, n.oscR, n.oscIso, n.lfo, n.amOffset].forEach(function (s) { s.start(t); });
    switchNoise(st.noiseType, 0.01);
  }

  function noiseBuffer(type) {
    if (n.bufCache[type]) return n.bufCache[type];
    var rate = ctx.sampleRate;
    var key = type + '@' + rate;
    var len = Math.round(rate * NOISE_SECONDS);
    if (!noiseCache[key]) {
      var fade = Math.round(rate * NOISE_SEAM);
      noiseCache[key] = [NOISE.seamless(type, len, fade), NOISE.seamless(type, len, fade)];
    }
    var buf = ctx.createBuffer(2, len, rate);
    buf.copyToChannel(noiseCache[key][0], 0);
    buf.copyToChannel(noiseCache[key][1], 1);
    n.bufCache[type] = buf;
    return buf;
  }

  /** 노이즈 종류 전환: 새 소스를 올리고 이전 소스를 내리는 크로스페이드 */
  function switchNoise(type, fade) {
    var now = ctx.currentTime;
    var old = n.noiseActive;
    if (old) {
      old.g.gain.cancelScheduledValues(now);
      old.g.gain.setValueAtTime(old.g.gain.value, now);
      old.g.gain.linearRampToValueAtTime(0, now + fade);
      old.src.stop(now + fade + 0.05);
    }
    n.noiseActive = null;
    if (type === 'off') return;

    var g = ctx.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(1, now + fade);
    g.connect(n.noiseFilter);
    var src = ctx.createBufferSource();
    src.buffer = noiseBuffer(type);
    src.loop = true;
    src.connect(g);
    src.onended = function () { src.disconnect(); g.disconnect(); };
    src.start(now, Math.random() * NOISE_SECONDS);
    n.noiseActive = { src: src, g: g };
  }

  /** 발진기 주파수를 세션 일정대로 예약한다 (현재 시점부터, glide초 동안 옮겨 간다). */
  function scheduleTone(glide) {
    if (!session) return;
    glide = glide || 0.08;
    var now = ctx.currentTime;
    var s = Math.max(0, now - session.t0);
    var pts = session.points;
    var carrier = state.carrier;
    var start = freqs(S.beatAt(pts, s), carrier);
    [['L', n.oscL.frequency], ['R', n.oscR.frequency], ['iso', n.oscIso.frequency], ['lfo', n.lfo.frequency]]
      .forEach(function (pair) {
        var key = pair[0], p = pair[1];
        var cur = p.value;
        p.cancelScheduledValues(now);
        p.setValueAtTime(cur, now);
        var target = start[key];
        if (glide > 0.08) {
          // 천천히 옮겨 가는 동안 일정이 진행된 만큼의 값으로 도착한다
          target = freqs(S.beatAt(pts, s + glide), carrier)[key];
        }
        p.linearRampToValueAtTime(target, now + glide);
        pts.forEach(function (pt) {
          if (pt.t > s + glide) {
            p.linearRampToValueAtTime(freqs(pt.beat, carrier)[key], session.t0 + pt.t);
          }
        });
      });
  }

  /** 마스터 볼륨: 현재 값에서 목표로, 세션 끝이 있으면 종료 페이드까지 예약 */
  function scheduleMaster(fadeIn) {
    var g = n.master.gain;
    var now = ctx.currentTime;
    var vol = volumeGain(state.volume);
    var cur = g.value;
    g.cancelScheduledValues(now);
    g.setValueAtTime(cur, now);
    if (!session || !isFinite(session.total)) {
      g.linearRampToValueAtTime(vol, now + fadeIn);
      return;
    }
    var tEnd = session.t0 + session.total;
    var tFade = session.t0 + S.fadeStart(session.total);
    if (tFade > now + fadeIn) {
      g.linearRampToValueAtTime(vol, now + fadeIn);
      g.setValueAtTime(vol, tFade);
      g.linearRampToValueAtTime(0, tEnd);
    } else {
      var remain = Math.max(0.05, tEnd - now);
      var frac = Math.min(1, remain / S.FADE_OUT);
      g.linearRampToValueAtTime(vol * frac, now + Math.min(fadeIn, remain / 2));
      g.linearRampToValueAtTime(0, tEnd);
    }
  }

  /** 세션 끝을 오디오 클럭으로 알린다 (setTimeout을 쓰지 않는다) */
  function armEnd() {
    if (session.endNode) {
      session.endNode.onended = null;
      try { session.endNode.stop(); } catch (e) { /* 이미 멈춤 */ }
      session.endNode.disconnect();
      session.endNode = null;
    }
    if (!isFinite(session.total)) return;
    var cs = ctx.createConstantSource();
    cs.connect(n.endSink);
    cs.onended = function () {
      if (session && session.endNode === cs) emit('end');
    };
    cs.start();
    cs.stop(session.t0 + session.total);
    session.endNode = cs;
  }

  // ───────── 공개 API ─────────

  /** 사용자 제스처 안에서 호출해야 한다 */
  function start(st, plan) {
    state = st;
    clearTimeout(pauseTimer);
    if (!ctx) build(st);
    var resumed = ctx.state === 'suspended' ? ctx.resume() : Promise.resolve();
    session = { t0: ctx.currentTime + 0.05, points: plan.points, total: plan.total, endNode: null };
    scheduleTone();
    scheduleMaster(0.6);
    armEnd();
    setStatus('playing');
    var c = ctx;
    // 브라우저가 재생을 막으면 false로 끝난다
    return resumed.then(function () { return c.state === 'running'; }, function () { return false; });
  }

  /**
   * 새 일정 적용. restart=true면 지금을 세션 0초로 삼는다.
   * glide: 현재 주파수에서 새 일정으로 옮겨 가는 시간 (초)
   */
  function setPlan(plan, restart, glide) {
    if (!ctx || !session) return;
    var sameEnd = !restart && plan.total === session.total;
    if (restart) session.t0 = ctx.currentTime;
    session.points = plan.points;
    session.total = plan.total;
    scheduleTone(glide);
    if (sameEnd) return;          // 끝이 그대로면 볼륨 페이드와 종료 예약도 그대로 둔다
    if (status === 'playing') scheduleMaster(0.1);
    armEnd();
  }

  function update(st, changed) {
    state = st;
    if (!ctx) return;
    var now = ctx.currentTime;
    changed.forEach(function (k) {
      switch (k) {
        case 'mode':
          // 선형 램프로 정확히 0까지 내린다 (setTargetAtTime은 0에 닿지 않아 이전 모드가 새어 나온다)
          Object.keys(MODE_LEVEL).forEach(function (m) {
            var p = n.mode[m].gain;
            p.cancelScheduledValues(now);
            p.setValueAtTime(p.value, now);
            p.linearRampToValueAtTime(m === st.mode ? MODE_LEVEL[m] : 0, now + 0.3);
          });
          break;
        case 'carrier':
          scheduleTone();
          break;
        case 'duty':
          // 파형과 중심값을 같은 순간에 바꿔야 진폭이 0..1을 벗어나지 않는다
          n.lfo.setPeriodicWave(pulseWave(st.duty / 100));
          n.amOffset.offset.cancelScheduledValues(now);
          n.amOffset.offset.setValueAtTime(st.duty / 100, now);
          break;
        case 'toneLevel':
          n.tone.gain.setTargetAtTime(toneGain(st.toneLevel), now, 0.05);
          break;
        case 'noiseType':
          switchNoise(st.noiseType, 1);
          break;
        case 'noiseLevel':
          n.noiseOut.gain.setTargetAtTime(noiseGain(st.noiseLevel), now, 0.05);
          break;
        case 'cutoff':
          n.noiseFilter.frequency.setTargetAtTime(st.cutoff, now, 0.05);
          break;
        case 'volume':
          if (status === 'playing') scheduleMaster(0.05);
          break;
      }
    });
  }

  function pause() {
    if (status !== 'playing') return;
    var g = n.master.gain;
    var now = ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    var rampEnd = now + 0.25;
    g.linearRampToValueAtTime(0, rampEnd);
    setStatus('paused');
    var c = ctx;
    var latency = (c.outputLatency || c.baseLatency || 0.05) + 0.02;
    // 페이드가 실제로 다 렌더링된 뒤에 멈춘다 (오디오 시계는 벽시계보다 늦을 수 있다)
    (function waitThenSuspend() {
      var left = rampEnd + latency - c.currentTime;
      if (left > 0) {
        pauseTimer = setTimeout(function () {
          if (status === 'paused' && ctx === c) waitThenSuspend();
        }, left * 1000 + 10);
        return;
      }
      if (status === 'paused' && ctx === c) c.suspend();
    })();
  }

  function resume() {
    if (status !== 'paused') return Promise.resolve();
    clearTimeout(pauseTimer);
    setStatus('playing');
    return ctx.resume().then(function () {
      if (status === 'playing') scheduleMaster(0.4);
    });
  }

  function stop() {
    if (!ctx) return;
    clearTimeout(pauseTimer);
    var c = ctx;
    var g = n.master.gain;
    if (c.state === 'running') {
      var now = c.currentTime;
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(0, now + 0.3);
    }
    if (session && session.endNode) session.endNode.onended = null;
    ctx = null;
    n = null;
    session = null;
    setStatus('stopped');
    setTimeout(function () { c.close(); }, 350);
  }

  function sessionTime() {
    if (!ctx || !session) return 0;
    return Math.max(0, ctx.currentTime - session.t0);
  }

  root.BW = root.BW || {};
  root.BW.engine = {
    start: start,
    setPlan: setPlan,
    update: update,
    pause: pause,
    resume: resume,
    stop: stop,
    sessionTime: sessionTime,
    supported: supported,
    status: function () { return status; },
    analysers: function () { return n ? { L: n.anL, R: n.anR } : null; },
    on: function (name, fn) { listeners[name].push(fn); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
