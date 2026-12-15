import "server-only";
import { env } from "@/server/env";
import { myFatoorahProvider } from "./myfatoorah";
import { sandboxProvider } from "./sandbox";
import { tapProvider } from "./tap";
import { BILLING_PROVIDER_NAMES, type BillingProvider, type BillingProviderName } from "./types";

export * from "./types";

const PROVIDERS: Record<BillingProviderName, BillingProvider> = {
  sandbox: sandboxProvider,
  myfatoorah: myFatoorahProvider,
  tap: tapProvider,
};

export function isProviderName(value: string): value is BillingProviderName {
  return (BILLING_PROVIDER_NAMES as readonly string[]).includes(value);
}

export function providerByName(name: BillingProviderName): BillingProvider {
  return PROVIDERS[name];
}

/** The provider new checkouts use (BILLING_PROVIDER, default sandbox). */
export function activeProvider(): BillingProvider {
  return PROVIDERS[env().BILLING_PROVIDER];
}

/** Whether members can pay online right now, and with which provider. */
export function billingAvailability(): { provider: BillingProviderName; available: boolean; testMode: boolean } {
  const p = activeProvider();
  return { provider: p.name, available: p.enabled, testMode: p.name === "sandbox" };
}
