import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Bell,
  CheckCheck,
  ChevronDown,
  FileText,
  Globe,
  Headset,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  PanelLeft,
  Search,
  ShieldCheck,
  TriangleAlert,
  Users,
  X,
} from "lucide-react";
import { useState, type ComponentType } from "react";
import { Link, NavLink, Outlet, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { Brand } from "../Brand";
import { Button } from "../ui/Button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/DropdownMenu";
import { useAuth } from "../../context/AuthProvider";
import { queryKeys, useApi, useRealtime } from "../../lib/api/ApiProvider";
import { cn } from "../../lib/utils";

type Portal = "staff" | "client";

const staffNavigation = [
  { label: "Overview", path: "", icon: LayoutDashboard },
  { label: "Clients", path: "clients", icon: Users },
  { label: "Connections", path: "connections", icon: Link2 },
  { label: "Audits", path: "audits", icon: ShieldCheck },
  { label: "Reports", path: "reports", icon: FileText },
  { label: "Content", path: "content", icon: CheckCheck },
  { label: "Activity", path: "activity", icon: Activity },
];

const clientNavigation = [
  { label: "Overview", path: "", icon: LayoutDashboard },
  { label: "Approvals", path: "approvals", icon: CheckCheck },
  { label: "Ad accounts", path: "accounts", icon: Link2 },
  { label: "Campaigns", path: "campaigns", icon: BarChart3 },
  { label: "Audit findings", path: "audits", icon: ShieldCheck },
  { label: "Reports", path: "reports", icon: FileText },
];

/** Content waiting on this person: change requests for staff, approvals for clients. */
function useContentCount(portal: Portal, tenantId: string | undefined) {
  const api = useApi();
  useRealtime(["content_items"]);
  const staff = portal === "staff";
  const { data } = useQuery({
    queryKey: queryKeys.content(staff ? undefined : tenantId),
    queryFn: () => api.listContent(staff ? undefined : tenantId),
    enabled: staff || Boolean(tenantId),
  });
  return (data ?? []).filter((item) => item.status === (staff ? "changes_requested" : "in_review")).length;
}

function NavCount({ count }: { count: number }) {
  if (count === 0) return null;
  return <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-accent-600 px-1.5 text-[11px] font-semibold text-white">{count}<span className="sr-only"> waiting for you</span></span>;
}

type NavEntry = { label: string; path: string; icon: ComponentType<{ className?: string }> };
/** Pages grouped under "Dashboard" in the sidebar. */
const DASHBOARD_PATHS: Record<Portal, string[]> = { staff: ["", "activity"], client: ["", "campaigns"] };
const COLLAPSED_KEY = "prisim.sidebar.collapsed";

function readCollapsed() {
  try { return window.localStorage.getItem(COLLAPSED_KEY) === "1"; } catch { return false; }
}

const groupLabel = "px-2.5 pb-1.5 text-xs font-medium text-slate-500";
const navItem = "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-slate-600 transition-colors hover:bg-slate-200/50 hover:text-ink-950";

export function PortalLayout({ portal }: { portal: Portal }) {
  const { user, profile, memberships, setCurrentTenant, signOut, demo } = useAuth();
  const { tenantSlug } = useParams();
  const navigate = useNavigate();
  const api = useApi();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [dashboardOpen, setDashboardOpen] = useState(true);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [search, setSearch] = useState("");
  const [searching, setSearching] = useState(false);
  const currentMembership = memberships.find((membership) => membership.slug === tenantSlug) ?? null;
  const contentCount = useContentCount(portal, currentMembership?.tenant_id);
  const navigation: NavEntry[] = portal === "staff" ? staffNavigation : clientNavigation;
  const dashboardPages = navigation.filter((item) => DASHBOARD_PATHS[portal].includes(item.path));
  const menuPages = navigation.filter((item) => !DASHBOARD_PATHS[portal].includes(item.path));
  const tenants = useQuery({ queryKey: queryKeys.tenants, queryFn: () => api.listTenants(), enabled: portal === "staff" });
  const root = portal === "staff" ? "/admin" : `/app/${tenantSlug}`;
  const displayName = profile?.full_name?.trim() || user?.email?.split("@")[0] || "Account";
  const initials = displayName.slice(0, 1).toUpperCase();
  const activeMemberships = memberships.filter((item) => item.tenant_status === "active");

  const logOut = async () => {
    try {
      await signOut();
      navigate("/login", { replace: true });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "We couldn't sign you out.");
    }
  };

  const collapse = (value: boolean) => {
    setCollapsed(value);
    try { window.localStorage.setItem(COLLAPSED_KEY, value ? "1" : "0"); } catch { /* private mode: not remembered */ }
  };

  // Header search: the portal's pages, and for staff every client.
  const term = search.trim().toLowerCase();
  const pageOf = (item: NavEntry) => ({ id: `page-${item.path}`, label: item.label, hint: "Page", to: item.path ? `${root}/${item.path}` : root });
  const results = !term ? navigation.map(pageOf) : [
    ...navigation.filter((item) => item.label.toLowerCase().includes(term)).map(pageOf),
    ...(tenants.data ?? []).filter((tenant) => tenant.business_name.toLowerCase().includes(term)).map((tenant) => ({ id: `client-${tenant.id}`, label: tenant.business_name, hint: "Client", to: `/admin/clients/${tenant.id}` })),
  ].slice(0, 8);
  const go = (to: string) => {
    navigate(to);
    setSearch("");
    setSearching(false);
  };
  const waitingPath = `${root}/${portal === "staff" ? "content" : "approvals"}`;
  const waitingText = contentCount === 0
    ? "Nothing is waiting for you"
    : portal === "staff"
    ? `${contentCount} change ${contentCount === 1 ? "request" : "requests"} from clients`
    : `${contentCount} ${contentCount === 1 ? "item" : "items"} to approve`;

  const changeWorkspace = (tenantId: string) => {
    const membership = memberships.find((item) => item.tenant_id === tenantId);
    if (!membership) return;
    setCurrentTenant(tenantId);
    navigate(`/app/${membership.slug}`);
    setMobileOpen(false);
  };

  // Shared by the desktop sidebar and the mobile drawer.
  const sidebar = (label: string, onNavigate?: () => void) => (
    <>
      <nav aria-label={label} className="flex-1 overflow-y-auto px-3 py-4">
        {portal === "client" && currentMembership && (
          <div className="mb-5 rounded-lg border border-slate-200 bg-white px-3 py-2.5 shadow-card">
            <p className="truncate text-sm font-medium text-ink-950">{currentMembership.business_name}</p>
            <p className="mt-0.5 text-xs capitalize text-slate-500">{currentMembership.role} access</p>
          </div>
        )}
        <button type="button" aria-expanded={dashboardOpen} onClick={() => setDashboardOpen(!dashboardOpen)} className={cn(navItem, "w-full font-medium text-accent-700 hover:text-accent-700")}>
          <LayoutDashboard aria-hidden="true" className="h-4 w-4 shrink-0 text-accent-600" />
          Dashboard
          <ChevronDown aria-hidden="true" className={cn("ml-auto h-4 w-4 transition-transform", !dashboardOpen && "-rotate-90")} />
        </button>
        {dashboardOpen && (
          <div className="ml-[18px] mt-0.5 space-y-0.5 border-l border-slate-200 pl-2">
            {dashboardPages.map(({ label: name, path }) => (
              <NavLink
                key={name}
                end={!path}
                to={path ? `${root}/${path}` : root}
                onClick={onNavigate}
                className={({ isActive }) => cn(navItem, "py-1.5", isActive && "bg-slate-200/70 font-medium text-ink-950 hover:bg-slate-200/70")}
              >
                {name}
              </NavLink>
            ))}
          </div>
        )}
        <p className={cn(groupLabel, "mt-6")}>Menu</p>
        <div className="space-y-0.5">
          {menuPages.map(({ label: name, path, icon: Icon }) => (
            <NavLink
              key={name}
              to={`${root}/${path}`}
              onClick={onNavigate}
              className={({ isActive }) => cn(navItem, isActive && "bg-slate-200/70 font-medium text-ink-950 hover:bg-slate-200/70")}
            >
              {({ isActive }) => (
                <>
                  <Icon aria-hidden="true" className={cn("h-4 w-4 shrink-0", isActive ? "text-accent-600" : "text-slate-500")} />
                  {name}
                  {(path === "content" || path === "approvals") && <NavCount count={contentCount} />}
                </>
              )}
            </NavLink>
          ))}
        </div>
        <p className={cn(groupLabel, "mt-6")}>Support</p>
        <div className="space-y-0.5">
          <a href="mailto:support@prisim.in" className={navItem}>
            <Headset aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-500" /> Contact support
          </a>
          <a href="https://www.prisim.co.in" target="_blank" rel="noreferrer" className={navItem}>
            <Globe aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-500" /> PRISIM website
            <ArrowUpRight aria-hidden="true" className="ml-auto h-3.5 w-3.5 text-slate-400" />
          </a>
        </div>
      </nav>
      <div className="p-3">
        <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-card">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-50 text-sm font-semibold text-accent-700">
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-ink-950">{displayName}</p>
              <p className="truncate text-xs text-slate-500">{portal === "staff" ? "Platform administrator" : user?.email}</p>
            </div>
          </div>
          <p className="mt-3 text-[13px] leading-5 text-slate-600">{waitingText}</p>
          {contentCount > 0 && (
            <Link to={waitingPath} onClick={onNavigate} className="mt-2.5 flex min-h-9 w-full items-center justify-center rounded-lg bg-accent-600 px-3 text-sm font-medium text-white shadow-sm transition-colors hover:bg-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2">
              {portal === "staff" ? "Open change requests" : "Review now"}
            </Link>
          )}
          <Button variant="secondary" size="small" className="mt-2 w-full" onClick={() => void logOut()}>
            <LogOut aria-hidden="true" className="h-4 w-4" /> Sign out
          </Button>
        </div>
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-white">
      {demo && (
        <div role="status" className="sticky top-0 z-30 flex min-h-7 items-center justify-center gap-2 bg-amber-400 px-4 py-1 text-center text-xs font-semibold text-amber-950">
          <TriangleAlert aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
          DEMO MODE — synthetic data only, not real client results. Nothing is saved or sent.
        </div>
      )}
      <div className="lg:flex">
        <aside className={cn("sticky hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-surface", !collapsed && "lg:flex", demo ? "top-7 h-[calc(100vh-1.75rem)]" : "top-0 h-screen")}>
          <div className="flex h-16 shrink-0 items-center justify-between pl-5 pr-3">
            <Brand />
            <button type="button" aria-label="Hide sidebar" onClick={() => collapse(true)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-200/60 hover:text-ink-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500">
              <PanelLeft aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
          {sidebar("Primary navigation")}
        </aside>

        {mobileOpen && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <button type="button" aria-label="Close navigation" onClick={() => setMobileOpen(false)} className="absolute inset-0 bg-ink-950/40" />
            <aside className="relative flex h-full w-[min(84vw,300px)] flex-col border-r border-slate-200 bg-surface shadow-xl">
              <div className="flex h-16 shrink-0 items-center justify-between px-5">
                <Brand />
                <button type="button" aria-label="Close menu" onClick={() => setMobileOpen(false)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-200/60 hover:text-ink-950">
                  <X aria-hidden="true" className="h-5 w-5" />
                </button>
              </div>
              {sidebar("Mobile navigation", () => setMobileOpen(false))}
            </aside>
          </div>
        )}

        <div className="flex min-h-screen min-w-0 flex-1 flex-col">
          <header className={cn("sticky z-20 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6 lg:px-8", demo ? "top-7" : "top-0")}>
            <div className="flex min-w-0 items-center gap-2">
              <button type="button" aria-label="Open navigation" onClick={() => setMobileOpen(true)} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden">
                <Menu aria-hidden="true" className="h-5 w-5" />
              </button>
              {collapsed && (
                <button type="button" aria-label="Show sidebar" onClick={() => collapse(false)} className="hidden rounded-lg p-2 text-slate-600 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 lg:block">
                  <PanelLeft aria-hidden="true" className="h-4 w-4" />
                </button>
              )}
              <div
                className="relative hidden md:block"
                onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setSearching(false); }}
                onKeyDown={(event) => { if (event.key === "Escape") setSearching(false); }}
              >
                <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  aria-label={portal === "staff" ? "Search pages and clients" : "Search pages"}
                  placeholder="Search"
                  value={search}
                  onChange={(event) => { setSearch(event.target.value); setSearching(true); }}
                  onFocus={() => setSearching(true)}
                  onKeyDown={(event) => { if (event.key === "Enter" && results[0]) go(results[0].to); }}
                  className="h-9 w-56 rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-ink-950 shadow-sm outline-none placeholder:text-slate-400 focus:border-accent-500 focus:ring-2 focus:ring-accent-100 xl:w-72"
                />
                {searching && (
                  <div className="absolute left-0 top-11 z-30 w-72 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
                    {results.length === 0 ? <p className="px-3 py-2.5 text-sm text-slate-500">Nothing matches “{search.trim()}”.</p> : results.map((result) => (
                      <button key={result.id} type="button" onClick={() => go(result.to)} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm text-ink-950 hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none">
                        <span className="truncate">{result.label}</span>
                        <span className="shrink-0 text-xs text-slate-500">{result.hint}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <p className="flex min-w-0 items-center gap-2 text-sm md:hidden">
                <span className="hidden text-slate-500 sm:inline">{portal === "staff" ? "PRISIM" : "Client portal"}</span>
                <span aria-hidden="true" className="hidden text-slate-300 sm:inline">/</span>
                <span className="truncate font-medium text-ink-950">
                  {portal === "staff" ? "Staff portal" : currentMembership?.business_name ?? "Workspace"}
                </span>
              </p>
            </div>
            <div className="flex items-center gap-2 sm:gap-3">
              {portal === "client" && activeMemberships.length > 1 && (
                <div className="relative">
                  <label htmlFor="workspace-switcher" className="sr-only">Switch workspace</label>
                  <select
                    id="workspace-switcher"
                    value={currentMembership?.tenant_id ?? ""}
                    onChange={(event) => changeWorkspace(event.target.value)}
                    className="h-9 max-w-[170px] appearance-none rounded-lg border border-slate-200 bg-white pl-3 pr-8 text-sm font-medium text-ink-900 shadow-sm outline-none focus:border-accent-500 focus:ring-2 focus:ring-accent-100 sm:max-w-[220px]"
                  >
                    {activeMemberships.map((item) => (
                      <option key={item.tenant_id} value={item.tenant_id}>{item.business_name}</option>
                    ))}
                  </select>
                  <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                </div>
              )}
              {portal === "staff" && (
                <span className="hidden items-center gap-1.5 rounded-md bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/15 sm:inline-flex">
                  <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5" /> {demo ? "Demo staff session" : "MFA verified"}
                </span>
              )}
              <Link to={waitingPath} aria-label={`Notifications: ${waitingText.toLowerCase()}`} className="relative rounded-lg p-2 text-slate-600 hover:bg-slate-100 hover:text-ink-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500">
                <Bell aria-hidden="true" className="h-[18px] w-[18px]" />
                {contentCount > 0 && <span aria-hidden="true" className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent-600 px-1 text-[10px] font-semibold text-white ring-2 ring-white">{contentCount}</span>}
              </Link>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Open account menu"
                    className="flex items-center gap-2 rounded-lg py-1 pl-1 pr-1.5 outline-none hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-accent-500"
                  >
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent-600 text-xs font-semibold text-white">{initials}</span>
                    <span className="hidden max-w-40 truncate text-sm font-medium text-ink-950 md:block">{displayName}</span>
                    <ChevronDown aria-hidden="true" className="hidden h-4 w-4 text-slate-500 md:block" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel>
                    <span className="block font-medium text-ink-950">{displayName}</span>
                    <span className="mt-1 block max-w-56 truncate font-normal">{user?.email}</span>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => void logOut()}>
                    <LogOut aria-hidden="true" className="h-4 w-4" /> Sign out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>

          <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
            <Outlet />
          </main>
          <footer className="flex flex-col gap-2 border-t border-slate-200 px-4 py-4 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
            <span>
              PRISIM Client Audit Portal ·{" "}
              <Link to="/privacy-policy" className="font-medium text-slate-600 hover:text-accent-700">Privacy Policy</Link>
              {" · "}
              <Link to="/terms-of-service" className="font-medium text-slate-600 hover:text-accent-700">Terms of Service</Link>
            </span>
            <a href="https://www.prisim.co.in" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-ink-950">
              Powered by PRISIM <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
            </a>
          </footer>
        </div>
      </div>
    </div>
  );
}
