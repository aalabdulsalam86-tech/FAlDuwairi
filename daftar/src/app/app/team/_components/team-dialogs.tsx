"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Copy, MoreHorizontal, RefreshCw, Trash2, UserCheck, UserCog, UserPlus, UserX, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog, DialogContent } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { INVITABLE_ROLES, INVITE_TTL_DAYS, type InvitableRole } from "@/lib/validation/team";
import type { AppErrorCode } from "@/server/errors";
import {
  changeRoleAction,
  inviteMemberAction,
  removeMemberAction,
  resendInvitationAction,
  revokeInvitationAction,
  setMemberStatusAction,
  type InviteResult,
} from "../actions";

type Failure = { ok: false; error: AppErrorCode; details?: Record<string, unknown>; fieldErrors?: Record<string, string> };

/** Team-specific reasons first (owner, self, already a member, seat limit), then the generic error text. */
function useTeamError() {
  const t = useTranslations("team.errors");
  const te = useTranslations("errors");
  return (res: Failure) => {
    const reason = typeof res.details?.reason === "string" ? res.details.reason : res.details?.metric === "users" ? "users" : null;
    if (reason && t.has(reason as never)) return t(reason as never);
    return te(res.error);
  };
}

function useRun() {
  const te = useTranslations("errors");
  const errorText = useTeamError();
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = <T,>(fn: () => Promise<{ ok: true; data: T } | Failure>, onSuccess: (data: T) => void) =>
    start(async () => {
      try {
        const res = await fn();
        if (!res.ok) return void toast.error(errorText(res));
        onSuccess(res.data);
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });
  return { pending, run };
}

function LinkReady({ result, onClose }: { result: InviteResult; onClose: () => void }) {
  const t = useTranslations("team.linkReady");
  const tc = useTranslations("common");
  return (
    <div className="flex flex-col gap-3">
      <p className={result.emailSent ? "text-sm" : "rounded-md bg-warning-soft px-3 py-2 text-sm text-warning-text"} role="status">
        {result.emailSent ? t("emailSent", { email: result.email }) : t("emailFailed", { email: result.email })}
      </p>
      <Field label={t("link")} htmlFor="invite-link">
        <Input id="invite-link" readOnly dir="ltr" value={result.link} onFocus={(e) => e.currentTarget.select()} className="text-sm" />
      </Field>
      <p className="text-xs text-muted">{t("once")}</p>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="outline" onClick={onClose}>
          {tc("done")}
        </Button>
        <Button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(result.link);
              toast.success(tc("copied"));
            } catch {
              toast.error(tc("error"));
            }
          }}
        >
          <Copy />
          {t("copy")}
        </Button>
      </div>
    </div>
  );
}

