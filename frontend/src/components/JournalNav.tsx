import { useId, type ReactNode } from "react";
import type { Category } from "@/api";
import { TABS } from "@/constants";

export type Page = "overview" | Category;
const pages = [{ key: "overview", label: "概览" }, ...TABS] as const;

function XiaojiaoFace({ children }: { children: ReactNode }) {
  const maskId = useId();
  return <>
    <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100" fill="black">
      <rect width="100" height="100" fill="white" />
      {children}
    </mask>
    <path mask={`url(#${maskId})`} d="M3 37C3 34 7 35 10 34C15 33 16 23 24 20Q26 19 27 21C28 25 31 29 35 30C38 31 40 29 38 26C34 21 32 17 35 14Q38 10 43 10Q45 10 45 12C45 17 48 21 51 23C54 25 56 23 55 20C53 14 52 10 57 8Q62 5 67 8Q69 9 68 11C65 15 64 19 65 23C66 26 69 26 70 23C72 18 74 14 78 16C84 18 84 26 89 29C92 31 97 27 97 32C97 46 83 68 54 70C27 72 4 54 3 37Z" />
  </>;
}

const icons = {
  overview: <>
    <XiaojiaoFace>
      <ellipse cx="42" cy="40" rx="4.6" ry="6.4" />
      <ellipse cx="58" cy="40" rx="4.6" ry="6.4" />
      <path d="M0 55Q25 50 50 62Q75 50 100 55V75H0Z" />
    </XiaojiaoFace>
    <path d="M7 64Q7 60 11 60Q32 59 47 68V94Q31 86 11 87Q7 87 7 83Z M93 64Q93 60 89 60Q68 59 53 68V94Q69 86 89 87Q93 87 93 83Z" />
  </>,
  diet: <>
    <XiaojiaoFace>
      <ellipse cx="45" cy="38.5" rx="4.2" ry="5.9" transform="rotate(1 45 38.5)" />
      <ellipse cx="59.6" cy="38.5" rx="4.2" ry="5.9" transform="rotate(1 59.6 38.5)" />
      <path d="M18 65Q18 62 22 62H26Q28 54 37 52Q43 46 52 49Q58 46 65 50L81 19L106 23V72H18Z" />
    </XiaojiaoFace>
    <path d="M25 70Q24 67 28 67H78Q82 67 81 70Q78 86 63 91V95H43V91Q28 86 25 70Z" />
    <path d="M31 62Q33 56 40 57Q45 51 52 55Q60 51 65 57Q71 56 73 62Z" />
    <path d="M69 59L84 27M76 61L97 36" fill="none" stroke="currentColor" strokeWidth="5.1" />
  </>,
  exercise: <>
    <path d="M34 57C31 68 24 75 17 78C14 68 4 68 4 80C4 92 10 96 18 94C32 90 44 78 51 62Z M52 60C55 74 65 96 74 96C82 96 98 80 93 74C87 68 80 76 77 79Q69 70 69 55Z" />
    <g transform="rotate(-5 50 42)">
      <XiaojiaoFace>
        <ellipse cx="55" cy="44" rx="4.2" ry="6.45" transform="rotate(1 55 44)" />
        <ellipse cx="69.6" cy="42.7" rx="4.2" ry="6.45" transform="rotate(1 69.6 42.7)" />
      </XiaojiaoFace>
    </g>
  </>,
  sleep: <>
    <g transform="translate(3 21) rotate(6 50 42) scale(.92 .79)">
      <XiaojiaoFace>
        <path d="M50 45Q55 51 61 45M70 45Q75 51 81 45" fill="none" stroke="black" strokeWidth="4.6" />
      </XiaojiaoFace>
    </g>
    <path d="M8 75C21 72 32 82 59 81C76 81 87 72 94 78C102 87 90 91 79 91L22 91C11 91 1 84 8 75Z" />
    <path d="M69 13L81 11L74 24L86 22" fill="none" stroke="currentColor" strokeWidth="5" />
  </>,
};

export function JournalNav({ page, onChange }: { page: Page; onChange: (page: Page) => void }) {
  return <nav aria-label="页面导航" className="journal-nav">
    {pages.map(({ key, label }) => (
      <button type="button" key={key} data-category={key} aria-current={page === key ? "page" : undefined} onClick={() => onChange(key)}>
        <svg aria-hidden="true" viewBox="0 0 100 100" fill="currentColor" strokeLinecap="round" strokeLinejoin="round">
          {icons[key]}
        </svg>
        <span>{label}</span>
      </button>
    ))}
  </nav>;
}
