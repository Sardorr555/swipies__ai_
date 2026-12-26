import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Lock,
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  useFetchUserInfo,
  useFetchTenantInfo,
} from '@/hooks/use-user-setting-request';
import paymentService from '@/services/payment-service';
import PaymentProviderButtons from '@/components/payment-provider-buttons';
import { createHostedPayment, PaymentProvider } from '@/utils/hosted-payment';
import { Routes } from '@/routes';

const copy = {
  ru: {
    back: 'Назад',
    title: 'Оформление покупки',
    subtitle: 'Проверьте заказ и выберите удобный способ оплаты.',
    plan: 'Ваш заказ',
    period: 'Срок действия',
    month: 'мес.',
    license: 'Лицензия Swipies',
    name: 'Название лицензии',
    placeholder: 'Например, основной сервер',
    total: 'Итого к оплате',
    method: 'Способ оплаты',
    once: 'Разовая оплата, без автоматических списаний.',
    waiting: 'Ожидаем подтверждение платежа от',
    success: 'Оплата прошла успешно',
    activated: 'Покупка активирована в вашем аккаунте.',
    account: 'Перейти в личный кабинет',
    blocked: 'У вас уже активен этот или более высокий тариф.',
    retry: 'Вернуться к способам оплаты',
    preparing: 'Подготавливаем заказ…',
    checking: 'Проверяем оплату…',
    required: 'Укажите название лицензии',
    error: 'Не удалось подготовить заказ. Обновите страницу.',
    timeout:
      'Подтверждение ещё не получено. Проверьте историю платежей в аккаунте.',
    cancelled: 'Платёж отменён. Вы можете выбрать способ оплаты заново.',
    key: 'Лицензионный ключ',
  },
  en: {
    back: 'Back',
    title: 'Checkout',
    subtitle: 'Review your order and choose how to pay.',
    plan: 'Your order',
    period: 'Duration',
    month: 'mo.',
    license: 'Swipies license',
    name: 'License name',
    placeholder: 'For example, production server',
    total: 'Total',
    method: 'Payment method',
    once: 'One-off payment, without automatic debits.',
    waiting: 'Waiting for payment confirmation from',
    success: 'Payment successful',
    activated: 'Your purchase is active in your account.',
    account: 'Go to your account',
    blocked: 'This or a higher plan is already active.',
    retry: 'Choose a payment method',
    preparing: 'Preparing your order…',
    checking: 'Checking your payment…',
    required: 'Enter a license name',
    error: 'Unable to prepare the order. Please refresh the page.',
    timeout: 'Payment confirmation is pending. Check your payment history.',
    cancelled: 'Payment cancelled. You can choose a payment method again.',
    key: 'License key',
  },
  uz: {
    back: 'Orqaga',
    title: 'Xaridni rasmiylashtirish',
    subtitle: 'Buyurtmani tekshiring va to‘lov usulini tanlang.',
    plan: 'Buyurtmangiz',
    period: 'Amal qilish muddati',
    month: 'oy',
    license: 'Swipies litsenziyasi',
    name: 'Litsenziya nomi',
    placeholder: 'Masalan, asosiy server',
    total: 'Jami to‘lov',
    method: 'To‘lov usuli',
    once: 'Avtomatik yechib olishsiz bir martalik to‘lov.',
    waiting: 'To‘lov tasdig‘i kutilmoqda:',
    success: 'To‘lov muvaffaqiyatli amalga oshirildi',
    activated: 'Xarid hisobingizda faollashtirildi.',
    account: 'Shaxsiy kabinetga o‘tish',
    blocked: 'Sizda bu yoki yuqoriroq tarif allaqachon faol.',
    retry: 'To‘lov usulini tanlash',
    preparing: 'Buyurtma tayyorlanmoqda…',
    checking: 'To‘lov tekshirilmoqda…',
    required: 'Litsenziya nomini kiriting',
    error: 'Buyurtma tayyorlanmadi. Sahifani yangilang.',
    timeout: 'To‘lov tasdig‘i kutilmoqda. To‘lovlar tarixini tekshiring.',
    cancelled:
      'To‘lov bekor qilindi. To‘lov usulini qayta tanlashingiz mumkin.',
    key: 'Litsenziya kaliti',
  },
};

