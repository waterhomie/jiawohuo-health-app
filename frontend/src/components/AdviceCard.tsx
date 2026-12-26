import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import type { Interpret } from "../api";

export function AdviceCard({ result }: { result: Interpret }) {
  return (
    <Card className="gap-2 border-l-2 border-l-primary p-4">
      <Badge variant="secondary" className="w-fit">
        {result.mock ? "本地示例 · 非 AI 生成" : "AI 生成"}
      </Badge>
      {result.mock && result.fallback_reason && (
        <p role="status" className="text-xs text-muted-foreground">{result.fallback_reason}</p>
      )}
      <p className="text-sm leading-relaxed">{result.text}</p>
      <p className="text-sm leading-relaxed text-primary">{result.suggestion}</p>
      {result.basis.length > 0 && (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer py-2">查看当日依据（{result.basis.length} 条）</summary>
          <ul className="max-h-48 list-disc space-y-1 overflow-y-auto pl-5">
            {result.basis.map((b, index) => <li key={index}>{b}</li>)}
          </ul>
        </details>
      )}
    </Card>
  );
}
