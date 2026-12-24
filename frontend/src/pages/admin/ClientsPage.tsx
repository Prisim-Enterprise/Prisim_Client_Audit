import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, Building2, Plus } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { z } from "zod";
import { FilterSelect, linkButton, MetricRow, MetricTile, plural, SearchInput, TableCard } from "../../components/dashboard/Dashboard";
import { StatusBadge, statusLabel } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../../components/ui/Dialog";
import { Field } from "../../components/ui/Field";
import { Input } from "../../components/ui/Input";
import { EmptyState, PageHeader, QueryView } from "../../components/ui/States";
import { formatDate, slugify } from "../../lib/analytics";
import { queryKeys, useApi } from "../../lib/api/ApiProvider";
import { errorMessage } from "../../lib/api/errors";
import type { AuditRun, TenantInput } from "../../lib/api/types";
import { RunScore } from "../../features/audits/AuditComponents";

const optional = (schema: z.ZodString) => z.union([schema, z.literal("")]).transform((value) => (value === "" ? null : value));

export const tenantSchema = z.object({
  business_name: z.string().trim().min(1, "Enter the business name.").max(200),
  slug: z
    .string()
    .trim()
    .min(2, "Use at least 2 characters.")
    .max(63)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers and single hyphens."),
  email: optional(z.string().trim().email("Enter a valid email address.").max(254)),
  industry: optional(z.string().trim().max(120)),
  website: optional(z.string().trim().max(300).regex(/^https?:\/\/\S+$/, "Start with https://")),
  primary_contact_name: optional(z.string().trim().max(160)),
});

type TenantFormInput = z.input<typeof tenantSchema>;

const DAY = 86_400_000;

