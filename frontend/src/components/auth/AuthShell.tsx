import { ArrowUpRight, BarChart3, CheckCircle2, ShieldCheck } from "lucide-react";
import type { PropsWithChildren, ReactNode } from "react";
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
          <div className="mt-8 grid max-w-sm gap-2.5">
            <Feature icon={<BarChart3 />} title="Performance, in context" />
            <Feature icon={<ShieldCheck />} title="Your data stays yours" />
            <Feature icon={<CheckCircle2 />} title="Audits built for action" />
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

function Feature({ icon, title }: { icon: ReactNode; title: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm font-medium text-ink-900 shadow-card">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-50 text-accent-700 [&>svg]:h-4 [&>svg]:w-4">
        {icon}
      </span>
      {title}
    </div>
  );
}
