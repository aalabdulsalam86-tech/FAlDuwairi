# Legal review pack (privacy policy and terms)

The pages `/privacy` and `/terms` are drafts, marked "Draft" on the site. Their text is in
`messages/{ar,en}/landing.json` under `legal.privacy` and `legal.terms`. This file is for the lawyer who reviews
them. The development team checked the drafts against what the software does on 2026-12-16, and corrected them
where they were inaccurate. Nobody on the team is a lawyer. Nothing here is legal advice, and no compliance with
any law is claimed.

## 1. Blanks to fill

| Placeholder | Where | Notes |
|---|---|---|
| Operator's legal name and address | Privacy: "Who we are"; Terms: "Accepting these terms" | The company that holds the commercial licence |
| Privacy and support contact emails | Both: "Contact" | Should match `SUPPORT_EMAIL` in the app's settings |
| Country or region of the servers | Privacy: "Where data is stored" | Planned: Frankfurt, Germany (Vercel `fra1`, Supabase `eu-central-1`); see section 2 |
| Providers: hosting, database, email, payments, error monitoring | Privacy: "Who we share data with" | Planned: Vercel, Supabase, Resend, MyFatoorah or Tap, Sentry |
| Backup retention (days) | Privacy: "How long we keep data" | See section 2: up to about 3 months with the backup plan in BACKUP_RESTORE.md |
| Contact form retention | Privacy: "How long we keep data" | The app does not delete contact messages automatically today; choose a period and we will add a deletion job |
| Minimum age | Terms: "Your account" | |
| Refund rules | Terms: "Plans and payment" | |
| Notice period for price changes | Terms: "Plans and payment" | |
| Limitation of liability | Terms | Placeholder text only |
| Governing law and courts | Terms | |

## 2. How the software handles data (facts for the review)

- **Roles.** Each business (the merchant) enters its own customers' data: names, phone numbers, Kuwaiti addresses,
  notes, orders and payments. The draft says Daftar processes that data on the merchant's behalf. Whether a
  separate data processing agreement with merchants is needed is a question for you.
- **Data categories**, as listed in the privacy draft (now accurate):
  - account details;
  - business details;
  - the merchant's customer data;
  - uploads: logo, product photos, order attachments, expense receipts;
  - technical logs and IP addresses, used for rate limiting;
  - contact form messages;
  - subscription status.
- **Not stored:**
  - Card data: subscription payments go through the payment provider's page.
  - Passwords: they are held by the sign-in provider, hashed.
- **Recipients (processors):**
  - hosting (Vercel);
  - database, files and sign-in (Supabase);
  - email (Resend);
  - subscription payments (MyFatoorah or Tap, not connected yet);
  - error monitoring (Sentry, optional).

  Error reports have emails, phone-like numbers, identifiers and tokens removed before they are sent. No analytics
  or advertising tools are used, and no data is sold.
- **Location.** The planned region is Frankfurt, Germany, so data leaves Kuwait. Please confirm whether that is
  allowed, under which conditions, and what the policy must say. A Gulf-region host is possible, but it changes the
  costs.
- **Retention as built:**
  - Data is kept while the account exists. Downgrades and expired subscriptions never delete anything.
  - When a business or account is deleted, access stops immediately and the data is permanently deleted 30 days
    later by a daily job.
  - Backups: Supabase keeps daily backups for 7 days. The recommended independent backups in BACKUP_RESTORE.md keep
    4 weekly and 3 monthly copies, so deleted data can remain in a backup for up to about 3 months. Either the
    policy states this, or the backup plan changes.
  - Audit logs belong to the business and are deleted with it.
- **Device storage:**
  - necessary cookies: sign-in session, language, current business;
  - local storage: appearance and unsaved order drafts;
  - an offline copy of the app's files (service worker).

  No advertising or analytics cookies, so there is currently no cookie banner.
- **WhatsApp.** The app only opens WhatsApp with a prepared message (click-to-chat). The merchant sends it. Nothing
  is sent automatically.
- **Invoices.** Merchants' invoices and Daftar's own subscription invoices are commercial documents. They are not
  presented as tax invoices, and no tax or e-invoicing compliance is claimed.
- **Subscriptions** (Terms: "Plans and payment"):
  - prices in KWD;
  - a 14-day trial without a card, after which the account moves to the Free plan;
  - no automatic renewal (each period is paid by the customer);
  - after cancelling, the plan runs to the end of the paid period;
  - a 7-day grace period after a missed renewal before the account moves to Free.
- **Security** (Privacy: "How we protect data"):
  - Business data is separated by database row-level security.
  - Connections use HTTPS, and files are private with expiring links.
  - Internal review: SECURITY_REVIEW.md. An independent penetration test has not been done.

## 3. Questions for the lawyer

1. Which Kuwaiti rules apply to Daftar and to merchants using it (data protection, e-commerce, consumer
   protection), and what must the policy and terms contain to meet them?
2. Is hosting in the EU acceptable for Kuwaiti merchants' customer data? What notice or consent does it need?
3. Should the terms include a data processing agreement for merchants, or a clause that covers it?
4. Refunds, cancellation and price-change notice for a monthly or yearly subscription without automatic renewal.
5. Minimum age, and whether individuals (not only licensed businesses) may subscribe.
6. Limitation of liability, governing law and courts.
7. Whether the "Draft" banner can be removed once you approve the text. Approve both the Arabic and the English
   text, and say which language prevails.

## 4. After the review

Edit `legal.privacy` and `legal.terms` in both `messages/ar/landing.json` and `messages/en/landing.json` (the
unit tests require identical keys). Then remove the draft notice and set the "Last updated" date in
`src/app/(marketing)/privacy/page.tsx` and `terms/page.tsx`.
