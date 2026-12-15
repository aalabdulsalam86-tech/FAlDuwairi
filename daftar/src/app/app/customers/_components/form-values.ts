import { areaLabel, findArea, isGovernorate, type KuwaitAddress } from "@/lib/kuwait/areas";

/** Address as edited in forms: every field a string; the area shows its localised name. */
export interface AddressValues {
  label: string;
  governorate: string;
  area: string;
  block: string;
  street: string;
  avenue: string;
  building: string;
  floor: string;
  apartment: string;
  paciNumber: string;
  landmark: string;
  mapsUrl: string;
  instructions: string;
}

export interface CustomerFormValues {
  name: string;
  phone: string;
  whatsapp: string;
  instagram: string;
  email: string;
  preferredLanguage: "ar" | "en";
  marketingConsent: boolean;
  notes: string;
  address: AddressValues;
}

export const EMPTY_ADDRESS: AddressValues = {
  label: "",
  governorate: "",
  area: "",
  block: "",
  street: "",
  avenue: "",
  building: "",
  floor: "",
  apartment: "",
  paciNumber: "",
  landmark: "",
  mapsUrl: "",
  instructions: "",
};

export const EMPTY_CUSTOMER: CustomerFormValues = {
  name: "",
  phone: "",
  whatsapp: "",
  instagram: "",
  email: "",
  preferredLanguage: "ar",
  marketingConsent: false,
  notes: "",
  address: EMPTY_ADDRESS,
};

export function addressToValues(a: (KuwaitAddress & { label?: string | null }) | null | undefined, locale: string): AddressValues {
  if (!a) return EMPTY_ADDRESS;
  return {
    label: a.label ?? "",
    governorate: a.governorate ?? "",
    area: a.area ? areaLabel(a.area, locale) : "",
    block: a.block ?? "",
    street: a.street ?? "",
    avenue: a.avenue ?? "",
    building: a.building ?? "",
    floor: a.floor ?? "",
    apartment: a.apartment ?? "",
    paciNumber: a.paciNumber ?? "",
    landmark: a.landmark ?? "",
    mapsUrl: a.mapsUrl ?? "",
    instructions: a.instructions ?? "",
  };
}

/** Back to the stored shape: a known area name becomes its slug (and fills in the governorate). */
export function valuesToAddress(v: AddressValues) {
  const known = findArea(v.area.trim());
  return {
    ...v,
    area: known ? known.slug : v.area,
    governorate: v.governorate || (known ? known.governorate : ""),
  };
}

export function governorateOf(v: AddressValues): string | null {
  return isGovernorate(v.governorate) ? v.governorate : null;
}
