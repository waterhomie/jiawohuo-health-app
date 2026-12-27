import { ChevronRight, Footprints } from "lucide-react";
import type { HealthRecord } from "@/api";
import { dailyMetric } from "@/lib/metrics";
import { MetricValue } from "./OverviewPanel";

export function StepTrend({ records, onOpen }: { records: HealthRecord[]; onOpen: () => void }) {
  const { total } = dailyMetric(records, "steps");
  return <button className="journal-panel journal-row steps-row" data-category="steps" onClick={onOpen}>
    <span className="metric-icon"><Footprints aria-hidden="true" /></span>
    <strong className="row-label">全天步数</strong>
    <MetricValue metric="steps" value={total} />
    <ChevronRight aria-hidden="true" />
  </button>;
}
