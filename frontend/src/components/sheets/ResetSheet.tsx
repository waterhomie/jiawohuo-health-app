import { useEffect, useState } from "react";
import { ErrorNotice } from "@/components/Feedback";
import { errorMessage } from "@/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { resetAll, resetPreview, type ResetPreview, type ResetResult } from "../../api";

const CONFIRMATION = "清空全部数据";

export function ResetSheet({
  open,
  onOpenChange,
  onReset,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onReset: () => void;
}) {
  const [counts, setCounts] = useState<ResetPreview | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ResetResult | null>(null);

  useEffect(() => {
    if (!open) return;
    let current = true;
    resetPreview()
      .then((next) => {
        if (current) setCounts(next);
      })
      .catch((err) => {
        if (current) setError(`读取清理范围失败：${errorMessage(err)}`);
      });
    return () => {
      current = false;
    };
  }, [open]);

  async function confirm() {
    setError("");
    setBusy(true);
    try {
      const cleared = await resetAll(confirmation);
      setResult(cleared);
      setConfirmation("");
      onReset();
    } catch (err) {
      setError(`清空失败：${errorMessage(err)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setConfirmation("");
          setResult(null);
          setCounts(null);
          setError("");
        }
        onOpenChange(next);
      }}
    >
      <SheetContent side="bottom" className="journal-sheet">
        <SheetHeader>
          <SheetTitle>清空全部数据</SheetTitle>
          <SheetDescription>清空后无法恢复。</SheetDescription>
        </SheetHeader>
        {result ? (
          <div className="mt-4 rounded-lg bg-primary/10 p-3 text-sm">
            已清除 {result.deleted_records} 条健康记录和 {result.deleted_goals} 个目标。
          </div>
        ) : (
          <div className="mt-4 grid gap-4">
            <div className="rounded-lg border p-3 text-sm" aria-live="polite">
              {counts ? `将清除 ${counts.records} 条健康记录和 ${counts.goals} 个目标。` : error ? "暂时无法确认清理范围。" : "正在读取清理范围…"}
            </div>
            <ErrorNotice message={error} />
            <div className="grid gap-2">
              <Label htmlFor="reset-confirm">输入「{CONFIRMATION}」以继续</Label>
              <Input
                id="reset-confirm"
                value={confirmation}
                autoComplete="off"
                onChange={(event) => setConfirmation(event.target.value)}
              />
            </div>
            <Button
              variant="destructive"
              disabled={busy || !counts || confirmation !== CONFIRMATION}
              onClick={() => void confirm()}
            >
              {busy ? "正在清空…" : "永久清空记录和目标"}
            </Button>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
