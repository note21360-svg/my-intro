// 알림 출처 목록 (카드사·은행 × 받는 방법). 새 카드를 붙일 때 여기와 해석기만 추가한다 (README '새 카드 추가').
// 출처 이름 = "<회사>_<받는 방법>" 예: hyundai_sms, samsung_kakao, woori_push, kakaobank_push
// 받는 방법: sms(문자), push(앱 알림), kakao(카카오톡 알림톡)

export const CHANNELS = ["sms", "push", "kakao"] as const;
export type Channel = (typeof CHANNELS)[number];
export const CHANNEL_LABEL: Record<Channel, string> = { sms: "문자", push: "앱 알림", kakao: "카카오톡" };

export type Provider = {
  name: string; // 화면에 보이는 이름
  type: "card" | "bank";
  paymentMethod: string; // 거래의 결제수단 (PRD 8.1)
  defaultChannel: Channel; // MacroDroid가 짧은 이름(예: "samsung")만 보냈을 때
};

/** 회사 목록. 키는 영문 소문자(출처 이름 앞부분) */
export const PROVIDERS: Record<string, Provider> = {
  hyundai: { name: "현대카드", type: "card", paymentMethod: "현대카드", defaultChannel: "sms" },
  samsung: { name: "삼성카드", type: "card", paymentMethod: "삼성카드", defaultChannel: "kakao" },
  woori: { name: "우리카드", type: "card", paymentMethod: "우리카드", defaultChannel: "push" },
  kakaobank: { name: "카카오뱅크", type: "bank", paymentMethod: "카카오뱅크 계좌", defaultChannel: "push" },
};

/** DB의 출처 칸 검사와 같은 모양 (0009). 목록에 없는 회사도 원문은 저장하고, 해석기가 없으면 '확인 필요'로 간다. */
export const SOURCE_FORMAT = /^[a-z][a-z0-9]{1,19}_(sms|push|kakao)$/;

export function splitSource(source: string): { provider: string; channel: Channel } | null {
  if (!SOURCE_FORMAT.test(source)) return null;
  const i = source.lastIndexOf("_");
  return { provider: source.slice(0, i), channel: source.slice(i + 1) as Channel };
}

/** 받은 알림 화면 등에 보이는 이름. 예: "삼성카드 카카오톡" */
export function sourceLabel(source: string): string {
  const s = splitSource(source);
  if (!s) return "출처 모름";
  return `${PROVIDERS[s.provider]?.name ?? s.provider} ${CHANNEL_LABEL[s.channel]}`;
}

export function providerName(id: string): string {
  return PROVIDERS[id]?.name ?? id;
}

/** 카드사 결제수단 이름들 (알림에서 직접 등록할 때 고를 수 있게) */
export const CARD_PAYMENT_METHODS: readonly string[] = Object.values(PROVIDERS)
  .filter((p) => p.type === "card")
  .map((p) => p.paymentMethod);
