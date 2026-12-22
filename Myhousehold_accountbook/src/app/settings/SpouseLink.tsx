// 설정 › 아내 연결 적용 (PRD 12장 4단계). 관리자에게만 보인다. 한 번 적용하면 되돌리지 않는다.

import { applySpouseLink } from "./memberActions";

export function SpouseLink({ linkedAt, memberCount }: { linkedAt: string | null; memberCount: number }) {
  if (linkedAt) {
    return (
      <section id="spouse" className="space-y-1 rounded-2xl border border-green-200 bg-green-50 p-4">
        <h2 className="text-sm font-medium text-green-800">✓ 아내 연결 적용됨 · {linkedAt}</h2>
        <p className="text-xs leading-5 text-green-800">
          아내 이체는 ‘지출 제외 – 우리집 내 이체’로 처리하고, 아내 지출은 아내 카드 알림으로 잡아요. 그 전의 생활비(기타) 기록은 그대로예요.
        </p>
      </section>
    );
  }

  const ready = memberCount >= 2;
  return (
    <section id="spouse" className="space-y-3 rounded-2xl border border-gray-200 p-4">
      <h2 className="text-sm font-medium text-gray-700">아내 연결 적용</h2>
      <ul className="list-disc space-y-1 pl-5 text-xs leading-5 text-gray-600">
        <li>생활비(기타) 분류를 더 이상 새 거래에 쓰지 않아요. 지난 기록과 지난 달 합계는 그대로예요.</li>
        <li>생활비(기타)로 보내던 자동 규칙은 ‘지출 제외 – 우리집 내 이체’로 바뀌어요.</li>
        <li>적용한 뒤에는 되돌릴 수 없어요. 아내 폰 카드 알림이 들어오는 것을 먼저 확인해 주세요.</li>
      </ul>
      {!ready ? (
        <p className="rounded-xl bg-gray-50 p-3 text-sm text-gray-500">아내가 초대를 받아 로그인하면 적용할 수 있어요.</p>
      ) : (
        <form action={applySpouseLink} className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="spouse_name" className="block text-sm font-medium text-gray-700">
              아내 이름 (선택)
            </label>
            <input
              id="spouse_name"
              name="spouse_name"
              maxLength={50}
              autoComplete="off"
              placeholder="카카오뱅크 받는 곳에 찍히는 이름"
              className="h-12 w-full rounded-xl border border-gray-300 px-3 text-base"
            />
            <p className="text-xs text-gray-500">넣으면 이 이름으로 보내는 이체를 자동으로 ‘우리집 내 이체’로 처리해요.</p>
          </div>
          <label className="flex items-start gap-2 text-sm text-gray-700">
            <input type="checkbox" name="confirm" value="yes" required className="mt-0.5 h-5 w-5 shrink-0" />
            아내 카드 알림이 들어오는 것을 확인했고, 되돌릴 수 없다는 것을 알아요.
          </label>
          <button type="submit" className="h-12 w-full rounded-2xl bg-gray-900 text-base font-medium text-white active:bg-gray-700">
            아내 연결 적용
          </button>
        </form>
      )}
    </section>
  );
}
