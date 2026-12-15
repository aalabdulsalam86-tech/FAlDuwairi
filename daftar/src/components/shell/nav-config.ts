import type { Feature } from "@/lib/entitlements";
import type { Permission } from "@/server/context";

export type NavIcon =
  | "home"
  | "orders"
  | "customers"
  | "products"
  | "inventory"
  | "expenses"
  | "payments"
  | "invoices"
  | "quotations"
  | "calendar"
  | "deliveries"
  | "reports"
  | "storefront"
  | "notifications"
  | "team"
  | "subscription"
  | "settings"
  | "help"
  | "admin";

export interface NavItemConfig {
  key: NavIcon;
  href: string;
  group: "sales" | "money" | "operations" | "account";
  /** Any one of these permissions shows the item. */
  anyOf?: Permission[];
  feature?: Feature;
}

export const NAV_ITEMS: NavItemConfig[] = [
  { key: "home", href: "/app/dashboard", group: "sales" },
  { key: "orders", href: "/app/orders", group: "sales", anyOf: ["orders.read", "orders.read_assigned"] },
  { key: "customers", href: "/app/customers", group: "sales", anyOf: ["customers.read"] },
  { key: "products", href: "/app/products", group: "sales", anyOf: ["products.read"] },
  { key: "quotations", href: "/app/quotations", group: "sales", anyOf: ["invoices.read"] },
  { key: "storefront", href: "/app/storefront", group: "sales", anyOf: ["business.manage"] },
  { key: "payments", href: "/app/payments", group: "money", anyOf: ["payments.read"] },
  { key: "expenses", href: "/app/expenses", group: "money", anyOf: ["expenses.read"] },
  { key: "invoices", href: "/app/invoices", group: "money", anyOf: ["invoices.read"] },
  { key: "reports", href: "/app/reports", group: "money", anyOf: ["reports.financial", "orders.read"] },
  { key: "calendar", href: "/app/calendar", group: "operations", anyOf: ["orders.read", "orders.read_assigned"] },
  { key: "deliveries", href: "/app/deliveries", group: "operations", anyOf: ["orders.read", "deliveries.read_assigned"] },
  { key: "inventory", href: "/app/inventory", group: "operations", anyOf: ["inventory.read"] },
  { key: "notifications", href: "/app/notifications", group: "account" },
  { key: "team", href: "/app/team", group: "account", anyOf: ["team.manage"] },
  { key: "subscription", href: "/app/subscription", group: "account", anyOf: ["billing.manage"] },
  { key: "settings", href: "/app/settings", group: "account" },
  { key: "help", href: "/app/help", group: "account" },
];

export function visibleNav(permissions: ReadonlySet<Permission>): NavItemConfig[] {
  return NAV_ITEMS.filter((item) => !item.anyOf || item.anyOf.some((p) => permissions.has(p)));
}
