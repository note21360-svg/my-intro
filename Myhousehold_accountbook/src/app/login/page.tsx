// 로그인 전 화면 (B안): 가운데에 집 그림, 제목(고운바탕)과 손글씨, 한 줄 소개, 구글 로그인 버튼.
// 로그인 전에는 우리집 데이터를 읽지 않는다.

import Image from "next/image";
import { Suspense } from "react";
import { signInWithGoogle } from "@/app/actions";
import { titleFont } from "@/app/fonts";
import { SetupNeeded } from "@/components/SetupNeeded";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";

const ERRORS: Record<string, string> = {
  not_allowed: "우리집에 등록되지 않은 구글 계정이에요. 등록된 계정으로 로그인해 주세요.",
  auth: "로그인에 실패했어요. 다시 시도해 주세요.",
  start: "구글 로그인을 시작하지 못했어요. Supabase의 구글 로그인 설정을 확인해 주세요.",
  setup: "우리집을 확인하지 못했어요. Supabase SQL 설정을 확인해 주세요.",
};

async function ErrorMessage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  if (!error) return null;
  return <p className="mt-6 w-full rounded-2xl bg-red-50 p-4 text-left text-sm text-red-800">{ERRORS[error] ?? ERRORS.auth}</p>;
}

/** 집 그림: 문은 노랑, 창문은 초록·파랑 (대분류 색과 어울리게) */
function HouseArt() {
  return (
    <svg width="96" height="96" viewBox="0 0 96 96" fill="none" aria-hidden>
      <path d="M14 44 48 16l34 28" stroke="#374151" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M24 38v40h48V38" stroke="#374151" strokeWidth="5" strokeLinejoin="round" />
      <rect x="41" y="56" width="14" height="22" rx="3" fill="#f2a600" />
      <circle cx="36" cy="48" r="5" fill="#22c55e" />
      <circle cx="60" cy="48" r="5" fill="#257de0" />
    </svg>
  );
}

function GoogleLogo() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  const configured = getPublicSupabaseEnv() !== null;

  return (
    <main className="flex min-h-dvh flex-col px-4 py-6">
      <div className="flex flex-1 flex-col items-center justify-center text-center">
        <HouseArt />
        <h1 className={`${titleFont.className} mt-5 text-[34px] font-bold`}>우리집가계부</h1>
        <Image src="/signature.png" alt="ㅈㅇㅈㅇ" width={81} height={26} priority className="mt-1.5 h-[26px] w-auto" />
        <p className="mt-5 text-[15px] leading-relaxed text-gray-500">
          오늘 쓴 돈, 이번 주 예산을
          <br />
          한눈에
        </p>
        <Suspense>
          <ErrorMessage searchParams={searchParams as Promise<{ error?: string }>} />
        </Suspense>
      </div>

      {configured ? (
        <form action={signInWithGoogle}>
          <button
            type="submit"
            className="flex h-14 w-full items-center justify-center gap-2.5 rounded-2xl border border-gray-300 bg-white text-[17px] font-semibold text-[#1f1f1f] active:bg-gray-50"
          >
            <GoogleLogo />
            Google 계정으로 로그인
          </button>
          <p className="mt-2.5 pb-2 text-center text-xs text-gray-400">우리집에 등록된 구글 계정만 들어올 수 있어요</p>
        </form>
      ) : (
        <div className="pb-6">
          <SetupNeeded />
        </div>
      )}
    </main>
  );
}
