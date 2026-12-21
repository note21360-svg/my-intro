# 우리집가계부

카드 승인 알림과 카카오뱅크 입출금 알림을 자동으로 모으는 가계부 웹앱이다. 저녁에 한 번 분류만 하면 된다.

- 요구사항: [PRD.md](./PRD.md)
- Claude Code 작업 지침: [CLAUDE.md](./CLAUDE.md)
- 시범 운영: 2027년 1월 ~ 12월

## 주요 기능

- **자동 수집**: 현대카드(문자), 삼성카드(카카오톡), 우리카드(앱푸시), 카카오뱅크 입출금(앱푸시)
- **자동 분류**: 가맹점, 받는 곳, 보낸 사람 규칙으로 분류한다. 카드대금 출금과 내 계좌 간 이체는 지출에서 자동으로 뺀다.
- **저녁 정리**: 매일 22시에 알림을 보낸다. 미분류 지출, 수입 확인, 현금·기타결제 직접 입력을 한 화면에서 처리한다.
- **대시보드**: 전달 수입(급여만), 이번 달 예산(전달 수입 − 저축 150만 원), 이번 달 지출, 잔액(예산 − 지출), 주 예산
- **달력**: 날짜별 지출 합계와 월요일에 시작하는 주간 합계. 직접 입력한 거래는 달력의 날짜 목록, 홈의 최근 입력, 전체 거래 목록(홈 → 전체 보기, 또는 달력 → 전체 거래 목록 보기)에서 눌러 수정·삭제한다.
- **분류**: 구글 시트 가계부와 같은 대분류·소분류를 쓴다. 아내 생활비 이체는 임시 분류 '생활비(기타)'로 처리하고, 아내를 연결하면 이 분류를 삭제한다.

## 구성

| 역할 | 서비스 |
|---|---|
| 웹앱·서버 | Next.js, Vercel |
| DB·로그인 | Supabase (구글 로그인) |
| 폰 알림 전달 | MacroDroid (안드로이드) |

## 처음 설정하기

### 1. Supabase

1. 새 프로젝트를 만든다. 지역은 Northeast Asia (Seoul).
2. **SQL Editor**에서 `supabase/migrations/` 폴더의 SQL 파일을 번호 순서대로 붙여넣고 Run 한다.
   - `0001_households_members.sql`: 우리집·구성원 테이블과 행 단위 보안
   - 이어서 관리자 구글 이메일을 한 번 넣는다:
     `insert into public.app_owner (owner_email) values ('본인@gmail.com') on conflict (id) do update set owner_email = excluded.owner_email;`
   - `0002_categories.sql`: 분류 테이블과 기본 분류(PRD 7장). 우리집이 생기면 기본 분류가 자동으로 들어간다.
   - `0003_categories_edit.sql`: 분류 편집 권한(지출 분류만), 수입 분류는 '급여'만
   - `0004_transactions.sql`: 거래 테이블과 행 단위 보안 (1단계는 직접 입력만)
   - `0005_categories_reorder.sql`: 분류 드래그 순서 저장, 분류별 거래 건수
   - `0006_transactions_edit.sql`: 거래 수정·삭제 권한 (삭제는 직접 입력한 거래만)
   - `0007_device_tokens.sql`: 알림 수집 기기 토큰 (원래 값은 저장하지 않고 해시만)
   - `0008_raw_notifications.sql`: 받은 알림 원문 저장과 수집 함수 (기기 토큰이 맞을 때만 저장)
   - `0009_source_names.sql`: 출처 이름 규칙(<회사>_<문자·앱·카톡>) — 새 카드는 DB 변경 없이 추가
   - `0010_auto_transactions.sql`: 받은 알림을 거래로 저장 (중복·취소·온누리 처리)
   - `0011_review.sql`: 저녁 정리 (분류 지정·지출 제외·수입 확정·수입 아님·무시)
   - `0012_rules.sql`: 자동 분류 규칙 (가맹점·받는 곳·보낸 사람) + 초기 받는 곳 규칙 (PRD 6.1)
   - `0013_push.sql`: 정리 알림(웹 푸시) 구독, 매시 정각 예약 실행(pg_cron → `/api/cron/remind`). 예약 실행용 비밀값은 DB 안에서 만들어 Vault에만 둔다
   - `0014_salary_rules.sql`: 급여 보낸 사람 규칙('약국', '급여'), 1~5일 입금은 확정하지 않고 확인 대기
   - `0015_deposit_types.sql`: 입금 종류(급여·환불·정산·이자·기타). 환불·정산은 원래 지출을 줄인다. '수입 › 기타' 분류 추가
   - `0016_reopen.sql`: 이미 정리한 자동 거래를 다시 분류 (분류 탭 › 거래 분류)
   - `0017_category_colors.sql`: 지출 대분류마다 고정 색 (도넛 차트·거래 배지)
   - `0018_remind_always.sql`: 정리할 항목이 없어도 22시 알림 ("정리할 거래가 없어요")
