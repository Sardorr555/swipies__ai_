import paymentService, {
  ClickPurchasePayload,
} from '@/services/payment-service';

export type PaymentProvider = 'atmos' | 'click' | 'payme';

export function officialPaymentUrl(provider: PaymentProvider, value: string) {
  const url = new URL(value);
  const valid =
    provider === 'atmos'
      ? url.origin === 'https://checkout.pays.uz' &&
        url.pathname === '/invoice/get' &&
        Boolean(url.searchParams.get('transactionId'))
      : provider === 'click'
        ? url.origin === 'https://my.click.uz' &&
          url.pathname === '/services/pay/'
        : url.origin === 'https://checkout.paycom.uz' &&
          /^\/[A-Za-z0-9+/=]+$/.test(url.pathname) &&
          !url.search;
  if (!valid || url.username || url.password || url.hash)
    throw new Error('Не удалось получить адрес платёжной системы');
  return url.href;
}

export async function createHostedPayment(
  provider: PaymentProvider,
  payload: ClickPurchasePayload,
) {
  const create =
    provider === 'atmos'
      ? paymentService.createAtmosHosted
      : provider === 'click'
        ? paymentService.createClickPayment
        : paymentService.createPaymePayment;
  const response = await create(payload);
  if (response?.data?.code !== 0 || !response.data.data?.checkout_url) {
    throw new Error(
      response?.data?.message ||
        'Не удалось подготовить оплату. Попробуйте ещё раз.',
    );
  }
  return officialPaymentUrl(provider, response.data.data.checkout_url);
}
