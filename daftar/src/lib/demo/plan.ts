/**
 * Deterministic plan for the fictional demo business "روز للحلويات / Rose Desserts".
 *
 * Everything here is made up: names are first name + initial, phone numbers are in the unallocated
 * +965 3000 xxxx range, and no figure is hard-coded. Order amounts, payment statuses and profit are computed
 * with the same finance library the app uses, so every dashboard number comes from these records.
 */
import { calculateOrderAmounts, calculateOrderProfit, summarizePayments, type OrderStatus, type PaymentRecord } from "@/lib/finance";
import { addDaysIso } from "@/lib/finance/period";
import { AREAS, GOVERNORATES, type Governorate } from "@/lib/kuwait/areas";

export const DEMO_BUSINESS = { nameAr: "روز للحلويات", nameEn: "Rose Desserts", category: "desserts" } as const;

export interface DemoProduct {
  key: string;
  nameAr: string;
  nameEn: string;
  priceMinor: number;
  costMinor: number;
  packagingMinor: number;
  type: "physical" | "made_to_order" | "custom";
  trackInventory: boolean;
  lowStockThreshold: number | null;
}

export const DEMO_PRODUCTS: DemoProduct[] = [
  { key: "chocolate_cake", nameAr: "كيكة شوكولاتة", nameEn: "Chocolate cake", priceMinor: 12000, costMinor: 4800, packagingMinor: 400, type: "made_to_order", trackInventory: false, lowStockThreshold: null },
  { key: "cheesecake_box", nameAr: "بوكس ميني تشيز كيك", nameEn: "Mini cheesecake box", priceMinor: 8500, costMinor: 3400, packagingMinor: 350, type: "made_to_order", trackInventory: false, lowStockThreshold: null },
  { key: "brownies_box", nameAr: "بوكس براونيز", nameEn: "Brownies box", priceMinor: 6000, costMinor: 2100, packagingMinor: 300, type: "physical", trackInventory: true, lowStockThreshold: 6 },
  { key: "birthday_cake", nameAr: "كيكة عيد ميلاد حسب الطلب", nameEn: "Customized birthday cake", priceMinor: 25000, costMinor: 10500, packagingMinor: 900, type: "custom", trackInventory: false, lowStockThreshold: null },
  { key: "cookies_box", nameAr: "بوكس كوكيز", nameEn: "Cookies box", priceMinor: 4500, costMinor: 1500, packagingMinor: 250, type: "physical", trackInventory: true, lowStockThreshold: 8 },
  { key: "gift_box", nameAr: "بوكس هدايا شوكولاتة", nameEn: "Chocolate gift box", priceMinor: 15000, costMinor: 6200, packagingMinor: 700, type: "physical", trackInventory: true, lowStockThreshold: 5 },
];

/** Stock left at the end of the plan, chosen so one product shows a low-stock alert. */
const FINAL_STOCK: Record<string, number> = { brownies_box: 14, cookies_box: 5, gift_box: 9 };

const FIRST_NAMES_F = ["نورة", "سارة", "فاطمة", "مريم", "دانة", "هيا", "شهد", "لولوة", "منيرة", "العنود", "رهف", "غدير", "بشاير", "جود", "حصة", "أسماء", "دلال", "روان", "عائشة", "ريم", "شيخة", "لطيفة", "أمل", "هند", "نوف", "ياسمين", "زينب", "آمنة", "بدور", "مها"];
const FIRST_NAMES_M = ["محمد", "عبدالله", "خالد", "فهد", "يوسف", "أحمد", "بدر", "سعود", "ناصر", "حمد", "مشاري", "طلال", "عبدالعزيز", "حسين", "جاسم", "علي", "سالم", "فيصل", "مبارك", "عمر"];
const EN_NAMES = ["Sarah K.", "Maria L.", "Anna P.", "Priya S.", "Hannah M.", "Elena R.", "Lina D.", "Grace T.", "Nadia F.", "Julia W."];
const INITIALS = ["أ.", "ب.", "ح.", "خ.", "ر.", "س.", "ش.", "ع.", "ف.", "ق.", "م.", "ن."];
const SLOTS = ["10:00-12:00", "12:00-15:00", "15:00-18:00", "18:00-21:00"];
const ZONE_FEES: Record<Governorate, number> = { capital: 1500, hawalli: 1500, farwaniya: 2000, mubarak_al_kabeer: 2000, ahmadi: 2500, jahra: 2500 };
const CAKE_TEXTS = ["كتابة: Happy Birthday", "كتابة: مبروك التخرج", "لون وردي، طابقين", "ثيم سيارات، طابق واحد", "كتابة: Welcome baby", "بدون مكسرات"];

