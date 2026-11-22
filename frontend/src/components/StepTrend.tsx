import { Card } from "@/components/ui/card";
import { TrendBars } from "@/components/charts";
import type { Trend } from "@/api";
import { stepScaleMax } from "@/lib/chartScale";

export function StepTrend({ trend, selectedDate }: { trend: Trend; selectedDate: string }) {
  const scaleMax = stepScaleMax(trend.days.map((day) => day.total));
  return (
    <section className="mb-5 space-y-2">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-medium">近 7 天步数</h2>
        <span className="text-xs tabular-nums text-muted-foreground">合计 {Math.round(trend.total).toLocaleString()} 步</span>
      </div>
      <Card className="p-4">
        <TrendBars trend={trend} today={selectedDate} scaleMax={scaleMax} />
        <details className="mt-3 border-t pt-2 text-xs">
          <summary className="cursor-pointer text-muted-foreground">查看每日步数表</summary>
          <div className="mt-2 max-h-48 overflow-y-auto">
            <table className="w-full text-left">
              <caption className="sr-only">每日步数</caption>
              <thead><tr><th scope="col" className="py-1 font-medium">日期</th><th scope="col" className="py-1 text-right font-medium">步数</th></tr></thead>
              <tbody>{trend.days.map((day) => (
                <tr key={day.date} className="border-t">
                  <th scope="row" className="py-1 font-normal text-muted-foreground">{day.date}</th>
                  <td className="py-1 text-right tabular-nums">{day.count ? `${Math.round(day.total).toLocaleString()} 步` : "无记录"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </details>
      </Card>
    </section>
  );
}
