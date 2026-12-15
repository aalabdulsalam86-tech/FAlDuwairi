"use client";

import { Download, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Print (browser print of the document only) and PDF download, for app and public document pages. */
export function DocumentToolbar({ pdfHref, printLabel, pdfLabel }: { pdfHref: string; printLabel: string; pdfLabel: string }) {
  return (
    <>
      <Button type="button" variant="outline" onClick={() => window.print()}>
        <Printer />
        {printLabel}
      </Button>
      <Button variant="outline" asChild>
        <a href={pdfHref} download>
          <Download />
          {pdfLabel}
        </a>
      </Button>
    </>
  );
}
