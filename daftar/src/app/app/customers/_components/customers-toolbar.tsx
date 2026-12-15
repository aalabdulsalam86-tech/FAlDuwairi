"use client";

import { useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Download, MoreHorizontal, Plus, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { CustomerFormDialog } from "./customer-form-dialog";
import { ImportDialog } from "./import-dialog";

/** Page actions: new customer (also opened by ?new=1 from the global "+"), import, export. */
export function CustomersToolbar({ canWrite, canImport, exportHref }: { canWrite: boolean; canImport: boolean; exportHref: string | null }) {
  const t = useTranslations("customers");
  const pathname = usePathname();
  const sp = useSearchParams();
  const wantsNew = canWrite && sp.get("new") === "1";
  const [open, setOpen] = useState(false);
  const [importing, setImporting] = useState(false);

  const changeOpen = (next: boolean) => {
    setOpen(next);
    if (!next && wantsNew) {
      const params = new URLSearchParams(sp.toString());
      params.delete("new");
      const qs = params.toString();
      // Updates useSearchParams without a server round trip.
      window.history.replaceState(null, "", qs ? `${pathname}?${qs}` : pathname);
    }
  };

  const hasMenu = canImport || exportHref !== null;
  return (
    <>
      {canWrite ? (
        <Button onClick={() => changeOpen(true)}>
          <Plus />
          {t("newCustomer")}
        </Button>
      ) : null}
      {hasMenu ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="icon" aria-label={t("more")}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {canImport ? (
              <DropdownMenuItem onSelect={() => setImporting(true)}>
                <Upload />
                {t("import.button")}
              </DropdownMenuItem>
            ) : null}
            {exportHref ? (
              <DropdownMenuItem asChild>
                <a href={exportHref} download>
                  <Download />
                  {t("export.button")}
                </a>
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {canWrite ? <CustomerFormDialog open={open || wantsNew} onOpenChange={changeOpen} mode="create" /> : null}
      {canImport ? <ImportDialog open={importing} onOpenChange={setImporting} /> : null}
    </>
  );
}
