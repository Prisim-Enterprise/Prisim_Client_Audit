import { Aperture } from "lucide-react";
import { cn } from "../lib/utils";

export function Brand({ light = false, compact = false }: { light?: boolean; compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className={cn("flex h-8 w-8 items-center justify-center rounded-lg", light ? "bg-white/15 text-white" : "bg-accent-600 text-white")}>
        <Aperture aria-hidden="true" className="h-[18px] w-[18px]" strokeWidth={2.2} />
      </div>
      {!compact && (
        <div className={light ? "text-white" : "text-ink-950"}>
          <div className="text-[17px] font-semibold leading-5 tracking-tight">PRISIM</div>
          <div className={cn("text-[11px] leading-4", light ? "text-white/70" : "text-slate-500")}>
            Client Audit Portal
          </div>
        </div>
      )}
    </div>
  );
}
