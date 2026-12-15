"use server";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { assertBusiness } from "@/server/context";
import { runAction } from "@/server/actions";
import {
  createCategory,
  createProduct,
  deleteProduct,
  deleteVariant,
  duplicateProduct,
  moveVariant,
  removeProductImage,
  saveVariant,
  setProductActive,
  setProductPrice,
  updateProduct,
  uploadProductImage,
} from "@/server/services/products";

export async function createProductAction(raw: unknown) {
  return runAction(async () => {
    const ctx = await assertBusiness("products.write");
    const result = await createProduct(ctx, raw);
    revalidatePath("/app/products");
    return result;
  });
}

export async function updateProductAction(productId: string, raw: unknown) {
  return runAction(async () => {
    const ctx = await assertBusiness("products.write");
    await updateProduct(ctx, productId, raw);
    revalidatePath("/app/products", "layout");
    revalidatePath("/app/inventory");
    return null;
  });
}

export async function setProductActiveAction(productId: string, active: boolean) {
  return runAction(async () => {
    const ctx = await assertBusiness("products.write");
    await setProductActive(ctx, productId, active === true);
    revalidatePath("/app/products", "layout");
    return null;
  });
}

export async function deleteProductAction(productId: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("products.write");
    await deleteProduct(ctx, productId);
    revalidatePath("/app/products", "layout");
    revalidatePath("/app/inventory");
    return null;
  });
}

export async function duplicateProductAction(productId: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("products.write");
    const ar = await getTranslations<"products">({ locale: "ar", namespace: "products" });
    const en = await getTranslations<"products">({ locale: "en", namespace: "products" });
    const result = await duplicateProduct(ctx, productId, { ar: ` ${ar("copySuffix")}`, en: ` ${en("copySuffix")}` });
    revalidatePath("/app/products");
    return result;
  });
}

export async function createCategoryAction(name: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("products.write");
    const result = await createCategory(ctx, name);
    revalidatePath("/app/products");
    return result;
  });
}

export async function saveVariantAction(productId: string, variantId: string | null, raw: unknown) {
  return runAction(async () => {
    const ctx = await assertBusiness("products.write");
    const result = await saveVariant(ctx, productId, variantId, raw);
    revalidatePath(`/app/products/${productId}`);
    revalidatePath("/app/inventory");
    return result;
  });
}

export async function deleteVariantAction(productId: string, variantId: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("products.write");
    await deleteVariant(ctx, productId, variantId);
    revalidatePath(`/app/products/${productId}`);
    revalidatePath("/app/inventory");
    return null;
  });
}

export async function moveVariantAction(productId: string, variantId: string, direction: "up" | "down") {
  return runAction(async () => {
    const ctx = await assertBusiness("products.write");
    await moveVariant(ctx, productId, variantId, direction === "up" ? "up" : "down");
    revalidatePath(`/app/products/${productId}`);
    return null;
  });
}

/** FormData with a single "image" file (≤ 5 MB, JPEG/PNG/WebP checked by magic bytes on the server). */
export async function uploadProductImageAction(productId: string, form: FormData) {
  return runAction(async () => {
    const ctx = await assertBusiness("products.write");
    const result = await uploadProductImage(ctx, productId, form.get("image"));
    revalidatePath("/app/products", "layout");
    return result;
  });
}

export async function removeProductImageAction(productId: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("products.write");
    await removeProductImage(ctx, productId);
    revalidatePath("/app/products", "layout");
    return null;
  });
}

/** Applies a price from the calculator. Re-validated by the same product rules on the server. */
export async function applyPriceAction(productId: string, price: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("products.write");
    await setProductPrice(ctx, productId, price);
    revalidatePath("/app/products", "layout");
    return null;
  });
}
