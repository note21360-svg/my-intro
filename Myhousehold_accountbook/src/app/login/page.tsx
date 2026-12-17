import { Suspense } from "react";
import { signInWithGoogle } from "@/app/actions";
import { SetupNeeded } from "@/components/SetupNeeded";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";

const ERRORS: Record<string, string> = {
  not_allowed: "이 가계에 등록되지 않은 구글 계정이에요. 등록된 계정으로 로그인해 주세요.",
  auth: "로그인에 실패했어요. 다시 시도해 주세요.",
  start: "구글 로그인을 시작하지 못했어요. Supabase의 구글 로그인 설정을 확인해 주세요.",
  setup: "가계를 만들지 못했어요. Supabase SQL 설정과 서버 전용 키를 확인해 주세요.",
};

async function ErrorMessage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  if (!error) return null;
  return (
    <p className="mt-4 rounded-2xl bg-red-50 p-4 text-sm text-red-800">
      {ERRORS[error] ?? ERRORS.auth}
    </p>
  );
}

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  const configured = getPublicSupabaseEnv() !== null;

  return (
    <main className="flex min-h-dvh flex-col px-4 py-6">
      <div className="flex-1 pt-16">
        <h1 className="text-3xl font-bold">우리집가계부</h1>
        <p className="mt-2 text-gray-500">저녁에 한 번, 분류만 하면 되는 가계부</p>
        <Suspense>
          <ErrorMessage searchParams={searchParams as Promise<{ error?: string }>} />
        </Suspense>
      </div>

      {configured ? (
        <form action={signInWithGoogle} className="pb-6">
          <button
            type="submit"
            className="h-14 w-full rounded-2xl bg-gray-900 text-lg font-semibold text-white active:bg-gray-700"
          >
            구글로 로그인
          </button>
        </form>
      ) : (
        <div className="pb-6">
          <SetupNeeded />
        </div>
      )}
    </main>
  );
}
