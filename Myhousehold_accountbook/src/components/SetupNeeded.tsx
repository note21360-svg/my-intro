export function SetupNeeded() {
  return (
    <div className="rounded-2xl bg-amber-50 p-4 text-amber-900">
      <p className="font-semibold">Supabase 설정이 필요해요</p>
      <p className="mt-1 text-sm">
        Vercel 환경변수에 Supabase 주소와 키를 넣고 다시 배포하면 로그인할 수 있어요. (README의 ‘처음
        설정하기’ 참고)
      </p>
    </div>
  );
}
