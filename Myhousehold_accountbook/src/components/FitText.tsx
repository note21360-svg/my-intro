"use client";
// 한 줄 글씨: 칸이 모자라면 글씨를 조금씩(최소 min px까지) 줄여 한 줄에 맞춘다. 그래도 길면 끝을 '…'로 자른다.

import { useLayoutEffect, useRef } from "react";

export function FitText({ text, max = 11, min = 9, className = "" }: { text: string; max?: number; min?: number; className?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      let size = max;
      el.style.fontSize = `${size}px`;
      while (el.scrollWidth > el.clientWidth && size > min) {
        size = Math.max(min, size - 0.5);
        el.style.fontSize = `${size}px`;
      }
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, max, min]);
  return (
    <p ref={ref} className={`truncate ${className}`} style={{ fontSize: `${max}px` }}>
      {text}
    </p>
  );
}