3. **구글 로그인**
   1. 구글 클라우드 콘솔에서 OAuth 동의 화면(대상: 외부)을 만들고, 테스트 사용자에 로그인할 구글 계정을 추가한다.
   2. OAuth 클라이언트(웹 애플리케이션)를 만든다. 승인된 리디렉션 URI에는 Supabase의 Google 설정 화면에 나오는 Callback URL(`https://<프로젝트>.supabase.co/auth/v1/callback`)을 넣는다.
   3. Supabase → Authentication → Sign In / Providers → Google을 켜고 클라이언트 ID와 보안 비밀을 넣는다.
4. **Authentication → URL Configuration**
   - Site URL: `https://myhousehold-accountbook.vercel.app`
   - Redirect URLs: `https://myhousehold-accountbook.vercel.app/auth/callback` (로컬 개발 시 `http://localhost:3000/auth/callback`도 추가)

### 2. Vercel

1. 저장소를 Vercel 프로젝트로 연결한다.
   - 프로젝트 이름: `myhousehold-accountbook`
   - **Root Directory: `Myhousehold_accountbook`** (앱이 저장소 맨 위가 아니라 이 폴더에 있다)
   - Framework: Next.js
   - main 브랜치에 올라가면 자동으로 배포된다.
2. 환경변수를 넣는다 (3번 참고).
3. 배포 후 폰 크롬으로 접속해 '홈 화면에 추가'를 누른다. 앱 알림 권한을 허용한다.

### 3. 환경변수 (값은 절대 커밋 금지)

Vercel → 프로젝트 → Settings → Environment Variables에 넣고, 넣은 뒤 **Redeploy** 한다.

`VAPID_PRIVATE_KEY`만 비밀 값이다 (Sensitive로 넣는다). 나머지는 공개돼도 되는 값이다.

| 이름 | 값 | 어디서 |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase 프로젝트 주소 | Supabase 상단 Connect 또는 Project Settings |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | 공개 키 (`sb_publishable_…`, 예전 anon 키도 가능) | Project Settings → API Keys |
| `VAPID_PUBLIC_KEY` | 웹 푸시 공개 키 | `npx web-push generate-vapid-keys` 로 만든 한 쌍 중 Public |
| `VAPID_PRIVATE_KEY` | 웹 푸시 비밀 키 (Sensitive) | 같은 한 쌍 중 Private |

- 키 한 쌍을 새로 만들면 모든 기기의 알림 구독이 무효가 된다. 각 기기에서 '이 기기에서 알림 받기'를 다시 누른다.
- 정리 알림의 예약 실행은 Vercel Cron이 아니라 Supabase 예약 실행(pg_cron)이 맡는다. Vercel 무료 요금제 크론은 하루 1번뿐이라 구성원별 시각을 못 맞추기 때문이다. 그래서 Cron 보호용 환경변수는 없다.

- 우리집 구성원이 아닌 구글 계정은 로그인해도 바로 로그아웃되고 '등록되지 않은 계정' 안내가 나온다.
- 아내 계정은 4단계의 초대 기능으로 추가한다.

### 4. 초기 설정 (앱 안에서)

1. `app_owner`에 넣은 구글 계정으로 로그인하면 '우리집가계부'라는 이름의 우리집이 생성되고, 그 계정이 관리자가 된다.
2. 설정에서 **닉네임**(화면에 보이는 이름)을 바꿀 수 있다.
3. 설정에서 **본인 이름 (이체 판별용)**을 입력한다. 카카오뱅크에 찍히는 이름 그대로. 이 이름으로 내 계좌 간 이체를 알아낸다.
4. 설정에서 **월 저축액**을 확인하고 필요하면 바꾼다 (기본 1,500,000원). 바꾸면 예산이 바로 다시 계산된다.
5. 홈 → **+ 직접 입력** → **급여** 탭에서 **2026년 12월 급여를 입력**한다. 그래야 2027년 1월 예산이 계산된다.
6. 설정 → **자동 분류 규칙**에서 초기 규칙(통신비·보험료·카드대금 등)을 확인한다. 정리 화면에서 "앞으로 항상 이렇게"를 켜 두면 규칙이 늘어난다.
7. 폰 크롬에서 설정 → **정리 알림** → **이 기기에서 알림 받기** → 알림 허용 → **테스트 알림**으로 알림이 오는지 본다. 알림 시각(정시, 기본 오후 10시)은 구성원마다 따로 정한다.

