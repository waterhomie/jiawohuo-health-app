import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { calendarMonth, shiftMonth, today } from "@/lib/time";
import { Sheet, SheetContent, SheetTitle } from "./ui/sheet";

const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

export function DatePicker({ label, value, max = today(), onChange, children }: {
  label: string;
  value: string;
  max?: string;
  onChange: (date: string) => void;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(value);
  const [months, setMonths] = useState(false);
  const focusedDay = useRef<HTMLButtonElement>(null);
  const { offset, days } = calendarMonth(cursor);
  const year = cursor.slice(0, 4);
  const month = Number(cursor.slice(5, 7));
  const now = today();
  const step = months ? 12 : 1;

  function select(date: string) {
    onChange(date);
    setOpen(false);
  }

  function browse(delta: number) {
    const next = shiftMonth(cursor, delta);
    setCursor(next > max ? max : next);
  }

  function move(event: KeyboardEvent<HTMLButtonElement>) {
    const delta = offsets[event.key];
    if (!delta) return;
    event.preventDefault();
    const date = new Date(cursor);
    date.setUTCDate(date.getUTCDate() + delta);
    const next = date.toISOString().slice(0, 10);
    if (next > max || next < "0001-01-01") return;
    setCursor(next);
    requestAnimationFrame(() => focusedDay.current?.focus());
  }

  return <>
    <button type="button" className="date-trigger" aria-haspopup="dialog" aria-expanded={open} aria-label={`${label}，${value}`}
      onClick={() => { setCursor(value > max ? max : value); setMonths(false); setOpen(true); }}>
      {children ?? value}<ChevronDown />
    </button>
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent side="bottom" className="journal-sheet calendar-sheet" showCloseButton={false} initialFocus={focusedDay}>
        <div className="calendar-title">
          <button type="button" onClick={() => setOpen(false)}>取消</button>
          <SheetTitle>{label}</SheetTitle>
          <button type="button" disabled={now > max} onClick={() => select(now)}>今天</button>
        </div>
        <div className="calendar-body">
          <div className="calendar-nav">
            <button type="button" aria-label={months ? "上一年" : "上个月"} disabled={year === "0001" && (months || month === 1)} onClick={() => browse(-step)}><ChevronLeft /></button>
            <button type="button" aria-expanded={months} onClick={() => setMonths(!months)}>
              <span aria-live="polite">{year} 年{!months && ` ${month} 月`}</span><ChevronDown />
            </button>
            <button type="button" aria-label={months ? "下一年" : "下个月"} disabled={months ? year === max.slice(0, 4) : cursor.slice(0, 7) === max.slice(0, 7)} onClick={() => browse(step)}><ChevronRight /></button>
          </div>
          {months ? <div className="calendar-months">
            {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => <button key={n} type="button"
              disabled={`${year}-${String(n).padStart(2, "0")}` > max.slice(0, 7)} aria-pressed={n === month}
              onClick={() => { browse(n - month); setMonths(false); requestAnimationFrame(() => focusedDay.current?.focus()); }}>{n} 月</button>)}
          </div> : <div className="calendar-days">
            {Array.from("一二三四五六日").map((d) => <span key={d} aria-hidden="true">{d}</span>)}
            {days.map((date, i) => <button key={date} type="button" data-date={date} aria-label={date}
              ref={date === cursor ? focusedDay : null} tabIndex={date === cursor ? 0 : -1}
              disabled={date > max} aria-current={date === now ? "date" : undefined} aria-pressed={date === value}
              style={i === 0 ? { gridColumnStart: offset + 1 } : undefined}
              onKeyDown={move} onClick={() => select(date)}>{i + 1}</button>)}
          </div>}
        </div>
      </SheetContent>
    </Sheet>
  </>;
}
