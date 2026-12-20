// 저장하고 홈으로 돌아왔을 때 보여주는 초록 안내. 주소의 ?done=… 값으로 고른다.

const DONE: Record<string, string> = {
  nickname: "닉네임을 저장했어요.",
  saving: "월 저축액을 저장했어요. 예산을 다시 계산했어요.",
  self_name: "본인 이름을 저장했어요. 앞으로 들어오는 이체부터 판별해요.",
  reminder: "정리 알림 설정을 저장했어요.",
  expense: "지출을 저장했어요.",
  income: "급여를 저장했어요.",
  edited: "거래를 고쳤어요.",
  deleted: "거래를 지웠어요.",
};

export async function DoneNotice({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const text = typeof sp.done === "string" ? DONE[sp.done] : undefined;
  if (!text) return null;
  return (
    <p role="status" className="mb-4 rounded-2xl bg-green-50 p-3 text-sm text-green-800">
      {text}
    </p>
  );
}
