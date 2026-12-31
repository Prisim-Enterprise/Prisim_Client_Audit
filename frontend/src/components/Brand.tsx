/** PRISIM logo lockup. The artwork is dark, so place it on a light background. */
export function Brand() {
  return (
    <div className="flex items-center gap-2.5">
      <img src="/brand/prisim-mark.png" alt="" width={189} height={256} className="h-9 w-auto shrink-0" />
      <div>
        <img src="/brand/prisim-wordmark.png" alt="PRISIM" width={413} height={72} className="h-[13px] w-auto" />
        <div className="mt-1 text-[11px] leading-4 text-slate-500">Client Audit Portal</div>
      </div>
    </div>
  );
}
