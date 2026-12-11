import { ArrowUpRight, Loader2, ShieldCheck } from 'lucide-react';
import { PaymentProvider } from '@/utils/hosted-payment';

const providers = [
  { id: 'atmos' as const, name: 'ATMOS', color: 'text-[#478AF5]' },
  { id: 'click' as const, name: 'click', color: 'text-[#3478F6]' },
  { id: 'payme' as const, name: 'payme', color: 'text-[#00A69C]' },
];

export default function PaymentProviderButtons({
  enabled,
  busy,
  disabled,
  onChoose,
  language = 'ru',
}: {
  enabled: Record<PaymentProvider, boolean>;
  busy?: PaymentProvider | null;
  disabled?: boolean;
  onChoose: (provider: PaymentProvider) => void;
  language?: string;
}) {
  const en = language.startsWith('en');
  const uz = language.startsWith('uz');
  const unavailable = en
    ? 'Temporarily unavailable'
    : uz
      ? 'Vaqtincha mavjud emas'
      : 'Временно недоступно';
  return (
    <div className="space-y-3" data-testid="payment-provider-selector">
      {providers.map(({ id, name, color }) => (
        <button
          key={id}
          type="button"
          data-testid={`payment-provider-${id}`}
          onClick={() => onChoose(id)}
          disabled={disabled || Boolean(busy) || !enabled[id]}
          className="group flex w-full items-center justify-between gap-4 rounded-2xl border border-border bg-bg-component px-5 py-5 text-left transition-colors enabled:hover:border-[#478AF5] enabled:hover:bg-[#478AF5]/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#478AF5] disabled:cursor-not-allowed disabled:opacity-45"
        >
          <span className="min-w-0">
            <span
              className={`block text-2xl font-extrabold tracking-tight ${color}`}
            >
              {name}
            </span>
            <span className="mt-1 block text-xs leading-5 text-text-secondary">
              {!enabled[id]
                ? unavailable
                : en
                  ? 'Pay on the official website'
                  : uz
                    ? 'Rasmiy saytda to‘lash'
                    : 'На официальном сайте платёжной системы'}
            </span>
          </span>
          {busy === id ? (
            <Loader2 className="size-5 shrink-0 animate-spin text-[#478AF5]" />
          ) : (
            <ArrowUpRight className="size-5 shrink-0 text-text-secondary group-enabled:group-hover:text-[#478AF5]" />
          )}
        </button>
      ))}
      <p className="flex items-start gap-2 pt-2 text-xs leading-5 text-text-secondary">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" />
        {en
          ? 'Card details are entered securely on the payment provider’s website.'
          : uz
            ? 'Karta ma’lumotlari to‘lov tizimining xavfsiz sahifasida kiritiladi.'
            : 'Данные карты вводятся на защищённой странице выбранной платёжной системы.'}
      </p>
    </div>
  );
}
