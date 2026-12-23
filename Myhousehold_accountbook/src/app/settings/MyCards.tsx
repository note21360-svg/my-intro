// 설정 › 내 카드: 구성원마다 쓰는 카드. 내 카드는 추가·삭제할 수 있고, 다른 사람 카드는 보기만 한다.
// 직접 입력할 때 로그인한 사람의 카드만 결제수단으로 나온다.

import { MemberAvatar } from "@/components/MemberAvatar";
import { CARD_NAME_MAX, CARD_PRESETS } from "@/lib/cards";
import { addCard, removeCard } from "./cardActions";

export type CardOwnerView = {
  memberId: string;
  name: string;
  colorIndex: number | null;
  me: boolean;
  cards: { id: string; name: string; auto: boolean }[];
};

function Tag({ auto }: { auto: boolean }) {
  return auto ? (
    <span className="rounded-md bg-green-50 px-1.5 py-0.5 text-xs font-medium text-green-700">자동 수집</span>
  ) : (
    <span className="rounded-md bg-gray-100 px-1.5 py-0.5 text-xs text-gray-500">직접 입력만</span>
  );
}

export function MyCards({ owners }: { owners: CardOwnerView[] }) {
  const mine = owners.find((o) => o.me);
  const presets = CARD_PRESETS.filter((p) => !mine?.cards.some((c) => c.name === p));
  return (
    <section id="cards" className="space-y-3 rounded-2xl border border-gray-200 p-4">
      <div>
        <h2 className="text-sm font-medium text-gray-700">사용 카드</h2>
        <p className="mt-1 text-xs text-gray-500">직접 입력할 때 내 카드만 결제수단에 나와요. 카드사 알림이 연결된 카드는 ‘자동 수집’이에요.</p>
      </div>
      {owners.map((o) => (
        <div key={o.memberId} className="space-y-1 rounded-xl bg-gray-50 p-3">
          <div className="flex items-center gap-2">
            <MemberAvatar name={o.name} colorIndex={o.colorIndex} />
            <p className="text-sm font-semibold">
              {o.name} 카드{o.me && <span className="ml-1 text-xs font-normal text-gray-400">(나)</span>}
            </p>
          </div>
          {o.cards.length === 0 ? (
            <p className="py-2 text-sm text-gray-500">아직 등록한 카드가 없어요.</p>
          ) : (
            <ul className="divide-y divide-gray-200">
              {o.cards.map((c) => (
                <li key={c.id} className="flex min-h-11 items-center justify-between gap-2 py-1">
                  <span className="text-base">{c.name}</span>
                  <span className="flex items-center gap-2">
                    <Tag auto={c.auto} />
                    {o.me && (
                      <form action={removeCard}>
                        <input type="hidden" name="id" value={c.id} />
                        <button
                          type="submit"
                          aria-label={`${c.name} 빼기`}
                          className="h-9 rounded-lg border border-gray-300 bg-white px-2.5 text-sm text-gray-600 active:bg-gray-100"
                        >
                          빼기
                        </button>
                      </form>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}

      {mine && (
        <div className="space-y-2 border-t border-gray-100 pt-3">
          <p className="text-sm font-medium text-gray-700">내 카드 추가</p>
          {presets.length > 0 && (
            <div className="grid grid-cols-3 gap-2">
              {presets.map((p) => (
                <form key={p} action={addCard}>
                  <input type="hidden" name="name" value={p} />
                  <button type="submit" className="h-11 w-full rounded-xl border border-gray-300 text-sm active:bg-gray-100">
                    + {p}
                  </button>
                </form>
              ))}
            </div>
          )}
          <form action={addCard} className="flex gap-2">
            <input
              name="name"
              required
              maxLength={CARD_NAME_MAX}
              placeholder="다른 카드 이름 (예: 신한카드)"
              autoComplete="off"
              className="h-11 min-w-0 flex-1 rounded-xl border border-gray-300 px-3 text-base"
            />
            <button type="submit" className="h-11 shrink-0 rounded-xl bg-gray-900 px-4 text-sm font-semibold text-white active:bg-gray-700">
              추가
            </button>
          </form>
        </div>
      )}
    </section>
  );
}
