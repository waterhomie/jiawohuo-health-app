import type { Category } from "@/api";
import { TABS } from "@/constants";

export type Page = "overview" | Category;
const pages = [{ key: "overview", label: "概览" }, ...TABS] as const;

const icons = {
  overview: <>
    <path fill="var(--nav-fill)" d="m4.1 8.4 6-4.8a3 3 0 0 1 3.8 0l6 4.8a3 3 0 0 1 1.1 2.4V18a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-7.2a3 3 0 0 1 1.1-2.4Z" />
    <path fill="var(--nav-detail)" stroke="none" d="M12 17.6c-.8-.5-4.4-2.8-4.4-5.1 0-2.4 2.9-3.4 4.4-1.5 1.5-1.9 4.4-.9 4.4 1.5 0 2.3-3.6 4.6-4.4 5.1Z" />
  </>,
  diet: <>
    <path d="m14.3 7.5 3.4-5.2m-.4 6.1 4.4-4M4 10.5a3.6 3.6 0 0 1 3.4-3.6 4.4 4.4 0 0 1 7.6.6 3.9 3.9 0 0 1 4.5 3" />
    <path fill="var(--nav-fill)" d="M3.2 10.5h17.6q1.2 0 1 1.2c-.8 4.6-4.3 7.6-9.8 7.6s-9-3-9.8-7.6q-.2-1.2 1-1.2Z" />
    <path stroke="var(--nav-detail)" strokeWidth="1.4" d="M6.5 13.6q.8 1.4 2.5 1.9" />
    <path d="M8.8 21.4h6.4" />
  </>,
  exercise: <g transform="translate(0 -.6) rotate(-12 12 13)">
    <path fill="var(--nav-fill)" d="M2.5 15.6V8.2c0-1 .9-1.4 1.7-.7 2.1 1.8 4.5 1.5 5.7-1.1.4-.9 1.3-1 1.9-.3l4.3 5c1.6 1.9 5.5.9 5.5 4.7-4.7 1.3-8.1.5-11.9-.2Z" />
    <path stroke="var(--nav-detail)" d="m13.3 8-1.9 1.6m4.4 1.2-1.9 1.6" />
    <path d="M2.5 19h7.2c3.8.7 7.2 1.5 12-.1" />
  </g>,
  sleep: <>
    <path fill="var(--nav-fill)" d="M11.1 3.2A9.1 9.1 0 1 0 20.8 15 9.5 9.5 0 0 1 11.1 3.2Z" />
    <path fill="currentColor" stroke="none" d="M18 1.4c.8 3.2 1.4 3.9 4.6 4.7-3.2.8-3.8 1.5-4.6 4.7-.8-3.2-1.4-3.9-4.6-4.7 3.2-.8 3.8-1.5 4.6-4.7Z" />
  </>,
};

export function JournalNav({ page, onChange }: { page: Page; onChange: (page: Page) => void }) {
  return <nav aria-label="页面导航" className="journal-nav">
    {pages.map(({ key, label }) => (
      <button type="button" key={key} data-category={key} aria-current={page === key ? "page" : undefined} onClick={() => onChange(key)}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          {icons[key]}
        </svg>
        <span>{label}</span>
      </button>
    ))}
  </nav>;
}