### 5. 폰 자동 수집 (MacroDroid)

**앱에서**: 설정 → 기기 연결 → "이 기기 토큰 발급"을 누르고, 수집 주소와 토큰을 복사한다.

**MacroDroid 매크로** (카드·은행마다 1개):

| 매크로 | 트리거 | 조건 | 출처 이름 |
|---|---|---|---|
| 현대카드 | 알림 수신 | 앱: 현대카드 앱 | hyundai_push |
| 삼성카드 | 알림 수신 | 앱: 카카오톡 / 제목 포함: "삼성카드" | samsung_kakao |
| 우리카드 | 알림 수신 | 앱: 우리카드 앱 | woori_push |
| 카카오뱅크 | 알림 수신 | 앱: 카카오뱅크 | kakaobank_push |

- 현대카드는 본문에 **알림 큰 텍스트**(`{not_text_big}`)를 넣어야 가맹점까지 온다. 보통 '알림 텍스트'(`[notification]`)는 접힌 첫 줄만 보낸다 (2026-12-19 확인). 문자로 받을 때는 출처 `hyundai_sms`, Body `{"source":"hyundai_sms","title":"","body":"[sms_message]"}`.

**동작은 모두 같다.** 웹 접속 → 'HTTP 요청', POST, 수집 주소.

- 헤더: `Authorization` = `Bearer <기기 토큰>`
- Body (알림): `{"source":"<출처 이름>","title":"[not_title]","body":"[notification]"}`
- Body (현대카드): `{"source":"hyundai_push","title":"{not_title}","body":"{not_text_big}"}`
- 매직 텍스트는 입력칸 옆 `…` 버튼으로 넣는다 (직접 타이핑하지 않는다). 대괄호 `[ ]`·중괄호 `{ }` 표기 모두 동작한다. `[notification_title]`은 동작하지 않는다.

**폰에서 확인할 것**

- MacroDroid의 알림 접근 권한과 문자 권한을 허용한다.
- MacroDroid를 배터리 최적화 예외('제한 없음')로 지정한다.
- 카카오톡 알림의 '메시지 미리보기'를 켠다.
- 우리카드와 카카오뱅크 앱에서 결제·입출금 알림을 켠다.
- 무료판의 매크로 개수 제한을 확인한다. 4개를 넘기면 유료판이 필요할 수 있다.
- 테스트로 결제하거나 소액 이체를 한 뒤, 앱의 '수집 기록'에 원문이 들어오는지 확인한다.

## 개발 단계

1. 1단계: 로그인, 분류, 직접 입력, 대시보드, 달력, 예산 (완료: 2026-12-18)
2. 2단계: 자동 수집과 해석기 (현대·삼성·우리·카카오뱅크)
3. 3단계: 저녁 정리 화면, 자동 분류 규칙, 22시 알림
4. 4단계: 아내 합류 (아내 카드 알림 추가, 생활비(기타) 분류 삭제)

## 새 카드 추가하는 법

출처 이름은 `<회사>_<받는 방법>`이다. 받는 방법은 `sms`(문자), `push`(앱 알림), `kakao`(카카오톡) 중 하나다. 예: 하나카드 문자 → `hana_sms`.

1. MacroDroid 매크로를 하나 복제하고, 트리거와 Body의 `source`만 새 출처 이름으로 바꾼다. DB는 고칠 필요가 없다. 해석기가 아직 없어도 원문은 저장되고 '확인 필요'로 간다.
2. 실제 알림 몇 건이 들어오면 Claude Code에 이렇게 요청한다.

> 하나카드 문자(hana_sms) 해석기를 만들어줘. 받은 알림 화면의 실제 원문을 PRD 5장에 가짜 값으로 적고 테스트도 추가해줘.

(개발자 메모: `src/lib/sources.ts`에 회사 1줄, `src/lib/parsers/`에 해석기 파일과 `index.ts` 목록 1줄, 테스트)

## 알림 형식이 바뀌었을 때

- '확인 필요'가 갑자기 늘면 카드사가 알림 문구를 바꾼 것일 수 있다.
- 해당 원문의 이름, 카드번호, 잔액을 가린 뒤 Claude Code에 주고, 이렇게 요청한다.

> 이 샘플로 ○○ 해석기를 고치고 테스트에 추가해줘

## 나중에 추가할 것

- 하나카드 알림 수집 (알림 방식 확인 후)
- 아내 계정과 아내 카드 알림
- 월간 리포트, CSV 내보내기
