"use server";

import { revalidatePath } from "next/cache";
import { assertBusiness } from "@/server/context";
import { runAction } from "@/server/actions";
import {
  addNote,
  assignTag,
  createCustomer,
  deleteAddress,
  deleteCustomer,
  logWhatsAppOpened,
  mergeCustomers,
  previewImport,
  removeTag,
  runImport,
  saveAddress,
  searchCustomers,
  setDefaultAddress,
  updateCustomer,
} from "@/server/services/customers";

const refresh = (customerId?: string) => {
  revalidatePath("/app/customers");
  if (customerId) revalidatePath(`/app/customers/${customerId}`);
};

export async function createCustomerAction(raw: unknown) {
  return runAction(async () => {
    const ctx = await assertBusiness("customers.write");
    const result = await createCustomer(ctx, raw);
    refresh();
    return result;
  });
}

export async function updateCustomerAction(customerId: string, raw: unknown) {
  return runAction(async () => {
    const ctx = await assertBusiness("customers.write");
    await updateCustomer(ctx, customerId, raw);
    refresh(customerId);
    return null;
  });
}

export async function deleteCustomerAction(customerId: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("customers.write");
    await deleteCustomer(ctx, customerId);
    refresh();
    return null;
  });
}

export async function saveAddressAction(customerId: string, addressId: string | null, raw: unknown) {
  return runAction(async () => {
    const ctx = await assertBusiness("customers.write");
    const result = await saveAddress(ctx, customerId, addressId, raw);
    refresh(customerId);
    return result;
  });
}

export async function setDefaultAddressAction(customerId: string, addressId: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("customers.write");
    await setDefaultAddress(ctx, customerId, addressId);
    refresh(customerId);
    return null;
  });
}

export async function deleteAddressAction(customerId: string, addressId: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("customers.write");
    await deleteAddress(ctx, customerId, addressId);
    refresh(customerId);
    return null;
  });
}

export async function assignTagAction(customerId: string, tag: { id?: string | null; name?: string | null }) {
  return runAction(async () => {
    const ctx = await assertBusiness("customers.write");
    const result = await assignTag(ctx, customerId, { id: tag?.id ?? null, name: tag?.name ?? null });
    refresh(customerId);
    return result;
  });
}

export async function removeTagAction(customerId: string, tagId: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("customers.write");
    await removeTag(ctx, customerId, tagId);
    refresh(customerId);
    return null;
  });
}

export async function addNoteAction(customerId: string, body: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("customers.write");
    const result = await addNote(ctx, customerId, body);
    refresh(customerId);
    return result;
  });
}

export async function searchCustomersAction(query: string, excludeId?: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("customers.read");
    return searchCustomers(ctx, String(query ?? ""), excludeId);
  });
}

export async function mergeCustomersAction(sourceId: string, targetId: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("customers.write");
    const result = await mergeCustomers(ctx, sourceId, targetId);
    refresh(targetId);
    revalidatePath("/app/orders");
    return result;
  });
}

export async function previewImportAction(text: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("customers.write");
    return previewImport(ctx, text);
  });
}

export async function runImportAction(text: string, mode: "skip" | "update") {
  return runAction(async () => {
    const ctx = await assertBusiness("customers.write");
    const result = await runImport(ctx, text, mode);
    refresh();
    return result;
  });
}

export async function logWhatsAppAction(customerId: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("customers.read");
    await logWhatsAppOpened(ctx, customerId);
    return null;
  });
}