/** Small seeded PRNG (mulberry32) so the demo is identical on every reset. */
function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!,
    chance: (p: number) => next() < p,
  };
}

export interface DemoCustomer {
  ref: number;
  name: string;
  phone: string;
  preferredLanguage: "ar" | "en";
  instagram: string | null;
  address: { governorate: Governorate; area: string; block: string; street: string; building: string; avenue: string | null };
}

export interface DemoPayment {
  kind: "payment" | "refund";
  amountMinor: number;
  method: "cash" | "knet" | "bank_transfer" | "payment_link";
  refundReason: "return" | "compensation" | "overpayment" | "cancellation" | null;
  isDeposit: boolean;
  paidOn: string;
  hour: number;
}

export interface DemoOrder {
  ref: number;
  customerRef: number;
  status: OrderStatus;
  channel: string;
  priority: "normal" | "high" | "urgent";
  orderDate: string;
  deliveryDate: string;
  deliverySlot: string;
  fulfillment: "delivery" | "pickup";
  items: { productKey: string; name: string; options: string | null; quantity: number; unitPriceMinor: number; unitCostMinor: number }[];
  discountMinor: number;
  deliveryFeeMinor: number;
  customizationCostMinor: number | null;
  packagingCostMinor: number;
  courierCostMinor: number | null;
  processingFeeMinor: number | null;
  payments: DemoPayment[];
  cancelReason: string | null;
  giftMessage: string | null;
  recipientName: string | null;
  /** Derived with the shared finance library (identical to what the app stores after recomputing). */
  amounts: ReturnType<typeof calculateOrderAmounts>;
  summary: ReturnType<typeof summarizePayments>;
  profit: ReturnType<typeof calculateOrderProfit>;
}

export interface DemoExpense {
  categoryKey: string;
  amountMinor: number;
  spentOn: string;
  description: string;
  supplier: string | null;
  method: "cash" | "knet" | "bank_transfer";
}

export interface DemoStockMove {
  productKey: string;
  delta: number;
  reason: "initial" | "purchase";
  note: string;
}

export interface DemoPlan {
  customers: DemoCustomer[];
  orders: DemoOrder[];
  expenses: DemoExpense[];
  stock: DemoStockMove[];
}

const ORDER_COUNT = 250;
const CUSTOMER_COUNT = 60;
const DAYS = 90;

