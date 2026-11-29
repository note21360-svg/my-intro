# 트리플 듀얼 (finaldual)

두 사람이 각자 자기 기기로 세 가지 두뇌 게임을 겨루는 1대1 웹 게임. 명세는 [PRD.md](PRD.md) 참고.

## 폴더 구조
| 경로 | 하는 일 |
|---|---|
| `index.html`, `css/`, `js/` | 화면 (브라우저에서 실행) |
| `js/net.js` | 서버와 기록 주고받기 (1초마다 방 읽기) |
| `js/match.js` | 두 기록을 처음부터 재생해 경기 상태 만들기 |
| `js/games/` | 세 게임의 규칙 (card 카드 진격, link 색실 잇기, sig 넘버 시그널) |
| `js/ui/` | 단계별 화면 (코인, 세 게임, 우승) |
| `js/storage.js` | 이어하기용 이 기기 저장 |
| `api/room.py` | Vercel 파이썬 함수: 방 만들기·참가·기록 올리기·방 읽기 |
| `dev_server.py` | 내 컴퓨터 시험 서버 (Redis 대신 메모리 사용) |
| `tests/test_room.py` | 서버 규칙 시험 |

## 내 컴퓨터에서 시험하기
```
cd finaldual
python3 dev_server.py
```
브라우저 창 두 개로 http://localhost:8000 을 열고, 한쪽은 방 만들기, 다른 쪽은 코드로 참가.

서버 규칙 시험: `python3 -m unittest discover tests`
게임 규칙 시험: `node --test tests/engine.test.mjs`

## Vercel 배포
- 새 프로젝트를 만들고 Root Directory 를 `finaldual` 로 지정한다. Framework Preset 은 Other.
- Storage 에서 Upstash Redis 를 연결하면 `KV_REST_API_URL`, `KV_REST_API_TOKEN` 이 자동으로 생긴다.

## 개발 단계
- [x] 1단계: 로비, 방 연결, 이어하기, 점수 띠, 연결 테스트
- [x] 2단계: 흑백 코인, 1국 카드 진격
- [x] 3단계: 2국 색실 잇기
- [x] 4단계: 3국 넘버 시그널, 우승 화면
- [ ] 5단계: 모바일 점검, 프로덕션 배포
