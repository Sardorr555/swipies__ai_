import request from '@/utils/request';

export interface ResponseData<T = any> {
  code: number;
  message: string;
  data: T;
}

export interface PaymentOrderCreatePayload {
  purpose: 'subscription_upgrade' | 'advertiser_deposit';
  plan_id?: 'plus' | 'pro' | 'enterprise';
  advertiser_id?: string;
  amount_uzs?: number;
  amount_usd?: number;
  promo_code?: string;
  lang?: string;
}

export interface PaymentOrderCreateResult {
  order_id: string;
  transaction_id: string;
  amount_uzs: number;
  amount_usd: number;
  purpose: string;
  plan_id?: string;
  advertiser_id?: string;
  currency: string;
  status: string;
  checkout_url?: string;
}

export interface PreApplyCardPayload {
  order_id: string;
  card_number: string;
  expiry: string;
}

export interface PreApplyCardResult {
  order_id: string;
  status: 'waiting_otp';
  phone_masked: string;
  card_masked: string;
}

export interface ApplyOtpPayload {
  order_id: string;
  otp: string;
}

export interface ApplyOtpResult {
  order_id: string;
  status: 'paid';
  purpose: string;
  plan_id?: string;
  amount_usd: number;
  amount_uzs: number;
  fulfillment?: {
    success: boolean;
    plan_type?: string;
    plan_expiry_date?: string;
    message?: string;
    deposit_amount_usd?: number;
    deposit_success?: boolean;
  };
}

export interface PaymentOrderItem {
  id: string;
  gateway: string;
  external_transaction_id: string;
  purpose: string;
  plan_id?: string;
  amount_uzs: number;
  amount_usd: number;
  currency: string;
  status: 'pending' | 'waiting_otp' | 'paid' | 'failed' | 'canceled';
  card_masked?: string;
  phone_masked?: string;
  checkout_url?: string;
  created_at: number;
}

export interface ClickPurchasePayload {
  purpose: 'subscription_upgrade' | 'license' | 'advertiser_deposit';
  plan_id?: string;
  months?: number;
  license_name?: string;
  amount_uzs?: number;
  amount_usd?: number;
  advertiser_id?: string;
  promo_code?: string;
}

const paymentService = {
  getPaymentProviders: () => request.get<ResponseData>('/v1/click/providers'),
  getClickQuote: (payload: ClickPurchasePayload) =>
    request.post<ResponseData>('/v1/click/quote', { data: payload }),
  createClickPayment: (payload: ClickPurchasePayload) =>
    request.post<ResponseData>('/v1/click/create', { data: payload }),
  getClickOrder: (orderId: string) =>
    request.get<ResponseData>(
      `/v1/click/orders/${encodeURIComponent(orderId)}`,
    ),
  getPaymeQuote: (payload: ClickPurchasePayload) =>
    request.post<ResponseData>('/v1/payme/quote', { data: payload }),
  createPaymePayment: (payload: ClickPurchasePayload) =>
    request.post<ResponseData>('/v1/payme/create', { data: payload }),
  getPaymeOrder: (orderId: string) =>
    request.get<ResponseData>(
      `/v1/payme/orders/${encodeURIComponent(orderId)}`,
    ),
  createAtmosHosted: (payload: ClickPurchasePayload) =>
    request.post<ResponseData>('/v1/payment/atmos/hosted', { data: payload }),
  createAtmosPayment: (payload: PaymentOrderCreatePayload) =>
    request.post<ResponseData<PaymentOrderCreateResult>>(
      '/v1/payment/atmos/create',
      { data: payload },
    ),

  preApplyCard: (payload: PreApplyCardPayload) =>
    request.post<ResponseData<PreApplyCardResult>>(
      '/v1/payment/atmos/pre-apply',
      { data: payload },
    ),

  applyOtp: (payload: ApplyOtpPayload) =>
    request.post<ResponseData<ApplyOtpResult>>('/v1/payment/atmos/apply', {
      data: payload,
    }),

  listPaymentOrders: () =>
    request.get<ResponseData<PaymentOrderItem[]>>('/v1/payment/orders'),

  getOrderStatus: (orderId: string) =>
    request.get<ResponseData<PaymentOrderItem>>(
      `/v1/payment/orders/${orderId}`,
    ),
};

export default paymentService;
