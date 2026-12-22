// 설정 › 구성원: 우리집 구성원 목록과 초대(이메일 등록). 초대·취소는 관리자에게만 보인다.

import { cancelInvite, inviteMember } from "./memberActions";

export type MemberView = { id: string; name: string; email: string; me: boolean; admin: boolean; incomeCounted: boolean };
export type InviteView = { id: string; email: string; createdAt: string };

export function Members({ members, invites, isAdmin }: { members: MemberView[]; invites: InviteView[]; isAdmin: boolean }) {
  return (
    <section id="members" className="space-y-3 rounded-2xl border border-gray-200 p-4">
      <h2 className="text-sm font-medium text-gray-700">구성원</h2>
      <ul className="divide-y divide-gray-100">
        {members.map((m) => (
          <li key={m.id} className="flex items-center justify-between gap-3 py-2">
            <div className="min-w-0">
              <p className="truncate text-base font-medium">
                {m.name}
                {m.me && <span className="ml-1 text-xs text-gray-400">(나)</span>}
              </p>
              <p className="truncate text-xs text-gray-400">{m.email}</p>
            </div>
            <div className="flex shrink-0 gap-1 text-xs">
              {m.admin && <span className="rounded-md bg-gray-100 px-1.5 py-0.5 text-gray-600">관리자</span>}
              {m.incomeCounted && <span className="rounded-md bg-blue-50 px-1.5 py-0.5 text-blue-700">수입 집계</span>}
            </div>
          </li>
        ))}
        {invites.map((v) => (
          <li key={v.id} className="flex items-center justify-between gap-3 py-2">
            <div className="min-w-0">
              <p className="truncate text-base text-gray-500">{v.email}</p>
              <p className="text-xs text-amber-700">초대됨 · {v.createdAt} · 이 계정으로 로그인하면 들어와요</p>
            </div>
            {isAdmin && (
              <form action={cancelInvite}>
                <input type="hidden" name="id" value={v.id} />
                <button type="submit" className="h-10 shrink-0 rounded-xl border border-gray-300 px-3 text-sm active:bg-gray-100">
                  취소
                </button>
              </form>
            )}
          </li>
        ))}
      </ul>

      {isAdmin && (
        <form action={inviteMember} className="space-y-2 border-t border-gray-100 pt-3">
          <label htmlFor="invite_email" className="block text-sm font-medium text-gray-700">
            구성원 초대 (구글 이메일)
          </label>
          <input
            id="invite_email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="off"
            required
            placeholder="example@gmail.com"
            className="h-12 w-full rounded-xl border border-gray-300 px-3 text-base"
          />
          <p className="text-xs leading-5 text-gray-500">
            등록한 구글 계정으로 로그인하면 같은 우리집에 들어와요. 새 구성원의 급여는 예산(전달 수입)에 넣지 않아요.
          </p>
          <button type="submit" className="h-12 w-full rounded-2xl bg-gray-900 text-base font-medium text-white active:bg-gray-700">
            초대 등록
          </button>
        </form>
      )}
    </section>
  );
}
