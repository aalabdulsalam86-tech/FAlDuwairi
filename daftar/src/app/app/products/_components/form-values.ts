import { toDecimalString } from "@/lib/money";
import type { ProductType } from "@/lib/validation/product";

/** Raw string values of the product form. The server re-parses them with the shared Zod schema. */
export interface ProductFormValues {
  nameAr: string;
  nameEn: string;
  description: string;
  categoryId: string;
  type: ProductType;
  sku: string;
  price: string;
  cost: string;
  packagingCost: string;
  prepMinutes: string;
  isActive: boolean;
  trackInventory: boolean;
  openingStock: string;
  lowStockThreshold: string;
}

export function blankProductValues(): ProductFormValues {
  return {
    nameAr: "",
    nameEn: "",
    description: "",
    categoryId: "",
    type: "physical",
    sku: "",
    price: "",
    cost: "",
    packagingCost: "",
    prepMinutes: "",
    isActive: true,
    trackInventory: false,
    openingStock: "",
    lowStockThreshold: "",
  };
}

interface ProductLike {
  nameAr: string;
  nameEn: string | null;
  description: string | null;
  categoryId: string | null;
  type: ProductType;
  sku: string | null;
  priceMinor: number;
  costMinor: number | null;
  packagingCostMinor: number | null;
  prepMinutes: number | null;
  isActive: boolean;
  trackInventory: boolean;
  lowStockThreshold: number | null;
}

export function valuesFromProduct(p: ProductLike, currency: string): ProductFormValues {
  const m = (v: number | null) => (v === null ? "" : toDecimalString(v, currency));
  return {
    nameAr: p.nameAr,
    nameEn: p.nameEn ?? "",
    description: p.description ?? "",
    categoryId: p.categoryId ?? "",
    type: p.type,
    sku: p.sku ?? "",
    price: toDecimalString(p.priceMinor, currency),
    cost: m(p.costMinor),
    packagingCost: m(p.packagingCostMinor),
    prepMinutes: p.prepMinutes === null ? "" : String(p.prepMinutes),
    isActive: p.isActive,
    trackInventory: p.trackInventory,
    openingStock: "",
    lowStockThreshold: p.lowStockThreshold === null ? "" : String(p.lowStockThreshold),
  };
}
