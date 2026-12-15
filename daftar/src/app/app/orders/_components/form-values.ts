import { toDecimalString } from "@/lib/money";
import type { KuwaitAddress } from "@/lib/kuwait/areas";

/** Raw string values of the order form. The server re-parses them with the shared Zod schema. */
export interface AddressValues {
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

export interface ItemValues {
  productId: string;
  variantId: string;
  name: string;
  options: string;
  quantity: string;
  unitPrice: string;
  unitCost: string;
}

export interface OrderFormValues {
  clientRequestId: string;
  status: "draft" | "pending" | "confirmed";
  customerId: string;
  customerName: string;
  customerPhone: string;
  channel: string;
  priority: string;
  orderDate: string;
  prepDate: string;
  deliveryDate: string;
  deliverySlot: string;
  fulfillment: "delivery" | "pickup" | "none";
  address: AddressValues;
  recipientName: string;
  recipientPhone: string;
  giftMessage: string;
  isAnonymousGift: boolean;
  customerNotes: string;
  internalNotes: string;
  paymentLink: string;
  assignedTo: string;
  driverId: string;
  items: ItemValues[];
  discount: string;
  deliveryFee: string;
  customizationCost: string;
  packagingCost: string;
  courierCost: string;
  processingFee: string;
  deposit: { amount: string; method: string; reference: string };
}

export interface ProductOption {
  id: string;
  name: string;
  priceMinor: number;
  costMinor: number | null;
  variants: { id: string; name: string; priceMinor: number | null; costMinor: number | null }[];
}

export const EMPTY_ADDRESS: AddressValues = {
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

export const EMPTY_ITEM: ItemValues = { productId: "", variantId: "", name: "", options: "", quantity: "1", unitPrice: "", unitCost: "" };

export function blankOrderValues(today: string, requestId: string): OrderFormValues {
  return {
    clientRequestId: requestId,
    status: "confirmed",
    customerId: "",
    customerName: "",
    customerPhone: "",
    channel: "",
    priority: "normal",
    orderDate: today,
    prepDate: "",
    deliveryDate: "",
    deliverySlot: "",
    fulfillment: "delivery",
    address: { ...EMPTY_ADDRESS },
    recipientName: "",
    recipientPhone: "",
    giftMessage: "",
    isAnonymousGift: false,
    customerNotes: "",
    internalNotes: "",
    paymentLink: "",
    assignedTo: "",
    driverId: "",
    items: [{ ...EMPTY_ITEM }],
    discount: "",
    deliveryFee: "",
    customizationCost: "",
    packagingCost: "",
    courierCost: "",
    processingFee: "",
    deposit: { amount: "", method: "cash", reference: "" },
  };
}

interface OrderLike {
  status: string;
  customerId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  channel: string | null;
  priority: string;
  orderDate: string;
  prepDate: string | null;
  deliveryDate: string | null;
  deliverySlot: string | null;
  fulfillment: "delivery" | "pickup" | "none";
  deliveryAddress: KuwaitAddress | null;
  recipientName: string | null;
  recipientPhone: string | null;
  giftMessage: string | null;
  isAnonymousGift: boolean;
  customerNotes: string | null;
  internalNotes: string | null;
  paymentLink: string | null;
  assignedTo: string | null;
  driverId: string | null;
  discountMinor: number;
  deliveryFeeMinor: number;
  customizationCostMinor: number | null;
  packagingCostMinor: number | null;
  courierCostMinor: number | null;
  processingFeeMinor: number | null;
  items: { productId: string | null; variantId: string | null; name: string; options: string | null; quantity: number; unitPriceMinor: number; unitCostMinor: number | null }[];
}

/**
 * Form values from an existing order. `duplicate` starts a fresh order: today's date, no delivery date,
 * no payments, a new request id; dates and statuses of the original are not copied.
 */
export function valuesFromOrder(o: OrderLike, currency: string, opts: { duplicate: boolean; today: string; requestId: string }): OrderFormValues {
  const m = (v: number | null | undefined) => (v === null || v === undefined || (opts.duplicate && v === 0) ? "" : toDecimalString(v, currency));
  const a = o.deliveryAddress;
  const s = (v: string | null | undefined) => v ?? "";
  return {
    clientRequestId: opts.requestId,
    status: opts.duplicate ? "confirmed" : ((["draft", "pending", "confirmed"].includes(o.status) ? o.status : "confirmed") as OrderFormValues["status"]),
    customerId: s(o.customerId),
    customerName: s(o.customerName),
    customerPhone: s(o.customerPhone),
    channel: s(o.channel),
    priority: o.priority,
    orderDate: opts.duplicate ? opts.today : o.orderDate,
    prepDate: opts.duplicate ? "" : s(o.prepDate),
    deliveryDate: opts.duplicate ? "" : s(o.deliveryDate),
    deliverySlot: s(o.deliverySlot),
    fulfillment: o.fulfillment,
    address: a
      ? {
          governorate: s(a.governorate),
          area: s(a.area),
          block: s(a.block),
          street: s(a.street),
          avenue: s(a.avenue),
          building: s(a.building),
          floor: s(a.floor),
          apartment: s(a.apartment),
          paciNumber: s(a.paciNumber),
          landmark: s(a.landmark),
          mapsUrl: s(a.mapsUrl),
          instructions: s(a.instructions),
        }
      : { ...EMPTY_ADDRESS },
    recipientName: s(o.recipientName),
    recipientPhone: s(o.recipientPhone),
    giftMessage: opts.duplicate ? "" : s(o.giftMessage),
    isAnonymousGift: opts.duplicate ? false : o.isAnonymousGift,
    customerNotes: s(o.customerNotes),
    internalNotes: opts.duplicate ? "" : s(o.internalNotes),
    paymentLink: opts.duplicate ? "" : s(o.paymentLink),
    assignedTo: s(o.assignedTo),
    driverId: s(o.driverId),
    items: o.items.length
      ? o.items.map((i) => ({
          productId: s(i.productId),
          variantId: s(i.variantId),
          name: i.name,
          options: s(i.options),
          quantity: String(i.quantity),
          unitPrice: toDecimalString(i.unitPriceMinor, currency),
          unitCost: i.unitCostMinor === null ? "" : toDecimalString(i.unitCostMinor, currency),
        }))
      : [{ ...EMPTY_ITEM }],
    discount: m(o.discountMinor),
    deliveryFee: m(o.deliveryFeeMinor),
    customizationCost: m(o.customizationCostMinor),
    packagingCost: m(o.packagingCostMinor),
    courierCost: m(o.courierCostMinor),
    processingFee: m(o.processingFeeMinor),
    deposit: { amount: "", method: "cash", reference: "" },
  };
}
