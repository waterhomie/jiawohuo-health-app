/** 时间相关的纯函数，组件和表单共用。 */

export function today(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function nowTime(): string {
  return new Date().toTimeString().slice(0, 5);
}

export function clock(seconds: number): string {
  const m = String(Math.floor(seconds / 60)).padStart(2, "0");
  const s = String(seconds % 60).padStart(2, "0");
  return `${m}:${s}`;
}

const pad = (n: number) => String(n).padStart(2, "0");

function isoDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * 把「醒来那一天 + 入睡时刻 + 醒来时刻」换算成两个时间点。
 * 入睡不早于醒来时，视为前一天夜里入睡（例如 23:40 → 07:10）。
 */
export function sleepWindow(
  wakeDate: string,
  bedtime: string,
  wake: string,
): { startAt: string; endAt: string } {
  const bedDay = new Date(`${wakeDate}T00:00:00`);
  if (bedtime >= wake) bedDay.setDate(bedDay.getDate() - 1);
  return {
    startAt: `${isoDate(bedDay)}T${bedtime}:00`,
    endAt: `${wakeDate}T${wake}:00`,
  };
}
