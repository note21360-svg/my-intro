"use client";

// 분류 탭 안의 두 화면: 분류 편집 / 거래 분류

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/categories", label: "분류 편집" },
  { href: "/categories/tx", label: "거래 분류" },
];

export function SubTabs() {
  const path = usePathname();
  return (
    <nav className="grid grid-cols-2 gap-1 rounded-2xl bg-gray-100 p-1" aria-label="분류 화면">
      {TABS.map((t) => {
        const on = path === t.href;
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={on ? "page" : undefined}
            className={`flex h-11 items-center justify-center rounded-xl text-base font-medium ${on ? "bg-white shadow-sm" : "text-gray-500"}`}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