export function InviteButton({ disabled }: { disabled: boolean }) {
  const t = useTranslations("team");
  const tc = useTranslations("common");
  const tr = useTranslations("statuses.role");
  const te = useTranslations("errors");
  const errorText = useTeamError();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<InvitableRole>("sales");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [result, setResult] = useState<InviteResult | null>(null);
  const [pending, start] = useTransition();

  const change = (o: boolean) => {
    setOpen(o);
    if (!o) {
      setEmail("");
      setRole("sales");
      setErrors({});
      setResult(null);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrors({});
    start(async () => {
      try {
        const res = await inviteMemberAction({ email, role });
        if (!res.ok) {
          if (res.fieldErrors) setErrors(res.fieldErrors);
          toast.error(errorText(res));
          return;
        }
        setResult(res.data);
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });
  };

  return (
    <>
      <Button onClick={() => change(true)} disabled={disabled}>
        <UserPlus />
        {t("invite")}
      </Button>
      <Dialog open={open} onOpenChange={change}>
        <DialogContent
          title={result ? t("linkReady.title") : t("inviteForm.title")}
          description={result ? undefined : t("inviteForm.description", { days: INVITE_TTL_DAYS })}
          closeLabel={tc("close")}
        >
          {result ? (
            <LinkReady result={result} onClose={() => change(false)} />
          ) : (
            <form onSubmit={submit} noValidate className="flex flex-col gap-4">
              <Field label={t("inviteForm.email")} htmlFor="invite-email" hint={t("inviteForm.emailHint")} error={errors.email ? te(errors.email as never) : null}>
                <Input
                  id="invite-email"
                  type="email"
                  dir="ltr"
                  autoComplete="off"
                  autoFocus
                  required
                  value={email}
                  aria-invalid={Boolean(errors.email) || undefined}
                  aria-describedby="invite-email-desc"
                  onChange={(e) => setEmail(e.target.value)}
                />
              </Field>
              <Field label={t("inviteForm.role")} htmlFor="invite-role" hint={t(`roleHints.${role}`)}>
                <NativeSelect id="invite-role" value={role} aria-describedby="invite-role-desc" onChange={(e) => setRole(e.target.value as InvitableRole)}>
                  {INVITABLE_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {tr(r)}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button type="button" variant="outline" onClick={() => change(false)}>
                  {tc("cancel")}
                </Button>
                <Button type="submit" loading={pending}>
                  {t("inviteForm.send")}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

export function MemberActions({ member }: { member: { id: string; name: string; role: InvitableRole; status: "active" | "suspended" } }) {
  const t = useTranslations("team");
  const tc = useTranslations("common");
  const tr = useTranslations("statuses.role");
  const [dialog, setDialog] = useState<null | "role" | "suspend" | "remove">(null);
  const [role, setRole] = useState<InvitableRole>(member.role);
  const { pending, run } = useRun();

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={t("actions.menu", { name: member.name })}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            onSelect={() => {
              setRole(member.role);
              setDialog("role");
            }}
          >
            <UserCog />
            {t("actions.changeRole")}
          </DropdownMenuItem>
          {member.status === "active" ? (
            <DropdownMenuItem onSelect={() => setDialog("suspend")}>
              <UserX />
              {t("actions.suspend")}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => run(() => setMemberStatusAction(member.id, "active"), () => toast.success(t("reactivated")))}>
              <UserCheck />
              {t("actions.reactivate")}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setDialog("remove")} className="text-danger-text">
            <Trash2 />
            {t("actions.remove")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={dialog === "role"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent title={t("changeRoleTitle", { name: member.name })} closeLabel={tc("close")}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(() => changeRoleAction(member.id, role), () => {
                toast.success(t("roleChanged"));
                setDialog(null);
              });
            }}
            className="flex flex-col gap-4"
          >
            <Field label={t("role")} htmlFor={`role-${member.id}`} hint={t(`roleHints.${role}`)}>
              <NativeSelect id={`role-${member.id}`} value={role} aria-describedby={`role-${member.id}-desc`} onChange={(e) => setRole(e.target.value as InvitableRole)}>
                {INVITABLE_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {tr(r)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" onClick={() => setDialog(null)}>
                {tc("cancel")}
              </Button>
              <Button type="submit" loading={pending} disabled={role === member.role}>
                {tc("save")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={dialog === "suspend"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={t("suspendTitle", { name: member.name })}
        description={t("suspendDescription")}
        confirmLabel={t("actions.suspend")}
        cancelLabel={tc("cancel")}
        destructive
        loading={pending}
        onConfirm={() => run(() => setMemberStatusAction(member.id, "suspended"), () => {
          toast.success(t("suspended"));
          setDialog(null);
        })}
      />
      <ConfirmDialog
        open={dialog === "remove"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={t("removeTitle", { name: member.name })}
        description={t("removeDescription")}
        confirmLabel={t("actions.remove")}
        cancelLabel={tc("cancel")}
        destructive
        loading={pending}
        onConfirm={() => run(() => removeMemberAction(member.id), () => {
          toast.success(t("removed"));
          setDialog(null);
        })}
      />
    </>
  );
}

export function InvitationActions({ invitation }: { invitation: { id: string; email: string } }) {
  const t = useTranslations("team");
  const tc = useTranslations("common");
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<InviteResult | null>(null);
  const { pending, run } = useRun();

  return (
    <div className="flex flex-wrap items-center gap-1">
      <Button variant="outline" size="sm" className="min-h-11" loading={pending && !confirming} onClick={() => run(() => resendInvitationAction(invitation.id), setResult)}>
        <RefreshCw />
        {t("resend")}
      </Button>
      <Button variant="ghost" size="icon" aria-label={`${t("revoke")}: ${invitation.email}`} onClick={() => setConfirming(true)}>
        <X />
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t("revokeTitle", { email: invitation.email })}
        description={t("revokeDescription")}
        confirmLabel={t("revoke")}
        cancelLabel={tc("back")}
        destructive
        loading={pending}
        onConfirm={() => run(() => revokeInvitationAction(invitation.id), () => {
          toast.success(t("revoked"));
          setConfirming(false);
        })}
      />
      <Dialog open={result !== null} onOpenChange={(o) => !o && setResult(null)}>
        <DialogContent title={t("linkReady.title")} closeLabel={tc("close")}>
          {result ? <LinkReady result={result} onClose={() => setResult(null)} /> : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
