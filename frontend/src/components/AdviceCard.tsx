import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import type { Interpret } from "../api";

export function AdviceCard({ result }: { result: Interpret }) {
  return (
    <Card className="gap-2 border-l-2 border-l-primary p-4">
      {result.mock && (
        <Badge variant="secondary" className="w-fit">
          示例
        </Badge>
      )}
      <p className="text-sm leading-relaxed">{result.text}</p>
      {result.basis.length > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
          {result.basis.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>
      )}
      <p className="text-sm leading-relaxed text-primary">{result.suggestion}</p>
    </Card>
  );
}
