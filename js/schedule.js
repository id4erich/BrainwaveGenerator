/*
 * 세션 프로그램 → 시간별 Beat 지점 목록.
 * 오디오 클럭에 미리 예약하기 위한 순수 계산만 담는다 (DOM, AudioContext 없음).
 * 지점: { t: 세션 시작 기준 초, beat: Hz }. 지점 사이는 선형 보간.
 */
(function (root) {
  'use strict';

  var DESCEND_TARGET = 3;   // 근거: docs/preset-evidence.md (3 Hz 수면 연구)
  var FADE_OUT = 30;        // 종료 전 페이드 아웃 (초)
  var MIN_SPAN = 30;        // 남은 시간이 이보다 짧으면 이 길이로 늘린다

  /**
   * @param {object} spec
   *   program: 'hold' | 'descend'
   *   beat: 시작 Hz
   *   start: 이 지점부터 계획 (초, 기본 0)
   *   end: 세션 끝 (초) 또는 Infinity
   *   target: 하강 목표 Hz (기본 3)
   *   keepEnd: true면 end를 절대 바꾸지 않는다 (재생 중 다시 계획할 때)
   * @returns {{points: Array<{t:number,beat:number}>, total:number}}
   */
  function build(spec) {
    var start = spec.start || 0;
    var end = spec.end == null ? Infinity : spec.end;
    var beat = spec.beat;
    if (spec.keepEnd) {
      // 남은 시간이 거의 없어도 끝은 그대로 둔다
      if (isFinite(end) && end - start < 1) {
        return { points: [{ t: start, beat: beat }, { t: Math.max(end, start), beat: beat }], total: end };
      }
    } else {
      if (!(end > start)) end = Infinity;
      if (isFinite(end) && end - start < MIN_SPAN) end = start + MIN_SPAN;
    }

    if (spec.program === 'descend' && isFinite(end)) {
      var target = spec.target != null ? spec.target : DESCEND_TARGET;
      var span = end - start;
      var hold1 = Math.min(120, span * 0.1);   // 처음 잠깐 시작 대역 유지
      var ramp = span * 0.7;                   // 천천히 하강
      if (beat <= target) {
        return { points: [{ t: start, beat: beat }, { t: end, beat: beat }], total: end };
      }
      return {
        points: [
          { t: start, beat: beat },
          { t: start + hold1, beat: beat },
          { t: start + hold1 + ramp, beat: target },
          { t: end, beat: target }
        ],
        total: end
      };
    }

    if (isFinite(end)) {
      return { points: [{ t: start, beat: beat }, { t: end, beat: beat }], total: end };
    }
    return { points: [{ t: start, beat: beat }], total: Infinity };
  }

  /** t 시점의 Beat. 같은 t에 지점이 여럿이면 마지막 지점을 따른다 (오른쪽 연속). */
  function beatAt(points, t) {
    if (!points.length) return 0;
    if (t < points[0].t) return points[0].beat;
    for (var i = points.length - 1; i >= 0; i--) {
      var p = points[i];
      if (t >= p.t) {
        var next = points[i + 1];
        if (!next || next.t === p.t) return p.beat;
        var k = (t - p.t) / (next.t - p.t);
        return p.beat + (next.beat - p.beat) * k;
      }
    }
    return points[0].beat;
  }

  /** 과거 이력(cut 이전)과 새 계획을 하나의 곡선으로 잇는다. 화면 표시용. */
  function splice(oldPoints, newPoints, cut) {
    var past = oldPoints.filter(function (p) { return p.t < cut; });
    if (oldPoints.length) past.push({ t: cut, beat: beatAt(oldPoints, cut) });
    return past.concat(newPoints);
  }

  /** 종료 페이드가 시작되는 시점. 무제한이면 null. */
  function fadeStart(total) {
    if (!isFinite(total)) return null;
    return Math.max(0, total - FADE_OUT);
  }

  var api = {
    DESCEND_TARGET: DESCEND_TARGET,
    FADE_OUT: FADE_OUT,
    build: build,
    beatAt: beatAt,
    splice: splice,
    fadeStart: fadeStart
  };
  root.BW = root.BW || {};
  root.BW.schedule = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
