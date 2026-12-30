import { ArrowUpRight } from "lucide-react";
import type { PropsWithChildren } from "react";
import { Link } from "react-router-dom";
import { Brand } from "../Brand";

export function AuthShell({ children, eyebrow = "A clearer view of performance" }: PropsWithChildren<{ eyebrow?: string }>) {
  return (
    <main className="min-h-screen bg-white lg:grid lg:grid-cols-[minmax(380px,0.92fr)_1.08fr]">
      <aside className="hidden min-h-screen flex-col justify-between border-r border-slate-200 bg-surface px-12 py-10 lg:flex xl:px-16">
        <Brand />
        <div className="max-w-lg pb-8">
          <p className="mb-5 inline-flex rounded-md bg-accent-50 px-2 py-1 text-xs font-medium text-accent-700 ring-1 ring-inset ring-accent-600/15">{eyebrow}</p>
          <h1 className="text-4xl font-semibold leading-[1.15] tracking-tight text-ink-950">
            Better decisions start with a better view.
          </h1>
          <p className="mt-5 max-w-md text-base leading-7 text-slate-600">
            One considered workspace for advertising performance, account health, and actionable audits.
          </p>
          <div className="mt-8 max-w-sm overflow-hidden rounded-xl border border-slate-200 bg-white shadow-card">
            <p className="border-b border-slate-200 px-4 py-3 text-sm font-semibold text-ink-950">Inside the portal</p>
            <ul className="divide-y divide-slate-200">
              {INSIDE.map((entry) => (
                <li key={entry.kind} className="px-4 py-3">
                  <p className="flex items-center gap-2">
                    <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${entry.dot}`} />
                    <span className="text-sm font-medium text-ink-950">{entry.kind}</span>
                    <span className="rounded-md bg-slate-50 px-1.5 py-0.5 text-xs font-medium text-slate-600 ring-1 ring-inset ring-slate-500/15">{entry.tag}</span>
                  </p>
                  <p className="mt-1.5 text-[13px] leading-5 text-slate-600">{entry.text}</p>
                </li>
              ))}
            </ul>
          </div>
          <a
            href="https://www.prisim.co.in"
            target="_blank"
            rel="noreferrer"
            className="mt-8 inline-flex items-center gap-1.5 text-sm font-medium text-accent-700 transition hover:text-accent-800"
          >
            Discover PRISIM <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
          </a>
        </div>
        <p className="text-xs text-slate-500">© {new Date().getFullYear()} PRISIM. All rights reserved.</p>
      </aside>
      <section className="flex min-h-screen flex-col px-5 py-7 sm:px-10 lg:px-14 xl:px-20">
        <div className="lg:hidden">
          <Brand />
        </div>
        <div className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-[430px]">{children}</div>
        </div>
        <p className="text-center text-xs text-slate-500 lg:text-right">
          Secure access for PRISIM teams and clients ·{" "}
          <Link to="/privacy-policy" className="font-medium text-slate-600 hover:text-accent-700">Privacy Policy</Link>
          {" · "}
          <Link to="/terms-of-service" className="font-medium text-slate-600 hover:text-accent-700">Terms of Service</Link>
        </p>
      </section>
    </main>
  );
}

/** What a signed-in user finds, shown the way the portal's own updates list looks. */
const INSIDE = [
  { kind: "Audits", tag: "Reviewed by PRISIM", dot: "bg-accent-600", text: "Scores and findings for Google Ads and Meta Ads, each reported on its own." },
  { kind: "Content", tag: "Your approval", dot: "bg-violet-500", text: "Reels, posts and writing wait for a yes before they go live." },
  { kind: "Campaigns", tag: "Synced daily", dot: "bg-amber-500", text: "Spend and results for every campaign, for complete days only." },
  { kind: "Reports", tag: "PDF", dot: "bg-emerald-500", text: "Every published audit as a report to download." },
];