export function ClientsPage() {
  const api = useApi();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [industry, setIndustry] = useState("all");
  const tenants = useQuery({ queryKey: queryKeys.tenants, queryFn: () => api.listTenants() });
  const runs = useQuery({ queryKey: queryKeys.auditRuns(), queryFn: () => api.listAuditRuns() });
  // Latest published audit per client. Scores are shown per platform; an
  // unscored audit reads "Not scored", never 0.
  const latestRun = new Map<string, AuditRun>();
  for (const run of runs.data ?? []) {
    if (run.status === "published" && !latestRun.has(run.tenant_id)) latestRun.set(run.tenant_id, run);
  }
  const all = tenants.data ?? [];
  const now = Date.now();
  // Clients on the books at the end of each of the last twelve weeks.
  const growth = Array.from({ length: 12 }, (_, index) => all.filter((tenant) => new Date(tenant.created_at).getTime() <= now - (11 - index) * 7 * DAY).length);
  const added = all.filter((tenant) => now - new Date(tenant.created_at).getTime() < 30 * DAY).length;
  const active = all.filter((tenant) => tenant.status === "active").length;
  const audited = all.filter((tenant) => latestRun.has(tenant.id)).length;
  const industries = [...new Set(all.map((tenant) => tenant.industry).filter((value): value is string => Boolean(value)))].sort();
  const query = search.trim().toLowerCase();
  const filtered = all
    .filter((tenant) => status === "all" || tenant.status === status)
    .filter((tenant) => industry === "all" || tenant.industry === industry)
    .filter((tenant) => !query || `${tenant.business_name} ${tenant.slug}`.toLowerCase().includes(query));

  return (
    <div className="space-y-5">
      <PageHeader title="Client organizations" description="Every client is an isolated tenant: their users only ever see their own data." actions={<CreateClientButton />} />
      <MetricRow label="Client figures">
        <MetricTile label="Clients" value={tenants.isLoading ? "–" : all.length} trend={{ label: `${added > 0 ? "+" : ""}${added} in 30 days`, direction: added > 0 ? "up" : "flat", good: added > 0 ? true : undefined }} series={growth} />
        <MetricTile label="Active" value={tenants.isLoading ? "–" : active} detail={all.length - active > 0 ? `${all.length - active} inactive or suspended` : "All clients are active"} />
        <MetricTile label="With a published audit" value={tenants.isLoading || runs.isLoading ? "–" : audited} detail={all.length - audited > 0 ? `${all.length - audited} still waiting for their first` : "Every client has one"} />
      </MetricRow>
      <TableCard
        title="Clients"
        toolbar={<>
          <SearchInput label="Search clients" value={search} onChange={setSearch} />
          <FilterSelect label="Status" value={status} onChange={setStatus} options={[{ value: "all", label: "All" }, ...["active", "inactive", "suspended"].map((value) => ({ value, label: statusLabel(value) }))]} />
          <FilterSelect label="Industry" value={industry} onChange={setIndustry} options={[{ value: "all", label: "All" }, ...industries.map((value) => ({ value, label: value }))]} />
        </>}
        footer={<span>{filtered.length === all.length ? plural(all.length, "client") : `${filtered.length} of ${plural(all.length, "client")}`}</span>}
      >
        <QueryView query={tenants} empty={<EmptyState icon={<Building2 />} title="No clients yet" description="Create the first client organization to start onboarding." action={<CreateClientButton />} />}>
          {() => {
            if (filtered.length === 0) return <EmptyState title="No matching clients" description="Change the search or the filters." />;
            return (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-600">
                    <tr>
                      <th scope="col" className="px-5 py-3 font-medium">Client</th>
                      <th scope="col" className="px-3 py-3 font-medium">Industry</th>
                      <th scope="col" className="px-3 py-3 font-medium">Status</th>
                      <th scope="col" className="px-3 py-3 text-right font-medium">Latest score</th>
                      <th scope="col" className="px-3 py-3 font-medium">Created</th>
                      <th scope="col" className="px-5 py-3"><span className="sr-only">Open</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filtered.map((tenant) => (
                      <tr key={tenant.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3">
                          <Link to={`/admin/clients/${tenant.id}`} className="font-medium text-ink-950 hover:text-accent-700">{tenant.business_name}</Link>
                          <p className="text-xs text-slate-500">{tenant.slug}</p>
                        </td>
                        <td className="px-3 py-3 text-slate-600">{tenant.industry ?? "–"}</td>
                        <td className="px-3 py-3"><StatusBadge status={tenant.status} /></td>
                        <td className="px-3 py-3 text-right font-semibold tabular-nums">{latestRun.has(tenant.id) ? <RunScore run={latestRun.get(tenant.id)!} /> : "–"}</td>
                        <td className="px-3 py-3 text-slate-600">{formatDate(tenant.created_at)}</td>
                        <td className="px-5 py-3 text-right">
                          <Link to={`/admin/clients/${tenant.id}`} aria-label={`Manage ${tenant.business_name}`} className={linkButton}>Manage <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" /></Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          }}
        </QueryView>
      </TableCard>
    </div>
  );
}

function CreateClientButton() {
  const api = useApi();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [slugEdited, setSlugEdited] = useState(false);
  const form = useForm<TenantFormInput, unknown, TenantInput>({
    resolver: zodResolver(tenantSchema),
    defaultValues: { business_name: "", slug: "", email: "", industry: "", website: "", primary_contact_name: "" },
  });
  const create = useMutation({
    mutationFn: (values: TenantInput) => api.createTenant(values),
    onSuccess: (tenant) => {
      toast.success(`${tenant.business_name} created`);
      void queryClient.invalidateQueries({ queryKey: queryKeys.tenants });
      void queryClient.invalidateQueries({ queryKey: queryKeys.overview });
      setOpen(false);
      form.reset();
      navigate(`/admin/clients/${tenant.id}?tab=team`);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const errors = form.formState.errors;
  const nameField = form.register("business_name");
  return (
    <>
      <Button onClick={() => setOpen(true)}><Plus aria-hidden="true" className="h-4 w-4" /> New client</Button>
      <Dialog open={open} onOpenChange={(next) => !create.isPending && setOpen(next)}>
        <DialogContent className="max-w-xl">
          <DialogTitle>New client organization</DialogTitle>
          <DialogDescription>
            After creating the client, add its owner account from the Users tab. Contact details are handled under the{" "}
            <Link to="/privacy-policy" target="_blank" className="font-medium text-accent-700 hover:underline">Privacy Policy</Link>.
          </DialogDescription>
          <form className="mt-5 grid gap-4 sm:grid-cols-2" noValidate onSubmit={form.handleSubmit((values) => create.mutate(values))}>
            <div className="sm:col-span-2">
              <Field label="Business name" htmlFor="client-name" error={errors.business_name?.message}>
                <Input
                  id="client-name"
                  {...nameField}
                  onChange={(event) => {
                    void nameField.onChange(event);
                    if (!slugEdited) form.setValue("slug", slugify(event.target.value), { shouldValidate: form.formState.isSubmitted });
                  }}
                />
              </Field>
            </div>
            <Field label="Workspace slug" htmlFor="client-slug" error={errors.slug?.message} hint="Used in the client's portal address.">
              <Input id="client-slug" {...form.register("slug", { onChange: () => setSlugEdited(true) })} />
            </Field>
            <Field label="Industry" htmlFor="client-industry" error={errors.industry?.message}>
              <Input id="client-industry" {...form.register("industry")} />
            </Field>
            <Field label="Primary contact" htmlFor="client-contact" error={errors.primary_contact_name?.message}>
              <Input id="client-contact" {...form.register("primary_contact_name")} />
            </Field>
            <Field label="Contact email" htmlFor="client-email" error={errors.email?.message}>
              <Input id="client-email" type="email" {...form.register("email")} />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Website" htmlFor="client-website" error={errors.website?.message}>
                <Input id="client-website" placeholder="https://" {...form.register("website")} />
              </Field>
            </div>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button type="button" variant="secondary" onClick={() => setOpen(false)} disabled={create.isPending}>Cancel</Button>
              <Button type="submit" loading={create.isPending}>Create client</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
