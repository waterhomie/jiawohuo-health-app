import { useState } from "react";
import { activeTooltipKey } from "@/lib/chartInteraction";
import { Card } from "@/components/ui/card";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { Category, Goals, Overview } from "../../api";
import { ICONS, TABS, scaleMaxFor } from "../../constants";
import { MiniBars } from "../charts";

export function WeekSheet({
  open,
  onOpenChange,
  week,
  goals,
  today,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  week: Overview | null;
  goals: Goals;
  today: string;
}) {
  const [selectedBar, setSelectedBar] = useState<string | null>(null);
  const [hoveredBar, setHoveredBar] = useState<string | null>(null);
  const activeBar = activeTooltipKey(selectedBar, hoveredBar);

  function handleOpenChange(next: boolean) {
    if (!next) {
      setSelectedBar(null);
      setHoveredBar(null);
    }
    onOpenChange(next);
  }

  const hasGoals =
    goals.target_weight_kg != null ||
    goals.target_sleep_hours != null ||
    goals.target_exercise_minutes != null;

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent side="bottom" className="mx-auto max-w-[430px] rounded-t-2xl px-4 pb-8">
        <SheetHeader className="px-0">
          <SheetTitle>本周概览</SheetTitle>
          <SheetDescription>
            {week ? `${week.start} 至 ${week.end}，共 ${week.days} 天` : ""}
          </SheetDescription>
        </SheetHeader>
        {week && (
          <div className="mt-4 grid gap-3">
            <Card className="gap-0 divide-y p-0">
              {TABS.map((t) => {
                const Icon = ICONS[t.key];
                const data = week.categories[t.key as Category];
                return (
                  <div key={t.key} className="flex items-center gap-3 px-4 py-3">
                    <Icon className="size-4 shrink-0 text-muted-foreground" />
                    <span className="w-8 shrink-0 text-sm">{t.label}</span>
                    <MiniBars
                      days={data.days}
                      today={today}
                      scaleMax={scaleMaxFor(t.key, goals)}
                      unit={data.unit}
                      category={t.key}
                      activeKey={activeBar}
                      selectedKey={selectedBar}
                      onSelectedKeyChange={setSelectedBar}
                      onHoveredKeyChange={setHoveredBar}
                    />
                    <span className="w-24 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                      {data.recorded_days > 0 ? `${Math.round(data.total)} ${data.unit}` : "无记录"}
                    </span>
                  </div>
                );
              })}
            </Card>
            {hasGoals && (
              <p className="text-xs text-muted-foreground">
                目标：
                {[
                  goals.target_weight_kg != null && `体重 ${goals.target_weight_kg} kg`,
                  goals.target_sleep_hours != null && `睡眠 ${goals.target_sleep_hours} 小时`,
                  goals.target_exercise_minutes != null && `运动 ${goals.target_exercise_minutes} 分钟`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
