import { CircleAlert, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

export function ErrorNotice({ message, onRetry }: { message?: string; onRetry?: () => void }) {
  if (!message) return null;

  return (
    <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-destructive/20 bg-destructive/5 px-4 py-3 text-sm text-destructive">
      <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1 break-words">{message}</p>
      {onRetry && <Button type="button" size="sm" variant="outline" onClick={onRetry}>重试</Button>}
    </div>
  );
}

export function LoadingState({ label }: { label: string }) {
  return (
    <div role="status" className="flex min-h-28 items-center justify-center gap-2 rounded-2xl border bg-card px-4 text-sm text-muted-foreground">
      <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" />
      {label}
    </div>
  );
}
