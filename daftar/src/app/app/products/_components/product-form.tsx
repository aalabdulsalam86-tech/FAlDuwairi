"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Controller, useForm, useWatch } from "react-hook-form";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { ImagePlus, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Label, NativeSelect, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { MoneyInput } from "@/components/app/money-input";
import { UpgradePrompt } from "@/components/app/upgrade-prompt";
import { fieldErrors } from "@/lib/validation/common";
import { IMAGE_ACCEPT, IMAGE_MAX_BYTES, PRODUCT_TYPES, productInputSchema } from "@/lib/validation/product";
import {
  createCategoryAction,
  createProductAction,
  removeProductImageAction,
  updateProductAction,
  uploadProductImageAction,
} from "../actions";
import type { ProductFormValues } from "./form-values";

interface Props {
  mode: "create" | "edit";
  productId?: string;
  initial: ProductFormValues;
  currency: string;
  categories: { id: string; name: string }[];
  initialImageUrl: string | null;
  canSeeCosts: boolean;
  /** inventory.write: may set opening stock. */
  canSetStock: boolean;
  /** Plan includes stock tracking. */
  inventoryFeature: boolean;
  /** Business-wide stock tracking switch (Inventory page). */
  inventoryEnabled: boolean;
  /** Edit mode: product currently holds stock of its own (opening stock no longer applies). */
  hasStock: boolean;
  canManageBilling: boolean;
}

const ACCEPTED = IMAGE_ACCEPT.split(",");

