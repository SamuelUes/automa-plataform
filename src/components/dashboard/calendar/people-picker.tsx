"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { OperationDialog, OperationDialogContent, OperationDialogDescription, OperationDialogFooter, OperationDialogHeader, OperationDialogTitle } from "@/components/dashboard/operation-dialog";
import { cn } from "@/lib/utils";
import { roleLabel } from "@/lib/permissions";
import { attendeeInitials, avatarColor, type AttendeePick, type DirectoryUser } from "@/lib/calendar";
import { AtSign, Check, Search, ShieldCheck, X } from "lucide-react";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function PeoplePicker({
  open,
  onOpenChange,
  directory,
  directoryScope,
  myDepartmentName,
  myUserId,
  picked,
  onChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  directory: DirectoryUser[];
  directoryScope: "organization" | "department";
  myDepartmentName: string | null;
  myUserId: string;
  picked: AttendeePick[];
  onChange: (picked: AttendeePick[]) => void;
}) {
  const [search, setSearch] = useState("");
  const pickedByKey = useMemo(() => new Map(picked.map((a) => [a.user_id || a.email, a])), [picked]);

  const groups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const match = (user: DirectoryUser) =>
      !q || (user.full_name || "").toLowerCase().includes(q) || (user.email || "").toLowerCase().includes(q);
    const groups = new Map<string, DirectoryUser[]>();
    for (const user of directory.filter(match)) {
      const dept = user.department_name || "Sin departamento";
      const list = groups.get(dept) || [];
      list.push(user);
      groups.set(dept, list);
    }
    const entries = [...groups.entries()];
    entries.sort(([a], [b]) => (a === myDepartmentName ? -1 : b === myDepartmentName ? 1 : a.localeCompare(b)));
    return entries;
  }, [directory, search, myDepartmentName]);

  function toggle(user: DirectoryUser) {
    if (!user.email) return;
    if (pickedByKey.has(user.id)) {
      onChange(picked.filter((a) => a.user_id !== user.id));
    } else {
      onChange([...picked, { email: user.email, name: user.full_name || undefined, user_id: user.id }]);
    }
  }

  function addExternal() {
    const email = search.trim().toLowerCase();
    if (!EMAIL_RE.test(email)) return;
    if (!pickedByKey.has(email)) onChange([...picked, { email }]);
    setSearch("");
  }

  const searchIsEmail = EMAIL_RE.test(search.trim());
  const orgScope = directoryScope === "organization";

  return (
    <OperationDialog open={open} onOpenChange={onOpenChange}>
      <OperationDialogContent sheetOnMobile className="max-w-lg">
        <OperationDialogHeader>
          <OperationDialogTitle>Añadir personas</OperationDialogTitle>
          <OperationDialogDescription className="text-xs text-muted-foreground">
            Invita a personas de tu organización o correos externos.
          </OperationDialogDescription>
        </OperationDialogHeader>

        <div className="flex items-start gap-2 rounded-lg border border-blue-500/25 bg-blue-500/10 px-3 py-2 text-xs text-blue-700 dark:text-blue-300">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            {orgScope
              ? <>Con tu rol puedes invitar a <b className="text-foreground">cualquier persona de la organización</b>.</>
              : <>Con tu rol puedes invitar solo a personas de <b className="text-foreground">tu departamento{myDepartmentName ? ` (${myDepartmentName})` : ""}</b>.</>}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addExternal(); } }}
              placeholder="Buscar por nombre o correo…"
              className="pl-8"
              aria-label="Buscar personas o escribir correo externo"
            />
          </div>
        </div>

        {picked.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {picked.map((attendee) => (
              <span key={attendee.user_id || attendee.email} className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border/60 bg-muted/50 py-0.5 pl-1 pr-1.5 text-[11px]">
                <span className={cn("grid h-5 w-5 shrink-0 place-items-center rounded-full text-[9px] font-bold", avatarColor(attendee.user_id || attendee.email))}>
                  {attendee.user_id ? attendeeInitials(attendee.name || attendee.email) : <AtSign className="h-3 w-3" />}
                </span>
                <span className="min-w-0 truncate">{attendee.name || attendee.email}</span>
                <button
                  type="button"
                  className="shrink-0 rounded-full p-0.5 text-muted-foreground hover:text-foreground"
                  onClick={() => onChange(picked.filter((a) => (a.user_id || a.email) !== (attendee.user_id || attendee.email)))}
                  aria-label={`Quitar a ${attendee.name || attendee.email}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}

        <div className="max-h-[38dvh] space-y-3 overflow-y-auto scrollbar-thin pr-1">
          {groups.map(([dept, users]) => (
            <div key={dept}>
              <p className="mb-1 flex items-baseline gap-2 font-mono text-[10px] uppercase tracking-[.14em] text-muted-foreground">
                {dept === myDepartmentName ? `Mi departamento · ${dept}` : dept}
                <span className="font-sans normal-case tracking-normal">{users.length}</span>
              </p>
              <div className="space-y-0.5">
                {users.map((user) => {
                  const on = pickedByKey.has(user.id);
                  return (
                    <button
                      key={user.id}
                      type="button"
                      onClick={() => toggle(user)}
                      disabled={!user.email}
                      className={cn(
                        "flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted",
                        on && "bg-primary/5",
                        !user.email && "opacity-50",
                      )}
                    >
                      <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-full text-[10px] font-bold", avatarColor(user.id))}>
                        {attendeeInitials(user.full_name || user.email || "?")}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-medium">
                          {user.full_name || user.email}
                          {user.id === myUserId && <span className="ml-1.5 rounded-full bg-primary/10 px-1.5 py-px text-[9px] font-bold text-primary">tú</span>}
                        </span>
                        <span className="block truncate text-[10px] text-muted-foreground">
                          {user.email}{user.role ? ` · ${roleLabel(user.role)}` : ""}
                        </span>
                      </span>
                      <span className={cn("grid h-4.5 w-4.5 shrink-0 place-items-center rounded-full border-[1.5px]", on ? "border-primary bg-primary text-primary-foreground" : "border-border")}>
                        {on && <Check className="h-3 w-3" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          {groups.length === 0 && !searchIsEmail && (
            <p className="py-4 text-center text-xs text-muted-foreground">
              {directory.length === 0 ? "No hay más personas disponibles con tu alcance." : "Sin resultados."}
            </p>
          )}
          <button
            type="button"
            onClick={addExternal}
            disabled={!searchIsEmail}
            className="flex w-full items-center gap-2.5 rounded-lg border-[1.5px] border-dashed border-border px-2.5 py-2 text-left text-xs text-muted-foreground transition-colors hover:border-primary hover:bg-primary/5 hover:text-foreground disabled:opacity-50"
          >
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-muted"><AtSign className="h-4 w-4" /></span>
            <span>
              {searchIsEmail ? <>Añadir <b className="text-foreground">{search.trim().toLowerCase()}</b></> : "Escribe un correo completo para añadir un externo (cliente, proveedor)"}
            </span>
          </button>
        </div>

        <OperationDialogFooter className="border-t border-border/60 bg-card pt-2.5">
          <Button type="button" className="h-10 w-full rounded-[10px] font-bold normal-case tracking-normal sm:h-11" onClick={() => onOpenChange(false)}>
            Listo · {picked.length} invitado{picked.length === 1 ? "" : "s"}
          </Button>
        </OperationDialogFooter>
      </OperationDialogContent>
    </OperationDialog>
  );
}
