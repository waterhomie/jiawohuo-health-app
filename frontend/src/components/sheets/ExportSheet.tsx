import { Download } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { exportUrl } from "../../api";

const FORMATS = [
  ["csv", "下载 CSV"],
  ["json", "下载 JSON"],
  ["md", "下载 Markdown"],
] as const;

export function ExportSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="journal-sheet">
        <SheetHeader>
          <SheetTitle>导出记录</SheetTitle>
        </SheetHeader>
        <div className="mt-4 grid gap-2">
          {FORMATS.map(([fmt, label]) => (
            <a
              key={fmt}
              href={exportUrl(fmt)}
              download
              className={cn(buttonVariants({ variant: "outline" }), "journal-utility justify-start")}
            >
              <Download className="size-4" />
              {label}
            </a>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
}
