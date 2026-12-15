import { ClientMessages } from "@/i18n/client-messages";

/** The wizard uses onboarding texts and the shared auth flow helpers. */
export default function OnboardingLayout({ children }: { children: React.ReactNode }) {
  return <ClientMessages area="onboarding">{children}</ClientMessages>;
}
