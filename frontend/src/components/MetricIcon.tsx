import type { Metric } from "@/lib/metrics";

const symbols = {
  diet: <>
    <path d="M6 17Q5 12 10 12Q12 7 17 10Q22 7 25 15L24 17Z" fill="#ffbf42" />
    <path d="M5 15Q1 8 8 10Q13 10 14 15Z" fill="#21a578" />
    <path d="M19 14L25 3M22 15L30 7" stroke="#a74a1b" strokeWidth="2.6" />
    <path d="M3 16H29Q28 23 21 26V28H11V26Q4 23 3 16Z" fill="#df521b" />
    <path d="M3 16H29" stroke="#ff9023" strokeWidth="3.4" />
    <path d="M8 20Q9 22 12 23" stroke="#ffe4b4" strokeWidth="2.2" />
  </>,
  exercise: <>
    <path d="M5 7Q9 13 13 7Q14 5 16 7L22 16Q30 18 30 23L27 25H6Q2 24 3 19L4 9Q4 7 5 7Z" fill="#008565" />
    <path d="M4 14Q10 13 13 20L3 19Z" fill="#39c89a" />
    <path d="M16 11L13 13M19 15L16 17" stroke="white" strokeWidth="2.4" />
    <path d="M3 21Q19 24 30 21" fill="none" stroke="#dff4ed" strokeWidth="2.2" />
    <path d="M3.5 24Q17 27 29 24" fill="none" stroke="#00654e" strokeWidth="3.2" />
  </>,
  steps: <>
    <g transform="rotate(-13 9 19)" fill="#008565">
      <path d="M5 21C0 6 15 3 15 15L14 21Z" />
      <path d="M5.5 23.5H14C15 31 5.5 31 5.5 23.5Z" />
    </g>
    <g transform="rotate(13 23 13)" fill="#16a67d">
      <path d="M18 15C14 0 31 -3 27.5 15Z" />
      <path d="M18 17.5H27C27 25 17 25 18 17.5Z" />
    </g>
  </>,
  sleep: <>
    <path d="M4 18C1 11 5 10 10 12Q16 14 23 12C29 10 32 12 29 18Q28 21 30 25Q31 30 24 28Q16 26 8 28Q1 30 3 24Z" fill="#ad9bfa" />
    <path d="M15 3C7 4 4 15 11 20C17 25 24 21 26 16C16 19 12 10 15 3Z" fill="#644bc8" />
    <path d="M24 2Q25 6 29 7Q25 8 24 12Q23 8 19 7Q23 6 24 2Z" fill="#f0a113" />
  </>,
  weight: <>
    <rect x="3" y="3" width="26" height="26" rx="7" fill="#b84983" />
    <path d="M8 10Q16 4 24 10L21 16Q16 14 11 16Z" fill="#fff4f7" />
    <path d="M16 15L19 11" stroke="#81295b" strokeWidth="2.3" />
    <path d="M9 20V23M23 20V23" stroke="#ffbcd6" strokeWidth="3.2" />
  </>,
};

export function MetricIcon({ metric }: { metric: Metric }) {
  return <svg className="metric-symbol" viewBox="0 0 32 32" aria-hidden="true" strokeLinecap="round" strokeLinejoin="round">
    {symbols[metric]}
  </svg>;
}
