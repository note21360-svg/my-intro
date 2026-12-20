// 분류 탭: 위에 '분류 편집 / 거래 분류' 전환
import { SubTabs } from "./SubTabs";

export default function CategoriesLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="space-y-3 px-4 pt-6 pb-10">
      <h1 className="text-2xl font-bold">분류</h1>
      <SubTabs />
      {children}
    </main>
  );
}
