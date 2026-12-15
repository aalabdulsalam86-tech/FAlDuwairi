import { requireBusiness } from "@/server/context";
import { getBusinessSettings } from "@/server/services/settings";
import { isGovernorate } from "@/lib/kuwait/areas";
import { toDecimalString } from "@/lib/money";
import { DeliveryForm, type DeliveryFormValues } from "../_components/delivery-form";

export default async function DeliverySettingsPage() {
  const ctx = await requireBusiness("business.manage");
  const { business, settings, zones } = await getBusinessSettings(ctx);
  const initial: DeliveryFormValues = {
    slots: settings.deliverySlots,
    maxOrdersPerDay: settings.maxOrdersPerDay === null ? "" : String(settings.maxOrdersPerDay),
    closedWeekdays: settings.closedWeekdays,
    stockDeductOn: settings.stockDeductOn,
    zones: zones
      .filter((z) => isGovernorate(z.governorate))
      .map((z) => ({
        key: z.id,
        governorate: z.governorate as DeliveryFormValues["zones"][number]["governorate"],
        area: z.area ?? "",
        fee: toDecimalString(z.feeMinor, business.currency),
        isActive: z.isActive,
      })),
  };
  return <DeliveryForm key={JSON.stringify(initial)} initial={initial} currency={business.currency} kuwait={business.country === "KW"} />;
}
