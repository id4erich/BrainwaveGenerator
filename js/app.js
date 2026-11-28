/* 화면 연결과 세션 흐름. */
(function () {
  'use strict';

  var P = BW.presets;
  var S = BW.schedule;
  var engine = BW.engine;
  var viz = BW.viz;

  var SAFETY_KEY = 'bw.safety.v1';
  var storage = null;
  try { storage = window.localStorage; } catch (e) { /* 저장소 사용 불가 */ }
  var store = BW.store.create(storage);

  var $ = function (id) { return document.getElementById(id); };

  // 현재 화면에 그리는 세션 곡선 (재생 전에는 계획, 재생 중에는 이력 + 계획)
  var display = { points: [], total: Infinity };
  var ended = false;

  // ───────── 값 변환 ─────────

  var LOG_BEAT = [Math.log(0.5), Math.log(45)];
  var LOG_CUT = [Math.log(200), Math.log(8000)];

  function fromLog(x, range) { return Math.exp(range[0] + (range[1] - range[0]) * (x / 1000)); }
  function toLog(v, range) { return Math.round(1000 * (Math.log(v) - range[0]) / (range[1] - range[0])); }

  function fmtHz(v) { return v.toFixed(1) + ' Hz'; }
  function fmtInt(v) { return Math.round(v).toLocaleString('ko-KR') + ' Hz'; }
  function fmtPct(v) { return Math.round(v * 100) + '%'; }
  function fmtClock(sec) {
    sec = Math.max(0, Math.ceil(sec));
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = sec % 60;
    var mm = (h ? String(m).padStart(2, '0') : String(m).padStart(2, '0'));
    return (h ? h + ':' : '') + mm + ':' + String(s).padStart(2, '0');
  }

  function sessionEnd(st) { return st.duration > 0 ? st.duration * 60 : Infinity; }
  function freshPlan(st) { return S.build({ program: st.program, beat: st.beat, start: 0, end: sessionEnd(st) }); }

  // ───────── 프리셋 목록 ─────────

  function presetRange(p) {
    if (p.program === 'descend') return p.beat.toFixed(0) + ' → ' + S.DESCEND_TARGET + ' Hz';
    return (p.beat % 1 ? p.beat.toFixed(1) : p.beat) + ' Hz';
  }

  function buildPresets() {
    var list = $('presetList');
    P.PRESETS.forEach(function (p) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'preset';
      b.dataset.id = p.id;
      b.setAttribute('aria-pressed', 'false');
      b.innerHTML =
        '<span class="preset-sym">' + P.bandOf(p.beat).sym + '</span>' +
        '<span class="preset-name"></span>' +
        '<span class="preset-hz">' + presetRange(p) + '</span>' +
        '<span class="preset-desc"></span>';
      b.querySelector('.preset-name').textContent = p.name;
      b.querySelector('.preset-desc').textContent = p.desc;
      b.addEventListener('click', function () { applyPreset(p); });
      list.appendChild(b);
    });
  }

  function applyPreset(p) {
    store.set({
      presetId: p.id, beat: p.beat, carrier: p.carrier, mode: p.mode, duty: p.duty,
      noiseType: p.noiseType, noiseLevel: p.noiseLevel, program: p.program, duration: p.duration
    }, { source: 'preset' });
  }

  /** 휴대폰용 프리셋 선택 상자 */
  function buildPresetSelect() {
    var sel = $('presetSelect');
    var custom = new Option('직접 설정', '');
    custom.disabled = true;
    sel.add(custom);
    P.PRESETS.forEach(function (p) {
      sel.add(new Option(P.bandOf(p.beat).sym + '  ' + p.name + ' · ' + presetRange(p), p.id));
    });
    sel.addEventListener('change', function () {
      var p = P.PRESETS.filter(function (x) { return x.id === sel.value; })[0];
      if (p) applyPreset(p);
    });
  }

  // ───────── 휴대폰 시트 ─────────

  var openSheetEl = null;
  var sheetTrigger = null;

  function showSheet(name, trigger) {
    closeSheet(false);
    var el = document.querySelector('.m-sheet[data-sheet="' + name + '"]');
    if (!el) return;
    el.classList.add('open');
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.tabIndex = -1;
    $('sheetBackdrop').hidden = false;
    document.body.classList.add('sheet-open');
    openSheetEl = el;
    sheetTrigger = trigger || null;
    el.scrollTop = 0;
    el.focus({ preventScroll: true });
  }

  function closeSheet(restoreFocus) {
    if (!openSheetEl) return;
    openSheetEl.classList.remove('open');
    openSheetEl.removeAttribute('role');
    openSheetEl.removeAttribute('aria-modal');
    $('sheetBackdrop').hidden = true;
    document.body.classList.remove('sheet-open');
    openSheetEl = null;
    if (restoreFocus !== false && sheetTrigger) sheetTrigger.focus({ preventScroll: true });
  }

  function bindSheets() {
    document.querySelectorAll('.m-dock button[data-sheet]').forEach(function (b) {
      b.addEventListener('click', function () { showSheet(b.dataset.sheet, b); });
    });
    document.querySelectorAll('[data-close-sheet]').forEach(function (b) {
      b.addEventListener('click', function () { closeSheet(); });
    });
    $('sheetBackdrop').addEventListener('click', function () { closeSheet(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && openSheetEl && !$('safetyDialog').open) closeSheet();
    });
    // 화면이 넓어지면 시트 상태를 풀어 준다
    var mq = window.matchMedia('(max-width: 600px)');
    var onChange = function () { if (!mq.matches) closeSheet(false); };
    if (mq.addEventListener) mq.addEventListener('change', onChange); else mq.addListener(onChange);
  }

  function buildBandTicks() {
    var box = $('bandTicks');
    P.BANDS.forEach(function (b) {
      var center = Math.sqrt(b.min * b.max);          // 로그 축의 가운데
      var s = document.createElement('span');
      s.textContent = b.sym;
      s.dataset.key = b.key;
      s.style.left = (viz.hzPos(center) * 100).toFixed(2) + '%';
      box.appendChild(s);
    });
  }

  // ───────── 입력 연결 ─────────

  function setFill(input) {
    var min = Number(input.min), max = Number(input.max);
    input.style.setProperty('--p', ((Number(input.value) - min) / (max - min) * 100) + '%');
  }

  function bindRange(id, toState) {
    var el = $(id);
    el.addEventListener('input', function () {
      setFill(el);
      var patch = toState(Number(el.value));
      patch.presetId = patch.presetId === undefined ? '' : patch.presetId;
      store.set(patch);
    });
  }

  function bindSeg(id, toState) {
    $(id).addEventListener('click', function (e) {
      var b = e.target.closest('button[data-value]');
      if (!b || b.disabled) return;
      store.set(toState(b.dataset.value));
    });
  }

  function bindInputs() {
    bindRange('beat', function (x) { return { beat: Math.round(fromLog(x, LOG_BEAT) * 2) / 2 }; });
    bindRange('carrier', function (x) { return { carrier: x }; });
    bindRange('duty', function (x) { return { duty: x }; });
    bindRange('toneLevel', function (x) { return { toneLevel: x / 100, presetId: store.get().presetId }; });
    bindRange('noiseLevel', function (x) { return { noiseLevel: x / 100 }; });
    bindRange('cutoff', function (x) { return { cutoff: Math.round(fromLog(x, LOG_CUT) / 50) * 50, presetId: store.get().presetId }; });
    bindRange('volume', function (x) { return { volume: x / 100, presetId: store.get().presetId }; });

    bindSeg('modeSeg', function (v) { return { mode: v, presetId: '' }; });
    bindSeg('noiseSeg', function (v) { return { noiseType: v, presetId: '' }; });
    bindSeg('programSeg', function (v) {
      var st = store.get();
      return { program: v, duration: v === 'descend' && st.duration === 0 ? 30 : st.duration, presetId: '' };
    });
    bindSeg('durationSeg', function (v) { return { duration: Number(v), presetId: '' }; });

    var di = $('durationInput');
    di.addEventListener('change', function () {
      var v = Math.round(Number(di.value));
      if (!(v >= 1)) { renderSession(store.get()); return; }
      store.set({ duration: Math.min(480, v), presetId: '' });
    });

    $('playBtn').addEventListener('click', togglePlay);
    $('stopBtn').addEventListener('click', function () { stopSession(false); });
    $('safetyBtn').addEventListener('click', function () { openSafety(false); });

    $('exportBtn').addEventListener('click', exportSettings);
    $('importBtn').addEventListener('click', function () { $('importFile').click(); });
    $('importFile').addEventListener('change', importSettings);
    $('resetBtn').addEventListener('click', function () { store.reset(); });

    document.addEventListener('keydown', function (e) {
      if (e.code !== 'Space' || e.repeat) return;
      var t = e.target;
      if (openSheetEl) return;
      if (t.closest && t.closest('input, button, select, textarea, dialog')) return;
      e.preventDefault();
      togglePlay();
    });
  }

  // ───────── 렌더링 ─────────

  function setSeg(id, value, disabled) {
    $(id).querySelectorAll('button[data-value]').forEach(function (b) {
      var on = b.dataset.value === String(value);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
      b.disabled = !!(disabled && disabled(b.dataset.value));
    });
  }

  function setRange(id, value) {
    var el = $(id);
    if (document.activeElement !== el) el.value = value;
    setFill(el);
  }

  var MODE_HINT = {
    binaural: '왼쪽과 오른쪽 귀에 조금 다른 음을 보내 그 차이를 맥놀이로 듣게 합니다.',
    monaural: '두 음을 미리 섞어 양쪽에 똑같이 보냅니다. 스피커로도 맥놀이가 들립니다.',
    isochronic: '한 음을 일정한 간격으로 켜고 끕니다. 리듬이 가장 또렷합니다.'
  };
  var NOISE_HINT = {
    off: '톤만 들립니다.',
    brown: '낮게 깔리는 소리입니다. 저음 위주의 생활 소음을 덮습니다.',
    pink: '빗소리처럼 고르게 퍼지는 소리입니다.',
    white: '모든 대역이 고른 소리입니다. 높은 음의 소음을 덮습니다.'
  };

  function renderSettings(st) {
    document.querySelectorAll('.preset').forEach(function (b) {
      b.setAttribute('aria-pressed', b.dataset.id === st.presetId ? 'true' : 'false');
    });

    setSeg('modeSeg', st.mode);
    $('modeHint').textContent = MODE_HINT[st.mode];
    var mode = P.MODES[st.mode];
    $('outputText').textContent = mode.output;
    $('outputHint').querySelector('use').setAttribute('href', mode.headphones ? '#i-headphones' : '#i-speaker');

    setRange('beat', toLog(st.beat, LOG_BEAT));
    $('beatLabel').textContent = st.program === 'descend' ? '시작 주파수' : '목표 주파수';
    $('beatVal').textContent = fmtHz(st.beat);
    var band = P.bandOf(st.beat);
    $('bandTicks').querySelectorAll('span').forEach(function (s) {
      s.classList.toggle('on', s.dataset.key === band.key);
    });

    setRange('carrier', st.carrier);
    $('carrierVal').textContent = fmtInt(st.carrier);
    $('dutyField').hidden = st.mode !== 'isochronic';
    setRange('duty', st.duty);
    $('dutyVal').textContent = st.duty + '%';
    setRange('toneLevel', Math.round(st.toneLevel * 100));
    $('toneLevelVal').textContent = fmtPct(st.toneLevel);

    setSeg('noiseSeg', st.noiseType);
    $('noiseHint').textContent = NOISE_HINT[st.noiseType];
    setRange('noiseLevel', Math.round(st.noiseLevel * 100));
    $('noiseLevelVal').textContent = fmtPct(st.noiseLevel);
    setRange('cutoff', toLog(st.cutoff, LOG_CUT));
    $('cutoffVal').textContent = fmtInt(st.cutoff);

    setRange('volume', Math.round(st.volume * 100));
    $('volumeVal').textContent = fmtPct(st.volume);

    renderSession(st);
    renderMobile(st);
  }

  var NOISE_NAME = { off: '끄기', brown: '브라운', pink: '핑크', white: '화이트' };

  function renderMobile(st) {
    var sel = $('presetSelect');
    var preset = P.PRESETS.filter(function (x) { return x.id === st.presetId; })[0];
    sel.options[0].hidden = !!preset;
    sel.value = preset ? preset.id : '';
    $('presetDesc').textContent = preset ? preset.desc : '프리셋 값을 바꿔 직접 설정한 상태입니다';
    $('dockSound').textContent = P.MODES[st.mode].name;
    $('dockNoise').textContent = st.noiseType === 'off' ? '끄기' : NOISE_NAME[st.noiseType] + ' ' + fmtPct(st.noiseLevel);
    $('dockSession').textContent = (st.program === 'descend' ? '하강 ' : '유지 ') + (st.duration > 0 ? st.duration + '분' : '무제한');
  }

  function renderSession(st) {
    setSeg('programSeg', st.program);
    var preset = [0, 15, 30, 45, 60].indexOf(st.duration) >= 0;
    setSeg('durationSeg', preset ? st.duration : '', function (v) { return v === '0' && st.program === 'descend'; });
    var di = $('durationInput');
    if (document.activeElement !== di) di.value = preset ? '' : st.duration;
    di.placeholder = '직접';
    di.parentElement.classList.toggle('on', !preset);

    var hint;
    if (st.program === 'descend') {
      hint = st.duration + '분 동안 ' + fmtHz(st.beat) + '에서 ' + S.DESCEND_TARGET + ' Hz로 천천히 내려가고, 끝나기 30초 전부터 소리가 줄어듭니다.';
    } else if (st.duration > 0) {
      hint = st.duration + '분 뒤에 멈춥니다. 끝나기 30초 전부터 소리가 줄어듭니다.';
    } else {
      hint = '직접 멈출 때까지 같은 주파수로 계속 재생합니다.';
    }
    $('sessionHint').textContent = hint;

    var cap;
    if (st.program === 'descend') cap = st.duration + '분 · ' + st.beat.toFixed(1) + ' → ' + S.DESCEND_TARGET + ' Hz';
    else cap = (st.duration > 0 ? st.duration + '분' : '무제한') + ' · ' + st.beat.toFixed(1) + ' Hz';
    $('curveCaption').textContent = cap;
  }

  var STATUS_TEXT = { stopped: '대기', playing: '재생 중', paused: '일시정지' };

  function renderTransport() {
    var s = engine.status();
    $('statusText').textContent = ended && s === 'stopped' ? '끝남' : STATUS_TEXT[s];
    $('playLabel').textContent = s === 'playing' ? '일시정지' : s === 'paused' ? '계속' : '재생';
    $('playIcon').setAttribute('href', s === 'playing' ? '#i-pause' : '#i-play');
    $('stopBtn').disabled = s === 'stopped';
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = s === 'playing' ? 'playing' : s === 'paused' ? 'paused' : 'none';
    }
  }

  /** 매 프레임: 현재 주파수, 남은 시간, 곡선, 파형 */
  function frame() {
    requestAnimationFrame(frame);
    if (document.hidden) return;
    var st = store.get();
    var running = engine.status() !== 'stopped';
    var t = running ? engine.sessionTime() : null;
    var beat = running ? S.beatAt(display.points, t) : st.beat;

    var band = P.bandOf(beat);
    $('nowSym').textContent = band.sym;
    $('nowBand').textContent = band.name;
    $('nowHz').textContent = beat.toFixed(1);
    if (st.mode === 'isochronic') {
      $('nowDetail').textContent = fmtInt(st.carrier) + ' 톤 · ' + beat.toFixed(1) + '회/초 펄스';
    } else {
      $('nowDetail').textContent = 'L ' + Math.max(20, st.carrier - beat / 2).toFixed(1) + ' Hz · R ' + (st.carrier + beat / 2).toFixed(1) + ' Hz';
    }

    var total = display.total;
    $('remainText').textContent = !isFinite(total) ? '무제한' : fmtClock(running ? total - t : total);

    viz.drawCurve($('curve'), { points: display.points, total: total, now: t });
    viz.drawScope($('scope'), engine.status() === 'playing' ? engine.analysers() : null);
  }

  // ───────── 세션 흐름 ─────────

  function startSession() {
    var st = store.get();
    var plan = freshPlan(st);
    display = { points: plan.points, total: plan.total };
    ended = false;
    engine.start(st, plan).then(function (ok) {
      if (ok) return;
      stopSession(false);
      $('statusText').textContent = '막힘';
      $('sessionHint').textContent = '브라우저가 소리 재생을 막았습니다. 재생 버튼을 다시 눌러 주세요.';
    });
    updateMediaSession(st);
  }

  function stopSession(fromEnd) {
    engine.stop();
    ended = !!fromEnd;
    var plan = freshPlan(store.get());
    display = { points: plan.points, total: plan.total };
  }

  function togglePlay() {
    var s = engine.status();
    if (s === 'playing') return engine.pause();
    if (s === 'paused') return engine.resume();
    if (!acknowledged()) return openSafety(true);
    startSession();
  }

  var ackedThisVisit = false;   // 저장소를 못 쓰는 환경에서도 한 번만 묻는다
  function acknowledged() {
    if (ackedThisVisit) return true;
    try { return !!storage && storage.getItem(SAFETY_KEY) === '1'; } catch (e) { return false; }
  }

  var playAfterSafety = false;
  function openSafety(thenPlay) {
    playAfterSafety = thenPlay;
    $('safetyOk').textContent = thenPlay ? '확인하고 재생' : '확인했습니다';
    $('safetyDialog').returnValue = '';
    $('safetyDialog').showModal();
  }

  // 재생은 확인 버튼의 클릭 안에서 바로 시작한다 (Safari는 사용자 제스처 안에서만 소리를 허용한다)
  $('safetyOk').addEventListener('click', function () {
    ackedThisVisit = true;
    try { if (storage) storage.setItem(SAFETY_KEY, '1'); } catch (e) { /* 무시 */ }
    $('safetyDialog').close('ok');
    if (playAfterSafety && engine.status() === 'stopped') startSession();
  });

  /** 설정이 바뀌면 화면을 다시 그리고, 재생 중이면 소리와 일정에 반영한다 */
  store.subscribe(function (st, changed, meta) {
    renderSettings(st);
    var has = function (k) { return changed.indexOf(k) >= 0; };

    if (engine.status() === 'stopped') {
      var plan = freshPlan(st);
      display = { points: plan.points, total: plan.total };
      return;
    }

    engine.update(st, changed);

    // 프리셋, 진행 방식, 길이를 바꾸면 지금부터 새 세션으로 센다 (수면 타이머처럼)
    if (meta.source === 'preset' || meta.source === 'reset' || meta.source === 'import' || has('program') || has('duration')) {
      var fresh = freshPlan(st);
      engine.setPlan(fresh, true);
      display = { points: fresh.points, total: fresh.total };
      updateMediaSession(st);
    } else if (has('beat') && st.program === 'descend') {
      // 하강의 시작 주파수를 바꾸면 그 주파수에서 새로 하강한다. 3초에 걸쳐 옮겨 가 갑자기 튀지 않게 한다
      var restart = freshPlan(st);
      engine.setPlan(restart, true, 3);
      display = { points: restart.points, total: restart.total };
    } else if (has('beat')) {
      // 유지 중에 주파수를 바꾸면 끝나는 시각은 그대로 두고 지금부터 새 주파수를 유지한다
      var now = engine.sessionTime();
      var next = S.build({ program: st.program, beat: st.beat, start: now, end: display.total, keepEnd: true });
      engine.setPlan(next, false);
      display = { points: S.splice(display.points, next.points, now), total: display.total };
    }
  });

  engine.on('status', renderTransport);
  engine.on('end', function () { stopSession(true); renderTransport(); });

  function updateMediaSession(st) {
    if (!('mediaSession' in navigator) || !window.MediaMetadata) return;
    var p = P.PRESETS.filter(function (x) { return x.id === st.presetId; })[0];
    navigator.mediaSession.metadata = new MediaMetadata({
      title: p ? p.name : '직접 설정',
      artist: 'NeuroWave Studio · AVIYO Republic'
    });
  }

  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.setActionHandler('play', function () { if (engine.status() !== 'playing') togglePlay(); });
      navigator.mediaSession.setActionHandler('pause', function () { if (engine.status() === 'playing') engine.pause(); });
      navigator.mediaSession.setActionHandler('stop', function () { stopSession(false); });
    } catch (e) { /* 지원하지 않는 동작 */ }
  }

  // ───────── 설정 파일 ─────────

  function exportSettings() {
    var body = JSON.stringify({ app: 'NeuroWave Studio', version: 1, settings: store.get() }, null, 2);
    var url = URL.createObjectURL(new Blob([body], { type: 'application/json' }));
    var a = document.createElement('a');
    a.href = url;
    a.download = 'neurowave-settings.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function importSettings(e) {
    var file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    file.text().then(function (text) {
      var data = JSON.parse(text);
      store.set(data && data.settings ? data.settings : data, { source: 'import' });
    }).catch(function () {
      $('sessionHint').textContent = '설정 파일을 읽지 못했습니다. NeuroWave Studio에서 내보낸 JSON 파일인지 확인하세요.';
    });
  }

  // ───────── 시작 ─────────

  buildPresets();
  buildPresetSelect();
  bindSheets();
  buildBandTicks();
  bindInputs();
  renderSettings(store.get());
  renderTransport();
  if (!engine.supported()) {
    $('playBtn').disabled = true;
    $('statusText').textContent = '지원 안 됨';
    $('sessionHint').textContent = '이 브라우저는 필요한 Web Audio 기능을 지원하지 않습니다. 최신 Chrome, Edge, Firefox, Safari에서 열어 주세요.';
  }
  // 사용법 페이지의 "앱에서 이 프리셋 열기" (./#preset=sleep)
  var m = /^#preset=([\w-]+)$/.exec(location.hash);
  if (m) {
    var btn = document.querySelector('.preset[data-id="' + m[1] + '"]');
    if (btn) btn.click();
    history.replaceState(null, '', location.pathname + location.search);
  }
  var initial = freshPlan(store.get());
  display = { points: initial.points, total: initial.total };
  requestAnimationFrame(frame);
})();