export function buildDemoPlan(today: string, seed = 20261215): DemoPlan {
  const r = rng(seed);
  const start = addDaysIso(today, -(DAYS - 1));
  const product = (key: string) => DEMO_PRODUCTS.find((p) => p.key === key)!;

  // Customers -----------------------------------------------------------------
  const customers: DemoCustomer[] = [];
  const usedNames = new Set<string>();
  for (let i = 0; i < CUSTOMER_COUNT; i++) {
    let name: string;
    const english = i % 9 === 4;
    do {
      name = english ? r.pick(EN_NAMES) : `${r.chance(0.7) ? r.pick(FIRST_NAMES_F) : r.pick(FIRST_NAMES_M)} ${r.pick(INITIALS)}`;
    } while (usedNames.has(name) && usedNames.size < 400);
    usedNames.add(name);
    const governorate = r.pick(GOVERNORATES);
    const area = r.pick(AREAS[governorate]);
    customers.push({
      ref: i,
      name,
      phone: `+9653000${String(i + 1).padStart(4, "0")}`,
      preferredLanguage: english ? "en" : "ar",
      instagram: r.chance(0.5) ? `@demo_customer_${i + 1}` : null,
      address: {
        governorate,
        area: area.slug,
        block: String(r.int(1, 12)),
        street: String(r.int(1, 40)),
        building: String(r.int(1, 120)),
        avenue: r.chance(0.3) ? String(r.int(1, 9)) : null,
      },
    });
  }
  // Some customers order often, most occasionally.
  const weights = customers.map((_, i) => (i < 8 ? 8 : i < 25 ? 3 : 1));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const pickCustomer = () => {
    let x = r.next() * totalWeight;
    for (let i = 0; i < weights.length; i++) {
      x -= weights[i]!;
      if (x <= 0) return i;
    }
    return weights.length - 1;
  };

  // Orders --------------------------------------------------------------------
  const days: string[] = [];
  for (let d = 0; d < ORDER_COUNT; d++) {
    // Gentle growth: later days are a little more likely.
    const t = Math.sqrt(r.next());
    days.push(addDaysIso(start, Math.min(DAYS - 1, Math.floor(t * DAYS))));
  }
  days.sort();

  const orders: DemoOrder[] = [];
  for (let i = 0; i < ORDER_COUNT; i++) {
    const orderDate = days[i]!;
    const customerRef = pickCustomer();
    const customer = customers[customerRef]!;
    const lineCount = r.chance(0.6) ? 1 : r.chance(0.7) ? 2 : 3;
    const keys = new Set<string>();
    while (keys.size < lineCount) {
      const x = r.next();
      keys.add(x < 0.22 ? "chocolate_cake" : x < 0.38 ? "cheesecake_box" : x < 0.56 ? "brownies_box" : x < 0.66 ? "birthday_cake" : x < 0.84 ? "cookies_box" : "gift_box");
    }
    const items = [...keys].map((k) => {
      const p = product(k);
      const quantity = k === "birthday_cake" || k === "chocolate_cake" ? 1 : r.chance(0.7) ? 1 : r.int(2, 3);
      return {
        productKey: k,
        name: customer.preferredLanguage === "en" ? p.nameEn : p.nameAr,
        options: k === "birthday_cake" ? r.pick(CAKE_TEXTS) : null,
        quantity,
        unitPriceMinor: p.priceMinor,
        unitCostMinor: p.costMinor,
      };
    });
    const custom = keys.has("birthday_cake");
    const lead = custom ? r.int(2, 6) : r.int(0, 3);
    const deliveryDate = addDaysIso(orderDate, lead);
    const fulfillment: "delivery" | "pickup" = r.chance(0.78) ? "delivery" : "pickup";
    const subtotal = items.reduce((a, it) => a + it.quantity * it.unitPriceMinor, 0);
    const discountMinor = r.chance(0.14) ? Math.min(subtotal, r.pick([500, 1000, 1500, 2000])) : 0;
    const deliveryFeeMinor = fulfillment === "delivery" ? ZONE_FEES[customer.address.governorate] : 0;
    const packagingCostMinor = items.reduce((a, it) => a + it.quantity * product(it.productKey).packagingMinor, 0);
    const customizationCostMinor = custom ? r.pick([1500, 2000, 2500, 3000]) : null;
    const courierCostMinor = fulfillment === "delivery" && r.chance(0.55) ? (deliveryFeeMinor >= 2500 ? 2000 : 1500) : null;

    // Status from the timeline -----------------------------------------------------------------
    let status: OrderStatus;
    let cancelReason: string | null = null;
    if (deliveryDate < today) {
      const x = r.next();
      if (x < 0.06) {
        status = "cancelled";
        cancelReason = r.pick(["العميل ألغى الطلب", "تغيّر موعد المناسبة", "Customer changed plans"]);
      } else if (x < 0.075) status = "returned";
      else if (deliveryDate >= addDaysIso(today, -2) && x > 0.985) status = "out_for_delivery"; // overdue, needs attention
      else status = "completed";
    } else if (deliveryDate === today) {
      status = r.pick(["ready", "out_for_delivery", "preparing", "completed"] as const);
    } else {
      const x = r.next();
      status = x < 0.25 ? "pending" : x < 0.75 ? "confirmed" : x < 0.9 ? "preparing" : "ready";
    }

    const total = subtotal - discountMinor + deliveryFeeMinor;
    const method = (): DemoPayment["method"] => {
      const x = r.next();
      return x < 0.45 ? "knet" : x < 0.7 ? "payment_link" : x < 0.88 ? "bank_transfer" : "cash";
    };
    const payments: DemoPayment[] = [];
    const pay = (amountMinor: number, on: string, isDeposit: boolean, m = method()) =>
      amountMinor > 0 && payments.push({ kind: "payment", amountMinor, method: m, refundReason: null, isDeposit, paidOn: on > today ? today : on, hour: r.int(9, 22) });
    const deposit = Math.round(total / 2 / 500) * 500;

    if (status === "completed") {
      const x = r.next();
      if (x < 0.6) pay(total, orderDate, false);
      else if (x < 0.91) {
        pay(deposit, orderDate, true);
        pay(total - deposit, deliveryDate, false);
      } else {
        // Partially paid: still owes the rest (outstanding balance).
        pay(deposit, orderDate, true);
      }
      if (x < 0.91 && r.chance(0.02)) {
        payments.push({ kind: "refund", amountMinor: r.pick([1000, 2000, 3000]), method: "knet", refundReason: "compensation", isDeposit: false, paidOn: deliveryDate, hour: 20 });
      }
    } else if (status === "returned") {
      pay(total, orderDate, false, "knet");
      payments.push({ kind: "refund", amountMinor: total, method: "knet", refundReason: "return", isDeposit: false, paidOn: addDaysIso(deliveryDate, 1), hour: 12 });
    } else if (status === "cancelled") {
      if (r.chance(0.5)) {
        pay(deposit, orderDate, true, "knet");
        payments.push({ kind: "refund", amountMinor: deposit, method: "knet", refundReason: "cancellation", isDeposit: false, paidOn: addDaysIso(orderDate, 1), hour: 13 });
      }
    } else {
      const x = r.next();
      if (status !== "pending" && x < 0.5) pay(deposit, orderDate, true);
      else if (status !== "pending" && x < 0.75) pay(total, orderDate, false);
    }
    const processingFeeMinor = payments.some((p) => p.method === "payment_link" && p.kind === "payment") ? 250 : null;

    const amounts = calculateOrderAmounts({
      items: items.map((it) => ({ quantity: it.quantity, unitPriceMinor: it.unitPriceMinor, unitCostMinor: it.unitCostMinor })),
      discountMinor,
      deliveryFeeMinor,
      customizationCostMinor,
      packagingCostMinor,
      courierCostMinor,
      processingFeeMinor,
    });
    const records: PaymentRecord[] = payments.map((p) => ({ kind: p.kind, amountMinor: p.amountMinor, status: "succeeded", refundReason: p.refundReason }));
    const summary = summarizePayments({ totalMinor: amounts.totalMinor, status, payments: records });
    const profit = calculateOrderProfit({
      totalMinor: amounts.totalMinor,
      taxMinor: amounts.taxMinor,
      cogsMinor: amounts.cogsMinor,
      cogsComplete: amounts.cogsComplete,
      directCostsMinor: amounts.directCostsMinor,
      allowanceMinor: summary.allowanceMinor,
    });
    const gift = r.chance(0.12);
    orders.push({
      ref: i,
      customerRef,
      status,
      channel: (() => {
        const x = r.next();
        return x < 0.5 ? "instagram" : x < 0.84 ? "whatsapp" : x < 0.9 ? "tiktok" : x < 0.95 ? "snapchat" : "store";
      })(),
      priority: custom && lead <= 2 ? "high" : "normal",
      orderDate,
      deliveryDate,
      deliverySlot: r.pick(SLOTS),
      fulfillment,
      items,
      discountMinor,
      deliveryFeeMinor,
      customizationCostMinor,
      packagingCostMinor,
      courierCostMinor,
      processingFeeMinor,
      payments,
      cancelReason,
      giftMessage: gift ? r.pick(["كل عام وأنتِ بخير 🤍", "مبروك المولود", "Happy anniversary!"]) : null,
      recipientName: gift ? r.pick(FIRST_NAMES_F) : null,
      amounts,
      summary,
      profit,
    });
  }

  // Inventory -----------------------------------------------------------------
  // Stock is deducted when an order is confirmed; cancelled orders give it back, so they don't count.
  const deducted = (o: DemoOrder) => o.status !== "pending" && o.status !== "cancelled";
  const stock: DemoStockMove[] = [];
  for (const p of DEMO_PRODUCTS.filter((x) => x.trackInventory)) {
    const sold = orders.filter((o) => deducted(o) && o.status !== "returned").reduce((a, o) => a + o.items.filter((it) => it.productKey === p.key).reduce((s, it) => s + it.quantity, 0), 0);
    const batch = Math.max(6, Math.round(sold / 5));
    const purchases = [batch, batch, batch, batch];
    const purchased = purchases.reduce((a, b) => a + b, 0);
    const initial = Math.max(1, FINAL_STOCK[p.key]! + sold - purchased);
    stock.push({ productKey: p.key, delta: initial, reason: "initial", note: "رصيد افتتاحي" });
    for (const q of purchases) stock.push({ productKey: p.key, delta: q, reason: "purchase", note: "دفعة تجهيز جديدة" });
  }

  // Expenses ------------------------------------------------------------------
  const expenses: DemoExpense[] = [];
  const months = new Set(days.map((d) => d.slice(0, 7)));
  for (const m of months) {
    const first = `${m}-01` < start ? start : `${m}-01`;
    expenses.push({ categoryKey: "rent", amountMinor: 250000, spentOn: first, description: "إيجار المطبخ", supplier: null, method: "bank_transfer" });
    expenses.push({ categoryKey: "utilities", amountMinor: r.int(28, 42) * 1000, spentOn: addDaysIso(first, 4), description: "كهرباء وماء وإنترنت", supplier: null, method: "knet" });
    expenses.push({ categoryKey: "salaries", amountMinor: 180000, spentOn: addDaysIso(first, 1), description: "راتب مساعدة المطبخ (دوام جزئي)", supplier: null, method: "bank_transfer" });
    expenses.push({ categoryKey: "subscriptions", amountMinor: 4990, spentOn: addDaysIso(first, 2), description: "اشتراك برنامج تصميم", supplier: null, method: "knet" });
  }
  for (let d = 0; d < DAYS; d += 7) {
    const day = addDaysIso(start, d);
    if (day > today) break;
    expenses.push({ categoryKey: "ingredients", amountMinor: r.int(45, 85) * 1000 + r.pick([0, 250, 500, 750]), spentOn: day, description: "شوكولاتة، زبدة، طحين وكريمة", supplier: "مورد مواد غذائية", method: "knet" });
    expenses.push({ categoryKey: "instagram_ads", amountMinor: r.pick([15000, 20000, 25000, 30000]), spentOn: addDaysIso(day, 2) > today ? day : addDaysIso(day, 2), description: "إعلان ممول في إنستغرام", supplier: null, method: "knet" });
  }
  for (let d = 3; d < DAYS; d += 15) {
    const day = addDaysIso(start, d);
    if (day > today) break;
    expenses.push({ categoryKey: "packaging", amountMinor: r.int(18, 34) * 1000, spentOn: day, description: "علب وأكياس وأشرطة تغليف", supplier: "مورد تغليف", method: "cash" });
  }
  expenses.push({ categoryKey: "equipment", amountMinor: 85000, spentOn: addDaysIso(start, 20), description: "خلاط كهربائي جديد", supplier: null, method: "knet" });
  expenses.push({ categoryKey: "maintenance", amountMinor: 12500, spentOn: addDaysIso(start, 51), description: "صيانة فرن", supplier: null, method: "cash" });
  expenses.sort((a, b) => a.spentOn.localeCompare(b.spentOn));

  return { customers, orders, expenses, stock };
}
