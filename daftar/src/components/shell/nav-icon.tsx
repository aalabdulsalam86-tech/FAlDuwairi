import {
  BarChart3,
  Bell,
  Boxes,
  CalendarDays,
  CreditCard,
  FileSignature,
  FileText,
  Home,
  LifeBuoy,
  Package,
  ReceiptText,
  Settings,
  Shield,
  ShoppingBag,
  Sparkles,
  Store,
  Truck,
  Users,
  UsersRound,
} from "lucide-react";
import type { NavIcon as NavIconKey } from "./nav-config";

const ICONS = {
  home: Home,
  orders: ShoppingBag,
  customers: Users,
  products: Package,
  inventory: Boxes,
  expenses: ReceiptText,
  payments: CreditCard,
  invoices: FileText,
  quotations: FileSignature,
  calendar: CalendarDays,
  deliveries: Truck,
  reports: BarChart3,
  storefront: Store,
  notifications: Bell,
  team: UsersRound,
  subscription: Sparkles,
  settings: Settings,
  help: LifeBuoy,
  admin: Shield,
} satisfies Record<NavIconKey, unknown>;

export function NavIcon({ name, className }: { name: NavIconKey; className?: string }) {
  const Icon = ICONS[name];
  return <Icon className={className} aria-hidden />;
}
