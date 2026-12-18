import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import "./globals.css";
import { TabBar } from "@/components/TabBar";

export const metadata: Metadata = {
  title: "우리집가계부",
  description: "카드·은행 알림을 모아 저녁에 한 번 정리하는 가계부",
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
