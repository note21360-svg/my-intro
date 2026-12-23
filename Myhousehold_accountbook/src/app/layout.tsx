import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import "./globals.css";
import { TabBar } from "@/components/TabBar";

const DESCRIPTION = "카드·은행 알림을 모아 저녁에 한 번 정리하는 가계부";

// 링크 공유(카톡 등) 미리보기: 대표 이미지는 public/og.png (로그인 화면과 같은 디자인, 가계부 내용 없음)
export const metadata: Metadata = {
  metadataBase: new URL("https://myhousehold-accountbook.vercel.app"),
  title: "우리집가계부",
  description: DESCRIPTION,
  openGraph: {
    type: "website",
    siteName: "우리집가계부",
    title: "우리집가계부",
    description: DESCRIPTION,
    locale: "ko_KR",
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "우리집가계부" }],
  },
  twitter: { card: "summary_large_image", title: "우리집가계부", description: DESCRIPTION, images: ["/og.png"] },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#ffffff",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className="h-full antialiased">
      <body className="min-h-full bg-gray-50 text-gray-900">
        <div className="mx-auto min-h-full w-full max-w-[430px] bg-white pb-20">{children}</div>
        <Suspense>
          <TabBar />
        </Suspense>
      </body>
    </html>
  );
}
