import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useListManagedUsers,
  getListManagedUsersQueryKey,
  getGetPermissionsQueryKey,
  createManagedUser,
  updateManagedUserRole,
  resetManagedUserPassword,
} from "@workspace/api-client-react";
import type { ManagedUser, ManagedUserPage, AccountInput, PasswordInput } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { AlertTriangle, Copy, KeyRound, RefreshCw, Search, ShieldCheck, ShieldOff, UserPlus, Users, Grid3x3, Building2 } from "lucide-react";
import { rootApi, send } from "@/lib/erpApi";
import { DEMO_MODE } from "@/lib/demo";

const PAGE_SIZE = 25;
const HANDOFF_MS = 2 * 60 * 1000;
const USERNAME_RE = /^[a-zA-Z0-9_-]+$/;

function errorMessage(err: unknown): string {
  if (err && typeof err === "object") {
    const data = (err as { data?: unknown }).data;
    if (data && typeof data === "object") {
      const e = (data as Record<string, unknown>).error ?? (data as Record<string, unknown>).message;
      if (typeof e === "string" && e.trim()) return e.trim();
    }
    if (typeof data === "string" && data.trim()) return data.trim().slice(0, 300);
    const status = (err as { status?: number }).status;
    if (status === 502 || status === 503 || status === 504) return "The account service is not responding. Try again shortly.";
    const m = (err as { message?: unknown }).message;
    if (typeof m === "string" && m) return m;
  }
  return "Something went wrong. Please try again.";
}

function displayName(u: ManagedUser): string {
  return u.username || u.emails[0] || u.id;
}

type PwMode = "generate" | "manual";
type FormTarget = { kind: "create" } | { kind: "reset"; user: ManagedUser };
type Handoff = { title: string; username: string; password: string };
type RoleCatalog = { roles: { id: string; label: string }[]; departments: { key: string; label: string; kinds: string[]; roles: string[] }[] };
type UserRoleRow = { clerkUserId: string; roles: string[]; stationId: string };
type StationRow = { id: string; name: string; kind: string };

// One checkbox per department. Packing and Gate share the warehouse role, so they are one box that sets that one role.
function departmentBoxes(cat: RoleCatalog | undefined): { role: string; label: string }[] {
  const out: { role: string; labels: string[] }[] = [];
  for (const d of cat?.departments ?? []) for (const r of d.roles) {
    const hit = out.find((o) => o.role === r);
    if (hit) hit.labels.push(d.label); else out.push({ role: r, labels: [d.label] });
  }
  return out.map((o) => ({ role: o.role, label: o.labels.join(" and ") }));
}
// The roles that are not a department's, as plain checkboxes. "admin" is left out: administrator access is the Role button, not this list.
function otherRoles(cat: RoleCatalog | undefined, held: string[]): { id: string; label: string }[] {
  const inDept = new Set(departmentBoxes(cat).map((b) => b.role));
  return (cat?.roles ?? []).filter((r) => !inDept.has(r.id) && (r.id !== "admin" || held.includes("admin")));
}
function chipsFor(cat: RoleCatalog | undefined, roles: string[]): string[] {
  const boxes = departmentBoxes(cat);
  return roles.map((r) => boxes.find((b) => b.role === r)?.label ?? cat?.roles.find((x) => x.id === r)?.label ?? r);
}
const saveRoles = (userId: string, roles: string[], stationId: string) =>
  rootApi("/admin/users/" + encodeURIComponent(userId) + "/roles", send("PUT", { roles, stationId }));

