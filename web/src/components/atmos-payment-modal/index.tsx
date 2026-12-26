import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Loader2 } from 'lucide-react';
import paymentService from '@/services/payment-service';
import PaymentProviderButtons from '@/components/payment-provider-buttons';
import { createHostedPayment, PaymentProvider } from '@/utils/hosted-payment';

export interface AtmosPaymentModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  purpose: 'subscription_upgrade' | 'advertiser_deposit';
  planId?: 'plus' | 'pro' | 'enterprise';
  advertiserId?: string;
  amountUsd?: number;
  onSuccess?: (result: any) => void;
}

export default AtmosPaymentModal;

export function AtmosPaymentModal({
  open,
  onOpenChange,
  purpose,
  planId = 'pro',
  advertiserId,
  amountUsd = 40,
}: AtmosPaymentModalProps) {
  const { i18n } = useTranslation();
  const en = i18n.language?.startsWith('en');
  const uz = i18n.language?.startsWith('uz');
  const [providers, setProviders] = useState({
    atmos: false,
    click: false,
    payme: false,
  });
  const [quote, setQuote] = useState<any>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<PaymentProvider | null>(null);
  useEffect(() => {
    // Back/forward cache restores React state without remounting the page.
    const restorePaymentSelection = () => setBusy(null);
    window.addEventListener('pageshow', restorePaymentSelection);
    return () =>
      window.removeEventListener('pageshow', restorePaymentSelection);
  }, []);
  const [loading, setLoading] = useState(false);
  const payload = {
    purpose,
    ...(purpose === 'subscription_upgrade'
      ? { plan_id: planId, months: 1 }
      : { amount_usd: amountUsd, advertiser_id: advertiserId }),
  };
  useEffect(() => {
    if (!open) return;
    let active = true;
    setError('');
    setQuote(null);
    setBusy(null);
    setLoading(true);
    Promise.all([
      paymentService.getPaymentProviders(),
      paymentService.getClickQuote({
        purpose,
        ...(purpose === 'subscription_upgrade'
          ? { plan_id: planId, months: 1 }
          : { amount_usd: amountUsd, advertiser_id: advertiserId }),
      }),
    ])
      .then(([p, q]: any[]) => {
        if (!active) return;
        if (p?.data?.code !== 0 || q?.data?.code !== 0)
          throw new Error(q?.data?.message || 'Не удалось подготовить оплату');
        setProviders(p.data.data);
        setQuote(q.data.data);
      })
      .catch((e: Error) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, purpose, planId, amountUsd, advertiserId]);
  const choose = async (provider: PaymentProvider) => {
    if (busy || !quote) return;
    setBusy(provider);
    setError('');
    try {
      window.location.assign(await createHostedPayment(provider, payload));
    } catch (e: any) {
      setError(e.message || 'Не удалось открыть платёжную систему');
    } finally {
      setBusy(null);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
    >
      <DialogContent className="rounded-3xl border-border bg-bg-component p-6 text-text-primary sm:max-w-md sm:p-7">
        <DialogHeader>
          <DialogTitle>
            {en
              ? 'Choose a payment method'
              : uz
                ? 'To‘lov usulini tanlang'
                : 'Выберите способ оплаты'}
          </DialogTitle>
          <DialogDescription>
            {purpose === 'subscription_upgrade'
              ? `Swipies ${planId.toUpperCase()}`
              : en
                ? 'Advertising balance top-up'
                : uz
                  ? 'Reklama balansini to‘ldirish'
                  : 'Пополнение рекламного баланса'}
          </DialogDescription>
        </DialogHeader>
        {quote && (
          <p className="my-2 text-2xl font-bold">
            {new Intl.NumberFormat('ru-RU').format(quote.amount_uzs)} UZS
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="rounded-xl border border-rose-500/25 bg-rose-500/5 p-3 text-sm text-rose-500"
          >
            {error}
          </p>
        )}
        {loading ? (
          <Loader2 className="mx-auto my-10 size-7 animate-spin text-[#478AF5]" />
        ) : (
          <PaymentProviderButtons
            enabled={providers}
            busy={busy}
            disabled={!quote}
            onChoose={choose}
            language={i18n.language}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
