import { ClientMessages } from "@/i18n/client-messages";

/** Sandbox checkout and subscription invoices. */
export default function BillingLayout({ children }: { children: React.ReactNode }) {
  return <ClientMessages area="billing">{children}</ClientMessages>;
}
