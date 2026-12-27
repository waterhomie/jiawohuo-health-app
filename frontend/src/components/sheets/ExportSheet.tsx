import { Download } from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { exportUrl } from "../../api";

const FORMATS = [
  ["csv", "CSV", "在表格软件中查看和整理"],
  ["json", "JSON", "保留完整字段，便于程序读取"],
  ["md", "Markdown", "在笔记中查阅记录"],
] as const;

export function ExportSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return <Sheet open={open} onOpenChange={onOpenChange}>
    <SheetContent side="bottom" className="journal-sheet">
      <SheetHeader><SheetTitle>导出记录</SheetTitle></SheetHeader>
      <div className="journal-panel sheet-menu">
        {FORMATS.map(([fmt, label, hint]) => <a key={fmt} href={exportUrl(fmt)} download aria-label={`下载 ${label}`}>
          <span>{label}<small>{hint}</small></span><Download />
        </a>)}
      </div>
      <p className="sheet-hint">文件包含全部日期的健康记录和备注，不包含模型密钥。请妥善保管。</p>
    </SheetContent>
  </Sheet>;
}
