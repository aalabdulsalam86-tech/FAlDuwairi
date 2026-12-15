# Product requirements: Daftar | دفتر

**Slogan:** تجارتك مرتبة · Your business, organized.

## Problem

Home-based and social-media sellers in Kuwait (desserts, perfumes, abayas, gifts, cosmetics, accessories) take orders
over Instagram, WhatsApp and TikTok and track them in chats, notebooks and spreadsheets. They lose orders, forget
deposits and balances, cannot tell which products make money, and waste time writing the same WhatsApp messages.

## Users

| Persona | Needs |
|---|---|
| Owner (often working alone, mostly on a phone) | record an order in under a minute, know who still owes money, see real profit |
| Manager / sales staff | take and update orders, message customers, no access to costs if not allowed |
| Preparation staff | see what to prepare today, mark preparing/ready, no prices |
| Driver | see assigned deliveries with address and maps link, mark delivered or failed |
| Accountant | payments, expenses, reports and exports |
| Daftar platform admin | businesses, subscriptions, support, announcements, system health |

## Principles

Arabic first (RTL) with full English; mobile first from 320px; works on slow networks; every figure computed from
records (no hard-coded or invented numbers); honest labels ("manual record", "link opened", "estimated profit");
no feature is shown before it works; data is never deleted because a subscription ended.

## Scope of the commercial MVP (Phase 1)

| Area | Requirement |
|---|---|
| Accounts | email sign-up with confirmation, sign-in, reset, optional Google/Apple, TOTP 2FA, data export, account deletion |
| Onboarding | 7 steps: business name and type, logo, currency/language, delivery zones and fees, first products, payment methods, finish (14-day Business trial, no card) |
| Dashboard | today's orders and deliveries, sales/collected/outstanding/profit for a period with comparison to the previous period, attention list, deterministic insights from data |
| Orders | create in under a minute, items with variants, discount, delivery fee, deposit, statuses draft → pending → confirmed → preparing → ready → out for delivery → completed, plus cancelled/returned/failed delivery; numbering `DF-2026-0001` (prefix configurable); list, kanban and calendar views; filters and search; duplicate; edit lock after completion |
| Customers | phone-first CRM (E.164), Kuwait addresses (governorate, area, block, street, avenue, building, floor, apartment, PACI number, landmark, maps link), tags, notes, lifetime value and outstanding balance, CSV import |
| Products | catalogue with variants, price, cost, packaging cost, margin and markup calculator, photos, categories, active/public flags |
| Inventory | optional per product; movements ledger (purchase, sale, return, adjustment, waste); low-stock alerts; deduction when an order is confirmed, restoration on cancel/return |
| Payments (System B) | manual records of what customers paid: deposit, balance, refund, void with reason; methods cash, KNET link, bank transfer, payment link, other |
| Expenses | categories (operating vs stock purchases), recurring expenses, receipts |
| Invoices & quotations | numbered, bilingual PDF, public secure link, convert quotation to order |
| WhatsApp | click-to-chat with editable templates (confirmation, reminder, ready, out for delivery, thank you, payment reminder); log "link opened"/"copied" |
| Calendar & deliveries | delivery slots, daily capacity, driver assignment, route list with maps links |
| Reports | sales, profit (gross, contribution, net), products, customers, payments, expenses, outstanding; CSV, Excel, PDF exports |
| Notifications | in-app notifications for low stock, due deliveries, overdue balances, trial ending; email copies |
| Storefront | public page `/s/[slug]` with public products and a WhatsApp order button |
| Team | invite by email, roles, permission overrides, deactivate |
| Subscriptions (System A) | Free 0, Starter 4.990, Business 9.990, Pro 19.990 KD/month; 14-day Business trial; limits enforced on the server; sandbox provider; MyFatoorah/Tap adapters pending credentials |
| Admin | businesses, users, subscriptions, revenue, support tickets, announcements, coupons, audit logs, system health |
| Marketing site | landing, features, pricing, about, FAQ, contact, privacy, terms; no fake testimonials or customer counts |
| PWA | installable, offline page, unsaved order drafts kept locally |

## Plan limits

See SUBSCRIPTIONS.md for the full entitlement table (orders per month, products, team members, storefront, exports,
custom invoice branding). Limits are checked in the database transaction that creates the record.

## Non-functional

- WCAG 2.2 AA: contrast, focus, labels, 44px targets, screen-reader names in Arabic and English.
- Performance targets: Lighthouse mobile > 90, LCP < 2.5 s, INP < 200 ms, CLS < 0.1 on the landing page and dashboard.
- Security: see SECURITY.md. Multi-tenant isolation tested automatically.
- Money: integer minor units, 3-decimal KWD; see FINANCIAL_RULES.md.

## Out of scope for the MVP (see ROADMAP.md)

Automatic WhatsApp sending (Business API), merchant payment collection through Daftar, courier integrations,
accounting exports to external systems, multi-branch businesses, native mobile apps, AI assistant.

## Acceptance

The financial acceptance case in FINANCIAL_RULES.md is automated (unit and database tests). The 22 user journeys in
TESTING.md are automated with Playwright.
