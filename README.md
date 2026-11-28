# NeuroWave Studio

AVIYO Republic Co., Ltd.

Web Audio API로 바이노럴·모노럴·아이소크로닉 톤과 배경 노이즈를 만드는 브라우저용 뇌파 동조 오디오 생성기입니다.

## 실행

`index.html`을 브라우저로 열면 됩니다. 빌드나 서버는 필요 없고, 인터넷 연결 없이도 동작합니다.

## 구성

| 경로 | 내용 |
|---|---|
| `index.html`, `css/app.css` | 화면 |
| `guide.html`, `css/guide.css`, `js/guide.js` | 사용법 페이지 (그림은 앱과 같은 프리셋·일정 코드로 그림) |
| `js/presets.js` | 대역(δ θ α β γ)과 프리셋 |
| `js/schedule.js` | 세션 프로그램 → 시간별 주파수 계산 |
| `js/noise.js` | 이음새 없는 반복 노이즈 생성 |
| `js/store.js` | 설정 상태와 저장 |
| `js/engine.js` | Web Audio 그래프와 오디오 클럭 예약 |
| `js/viz.js` | 세션 곡선과 좌우 파형 |
| `js/app.js` | 화면 연결과 세션 흐름 |
| `docs/integrated-design.md` | 설계 문서 |

세션의 주파수 하강, 종료 페이드, 종료 시점은 모두 시작할 때 오디오 클럭에 예약합니다. 탭이 백그라운드로 가도 그대로 진행됩니다. 단, iOS Safari는 화면이 잠기면 소리를 멈춥니다.

## 테스트

```bash
node --test test/*.test.js
```

## 알림

휴식과 집중을 돕도록 만든 소리이며, 의료 기기가 아닙니다.

화면 디자인 패스에는 [unslop](https://heydamir.design/unslop) by Damir Sokolovsky (@heydamir, CC BY 4.0)을 사용했습니다.