export function ProductForm(props: Props) {
  const t = useTranslations("products");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [limitHit, setLimitHit] = useState(false);
  const [categories, setCategories] = useState(props.categories);
  const [newCategory, setNewCategory] = useState<string | null>(null);
  const [addingCategory, startCategory] = useTransition();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [removeImage, setRemoveImage] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const submitting = useRef(false);

  const { register, control, setValue, getValues } = useForm<ProductFormValues>({ defaultValues: props.initial });
  const tracking = useWatch({ control, name: "trackInventory" });
  const showOpening = props.canSetStock && (props.mode === "create" || (!props.initial.trackInventory && !props.hasStock));
  const trackingAvailable = props.inventoryFeature || props.initial.trackInventory;

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- preview URL follows the picked file and is revoked on change
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const err = (path: string) => {
    const key = errors[path];
    if (!key) return null;
    if (t.has(`errors.${key}` as never)) return t(`errors.${key}` as never);
    return te.has(key as never) ? te(key as never) : te("validation");
  };

  const pickFile = (f: File | null) => {
    setErrors((e) => ({ ...e, image: "" }));
    if (!f) return;
    if (f.size > IMAGE_MAX_BYTES) {
      setErrors((e) => ({ ...e, image: "imageTooLarge" }));
      return;
    }
    if (!ACCEPTED.includes(f.type)) {
      setErrors((e) => ({ ...e, image: "imageType" }));
      return;
    }
    setFile(f);
    setRemoveImage(false);
  };

  const addCategory = () => {
    const name = (newCategory ?? "").trim();
    if (!name) {
      setErrors((e) => ({ ...e, newCategory: "requiredField" }));
      return;
    }
    startCategory(async () => {
      try {
        const res = await createCategoryAction(name);
        if (!res.ok) {
          setErrors((e) => ({ ...e, newCategory: res.fieldErrors?.name ?? res.error }));
          toast.error(te(res.error));
          return;
        }
        setCategories((list) => (list.some((c) => c.id === res.data.id) ? list : [...list, res.data]));
        setValue("categoryId", res.data.id, { shouldDirty: true });
        setNewCategory(null);
        setErrors((e) => ({ ...e, newCategory: "" }));
        toast.success(t("form.categoryCreated"));
      } catch {
        toast.error(te("network"));
      }
    });
  };

  const submit = () => {
    if (submitting.current) return;
    const values = getValues();
    const raw = { ...values, trackInventory: trackingAvailable ? values.trackInventory : false };
    const local = productInputSchema(props.currency).safeParse(raw);
    if (!local.success) {
      setErrors(fieldErrors(local.error));
      toast.error(te("validation"));
      return;
    }
    submitting.current = true;
    setErrors({});
    start(async () => {
      try {
        const res = props.mode === "create" ? await createProductAction(raw) : await updateProductAction(props.productId!, raw);
        if (!res.ok) {
          if (res.error === "plan_limit") setLimitHit(true);
          if (res.fieldErrors) setErrors(res.fieldErrors);
          toast.error(res.error === "plan_limit" ? t("errors.limitReached") : te(res.error));
          return;
        }
        const id = props.mode === "create" ? (res.data as { id: string }).id : props.productId!;
        if (file) {
          const fd = new FormData();
          fd.set("image", file);
          const up = await uploadProductImageAction(id, fd);
          if (!up.ok) toast.error(t("form.imageFailed"));
        } else if (removeImage && props.initialImageUrl) {
          await removeProductImageAction(id);
        }
        toast.success(props.mode === "create" ? t("form.created") : tc("saved"));
        router.push(`/app/products/${id}`);
        router.refresh();
      } catch {
        toast.error(te("network"));
      } finally {
        submitting.current = false;
      }
    });
  };

  const shownImage = preview ?? (removeImage ? null : props.initialImageUrl);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      noValidate
      className="grid gap-4 pb-28 lg:grid-cols-[minmax(0,1fr)_320px] lg:pb-8"
    >
      <div className="flex min-w-0 flex-col gap-4">
        <Card>
          <CardHeader>
            <CardTitle>{t("form.basics")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <Field label={t("form.nameAr")} htmlFor="nameAr" error={err("nameAr")}>
              <Input
                id="nameAr"
                {...register("nameAr")}
                placeholder={t("form.nameArPlaceholder")}
                dir="auto"
                autoFocus={props.mode === "create"}
                aria-invalid={!!errors.nameAr}
                aria-describedby="nameAr-desc"
              />
            </Field>
            <Field label={t("form.nameEn")} htmlFor="nameEn" optional={tc("optional")} error={err("nameEn")}>
              <Input id="nameEn" {...register("nameEn")} dir="ltr" placeholder={t("form.nameEnPlaceholder")} />
            </Field>
            <Field label={t("form.description")} htmlFor="description" optional={tc("optional")} error={err("description")}>
              <Textarea id="description" rows={3} {...register("description")} dir="auto" />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("form.type")} htmlFor="type">
                <NativeSelect id="type" {...register("type")}>
                  {PRODUCT_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {t(`types.${type}`)}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label={t("form.sku")} htmlFor="sku" optional={tc("optional")} error={err("sku")} hint={t("form.skuHint")}>
                <Input id="sku" {...register("sku")} dir="ltr" className="num" autoComplete="off" aria-describedby="sku-desc" />
              </Field>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="categoryId">
                {t("form.category")}
                <span className="ms-1 text-xs font-normal text-muted">({tc("optional")})</span>
              </Label>
              {newCategory === null ? (
                <div className="flex gap-2">
                  <NativeSelect id="categoryId" {...register("categoryId")} className="flex-1">
                    <option value="">{t("form.noCategory")}</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </NativeSelect>
                  <Button type="button" variant="outline" onClick={() => setNewCategory("")}>
                    <Plus />
                    {t("form.newCategory")}
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  <div className="flex gap-2">
                    <Input
                      id="categoryId"
                      value={newCategory}
                      onChange={(e) => setNewCategory(e.target.value)}
                      placeholder={t("form.newCategoryPlaceholder")}
                      aria-label={t("form.newCategoryName")}
                      maxLength={60}
                      dir="auto"
                      autoFocus
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addCategory();
                        }
                      }}
                    />
                    <Button type="button" onClick={addCategory} loading={addingCategory}>
                      {tc("add")}
                    </Button>
                    <Button type="button" variant="ghost" onClick={() => setNewCategory(null)}>
                      {tc("cancel")}
                    </Button>
                  </div>
                  {err("newCategory") ? (
                    <p className="text-sm text-danger-text" role="alert">
                      {err("newCategory")}
                    </p>
                  ) : null}
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("form.pricing")}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <Field label={t("form.price")} htmlFor="price" error={err("price")}>
              <MoneyInput id="price" currency={props.currency} locale={locale} {...register("price")} aria-invalid={!!errors.price} />
            </Field>
            {props.canSeeCosts ? (
              <>
                <Field label={t("form.cost")} htmlFor="cost" optional={tc("optional")} error={err("cost")} hint={t("form.costHint")}>
                  <MoneyInput id="cost" currency={props.currency} locale={locale} {...register("cost")} aria-describedby="cost-desc" />
                </Field>
                <Field
                  label={t("form.packagingCost")}
                  htmlFor="packagingCost"
                  optional={tc("optional")}
                  error={err("packagingCost")}
                  hint={t("form.packagingHint")}
                >
                  <MoneyInput
                    id="packagingCost"
                    currency={props.currency}
                    locale={locale}
                    {...register("packagingCost")}
                    aria-describedby="packagingCost-desc"
                  />
                </Field>
              </>
            ) : null}
            <Field label={t("form.prepMinutes")} htmlFor="prepMinutes" optional={tc("optional")} error={err("prepMinutes")}>
              <Input id="prepMinutes" inputMode="numeric" dir="ltr" className="num" {...register("prepMinutes")} />
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>{t("form.inventory")}</CardTitle>
              <CardDescription className="mt-1">{t("form.inventoryHint")}</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {trackingAvailable ? (
              <>
                <Controller
                  control={control}
                  name="trackInventory"
                  render={({ field }) => (
                    <div className="flex min-h-11 items-center justify-between gap-3">
                      <Label htmlFor="trackInventory">{t("form.trackInventory")}</Label>
                      <Switch id="trackInventory" checked={field.value} onCheckedChange={field.onChange} />
                    </div>
                  )}
                />
                {tracking ? (
                  <>
                    {!props.inventoryEnabled ? (
                      <p className="rounded-md bg-info-soft px-3 py-2 text-sm text-info">{t("form.inventoryOff")}</p>
                    ) : null}
                    <div className="grid gap-3 sm:grid-cols-2">
                      {showOpening ? (
                        <Field
                          label={t("form.openingStock")}
                          htmlFor="openingStock"
                          optional={tc("optional")}
                          error={err("openingStock")}
                          hint={t("form.openingStockHint")}
                        >
                          <Input
                            id="openingStock"
                            inputMode="numeric"
                            dir="ltr"
                            className="num"
                            {...register("openingStock")}
                            aria-describedby="openingStock-desc"
                          />
                        </Field>
                      ) : null}
                      <Field
                        label={t("form.lowStockThreshold")}
                        htmlFor="lowStockThreshold"
                        optional={tc("optional")}
                        error={err("lowStockThreshold")}
                        hint={t("form.lowStockHint")}
                      >
                        <Input
                          id="lowStockThreshold"
                          inputMode="numeric"
                          dir="ltr"
                          className="num"
                          {...register("lowStockThreshold")}
                          aria-describedby="lowStockThreshold-desc"
                        />
                      </Field>
                    </div>
                    {props.mode === "edit" && !showOpening ? <p className="text-xs text-muted">{t("form.stockViaAdjust")}</p> : null}
                  </>
                ) : null}
              </>
            ) : (
              <UpgradePrompt feature="inventory" canManageBilling={props.canManageBilling} />
            )}
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-col gap-4">
        <Card>
          <CardHeader>
            <CardTitle>{t("form.image")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-md border border-dashed border-border-strong bg-surface-2">
              {shownImage ? (
                <Image src={shownImage} alt={t("form.imagePreview")} fill unoptimized sizes="320px" className="object-cover" />
              ) : (
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  className="flex size-full flex-col items-center justify-center gap-2 text-sm text-muted"
                >
                  <ImagePlus className="size-8" aria-hidden />
                  {t("form.chooseImage")}
                </button>
              )}
            </div>
            <input
              ref={fileInput}
              id="image"
              type="file"
              accept={IMAGE_ACCEPT}
              className="sr-only"
              aria-label={t("form.chooseImage")}
              onChange={(e) => {
                pickFile(e.target.files?.[0] ?? null);
                e.target.value = "";
              }}
            />
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => fileInput.current?.click()}>
                <ImagePlus />
                {shownImage ? t("form.changeImage") : t("form.chooseImage")}
              </Button>
              {shownImage ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setFile(null);
                    setPreview(null);
                    setRemoveImage(true);
                  }}
                >
                  <Trash2 />
                  {t("form.removeImage")}
                </Button>
              ) : null}
            </div>
            {err("image") ? (
              <p className="text-sm text-danger-text" role="alert">
                {err("image")}
              </p>
            ) : (
              <p className="text-xs text-muted">{t("form.imageHint")}</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex flex-col gap-3">
            <Controller
              control={control}
              name="isActive"
              render={({ field }) => (
                <div className="flex min-h-11 items-center justify-between gap-3">
                  <Label htmlFor="isActive">{t("form.isActive")}</Label>
                  <Switch id="isActive" checked={field.value} onCheckedChange={field.onChange} />
                </div>
              )}
            />
            <p className="text-xs text-muted">{t("form.isActiveHint")}</p>
          </CardContent>
        </Card>

        {limitHit ? (
          <UpgradePrompt description={t("errors.limitReached")} canManageBilling={props.canManageBilling} />
        ) : null}

        <div className="fixed inset-x-0 bottom-[calc(56px+env(safe-area-inset-bottom))] z-30 border-t border-border bg-surface/95 px-4 py-3 backdrop-blur lg:static lg:border-0 lg:bg-transparent lg:p-0">
          <Button type="submit" size="lg" loading={pending} className="w-full">
            {props.mode === "create" ? t("form.create") : t("form.save")}
          </Button>
        </div>
      </div>
    </form>
  );
}
