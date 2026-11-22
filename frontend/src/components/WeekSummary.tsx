import { ChevronRight } from "lucide-react";
import type { Category, Overview } from "../api";
import { TABS } from "../constants";

/** 页头下面那一行：本周三类摘要，点开是详细概览。 */
export function WeekSummary({ week, onOpen }: { week: Overview; onOpen: () => void }) {
  const parts = TABS.map((t) => {
    const d = week.categories[t.key as Category];
    return `${t.label} ${d.recorded_days > 0 ? `${Math.round(d.total)} ${d.unit}` : "无记录"}`;
  });

  return (
    <button
      className="mb-4 flex w-full items-center justify-between rounded-xl border bg-card px-4 py-3 text-left transition-colors hover:bg-muted/50"
      onClick={onOpen}
    >
      <span className="text-xs text-muted-foreground">
        本周 {week.start.slice(5)}–{week.end.slice(5)} · {parts.join(" · ")}
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
    </button>
  );
}
