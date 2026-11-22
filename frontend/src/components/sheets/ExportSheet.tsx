import { Download } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { exportUrl } from "../../api";

const FORMATS = [
  ["csv", "CSV（表格工具打开）"],
  ["json", "JSON（程序再读取）"],
  ["md", "Markdown（人直接看）"],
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
      <SheetContent side="bottom" className="mx-auto max-w-[430px] rounded-t-2xl px-4 pb-8">
        <SheetHeader className="px-0">
          <SheetTitle>导出记录</SheetTitle>
          <SheetDescription>选择导出格式。</SheetDescription>
        </SheetHeader>
        <div className="mt-4 grid gap-2">
          {FORMATS.map(([fmt, label]) => (
            <a
              key={fmt}
              href={exportUrl(fmt)}
              download
              className={cn(buttonVariants({ variant: "outline" }), "justify-start")}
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