export default function UserManagement() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => { setSearch(searchInput.trim()); setOffset(0); }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const params = { search: search || undefined, offset, limit: PAGE_SIZE };
  const list = useListManagedUsers(params, {
    query: { queryKey: getListManagedUsersQueryKey(params), refetchOnWindowFocus: true, placeholderData: (p: ManagedUserPage | undefined) => p },
  });

  const [formTarget, setFormTarget] = useState<FormTarget | null>(null);
  const [roleTarget, setRoleTarget] = useState<ManagedUser | null>(null);
  const [pinTarget, setPinTarget] = useState<ManagedUser | null>(null);
  const [deptTarget, setDeptTarget] = useState<ManagedUser | null>(null);
  const [handoff, setHandoff] = useState<Handoff | null>(null);

  // Departments and roles. Read on the side so a failure here never hides the account list.
  const catalog = useQuery({ queryKey: ["admin-roles"], queryFn: () => rootApi<RoleCatalog>("/admin/roles"), staleTime: 5 * 60 * 1000 });
  const userRoles = useQuery({ queryKey: ["admin-user-roles"], queryFn: () => rootApi<{ users: UserRoleRow[] }>("/admin/user-roles") });
  const rolesOf = (id: string) => userRoles.data?.users.find((r) => r.clerkUserId === id)?.roles ?? [];

  const refreshAll = useCallback(async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: getListManagedUsersQueryKey() }),
      qc.invalidateQueries({ queryKey: getGetPermissionsQueryKey() }),
      qc.invalidateQueries({ queryKey: ["admin-user-roles"] }),
    ]);
  }, [qc]);

  // Handoff lifetime: clear on timeout, tab hidden, unmount.
  useEffect(() => {
    if (!handoff) return;
    const t = setTimeout(() => setHandoff(null), HANDOFF_MS);
    const onVis = () => { if (document.visibilityState === "hidden") setHandoff(null); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearTimeout(t); document.removeEventListener("visibilitychange", onVis); };
  }, [handoff]);
  useEffect(() => () => setHandoff(null), []);

  const data = list.data;
  const users = data?.users ?? [];
  const total = data?.total ?? 0;
  const from = total === 0 ? 0 : offset + 1;
  const to = Math.min(offset + users.length, total);

  return (
    <div className="space-y-4" data-testid="page-user-management">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">User Management</h1>
          <p className="text-sm text-muted-foreground">Create staff accounts, reset passwords and manage admin access.</p>
        </div>
        <Button onClick={() => { setHandoff(null); setFormTarget({ kind: "create" }); }} data-testid="button-create-user">
          <UserPlus className="mr-1.5 h-4 w-4" /> New standard user
        </Button>
      </div>

      {DEMO_MODE && (
        <div className="rounded-md border border-amber-500/40 bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200" data-testid="status-demo-users">
          This is the demo, so there are no sign-in accounts to edit here. The Switch department screen on a tablet shows sample people, who all use the PIN 1234.
        </div>
      )}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0 pb-3">
          <CardTitle className="flex items-center gap-2 text-base"><Users className="h-4 w-4 text-primary" /> Accounts
            {data && <span className="text-xs font-normal text-muted-foreground">({total})</span>}
          </CardTitle>
          <div className="flex w-full gap-2 sm:w-auto">
            <div className="relative flex-1 sm:w-72">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" aria-label="Search users" placeholder="Search username or email" value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)} maxLength={200} className="h-9 pl-8" data-testid="input-search-users" />
            </div>
            <Button variant="outline" size="sm" className="h-9" onClick={() => { void refreshAll(); }} disabled={list.isFetching}
              aria-label="Refresh accounts" data-testid="button-refresh-users">
              <RefreshCw className={`h-4 w-4 ${list.isFetching ? "animate-spin" : ""}`} />
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {list.isLoading ? (
            <div className="space-y-2 p-4">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
          ) : list.isError && !data ? (
            <div className="flex flex-col items-center gap-3 px-4 py-10 text-center" data-testid="status-users-error">
              <AlertTriangle className="h-6 w-6 text-destructive" />
              <p className="text-sm font-medium">Could not load accounts</p>
              <p className="max-w-md text-xs text-muted-foreground">{errorMessage(list.error)}</p>
              <Button size="sm" variant="outline" onClick={() => list.refetch()} data-testid="button-retry-users">Retry</Button>
            </div>
          ) : users.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-4 py-12 text-center" data-testid="status-users-empty">
              <Users className="h-6 w-6 text-muted-foreground" />
              <p className="text-sm font-medium">{search ? `No accounts match "${search}"` : "No accounts yet"}</p>
              <p className="text-xs text-muted-foreground">{search ? "Try a different username or email." : "Create the first standard user to get started."}</p>
            </div>
          ) : (
            <>
              {list.isError && (
                <div className="flex items-center gap-2 border-b bg-destructive/10 px-4 py-2 text-xs text-destructive">
                  <AlertTriangle className="h-3.5 w-3.5" /> Refresh failed: {errorMessage(list.error)}
                </div>
              )}
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted/60 text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2 font-medium">User</th>
                      <th className="hidden px-4 py-2 font-medium md:table-cell">Email</th>
                      <th className="px-4 py-2 font-medium">Role</th>
                      <th className="hidden px-4 py-2 font-medium sm:table-cell">Departments and roles</th>
                      <th className="hidden px-4 py-2 font-medium sm:table-cell">Tablet PIN</th>
                      <th className="px-4 py-2 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className={list.isFetching ? "opacity-70 transition-opacity" : "transition-opacity"}>
                    {users.map((u) => (
                      <tr key={u.id} className="border-t hover:bg-muted/30" data-testid={`row-user-${u.id}`}>
                        <td className="px-4 py-2">
                          <div className="font-medium">{u.username ?? <span className="text-muted-foreground">No username</span>}</div>
                          <div className="font-mono text-[11px] text-muted-foreground md:hidden">{u.emails[0] ?? "no email"}</div>
                        </td>
                        <td className="hidden px-4 py-2 md:table-cell">
                          {u.emails.length ? <span className="break-all">{u.emails.join(", ")}</span>
                            : <span className="text-xs text-muted-foreground">none</span>}
                        </td>
                        <td className="px-4 py-2">
                          {u.isAdmin
                            ? <Badge className="bg-primary text-primary-foreground" data-testid={`status-role-${u.id}`}>Admin</Badge>
                            : <Badge variant="secondary" data-testid={`status-role-${u.id}`}>{u.role === "admin" ? "Admin (inactive)" : "Standard"}</Badge>}
                        </td>
                        <td className="hidden px-4 py-2 sm:table-cell">
                          {rolesOf(u.id).length
                            ? <div className="flex flex-wrap gap-1" data-testid={`chips-roles-${u.id}`}>{chipsFor(catalog.data, rolesOf(u.id)).map((c) => <Badge key={c} variant="outline" className="font-normal">{c}</Badge>)}</div>
                            : <span className="text-xs text-muted-foreground" data-testid={`chips-roles-${u.id}`}>None</span>}
                        </td>
                        <td className="hidden px-4 py-2 sm:table-cell">
                          {u.hasPin ? <Badge variant="secondary" data-testid={`status-pin-${u.id}`}>PIN set</Badge> : <span className="text-xs text-muted-foreground" data-testid={`status-pin-${u.id}`}>Not set</span>}
                        </td>
                        <td className="px-4 py-2">
                          <div className="flex justify-end gap-1.5">
                            <Button size="sm" variant="outline" className="h-8" onClick={() => { setHandoff(null); setFormTarget({ kind: "reset", user: u }); }}
                              data-testid={`button-reset-password-${u.id}`}>
                              <KeyRound className="h-3.5 w-3.5 sm:mr-1" /><span className="hidden sm:inline">Reset</span>
                            </Button>
                            <Button size="sm" variant="outline" className="h-8" onClick={() => setDeptTarget(u)} data-testid={`button-departments-${u.id}`}>
                              <Building2 className="h-3.5 w-3.5 sm:mr-1" /><span className="hidden sm:inline">Departments</span>
                            </Button>
                            <Button size="sm" variant="outline" className="h-8" onClick={() => setPinTarget(u)} data-testid={`button-set-pin-${u.id}`}>
                              <Grid3x3 className="h-3.5 w-3.5 sm:mr-1" /><span className="hidden sm:inline">{u.hasPin ? "Change PIN" : "Set PIN"}</span>
                            </Button>
                            <Button size="sm" variant="outline" className="h-8" onClick={() => setRoleTarget(u)} data-testid={`button-change-role-${u.id}`}>
                              {u.isAdmin ? <ShieldOff className="h-3.5 w-3.5 sm:mr-1" /> : <ShieldCheck className="h-3.5 w-3.5 sm:mr-1" />}
                              <span className="hidden sm:inline">Role</span>
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between border-t px-4 py-2 text-xs text-muted-foreground">
                <span data-testid="text-pagination">{from}–{to} of {total}</span>
                <div className="flex gap-1.5">
                  <Button size="sm" variant="outline" className="h-7" disabled={offset === 0 || list.isFetching}
                    onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))} data-testid="button-prev-page">Previous</Button>
                  <Button size="sm" variant="outline" className="h-7" disabled={offset + PAGE_SIZE >= total || list.isFetching}
                    onClick={() => setOffset(offset + PAGE_SIZE)} data-testid="button-next-page">Next</Button>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {formTarget && (
        <PasswordFormDialog
          target={formTarget}
          onClose={() => setFormTarget(null)}
          catalog={catalog.data}
          onDone={async (h, label) => {
            setFormTarget(null);
            await refreshAll();
            toast({ title: label });
            if (h && document.visibilityState === "visible") setHandoff(h);
          }}
        />
      )}

      {roleTarget && (
        <RoleDialog
          user={roleTarget}
          onClose={() => setRoleTarget(null)}
          onDone={async (u) => {
            setRoleTarget(null);
            await refreshAll();
            toast({ title: `${displayName(u)} is now ${u.isAdmin ? "an admin" : "a standard user"}` });
          }}
        />
      )}

      {deptTarget && (
        <DepartmentsDialog
          user={deptTarget}
          catalog={catalog.data}
          onClose={() => setDeptTarget(null)}
          onDone={async (label) => { setDeptTarget(null); await refreshAll(); toast({ title: label }); }}
        />
      )}

      {pinTarget && (
        <PinDialog
          user={pinTarget}
          onClose={() => setPinTarget(null)}
          onDone={async (label) => { setPinTarget(null); await refreshAll(); toast({ title: label }); }}
        />
      )}

      <Dialog open={!!handoff} onOpenChange={(o) => { if (!o) setHandoff(null); }}>
        <DialogContent className="sm:max-w-md" data-testid="dialog-password-handoff">
          {handoff && <HandoffBody handoff={handoff} onDismiss={() => setHandoff(null)} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function HandoffBody({ handoff, onDismiss }: { handoff: Handoff; onDismiss: () => void }) {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(handoff.password); setCopied(true); setCopyFailed(false); }
    catch { setCopyFailed(true); }
  };
  return (
    <>
      <DialogHeader>
        <DialogTitle>{handoff.title}</DialogTitle>
        <DialogDescription>
          Give this password to <strong>{handoff.username}</strong> now. It will not be shown again and disappears after 2 minutes or when you leave this tab.
        </DialogDescription>
      </DialogHeader>
      <div className="flex items-center gap-2 rounded-md border bg-muted/50 p-2">
        <code className="flex-1 select-all break-all font-mono text-sm" data-testid="text-generated-password">{handoff.password}</code>
        <Button size="sm" variant="outline" onClick={copy} data-testid="button-copy-password">
          <Copy className="mr-1 h-3.5 w-3.5" />{copied ? "Copied" : "Copy"}
        </Button>
      </div>
      {copyFailed && <p className="text-xs text-destructive" role="alert">Clipboard unavailable. Select the password and copy it manually.</p>}
      <DialogFooter>
        <Button onClick={onDismiss} data-testid="button-dismiss-password">Done, dismiss</Button>
      </DialogFooter>
    </>
  );
}

function PasswordFormDialog({ target, catalog, onClose, onDone }: {
  target: FormTarget;
  catalog: RoleCatalog | undefined;
  onClose: () => void;
  onDone: (h: Handoff | null, label: string) => Promise<void>;
}) {
  const isCreate = target.kind === "create";
  const [username, setUsername] = useState("");
  const [mode, setMode] = useState<PwMode>("generate");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [roles, setRoles] = useState<string[]>([]);
  const [stationId, setStationId] = useState("");
  const mounted = useRef(true);

  // Clear manual password on unmount / tab hidden.
  useEffect(() => {
    mounted.current = true;
    const onVis = () => { if (document.visibilityState === "hidden") { setPassword(""); setConfirm(""); } };
    document.addEventListener("visibilitychange", onVis);
    return () => { mounted.current = false; document.removeEventListener("visibilitychange", onVis); };
  }, []);

  const uErr = isCreate && username && (username.length < 4 || username.length > 64 || !USERNAME_RE.test(username))
    ? "4 to 64 characters: letters, numbers, - or _" : null;
  const pErr = mode === "manual" && password && (password.length < 8 || password.length > 256) ? "8 to 256 characters" : null;
  const cErr = mode === "manual" && confirm && confirm !== password ? "Passwords do not match" : null;
  const valid = (!isCreate || (username && !uErr)) && (mode === "generate" || (password && !pErr && confirm === password));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || submitting) return;
    setSubmitting(true); setError(null);
    const pw: PasswordInput = mode === "generate" ? { generatePassword: true } : { password };
    try {
      const res = isCreate
        ? await createManagedUser({ username, ...pw } as AccountInput)
        : await resetManagedUserPassword(target.user.id, pw);
      setPassword(""); setConfirm("");
      const name = displayName(res.user);
      let roleNote = "";
      if (isCreate && !DEMO_MODE && (roles.length || stationId)) {
        try { await saveRoles(res.user.id, roles, stationId); }
        catch (e2) { roleNote = ". The departments were not saved (" + errorMessage(e2) + "). Use the Departments button to try again"; }
      }
      const h = res.generatedPassword
        ? { title: isCreate ? "Account created" : "Password reset", username: name, password: res.generatedPassword }
        : null;
      await onDone(h, isCreate ? `Created ${name}${roleNote}` : `Password reset for ${name}`);
    } catch (err) {
      if (mounted.current) { setError(errorMessage(err)); setSubmitting(false); }
    }
  };

  const close = () => { if (submitting) return; setPassword(""); setConfirm(""); onClose(); };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md" data-testid={isCreate ? "dialog-create-user" : "dialog-reset-password"}>
        <form onSubmit={submit} className="space-y-4" noValidate autoComplete="off">
          <DialogHeader>
            <DialogTitle>{isCreate ? "New standard user" : "Reset password"}</DialogTitle>
            <DialogDescription>
              {isCreate ? "Standard users can use the warehouse tools but not manage accounts."
                : <>Set a new password for <strong>{displayName(target.user)}</strong>. Their existing password stops working.</>}
            </DialogDescription>
          </DialogHeader>

          {isCreate && (
            <div className="space-y-1.5">
              <Label htmlFor="um-username">Username</Label>
              <Input id="um-username" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus
                aria-invalid={!!uErr} aria-describedby="um-username-hint" autoComplete="off" data-testid="input-username" />
              <p id="um-username-hint" className={`text-xs ${uErr ? "text-destructive" : "text-muted-foreground"}`}>
                {uErr ?? "4 to 64 characters: letters, numbers, - or _"}
              </p>
            </div>
          )}

          <fieldset className="space-y-2">
            <legend className="mb-1.5 text-sm font-medium">Password</legend>
            <div className="grid grid-cols-2 gap-2" role="radiogroup">
              {(["generate", "manual"] as const).map((m) => (
                <label key={m} className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm ${mode === m ? "border-primary bg-primary/5 font-medium" : ""}`}>
                  <input type="radio" name="pwmode" value={m} checked={mode === m} className="accent-[hsl(var(--primary))]"
                    onChange={() => { setMode(m); setPassword(""); setConfirm(""); }} data-testid={`radio-password-${m}`} />
                  {m === "generate" ? "Generate" : "Set manually"}
                </label>
              ))}
            </div>
            {mode === "generate" ? (
              <p className="text-xs text-muted-foreground">A strong password is generated by the server and shown once for handoff.</p>
            ) : (
              <div className="space-y-2">
                <div className="space-y-1">
                  <Label htmlFor="um-pw">New password</Label>
                  <Input id="um-pw" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)}
                    aria-invalid={!!pErr} data-testid="input-password" />
                  {pErr && <p className="text-xs text-destructive">{pErr}</p>}
                </div>
                <div className="space-y-1">
                  <Label htmlFor="um-pw2">Confirm password</Label>
                  <Input id="um-pw2" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)}
                    aria-invalid={!!cErr} data-testid="input-password-confirm" />
                  {cErr && <p className="text-xs text-destructive">{cErr}</p>}
                </div>
              </div>
            )}
          </fieldset>

          {isCreate && <DepartmentPicker catalog={catalog} roles={roles} setRoles={setRoles} stationId={stationId} setStationId={setStationId} disabled={submitting} />}

          {error && (
            <div role="alert" className="flex gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive" data-testid="status-form-error">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{error}
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={close} disabled={submitting} data-testid="button-cancel">Cancel</Button>
            <Button type="submit" disabled={!valid || submitting} data-testid="button-submit">
              {submitting ? "Saving…" : isCreate ? "Create user" : "Reset password"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// Department checkboxes, the other roles, and the optional station for a tablet-only account. Used by the create dialog and the Departments dialog.
function DepartmentPicker({ catalog, roles, setRoles, stationId, setStationId, disabled }: {
  catalog: RoleCatalog | undefined; roles: string[]; setRoles: (r: string[]) => void; stationId: string; setStationId: (s: string) => void; disabled?: boolean;
}) {
  const stations = useQuery({ queryKey: ["kiosk-stations-active"], queryFn: () => rootApi<StationRow[]>("/kiosk/stations"), staleTime: 60 * 1000 });
  const toggle = (role: string) => setRoles(roles.includes(role) ? roles.filter((r) => r !== role) : [...roles, role]);
  const boxes = departmentBoxes(catalog);
  const others = otherRoles(catalog, roles);
  const box = (id: string, label: string, hint?: string) => (
    <label key={id} className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-sm">
      <input type="checkbox" checked={roles.includes(id)} onChange={() => toggle(id)} disabled={disabled} className="accent-[hsl(var(--primary))]" data-testid={`check-role-${id}`} />
      <span>{label}{hint && <span className="ml-1 text-xs text-muted-foreground">({hint})</span>}</span>
    </label>
  );
  return (
    <div className="space-y-3" data-testid="picker-departments">
      <fieldset className="space-y-1.5">
        <legend className="mb-1 text-sm font-medium">Departments</legend>
        {!catalog ? <p className="text-xs text-muted-foreground">Loading departments…</p>
          : <div className="grid gap-1.5 sm:grid-cols-2">{boxes.map((b) => box(b.role, b.label, catalog.roles.find((r) => r.id === b.role)?.label))}</div>}
        <p className="text-xs text-muted-foreground">People in a department appear on the shared tablet when someone switches department. They also need a PIN.</p>
      </fieldset>
      {others.length > 0 && (
        <details className="rounded-md border px-3 py-2" data-testid="details-other-roles">
          <summary className="cursor-pointer text-sm font-medium">Advanced: other roles</summary>
          <div className="mt-2 grid gap-1.5 sm:grid-cols-2">{others.map((r) => box(r.id, r.label))}</div>
        </details>
      )}
      <div className="space-y-1">
        <Label htmlFor="um-station">Tablet station (optional)</Label>
        <select id="um-station" value={stationId} onChange={(e) => setStationId(e.target.value)} disabled={disabled}
          className="h-9 w-full rounded-md border bg-background px-2 text-sm" data-testid="select-station">
          <option value="">No station</option>
          {stationId && !(stations.data ?? []).some((s) => s.id === stationId) && <option value={stationId}>{stationId}</option>}
          {(stations.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.kind})</option>)}
        </select>
        <p className="text-xs text-muted-foreground">Only for an account that lives on one tablet. It then opens straight into that station. Leave empty for a person.</p>
      </div>
    </div>
  );
}

// Which departments and roles one person has. Loads their current roles first and changes only what is ticked, so any other role they hold stays as it was.
function DepartmentsDialog({ user, catalog, onClose, onDone }: { user: ManagedUser; catalog: RoleCatalog | undefined; onClose: () => void; onDone: (label: string) => Promise<void> }) {
  const [roles, setRoles] = useState<string[]>([]);
  const [stationId, setStationId] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (DEMO_MODE) return;
    let live = true;
    rootApi<{ users: UserRoleRow[] }>("/admin/user-roles")
      .then((d) => {
        if (!live) return;
        const mine = d.users.find((r) => r.clerkUserId === user.id);
        setRoles(mine?.roles ?? []); setStationId(mine?.stationId ?? ""); setLoaded(true);
      })
      .catch((e) => { if (live) setError(errorMessage(e)); });
    return () => { live = false; };
  }, [user.id]);
  const save = async () => {
    if (!loaded || submitting) return;
    setSubmitting(true); setError(null);
    try { await saveRoles(user.id, roles, stationId); await onDone("Departments saved for " + displayName(user)); }
    catch (e) { setError(errorMessage(e)); setSubmitting(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !submitting) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" data-testid="dialog-departments">
        <DialogHeader>
          <DialogTitle>Departments and roles</DialogTitle>
          <DialogDescription>For <strong>{displayName(user)}</strong>. Roles that are not departments stay exactly as they are unless you change them in the advanced list.</DialogDescription>
        </DialogHeader>
        {DEMO_MODE ? (
          <div className="rounded-md border border-amber-500/40 bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200" data-testid="status-departments-demo">
            Departments cannot be changed in the demo, because there are no real accounts. The Switch department screen on a tablet shows sample people instead.
          </div>
        ) : !loaded && !error ? <p className="text-sm text-muted-foreground">Loading their current roles…</p>
          : loaded && <DepartmentPicker catalog={catalog} roles={roles} setRoles={setRoles} stationId={stationId} setStationId={setStationId} disabled={submitting} />}
        {error && <div role="alert" className="flex gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive" data-testid="status-departments-error"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{error}</div>}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={submitting} data-testid="button-cancel-departments">Cancel</Button>
          <Button onClick={save} disabled={DEMO_MODE || !loaded || submitting} data-testid="button-save-departments">{submitting ? "Saving…" : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// The four-digit PIN a person keys on a shared tablet to say whose name to record. It is not a sign-in and is never shown again once saved.
function PinDialog({ user, onClose, onDone }: { user: ManagedUser; onClose: () => void; onDone: (label: string) => Promise<void> }) {
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const digits = (v: string) => v.replace(/[^0-9]/g, "").slice(0, 4);
  const valid = /^[0-9]{4}$/.test(pin) && pin === again;
  const run = async (remove: boolean) => {
    if (submitting || (!remove && !valid)) return;
    setSubmitting(true); setError(null);
    try {
      await rootApi(`/admin/users/${encodeURIComponent(user.id)}/pin`, remove ? send("DELETE") : send("PUT", { pin }));
      setPin(""); setAgain("");
      await onDone(remove ? `PIN removed for ${displayName(user)}` : `PIN saved for ${displayName(user)}`);
    } catch (err) { setError(errorMessage(err)); setSubmitting(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !submitting) onClose(); }}>
      <DialogContent className="sm:max-w-md" data-testid="dialog-set-pin">
        <DialogHeader>
          <DialogTitle>{user.hasPin ? "Change tablet PIN" : "Set tablet PIN"}</DialogTitle>
          <DialogDescription>Four digits for <strong>{displayName(user)}</strong>, keyed on a shared tablet to say whose name to record. It is not a sign-in.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1"><Label htmlFor="pin-1">New PIN</Label><Input id="pin-1" type="password" inputMode="numeric" autoComplete="off" maxLength={4} value={pin} onChange={(e) => setPin(digits(e.target.value))} autoFocus data-testid="input-pin" /></div>
          <div className="space-y-1"><Label htmlFor="pin-2">Type it again</Label><Input id="pin-2" type="password" inputMode="numeric" autoComplete="off" maxLength={4} value={again} onChange={(e) => setAgain(digits(e.target.value))} data-testid="input-pin-again" /></div>
        </div>
        {again && pin !== again && <p className="text-xs text-destructive">The two PINs do not match.</p>}
        {error && <div role="alert" className="flex gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive" data-testid="status-pin-error"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{error}</div>}
        <DialogFooter className="gap-2">
          {user.hasPin && <Button variant="outline" onClick={() => run(true)} disabled={submitting} data-testid="button-remove-pin">Remove PIN</Button>}
          <Button variant="outline" onClick={onClose} disabled={submitting} data-testid="button-cancel-pin">Cancel</Button>
          <Button onClick={() => run(false)} disabled={!valid || submitting} data-testid="button-save-pin">{submitting ? "Saving…" : "Save PIN"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RoleDialog({ user, onClose, onDone }: { user: ManagedUser; onClose: () => void; onDone: (u: ManagedUser) => Promise<void> }) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const promoting = user.role !== "admin";
  const hasEmail = user.emails.length > 0;
  const blocked = promoting ? (!hasEmail ? "This account has no email address. Admin access requires an email, so add one in Clerk first." : null)
    : (!user.canDemote ? "This is the last admin. Promote another account to admin before removing this one." : null);

  const submit = async () => {
    if (blocked || submitting) return;
    setSubmitting(true); setError(null);
    try {
      const u = await updateManagedUserRole(user.id, { role: promoting ? "admin" : "standard" });
      await onDone(u);
    } catch (err) {
      setError(errorMessage(err)); setSubmitting(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !submitting) onClose(); }}>
      <DialogContent className="sm:max-w-md" data-testid="dialog-change-role">
        <DialogHeader>
          <DialogTitle>{promoting ? "Make admin" : "Remove admin access"}</DialogTitle>
          <DialogDescription>
            {promoting
              ? <><strong>{displayName(user)}</strong> will be able to create accounts, reset passwords and change roles.</>
              : <><strong>{displayName(user)}</strong> will become a standard user and lose access to account management.</>}
          </DialogDescription>
        </DialogHeader>
        {blocked && (
          <div className="flex gap-2 rounded-md border border-amber-500/40 bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200" data-testid="status-role-blocked">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{blocked}
          </div>
        )}
        {error && (
          <div role="alert" className="flex gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive" data-testid="status-role-error">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{error}
          </div>
        )}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={submitting} data-testid="button-cancel-role">Cancel</Button>
          <Button variant={promoting ? "default" : "destructive"} onClick={submit} disabled={!!blocked || submitting} data-testid="button-confirm-role">
            {submitting ? "Saving…" : promoting ? "Make admin" : "Remove admin"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
