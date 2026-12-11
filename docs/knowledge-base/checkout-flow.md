# Checkout provider selection — 2026-12-04

The owner requested that `/checkout?plan=pro&period=1` use the pricing page style and present Atmos, Click and Payme before showing payment fields. [Checkout source](../../web/src/pages/checkout/index.tsx) now uses the same theme tokens, brand blue, typography, borders and rounded surfaces as [pricing](../../web/src/pages/pricing/index.tsx), including the current light/dark theme.

The first screen presents the selected plan, editable period, authoritative existing pricing display, license name when relevant and three provider buttons. It does not preselect Atmos or show card fields. Choosing Atmos opens the separate payment step at the same checkout route with `provider=atmos`; plan and duration are preserved. Back returns to provider selection. Period is fixed while entering payment details. License name remains editable before submission, including after a page reload; a missing name blocks payment. Card details are cleared when returning to selection and are never placed in the URL.

Click retains its existing official hosted-checkout handler and server readiness gate. Click and Payme remain visible as Coming soon until their production platform integration is ready. Payme's isolated sandbox and the three provider validation orders are unaffected. This UI change does not enable live payments, simulate provider success or bypass fulfillment checks.

Validation: production Vite build, targeted oxlint with zero warnings/errors; browser checks using the actual checkout component with isolated synthetic hooks and payment operations disabled. Checked light/dark appearance, 390px mobile layout, three providers before card fields, Atmos navigation/back, preservation of plan/period, license-name validation and reload recovery, English labels and absence of runtime console errors. No real card details, accounts, orders, OTP submissions or payments were used in browser checks. Preview mocks are excluded from the deployed build and Git commit.

Deployment updated only checkout source and static frontend assets, with index/source backups and old hashed assets retained for open tabs. Public index and checkout chunk were compared to the built release. Atmos/Payme processes and backend start time were preserved; Atmos health, Payme sandbox health and gated Click provider state verified. Authenticated production UI remains dependent on the user's login; full provider payment tests remain separate.

Source is also prepared on `codex/payment-providers-payme-click` alongside the earlier payment commit. GitHub push is still blocked by absent write authentication. No main-branch push or automatic deployment was triggered.

## Click availability update (2026-12-08)

The Click readiness flag is now enabled; its button uses the existing hosted-checkout handler. Earlier Coming soon / gated descriptions are historical. Payme platform checkout remains disabled. [Activation checks and limits](click-activation-20261208.md).

## Current availability (2026-12-10)

Atmos and Click remain enabled. Payme has the production API, official redirect handler and authenticated return polling implemented, but its readiness flag is off because the official Payme window reports an unavailable supplier. Enable only after Payme confirms the correct production cash register and the official window loads. See [Payme production](payme-production.md) for current verification and limits.

## Official checkout correction (2026-12-11)

[Click transport and hosted Atmos checkout](checkout-hosted-fix.md): explicit HTTP purchase bodies fix the reproduced Click rejection; card/OTP forms were removed from both purchase entry points, authoritative quotes and official provider redirects are shared. The official Click page was verified. Atmos API connectivity currently times out from Oracle before authentication; its hosted handoff is implemented but not verified with a real provider draft. Payme remains gated. No charge was made.