export default function CheckoutPage() {
  const { i18n } = useTranslation();
  const lang = i18n.language?.startsWith('uz')
    ? 'uz'
    : i18n.language?.startsWith('en')
      ? 'en'
      : 'ru';
  const t = copy[lang];
  const navigate = useNavigate();
  const [query, setQuery] = useSearchParams();
  const plan = ['plus', 'pro', 'license'].includes(query.get('plan') || '')
    ? query.get('plan')!
    : 'plus';
  const periods = plan === 'license' ? [6, 12] : [1, 6, 12];
  const period = periods.includes(Number(query.get('period')))
    ? Number(query.get('period'))
    : periods[0];
  const [name, setName] = useState('');
  const [enabled, setEnabled] = useState({
    atmos: false,
    click: false,
    payme: false,
  });
  const [quote, setQuote] = useState<any>(null);
  const [quoteLoading, setQuoteLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<PaymentProvider | null>(null);
  useEffect(() => {
    // Back/forward cache restores React state without remounting the page.
    const restorePaymentSelection = () => setBusy(null);
    window.addEventListener('pageshow', restorePaymentSelection);
    return () =>
      window.removeEventListener('pageshow', restorePaymentSelection);
  }, []);
  const [waiting, setWaiting] = useState(false);
  const [paid, setPaid] = useState<any>(null);
  const [copied, setCopied] = useState(false);
  const { data: user, loading: userLoading } = useFetchUserInfo();
  const { data: tenant } = useFetchTenantInfo();
  const purpose =
    plan === 'license'
      ? ('license' as const)
      : ('subscription_upgrade' as const);
  const orderId =
    query.get('atmos_order') ||
    query.get('click_order') ||
    query.get('payme_order') ||
    '';
  const returnedProvider: PaymentProvider = query.has('atmos_order')
    ? 'atmos'
    : query.has('payme_order')
      ? 'payme'
      : 'click';
  const providerName =
    returnedProvider === 'atmos'
      ? 'ATMOS'
      : returnedProvider === 'payme'
        ? 'Payme'
        : 'Click';
  const ranks: Record<string, number> = { free: 0, plus: 1, pro: 2 };
  const tenantActive =
    !tenant?.plan_expiry_date ||
    new Date(tenant.plan_expiry_date).getTime() > Date.now();
  const blocked =
    purpose !== 'license' &&
    tenantActive &&
    (ranks[tenant?.plan_type || 'free'] || 0) >= ranks[plan];

  useEffect(() => {
    let active = true;
    paymentService
      .getPaymentProviders()
      .then((res: any) => {
        if (active && res?.data?.code === 0)
          setEnabled({
            atmos: Boolean(res.data.data.atmos),
            click: Boolean(res.data.data.click),
            payme: Boolean(res.data.data.payme),
          });
      })
      .catch(() => {
        if (active) setError(t.error);
      });
    return () => {
      active = false;
    };
  }, [t.error]);

  useEffect(() => {
    if (userLoading || orderId) return;
    let active = true;
    setQuoteLoading(true);
    setQuote(null);
    setError('');
    paymentService
      .getClickQuote({ purpose, plan_id: plan, months: period })
      .then((res: any) => {
        if (!active) return;
        if (res?.data?.code !== 0)
          throw new Error(res?.data?.message || t.error);
        setQuote(res.data.data);
      })
      .catch((e: Error) => {
        if (active) setError(e.message || t.error);
      })
      .finally(() => {
        if (active) setQuoteLoading(false);
      });
    return () => {
      active = false;
    };
  }, [purpose, plan, period, userLoading, orderId, t.error]);

  useEffect(() => {
    if (!/^[a-f0-9]{32}$/.test(orderId)) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    let attempts = 0;
    setWaiting(true);
    setError('');
    const read = async () => {
      try {
        const res: any = await (returnedProvider === 'atmos'
          ? paymentService.getOrderStatus(orderId)
          : returnedProvider === 'click'
            ? paymentService.getClickOrder(orderId)
            : paymentService.getPaymeOrder(orderId));
        if (!active) return;
        if (res?.data?.code !== 0 || !res.data.data)
          throw new Error(res?.data?.message || t.error);
        const order = res.data.data;
        setQuote(order);
        setQuoteLoading(false);
        if (order.status === 'paid') {
          setPaid(order);
          setWaiting(false);
          return;
        }
        if (['failed', 'canceled'].includes(order.status)) {
          setError(t.cancelled);
          setWaiting(false);
          return;
        }
        if (++attempts >= 120) {
          setError(t.timeout);
          setWaiting(false);
          return;
        }
        timer = setTimeout(read, 3000);
      } catch (e: any) {
        if (active) {
          setError(e.message || t.error);
          setWaiting(false);
          setQuoteLoading(false);
        }
      }
    };
    void read();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [orderId, returnedProvider, t.cancelled, t.timeout, t.error]);

  const choose = async (provider: PaymentProvider) => {
    if (busy || blocked || !quote || !enabled[provider]) return;
    if (purpose === 'license' && !name.trim()) {
      setError(t.required);
      return;
    }
    setBusy(provider);
    setError('');
    try {
      window.location.assign(
        await createHostedPayment(provider, {
          purpose,
          plan_id: plan,
          months: period,
          ...(purpose === 'license' ? { license_name: name.trim() } : {}),
        }),
      );
    } catch (e: any) {
      setError(e.message || t.error);
    } finally {
      setBusy(null);
    }
  };

  const amount = quote
    ? new Intl.NumberFormat(
        lang === 'uz' ? 'uz-UZ' : lang === 'en' ? 'en-US' : 'ru-RU',
        { maximumFractionDigits: 0 },
      ).format(quote.amount_uzs) + ' UZS'
    : '—';
  const reset = () => {
    const next = new URLSearchParams(query);
    ['atmos_order', 'click_order', 'payme_order', 'provider'].forEach((k) =>
      next.delete(k),
    );
    setQuery(next);
    setError('');
    setWaiting(false);
  };

  return (
    <div
      className="h-screen w-full overflow-y-auto bg-bg-body px-4 py-6 text-text-primary sm:p-8 lg:p-12"
      data-testid="checkout-page"
    >
      <div className="mx-auto max-w-5xl">
        <button
          type="button"
          onClick={() => navigate(-1)}
          disabled={Boolean(busy) || waiting}
          className="mb-8 inline-flex items-center gap-2 text-sm text-text-secondary transition-colors hover:text-text-primary disabled:opacity-40"
        >
          <ArrowLeft className="size-4" />
          {t.back}
        </button>
        {paid ? (
          <section className="mx-auto max-w-xl rounded-3xl border border-border bg-bg-component p-7 text-center sm:p-10">
            <CheckCircle2 className="mx-auto mb-5 size-12 text-emerald-500" />
            <h1 className="text-2xl font-bold">{t.success}</h1>
            <p className="mt-3 text-sm text-text-secondary">{t.activated}</p>
            {paid.license_key && (
              <div className="mt-6 text-left">
                <p className="mb-2 text-sm font-medium">{t.key}</p>
                <div className="flex gap-2">
                  <pre className="min-w-0 flex-1 whitespace-pre-wrap break-all rounded-xl border border-border bg-bg-input p-3 text-xs text-text-primary">
                    {paid.license_key}
                  </pre>
                  <Button
                    aria-label="Copy license key"
                    onClick={async () => {
                      await navigator.clipboard.writeText(paid.license_key);
                      setCopied(true);
                    }}
                  >
                    {copied ? <Check /> : <Copy />}
                  </Button>
                </div>
              </div>
            )}
            <Button
              className="mt-7 w-full rounded-xl bg-[#478AF5] text-white hover:bg-[#3a7ae0]"
              onClick={() =>
                navigate(
                  paid.purpose === 'advertiser_deposit'
                    ? '/ads'
                    : `/user-setting${paid.purpose === 'license' ? Routes.License : Routes.Subscription}`,
                )
              }
            >
              {t.account}
            </Button>
          </section>
        ) : (
          <>
            <header className="mb-8">
              <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
                {t.title}
              </h1>
              <p className="mt-3 text-sm leading-6 text-text-secondary">
                {t.subtitle}
              </p>
            </header>
            <main className="grid items-start gap-6 lg:grid-cols-[0.9fr_1.1fr]">
              <section
                className="rounded-3xl border border-border bg-bg-component p-6 sm:p-7"
                aria-label={t.plan}
              >
                <p className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
                  {t.plan}
                </p>
                <h2 className="mt-3 text-3xl font-bold">
                  {plan === 'license'
                    ? t.license
                    : plan === 'pro'
                      ? 'Pro'
                      : 'Plus'}
                </h2>
                <p className="mb-3 mt-7 text-sm font-medium">{t.period}</p>
                <div className="flex flex-wrap gap-2">
                  {periods.map((months) => (
                    <button
                      type="button"
                      key={months}
                      onClick={() => {
                        const next = new URLSearchParams(query);
                        next.set('period', String(months));
                        next.delete('provider');
                        setQuery(next);
                      }}
                      disabled={Boolean(busy) || Boolean(orderId)}
                      className={`rounded-xl border px-4 py-2.5 text-sm font-medium transition-colors ${period === months ? 'border-[#478AF5] bg-[#478AF5]/10 text-[#478AF5]' : 'border-border text-text-secondary hover:border-[#478AF5]'} disabled:cursor-default`}
                    >
                      {months} {t.month}
                      {plan !== 'license' && months > 1 && (
                        <span className="ml-2 text-xs">
                          −{months === 6 ? 10 : 20}%
                        </span>
                      )}
                    </button>
                  ))}
                </div>
                {purpose === 'license' && !orderId && (
                  <div className="mt-6">
                    <label
                      htmlFor="license-name"
                      className="mb-2 block text-sm font-medium"
                    >
                      {t.name}
                    </label>
                    <Input
                      id="license-name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={t.placeholder}
                      maxLength={120}
                      disabled={Boolean(busy)}
                      className="h-11 rounded-xl border-border bg-bg-input text-text-primary"
                    />
                  </div>
                )}
                <div className="mt-7 border-t border-border pt-6">
                  <p className="text-sm text-text-secondary">{t.total}</p>
                  <div className="mt-2 text-3xl font-bold tracking-tight">
                    {quoteLoading ? (
                      <Loader2 className="size-6 animate-spin" />
                    ) : (
                      amount
                    )}
                  </div>
                  <p className="mt-3 text-xs leading-5 text-text-secondary">
                    {t.once}
                  </p>
                </div>
                {user?.email && (
                  <p className="mt-5 break-all text-xs text-text-secondary">
                    {user.email}
                  </p>
                )}
              </section>
              <section
                className="rounded-3xl border border-border bg-bg-component p-6 sm:p-7"
                aria-label={t.method}
              >
                <h2 className="mb-5 text-lg font-semibold">{t.method}</h2>
                {error && (
                  <p
                    role="alert"
                    className="mb-5 rounded-xl border border-rose-500/25 bg-rose-500/5 px-4 py-3 text-sm leading-6 text-rose-500"
                  >
                    {error}
                  </p>
                )}
                {blocked && !orderId && (
                  <p
                    role="alert"
                    className="mb-5 rounded-xl border border-border p-4 text-sm text-text-secondary"
                  >
                    {t.blocked}
                  </p>
                )}
                {orderId ? (
                  <div className="py-5 text-center">
                    {waiting ? (
                      <>
                        <Loader2 className="mx-auto mb-4 size-8 animate-spin text-[#478AF5]" />
                        <p className="text-sm text-text-secondary">
                          {t.waiting} {providerName}…
                        </p>
                      </>
                    ) : (
                      <Button variant="outline" onClick={reset}>
                        {t.retry}
                      </Button>
                    )}
                  </div>
                ) : quoteLoading || userLoading ? (
                  <p className="flex items-center gap-2 py-8 text-sm text-text-secondary">
                    <Loader2 className="size-4 animate-spin" />
                    {t.preparing}
                  </p>
                ) : (
                  <PaymentProviderButtons
                    enabled={enabled}
                    busy={busy}
                    disabled={Boolean(blocked) || !quote}
                    onChoose={choose}
                    language={lang}
                  />
                )}
              </section>
            </main>
            <p className="mt-7 flex items-center justify-center gap-2 text-xs text-text-secondary">
              <Lock className="size-3.5" />
              Swipies · Secure checkout
            </p>
          </>
        )}
      </div>
    </div>
  );
}
