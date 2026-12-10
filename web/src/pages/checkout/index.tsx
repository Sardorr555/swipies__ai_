import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { useSystemConfig } from '@/hooks/use-system-request';
import {
  useFetchUserInfo,
  useFetchTenantInfo,
} from '@/hooks/use-user-setting-request';
import {
  getUserLicensePricing,
  createLicensePay,
  preApplyLicensePay,
  applyLicensePay,
} from '@/services/license-service';
import paymentService from '@/services/payment-service';
import { Routes } from '@/routes';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Loader2,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';
import message from '@/components/ui/message';

// UZS Formatter
const formatUZS = (amount: number) => {
  return new Intl.NumberFormat('uz-UZ', {
    style: 'currency',
    currency: 'UZS',
    maximumFractionDigits: 0,
  }).format(amount);
};

// USD Formatter
const formatUSD = (amount: number) => {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(amount);
};

const generateUUID = () => {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
};

const safeFetchJson = async (
  url: string,
  options?: RequestInit,
  maxRetries = 1,
) => {
  let attempt = 0;
  while (true) {
    attempt++;
    let res: Response;
    try {
      res = await fetch(url, options);
    } catch (err: any) {
      if (attempt <= maxRetries) {
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      throw new Error(
        `Не удалось подключиться к серверу (${err.message || 'Network Error'}). Проверьте подключение к интернету.`,
      );
    }

    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      if (!res.ok) {
        if (
          attempt <= maxRetries &&
          (res.status === 502 || res.status === 503 || res.status === 504)
        ) {
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        if (res.status === 502 || res.status === 503 || res.status === 504) {
          throw new Error(
            `Платежный шлюз временно перегружен (Код ${res.status}). Пожалуйста, нажмите кнопку оплаты еще раз.`,
          );
        }
        throw new Error(
          `Ошибка сервиса оплаты (${res.status}): ${text.slice(0, 120)}`,
        );
      }
    }

    if (!res.ok) {
      if (
        attempt <= maxRetries &&
        (res.status === 502 || res.status === 503 || res.status === 504)
      ) {
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      const errorMsg =
        data?.error ||
        data?.detail ||
        data?.result?.description ||
        data?.message;
      if (errorMsg) {
        throw new Error(errorMsg);
      }
      throw new Error(`Ошибка запроса к платежному шлюзу (${res.status})`);
    }
    return data;
  }
};

const checkoutTranslations: Record<string, any> = {
  en: {
    back: 'Go Back',
    checkoutTitle: 'Secure Checkout',
    checkoutSubtitle:
      'Complete your purchase securely via card using our local and international gateways.',
    plan: 'Plan',
    duration: 'Duration',
    licenseNameLabel: 'License Name',
    licenseNamePlaceholder: 'e.g. Production Server, Dev Environment',
    price: 'Price',
    months: '{{count}} month',
    months_plural: '{{count}} months',
    totalPrice: 'Total Price',
    securePayment: 'Secure Payment Processing',
    cardNumber: 'Card Number',
    expiryDate: 'Expiry Date',
    cvc: 'CVC / CVV',
    cardholderName: 'Cardholder Name',
    cardholderOptional: 'Cardholder Name (Optional)',
    phone: 'Contact / SMS Phone Number',
    phonePlaceholder: '+998 90 123 45 67',
    payButton: 'Pay Now',
    processing: 'Processing transaction...',
    otpTitle: 'Verify Payment',
    otpSubtitle: 'An SMS verification code has been sent to your phone',
    otpLabel: 'Verification Code',
    otpPlaceholder: '000 000',
    verifyButton: 'Verify & Complete',
    cancelUseAnother: 'Cancel payment',
    successTitle: 'Payment Successful!',
    successSubtitle:
      'Your transaction has been processed securely. Your plan has been updated.',
    licenseKeyLabel: 'Your License Key',
    licenseCopySuccess: 'License key copied to clipboard!',
    licenseCopyBtn: 'Copy License Key',
    continueBtn: 'Continue to Dashboard',
    unlimited: 'Unlimited',
    selfHostedUnlimited: 'Self-hosted (Unlimited)',
    periodDiscount: 'Billed total ({{discount}}% discount applied)',
  },
  ru: {
    back: 'Назад',
    checkoutTitle: 'Безопасная оплата',
    checkoutSubtitle:
      'Завершите покупку безопасно картой через наши локальные и международные шлюзы.',
    plan: 'Тариф',
    duration: 'Срок действия',
    licenseNameLabel: 'Имя лицензии',
    licenseNamePlaceholder: 'например, Основной сервер, Разработка',
    price: 'Цена',
    months: '{{count}} месяц',
    months_plural: '{{count}} мес.',
    totalPrice: 'Итого к оплате',
    securePayment: 'Защищенная обработка карт',
    cardNumber: 'Номер карты',
    expiryDate: 'Срок действия',
    cvc: 'CVC / CVV код',
    cardholderName: 'Имя держателя карты',
    cardholderOptional: 'Имя держателя карты (необязательно)',
    phone: 'Номер телефона (для связи и SMS)',
    phonePlaceholder: '+998 90 123 45 67',
    payButton: 'Оплатить сейчас',
    processing: 'Обработка транзакции...',
    otpTitle: 'Подтверждение платежа',
    otpSubtitle: 'SMS-код подтверждения был отправлен на ваш номер телефона',
    otpLabel: 'Код подтверждения',
    otpPlaceholder: '000 000',
    verifyButton: 'Подтвердить и завершить',
    cancelUseAnother: 'Отменить платеж',
    successTitle: 'Оплата прошла успешно!',
    successSubtitle:
      'Ваша транзакция была безопасно обработана. Тариф обновлен.',
    licenseKeyLabel: 'Ваш лицензионный ключ',
    licenseCopySuccess: 'Лицензионный ключ скопирован в буфер обмена!',
    licenseCopyBtn: 'Копировать ключ',
    continueBtn: 'Перейти в личный кабинет',
    unlimited: 'Без ограничений',
    selfHostedUnlimited: 'Локальное хранилище (Без лимита)',
    periodDiscount: 'Итого (скидка {{discount}}% учтена)',
  },
  uz: {
    back: 'Orqaga',
    checkoutTitle: 'Xavfsiz to‘lov',
    checkoutSubtitle:
      'Mahalliy va xalqaro to‘lov tizimlari orqali karta bilan xavfsiz to‘lovni bajaring.',
    plan: 'Tarif',
    duration: 'Amal qilish muddati',
    licenseNameLabel: 'Litsenziya nomi',
    licenseNamePlaceholder: 'masalan, Asosiy server, Sinov muhiti',
    price: 'Narxi',
    months: '{{count}} oy',
    months_plural: '{{count}} oy',
    totalPrice: 'Jami to‘lov',
    securePayment: 'Xavfsiz karta to‘lovlari',
    cardNumber: 'Karta raqami',
    expiryDate: 'Amal qilish muddati',
    cvc: 'CVC / CVV kodi',
    cardholderName: 'Karta egasining ismi',
    cardholderOptional: 'Karta egasining ismi (ixtiyoriy)',
    phone: 'Telefon raqam (SMS va aloqa uchun)',
    phonePlaceholder: '+998 90 123 45 67',
    payButton: 'Hozir to‘lash',
    processing: 'Tranzaksiya bajarilmoqda...',
    otpTitle: 'To‘lovni tasdiqlash',
    otpSubtitle: 'Telefoningizga tasdiqlash kodi yozilgan SMS yuborildi',
    otpLabel: 'Tasdiqlash kodi',
    otpPlaceholder: '000 000',
    verifyButton: 'Tasdiqlash va yakunlash',
    cancelUseAnother: 'To‘lovni bekor qilish',
    successTitle: 'To‘lov muvaffaqiyatli bajarildi!',
    successSubtitle:
      'Tranzaksiyangiz xavfsiz tarzda amalga oshirildi. Tarif yangilandi.',
    licenseKeyLabel: 'Litsenziya kalitingiz',
    licenseCopySuccess: 'Litsenziya kaliti nusxalandi!',
    licenseCopyBtn: 'Kalitni nusxalash',
    continueBtn: 'Boshqaruv paneliga o‘tish',
    unlimited: 'Cheksiz',
    selfHostedUnlimited: 'Lokal xotira (Cheksiz)',
    periodDiscount: 'Jami ({{discount}}% chegirma hisobga olindi)',
  },
};

const checkoutFlowTranslations: Record<string, Record<string, string>> = {
  ru: {
    title: 'Выберите способ оплаты',
    subtitle: 'Проверьте выбранный тариф и продолжите удобным способом.',
    paymentTitle: 'Оплата через Atmos',
    paymentSubtitle: 'Введите данные карты, чтобы завершить покупку.',
    methods: 'Способ оплаты',
    change: 'Изменить способ оплаты',
    soon: 'Скоро',
    loading: 'Загрузка…',
    continueLabel: 'Продолжить',
    hosted: 'Переход на страницу оплаты',
    atmosDescription: 'Uzcard, Humo, Visa и Mastercard',
    clickDescription: 'На официальной странице Click',
    paymeDescription: 'На официальной странице Payme',
    security: 'Оплата обрабатывается выбранной платёжной системой.',
    planStep: 'Тариф',
    methodStep: 'Способ оплаты',
    paymentStep: 'Оплата',
    oneMonth: '1 месяц',
    sixMonths: '6 месяцев',
    year: '12 месяцев',
    licenseRequired: 'Укажите имя лицензии, чтобы выбрать способ оплаты.',
    waiting: 'Ожидаем подтверждение платежа от Click…',
    preparing: 'Подготавливаем оплату…',
    singlePayment: 'Разовая покупка, без автоматических списаний.',
  },
  en: {
    title: 'Choose a payment method',
    subtitle: 'Review your plan and choose how you would like to pay.',
    paymentTitle: 'Pay with Atmos',
    paymentSubtitle: 'Enter your card details to complete your purchase.',
    methods: 'Payment method',
    change: 'Change payment method',
    soon: 'Coming soon',
    loading: 'Loading…',
    continueLabel: 'Continue',
    hosted: 'Continue to payment',
    atmosDescription: 'Uzcard, Humo, Visa and Mastercard',
    clickDescription: 'On the official Click page',
    paymeDescription: 'On the official Payme page',
    security: 'Payments are processed by your selected payment provider.',
    planStep: 'Plan',
    methodStep: 'Payment method',
    paymentStep: 'Payment',
    oneMonth: '1 month',
    sixMonths: '6 months',
    year: '12 months',
    licenseRequired: 'Enter a license name to choose a payment method.',
    waiting: 'Waiting for payment confirmation from Click…',
    preparing: 'Preparing checkout…',
    singlePayment: 'One-off purchase, without automatic debits.',
  },
  uz: {
    title: 'To‘lov usulini tanlang',
    subtitle: 'Tanlangan tarifni tekshiring va qulay usulda davom eting.',
    paymentTitle: 'Atmos orqali to‘lov',
    paymentSubtitle: 'Xaridni yakunlash uchun karta ma’lumotlarini kiriting.',
    methods: 'To‘lov usuli',
    change: 'To‘lov usulini o‘zgartirish',
    soon: 'Tez kunda',
    loading: 'Yuklanmoqda…',
    continueLabel: 'Davom etish',
    hosted: 'To‘lov sahifasiga o‘tish',
    atmosDescription: 'Uzcard, Humo, Visa va Mastercard',
    clickDescription: 'Click rasmiy sahifasida',
    paymeDescription: 'Payme rasmiy sahifasida',
    security: 'To‘lov tanlangan to‘lov tizimi orqali amalga oshiriladi.',
    planStep: 'Tarif',
    methodStep: 'To‘lov usuli',
    paymentStep: 'To‘lov',
    oneMonth: '1 oy',
    sixMonths: '6 oy',
    year: '12 oy',
    licenseRequired: 'To‘lov usulini tanlash uchun litsenziya nomini kiriting.',
    waiting: 'Click to‘lov tasdig‘i kutilmoqda…',
    preparing: 'To‘lov tayyorlanmoqda…',
    singlePayment: 'Avtomatik yechib olishsiz bir martalik xarid.',
  },
};

export default function CheckoutPage() {
  const { i18n } = useTranslation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  // Route query parameters
  const planQuery = (searchParams.get('plan') || 'plus').toLowerCase() as
    | 'plus'
    | 'pro'
    | 'license';
  const periodQuery = Number(searchParams.get('period') || '1');
  const availablePeriods = planQuery === 'license' ? [6, 12] : [1, 6, 12];
  const defaultPeriod = availablePeriods.includes(periodQuery)
    ? periodQuery
    : availablePeriods[0];

  // Translation helpers
  const currentLang = i18n.language || 'en';
  const lang = checkoutTranslations[currentLang]
    ? currentLang
    : currentLang.startsWith('ru')
      ? 'ru'
      : currentLang.startsWith('uz')
        ? 'uz'
        : 'en';
  const tLocal = checkoutTranslations[lang];
  const tFlow = checkoutFlowTranslations[lang];

  // User Data & Subscription check
  const { data: userInfo, loading: userLoading } = useFetchUserInfo();
  const userEmail = userInfo?.email || '';

  const { data: tenantInfo } = useFetchTenantInfo();
  const currentPlan = (tenantInfo?.plan_type || 'free').toLowerCase();
  const expiryDate = tenantInfo?.plan_expiry_date;
  const isPlanExpired = expiryDate
    ? new Date(expiryDate).getTime() < Date.now()
    : false;
  const effectiveCurrentPlan = isPlanExpired ? 'free' : currentPlan;

  const PLAN_RANKS: Record<string, number> = {
    free: 0,
    plus: 1,
    pro: 2,
  };

  const currentRank = PLAN_RANKS[effectiveCurrentPlan] ?? 0;
  const targetRank = PLAN_RANKS[planQuery] ?? 0;

  const isUpgradeBlocked =
    (planQuery === 'plus' || planQuery === 'pro') &&
    targetRank <= currentRank &&
    currentRank > 0;

  const upgradeBlockReason = (() => {
    if (!isUpgradeBlocked) return '';
    if (targetRank === currentRank) {
      return lang === 'ru'
        ? `У вас уже действует подписка ${effectiveCurrentPlan.toUpperCase()}. Повторная покупка того же тарифа не требуется — вы можете только повысить тариф.`
        : lang === 'uz'
          ? `Sizda allaqachon ${effectiveCurrentPlan.toUpperCase()} tarifi faol. Tarifni faqat yuqoriroq darajaga oshirishingiz mumkin.`
          : lang === 'zh'
            ? `您当前已激活 ${effectiveCurrentPlan.toUpperCase()} 计划。您只能升级到更高阶计划。`
            : `You already have an active ${effectiveCurrentPlan.toUpperCase()} subscription. You can only upgrade to a higher tier.`;
    }
    return lang === 'ru'
      ? `Понижение тарифа с ${effectiveCurrentPlan.toUpperCase()} до ${planQuery.toUpperCase()} невозможно при действующей подписке.`
      : lang === 'uz'
        ? `${effectiveCurrentPlan.toUpperCase()} tarifidan ${planQuery.toUpperCase()} tarifiga tushirish mumkin emas.`
        : lang === 'zh'
          ? `在当前订阅有效期间，不支持从 ${effectiveCurrentPlan.toUpperCase()} 降级到 ${planQuery.toUpperCase()}。`
          : `Downgrading from ${effectiveCurrentPlan.toUpperCase()} to ${planQuery.toUpperCase()} is not permitted while your subscription is active.`;
  })();

  // Pricing configs
  const { config, loading: configLoading } = useSystemConfig();
  const [licensePricing, setLicensePricing] = useState<any>(null);
  const [pricingLoading, setPricingLoading] = useState(false);

  // States
  const [selectedPeriod, setSelectedPeriod] = useState(defaultPeriod);
  const [licenseName, setLicenseName] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvc, setCvc] = useState('');
  const [cardName, setCardName] = useState('');
  const [cardPhone, setCardPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [error, setError] = useState('');
  const [payingLoading, setPayingLoading] = useState(false);
  const [transactionId, setTransactionId] = useState<string | null>(null);
  const [maskedPhone, setMaskedPhone] = useState('');
  const [successResult, setSuccessResult] = useState<any>(null);
  const [step, setStep] = useState<'card' | 'otp' | 'success'>('card');
  const [copied, setCopied] = useState(false);
  const providerQuery = searchParams.get('provider');
  const [provider, setProvider] = useState<'click' | 'payme' | 'atmos' | null>(
    providerQuery === 'atmos' ? 'atmos' : null,
  );
  const [providersLoading, setProvidersLoading] = useState(true);
  const [clickEnabled, setClickEnabled] = useState(false);
  const [paymeEnabled, setPaymeEnabled] = useState(false);
  const [clickPending, setClickPending] = useState(false);
  const clickOrderId = searchParams.get('click_order') || '';
  const paymeOrderId = searchParams.get('payme_order') || '';
  const hostedOrderId = paymeOrderId || clickOrderId;
  const hostedGateway = paymeOrderId ? 'payme' : 'click';
  const hostedName = hostedGateway === 'payme' ? 'Payme' : 'Click';
  const hostedWaiting = tFlow.waiting.replace('Click', hostedName);

  useEffect(() => {
    let active = true;
    paymentService
      .getPaymentProviders()
      .then((res: any) => {
        if (active) {
          setClickEnabled(Boolean(res?.data?.data?.click));
          setPaymeEnabled(Boolean(res?.data?.data?.payme));
        }
      })
      .catch(() => {
        if (active) {
          setClickEnabled(false);
          setPaymeEnabled(false);
        }
      })
      .finally(() => {
        if (active) setProvidersLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!hostedOrderId) setProvider(providerQuery === 'atmos' ? 'atmos' : null);
  }, [providerQuery, hostedOrderId]);

  useEffect(() => {
    if (!/^[a-f0-9]{32}$/.test(hostedOrderId)) return;
    let active = true;
    let attempts = 0;
    let timer: ReturnType<typeof setInterval>;
    setProvider(hostedGateway);
    setClickPending(true);
    const readStatus = async () => {
      try {
        const res: any = await (hostedGateway === 'payme'
          ? paymentService.getPaymeOrder(hostedOrderId)
          : paymentService.getClickOrder(hostedOrderId));
        if (!active) return;
        if (res?.data?.code !== 0 || !res.data.data)
          throw new Error(
            res?.data?.message || `${hostedName}: заказ не найден`,
          );
        const order = res.data.data;
        if (order.status === 'paid') {
          setSuccessResult({ ...order, licenseKey: order.license_key });
          setStep('success');
          setClickPending(false);
          clearInterval(timer);
        } else if (order.status === 'canceled' || order.status === 'failed') {
          setError(`Платёж ${hostedName} отменён. Списание не подтверждено.`);
          setClickPending(false);
          clearInterval(timer);
        } else if (++attempts >= 200) {
          setError(
            'Подтверждение ещё не получено. Проверьте историю платежей.',
          );
          setClickPending(false);
          clearInterval(timer);
        }
      } catch (err: any) {
        if (active) {
          setError(err.message || `Не удалось проверить оплату ${hostedName}`);
          setClickPending(false);
          clearInterval(timer);
        }
      }
    };
    timer = setInterval(readStatus, 3000);
    void readStatus();
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [hostedOrderId, hostedGateway, hostedName]);

  const handleHostedPayment = async (gateway: 'click' | 'payme') => {
    if (!(gateway === 'payme' ? paymeEnabled : clickEnabled) || payingLoading)
      return;
    if (isUpgradeBlocked) {
      setError(upgradeBlockReason);
      return;
    }
    if (planQuery === 'license' && !licenseName.trim()) {
      setError(tLocal.licenseNameLabel + ' is required');
      return;
    }
    setPayingLoading(true);
    setError('');
    const gatewayName = gateway === 'payme' ? 'Payme' : 'Click';
    try {
      const payload = {
        purpose:
          planQuery === 'license'
            ? ('license' as const)
            : ('subscription_upgrade' as const),
        plan_id: planQuery,
        months: selectedPeriod,
        license_name: licenseName.trim(),
      };
      const res: any = await (gateway === 'payme'
        ? paymentService.createPaymePayment(payload)
        : paymentService.createClickPayment(payload));
      if (res?.data?.code !== 0 || !res?.data?.data?.checkout_url)
        throw new Error(
          res?.data?.message || `${gatewayName}: не удалось создать заказ`,
        );
      const url = new URL(res.data.data.checkout_url);
      const valid =
        gateway === 'payme'
          ? url.origin === 'https://checkout.paycom.uz' &&
            /^\/[A-Za-z0-9+/=]+$/.test(url.pathname) &&
            !url.search &&
            !url.hash
          : url.origin === 'https://my.click.uz' &&
            url.pathname === '/services/pay/';
      if (!valid) throw new Error(`Некорректный адрес оплаты ${gatewayName}`);
      window.location.assign(url.href);
    } catch (err: any) {
      setError(err.message || `Не удалось открыть ${gatewayName}`);
    } finally {
      setPayingLoading(false);
    }
  };

  // Pre-fill phone if available from user profile
  useEffect(() => {
    if (userInfo?.phone) {
      setCardPhone((current) => current || userInfo.phone);
    }
  }, [userInfo?.phone]);

  // Fetch dynamic license prices
  useEffect(() => {
    if (planQuery === 'license') {
      setPricingLoading(true);
      getUserLicensePricing()
        .then((res) => {
          if (res?.data?.code === 0 && res.data.data) {
            setLicensePricing(res.data.data);
          }
        })
        .catch((err) => console.error('Failed to fetch license prices', err))
        .finally(() => setPricingLoading(false));
    }
  }, [planQuery]);

  // Uzbek user locale check
  const isUzbekistanUser = (() => {
    if (userLoading || !userInfo) return false;
    const phone = userInfo.phone || userInfo.phone_number || '';
    if (phone) {
      const cleanPhone = phone.replace(/[^\d+]/g, '');
      if (cleanPhone.startsWith('+998') || cleanPhone.startsWith('998')) {
        return true;
      }
    }
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz === 'Asia/Tashkent') return true;
    } catch {
      // Ignore
    }
    const langs = navigator.languages || [navigator.language];
    if (langs.some((l) => l.toLowerCase().includes('uz'))) return true;
    return false;
  })();

  // Calculate pricing values
  const getPlanBasePrice = () => {
    if (planQuery === 'license') {
      const p6 = Number(licensePricing?.price_6_months || 300000);
      const p12 = Number(licensePricing?.price_12_months || 500000);
      const pCust = Number(licensePricing?.price_per_month_custom || 50000);
      return selectedPeriod === 6
        ? p6
        : selectedPeriod === 12
          ? p12
          : selectedPeriod * pCust;
    }

    const pricing = config?.pricing || {};
    if (planQuery === 'pro') {
      return isUzbekistanUser
        ? Number(pricing.pro_uzs || 400000)
        : Number(pricing.pro_usd || 40);
    }
    // plus
    return isUzbekistanUser
      ? Number(pricing.plus_uzs || 199000)
      : Number(pricing.plus_usd || 20);
  };

  const basePricePerMonth = getPlanBasePrice();

  const getDiscountRate = () => {
    if (planQuery === 'license') return 0; // license prices are flat/pre-calculated in admin
    if (selectedPeriod === 6) return 0.1; // 10%
    if (selectedPeriod === 12) return 0.2; // 20%
    return 0;
  };

  const discountRate = getDiscountRate();
  const subtotal =
    planQuery === 'license'
      ? basePricePerMonth
      : basePricePerMonth * selectedPeriod;
  const discountAmount = planQuery === 'license' ? 0 : subtotal * discountRate;
  const finalAmount = subtotal - discountAmount;

  // Formatting helper
  const renderPrice = (amount: number) => {
    if (planQuery === 'license') return formatUZS(amount); // License is always billed in UZS via Atmos
    return isUzbekistanUser ? formatUZS(amount) : formatUSD(amount);
  };

  // Card Brand Detection
  const cleanCardNumber = cardNumber.replace(/[^0-9]/g, '');
  const isLocalCard =
    cleanCardNumber.startsWith('8600') ||
    cleanCardNumber.startsWith('9860') ||
    cleanCardNumber.startsWith('5614') ||
    cleanCardNumber.startsWith('5440');

  const isVisaOrMastercard =
    !isLocalCard &&
    (cleanCardNumber.startsWith('4') ||
      (cleanCardNumber.startsWith('5') &&
        !cleanCardNumber.startsWith('5614') &&
        !cleanCardNumber.startsWith('5440')) ||
      cleanCardNumber.startsWith('2') ||
      cleanCardNumber.startsWith('3') ||
      cleanCardNumber.startsWith('6'));

  const getCardBrand = () => {
    if (cleanCardNumber.startsWith('8600')) return 'UZCARD';
    if (cleanCardNumber.startsWith('9860')) return 'HUMO';
    if (cleanCardNumber.startsWith('4')) return 'VISA';
    if (cleanCardNumber.startsWith('5')) return 'MASTERCARD';
    return 'CARD';
  };

  // Format Card Number
  const handleCardNumberChange = (val: string) => {
    const v = val.replace(/\s+/g, '').replace(/[^0-9]/gi, '');
    const parts = [];
    for (let i = 0; i < v.length; i += 4) {
      parts.push(v.substring(i, i + 4));
    }
    setCardNumber(parts.join(' '));
  };

  // Format Expiry
  const handleExpiryChange = (val: string) => {
    const v = val.replace(/\s+/g, '').replace(/[^0-9]/gi, '');
    if (v.length >= 2) {
      setExpiry(v.substring(0, 2) + '/' + v.substring(2, 4));
    } else {
      setExpiry(v);
    }
  };

  const handleCopy = () => {
    if (successResult?.licenseKey) {
      navigator.clipboard.writeText(successResult.licenseKey);
      setCopied(true);
      message.success(tLocal.licenseCopySuccess);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleCardSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isUpgradeBlocked) {
      setError(upgradeBlockReason);
      message.error(upgradeBlockReason);
      return;
    }
    if (planQuery === 'license' && !licenseName.trim()) {
      setError(tLocal.licenseNameLabel + ' is required');
      return;
    }
    if (cleanCardNumber.length !== 16 || expiry.length < 5) {
      setError(
        'Please enter a valid 16-digit card number and expiry date (MM/YY)',
      );
      return;
    }
    setError('');
    setPayingLoading(true);

    try {
      const [month, year] = expiry.split('/');
      const formattedExpiry = `${year}${month}`;
      const USD_RATE = 13000;

      const cardPayload = {
        card_number: cleanCardNumber,
        card_expiry: formattedExpiry,
        expiry: formattedExpiry,
        cardholder_name: cardName.trim() || undefined,
        card_phone: cardPhone.trim() || maskedPhone || undefined,
        card_brand: getCardBrand(),
        cvc: cvc.trim() || undefined,
      };

      if (isVisaOrMastercard) {
        if (cvc.length < 3 || cardName.trim().length === 0) {
          setError(
            'CVC and Cardholder Name are required for international cards',
          );
          setPayingLoading(false);
          return;
        }

        // MPS Payment (Visa/Mastercard)
        const mpsAmount =
          isUzbekistanUser || planQuery === 'license'
            ? finalAmount
            : Math.round(finalAmount * USD_RATE);

        const txData = await safeFetchJson('/api/pay/mps', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pan: cleanCardNumber,
            expiry: formattedExpiry,
            amount: mpsAmount,
            card_name: cardName,
            cvc2: cvc,
            ext_id: generateUUID(),
            email: userEmail,
            plan: planQuery,
            months: selectedPeriod,
            ...cardPayload,
          }),
        });

        if (txData.payload?.redirect_uri) {
          window.location.href = txData.payload.redirect_uri;
          return;
        }

        await triggerProvision();
      } else {
        // Local Uzcard / Humo payment via Atmos
        if (planQuery === 'license') {
          // Use Flask backend API
          const createRes = await createLicensePay(
            licenseName,
            selectedPeriod,
            cardPayload,
          );
          if (createRes?.data?.code !== 0) {
            throw new Error(createRes?.data?.message || 'Payment init failed');
          }
          const txData = createRes.data.data;
          setTransactionId(txData.transaction_id);

          const preRes = await preApplyLicensePay(
            txData.transaction_id,
            cleanCardNumber,
            formattedExpiry,
            cardPayload,
          );
          if (preRes?.data?.code !== 0) {
            throw new Error(preRes?.data?.message || 'Card validation failed');
          }
          const preData = preRes.data.data;
          const phone =
            preData.phone ||
            preData.phone_number ||
            preData.phoneMask ||
            (preData.payload && preData.payload.phone) ||
            '';
          setMaskedPhone(phone);
          if (!cardPhone && phone) setCardPhone(phone);
          setStep('otp');
        } else {
          // Use modern unified Atmos payment service
          const createRes = await paymentService.createAtmosPayment({
            purpose: 'subscription_upgrade',
            plan_id: (planQuery === 'plus' ? 'plus' : 'pro') as any,
            amount_uzs: finalAmount,
            lang: 'uz',
          });

          if (createRes?.data?.code !== 0) {
            throw new Error(
              createRes?.data?.message || 'Payment initiation failed',
            );
          }

          const orderId = createRes.data.data.order_id;
          setTransactionId(orderId);

          const preRes = await paymentService.preApplyCard({
            order_id: orderId,
            card_number: cleanCardNumber,
            expiry: expiry,
          });

          if (preRes?.data?.code !== 0) {
            throw new Error(preRes?.data?.message || 'Card validation failed');
          }

          const preData = preRes.data.data;
          const phone = preData?.phone_masked || '';
          setMaskedPhone(phone);
          if (!cardPhone && phone) setCardPhone(phone);
          setStep('otp');
        }
      }
    } catch (err: any) {
      setError(err.message || 'Payment processing failed. Please try again.');
    } finally {
      setPayingLoading(false);
    }
  };

  const handleOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (otp.length < 6) {
      setError('Please enter the 6-digit confirmation code');
      return;
    }
    setError('');
    setPayingLoading(true);

    const [month, year] = expiry.split('/');
    const formattedExpiry = `${year}${month}`;
    const cardPayload = {
      card_number: cleanCardNumber,
      card_expiry: formattedExpiry,
      expiry: formattedExpiry,
      cardholder_name: cardName.trim() || undefined,
      card_phone: cardPhone.trim() || maskedPhone || undefined,
      card_brand: getCardBrand(),
      cvc: cvc.trim() || undefined,
    };

    try {
      if (planQuery === 'license') {
        // Use Flask backend API
        const confirmRes = await applyLicensePay(
          transactionId || '',
          otp.trim(),
          cardPayload,
        );
        if (confirmRes?.data?.code !== 0) {
          throw new Error(
            confirmRes?.data?.message ||
              'Неверный или просроченный SMS-код подтверждения',
          );
        }
        const confirmData = confirmRes.data.data;
        // In Flask backend, when payment is successful it returns { success: true, license_key: key }
        setSuccessResult({
          success: true,
          licenseKey: confirmData.license_key,
        });
        setStep('success');
      } else {
        // Use unified Atmos payment service
        const applyRes = await paymentService.applyOtp({
          order_id: transactionId || '',
          otp: otp.trim(),
        });

        if (applyRes?.data?.code !== 0) {
          throw new Error(
            applyRes?.data?.message || 'Неверный код подтверждения',
          );
        }

        const fulfillment = applyRes.data.data?.fulfillment;
        setSuccessResult(
          fulfillment || { success: true, plan_type: planQuery },
        );
        setStep('success');
      }
    } catch (err: any) {
      let errorMsg =
        err?.response?.data?.message ||
        err?.message ||
        'Неверный SMS-код подтверждения. Пожалуйста, попробуйте снова.';
      if (
        errorMsg.includes('102') ||
        errorMsg.toLowerCase().includes('verification failed')
      ) {
        errorMsg =
          'Неверный или просроченный SMS-код подтверждения (код 102). Пожалуйста, проверьте код из SMS или запросите новый.';
      } else if (
        errorMsg.toLowerCase().includes('duplicate entry') ||
        errorMsg.toLowerCase().includes('дубликат')
      ) {
        errorMsg =
          'Ключ для этой оплаты уже создан. Проверьте раздел Лицензии в настройках профиля.';
      }
      setError(errorMsg);
    } finally {
      setPayingLoading(false);
    }
  };

  const showProviderSelection =
    step === 'card' && provider !== 'atmos' && !hostedOrderId;
  const purchaseIncomplete =
    isUpgradeBlocked || (planQuery === 'license' && !licenseName.trim());
  const choosePeriod = (months: number) => {
    setSelectedPeriod(months);
    const next = new URLSearchParams(searchParams);
    next.set('period', String(months));
    setSearchParams(next, { replace: true });
  };
  const backToMethods = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('provider');
    setSearchParams(next);
    setProvider(null);
    setError('');
    setCardNumber('');
    setExpiry('');
    setCvc('');
    setOtp('');
  };
  const chooseAtmos = () => {
    if (purchaseIncomplete || payingLoading) return;
    const next = new URLSearchParams(searchParams);
    next.set('provider', 'atmos');
    next.set('period', String(selectedPeriod));
    setSearchParams(next);
    setProvider('atmos');
    setError('');
  };
  const methods = [
    {
      id: 'atmos',
      name: 'Atmos',
      description: tFlow.atmosDescription,
      enabled: true,
    },
    {
      id: 'click',
      name: 'Click',
      description: tFlow.clickDescription,
      enabled: clickEnabled,
    },
    {
      id: 'payme',
      name: 'Payme',
      description: tFlow.paymeDescription,
      enabled: paymeEnabled,
    },
  ];

  if (configLoading || userLoading || pricingLoading) {
    return (
      <div className="flex h-screen w-full flex-col items-center justify-center gap-3 bg-bg-body text-text-secondary">
        <Loader2 className="size-8 animate-spin text-[#478AF5]" />
        <span className="text-sm">{tFlow.preparing}</span>
      </div>
    );
  }

  return (
    <div
      className="h-screen w-full overflow-y-auto bg-bg-body p-4 text-text-primary sm:p-6 md:p-8 lg:p-12"
      data-testid="checkout-page"
    >
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 sm:gap-8">
        <header>
          <button
            type="button"
            disabled={payingLoading || clickPending}
            onClick={() =>
              provider === 'atmos' && step === 'card'
                ? backToMethods()
                : navigate(
                    planQuery === 'license'
                      ? `/user-setting${Routes.License}`
                      : Routes.Pricing,
                  )
            }
            className="mb-6 inline-flex items-center gap-2 text-sm font-medium text-text-secondary transition-colors hover:text-text-primary disabled:opacity-50"
          >
            <ArrowLeft className="size-4" />
            {provider === 'atmos' && step === 'card'
              ? tFlow.change
              : tLocal.back}
          </button>
          {step !== 'success' && (
            <div className="mb-2 text-center">
              <h1 className="mb-3 text-2xl font-extrabold tracking-tight text-text-primary sm:text-3xl md:text-4xl lg:text-5xl">
                {showProviderSelection
                  ? tFlow.title
                  : provider === 'atmos'
                    ? tFlow.paymentTitle
                    : tFlow.paymentStep}
              </h1>
              <p className="mx-auto max-w-2xl text-xs leading-relaxed text-text-secondary sm:text-sm md:text-base">
                {showProviderSelection
                  ? tFlow.subtitle
                  : provider === 'atmos'
                    ? tFlow.paymentSubtitle
                    : hostedWaiting}
              </p>
              <ol
                aria-label={tLocal.checkoutTitle}
                className="mt-6 flex flex-wrap items-center justify-center gap-3 text-xs sm:gap-6"
              >
                {[tFlow.planStep, tFlow.methodStep, tFlow.paymentStep].map(
                  (label, index) => {
                    const active = showProviderSelection
                      ? index === 1
                      : index === 2;
                    const complete = index < (showProviderSelection ? 1 : 2);
                    return (
                      <li
                        key={label}
                        aria-current={active ? 'step' : undefined}
                        className={`flex items-center gap-2 ${active ? 'font-semibold text-[#478AF5]' : 'text-text-secondary'}`}
                      >
                        <span
                          className={`flex size-6 items-center justify-center rounded-full ${active ? 'bg-[#478AF5] text-white' : complete ? 'bg-[#478AF5]/10 text-[#478AF5]' : 'border border-border'}`}
                        >
                          {complete ? (
                            <Check className="size-3.5" />
                          ) : (
                            index + 1
                          )}
                        </span>
                        {label}
                      </li>
                    );
                  },
                )}
              </ol>
            </div>
          )}
        </header>

        {step === 'success' ? (
          <div className="w-full max-w-xl mx-auto flex flex-col items-center justify-center text-center py-8 sm:py-12 space-y-6 sm:space-y-8 relative">
            <div className="relative z-10 space-y-6">
              <div className="inline-flex items-center justify-center p-3 bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 rounded-full ">
                <CheckCircle2 size={48} />
              </div>

              <div className="space-y-2">
                <h1 className="text-2xl sm:text-3xl font-extrabold text-text-primary tracking-tight">
                  {tLocal.successTitle}
                </h1>
                <p className="text-xs sm:text-sm text-text-secondary">
                  {tLocal.successSubtitle}
                </p>
              </div>

              {successResult?.licenseKey ? (
                /* License Key Success View */
                <div className="bg-bg-component border border-border p-5 sm:p-6 rounded-2xl space-y-4 max-w-lg mx-auto ">
                  <div className="text-left space-y-1">
                    <span className="text-[10px] font-bold text-[#478AF5] uppercase tracking-widest">
                      {tLocal.licenseKeyLabel}
                    </span>
                    <div className="flex gap-2 mt-2">
                      <div className="flex-1 bg-bg-input p-3 rounded-xl font-mono text-xs sm:text-sm text-text-primary select-all break-all border border-border">
                        {successResult.licenseKey}
                      </div>
                      <Button
                        onClick={handleCopy}
                        className="bg-[#478AF5] hover:bg-[#3a7ae0] text-white shrink-0 p-3 rounded-xl h-auto"
                      >
                        {copied ? <Check size={16} /> : <Copy size={16} />}
                      </Button>
                    </div>
                  </div>
                </div>
              ) : (
                /* Account Subscription Upgrade View */
                <div className="bg-bg-component border border-border p-5 sm:p-6 rounded-2xl max-w-sm mx-auto ">
                  <div className="flex items-center gap-3 text-left">
                    <div className="p-2.5 bg-[#478AF5]/10 rounded-xl text-[#478AF5]">
                      <Calendar size={20} />
                    </div>
                    <div>
                      <div className="text-[9px] font-bold text-[#478AF5] uppercase tracking-wider">
                        Plan Activated
                      </div>
                      <div className="font-bold text-text-primary text-base capitalize mt-0.5">
                        {planQuery} Plan
                      </div>
                    </div>
                  </div>
                </div>
              )}

              <div className="pt-4">
                <Button
                  onClick={() =>
                    navigate(
                      successResult?.purpose === 'advertiser_deposit'
                        ? '/ads'
                        : planQuery === 'license'
                          ? `/user-setting${Routes.License}`
                          : `/user-setting${Routes.Subscription}`,
                    )
                  }
                  className="bg-[#478AF5] hover:bg-[#3a7ae0] text-white font-bold px-8 py-3 rounded-xl transition-all shadow-lg shadow-none w-full sm:w-auto text-xs sm:text-sm"
                >
                  {tLocal.continueBtn}
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <main className="mx-auto grid w-full max-w-6xl items-start gap-6 lg:grid-cols-[minmax(280px,0.85fr)_minmax(0,1.5fr)] lg:gap-8">
            <aside className="space-y-5" aria-label={tLocal.plan}>
              <Card className="border border-border bg-bg-component  mt-4 sm:mt-5 overflow-hidden relative">
                <div className="absolute top-0 right-0 p-4 opacity-5 pointer-events-none">
                  <CreditCard size={120} className="text-[#478AF5]" />
                </div>
                <CardContent className="p-4 sm:p-5 space-y-4">
                  <div className="flex justify-between items-start">
                    <div>
                      <span className="text-[10px] font-bold tracking-widest text-[#478AF5] uppercase bg-[#478AF5]/10 px-2.5 py-1 rounded-full">
                        {tLocal.plan}
                      </span>
                      <h3 className="text-xl sm:text-2xl font-black text-text-primary mt-1.5 capitalize">
                        {planQuery === 'license'
                          ? 'Self-Hosted License'
                          : planQuery === 'pro'
                            ? 'Pro'
                            : 'Plus'}
                      </h3>
                    </div>
                    <div className="text-right">
                      <span className="text-xs text-text-secondary">
                        {tLocal.price}
                      </span>
                      <div className="text-lg sm:text-xl font-bold text-text-primary mt-0.5">
                        {renderPrice(basePricePerMonth)}
                        {planQuery !== 'license' && (
                          <span className="text-xs text-text-secondary font-normal">
                            /mo
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Period Selector */}
                  <div className="space-y-1.5 pt-3 border-t border-border">
                    <label className="text-xs font-semibold text-text-secondary uppercase tracking-wider">
                      {tLocal.duration}
                    </label>
                    <div
                      className={
                        planQuery === 'license'
                          ? 'grid grid-cols-2 gap-2'
                          : 'grid grid-cols-3 gap-2'
                      }
                    >
                      {planQuery === 'license' ? (
                        // License Durations
                        <>
                          <button
                            onClick={() => choosePeriod(6)}
                            disabled={!showProviderSelection}
                            className={`py-1.5 px-3 rounded-lg border text-xs font-semibold transition-all disabled:cursor-default ${
                              selectedPeriod === 6
                                ? 'bg-[#478AF5]/10 border-[#478AF5] text-[#478AF5] shadow-md shadow-none'
                                : 'bg-bg-body border-border text-text-secondary hover:border-border'
                            }`}
                          >
                            {tFlow.sixMonths}
                          </button>
                          <button
                            onClick={() => choosePeriod(12)}
                            disabled={!showProviderSelection}
                            className={`py-1.5 px-3 rounded-lg border text-xs font-semibold transition-all disabled:cursor-default ${
                              selectedPeriod === 12
                                ? 'bg-[#478AF5]/10 border-[#478AF5] text-[#478AF5] shadow-md shadow-none'
                                : 'bg-bg-body border-border text-text-secondary hover:border-border'
                            }`}
                          >
                            {tFlow.year}
                          </button>
                        </>
                      ) : (
                        // Subscription Durations
                        <>
                          <button
                            onClick={() => choosePeriod(1)}
                            disabled={!showProviderSelection}
                            className={`py-1.5 px-3 rounded-lg border text-xs font-semibold transition-all disabled:cursor-default ${
                              selectedPeriod === 1
                                ? 'bg-[#478AF5]/10 border-[#478AF5] text-[#478AF5] shadow-md shadow-none'
                                : 'bg-bg-body border-border text-text-secondary hover:border-border'
                            }`}
                          >
                            {tFlow.oneMonth}
                          </button>
                          <button
                            onClick={() => choosePeriod(6)}
                            disabled={!showProviderSelection}
                            className={`py-1.5 px-3 rounded-lg border text-xs font-semibold transition-all disabled:cursor-default relative ${
                              selectedPeriod === 6
                                ? 'bg-[#478AF5]/10 border-[#478AF5] text-[#478AF5] shadow-md shadow-none'
                                : 'bg-bg-body border-border text-text-secondary hover:border-border'
                            }`}
                          >
                            {tFlow.sixMonths}
                            <span className="absolute -top-2 right-1 px-1 py-0.5 text-[8px] font-bold bg-[#478AF5] text-white rounded">
                              -10%
                            </span>
                          </button>
                          <button
                            onClick={() => choosePeriod(12)}
                            disabled={!showProviderSelection}
                            className={`py-1.5 px-3 rounded-lg border text-xs font-semibold transition-all disabled:cursor-default relative ${
                              selectedPeriod === 12
                                ? 'bg-[#478AF5]/10 border-[#478AF5] text-[#478AF5] shadow-md shadow-none'
                                : 'bg-bg-body border-border text-text-secondary hover:border-border'
                            }`}
                          >
                            {tFlow.year}
                            <span className="absolute -top-2 right-1 px-1 py-0.5 text-[8px] font-bold bg-[#478AF5] text-white rounded">
                              -20%
                            </span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* License key name (For license plan only) */}
                  {planQuery === 'license' && (
                    <div className="space-y-1.5 pt-3 border-t border-border">
                      <label className="text-xs font-semibold text-text-secondary uppercase tracking-wider block">
                        {tLocal.licenseNameLabel}{' '}
                        <span className="text-rose-500">*</span>
                      </label>
                      <Input
                        placeholder={tLocal.licenseNamePlaceholder}
                        value={licenseName}
                        onChange={(e) => setLicenseName(e.target.value)}
                        aria-label={tLocal.licenseNameLabel}
                        disabled={step !== 'card'}
                        maxLength={120}
                        className="bg-bg-input border-border text-text-primary placeholder:text-text-secondary h-9 text-xs"
                      />
                    </div>
                  )}
                </CardContent>
              </Card>
              <div className="space-y-3 rounded-2xl border border-border bg-bg-component p-5 sm:p-6">
                {planQuery !== 'license' && selectedPeriod > 1 && (
                  <div className="flex items-center justify-between gap-3 text-xs text-text-secondary">
                    <span>
                      {tLocal.periodDiscount.replace(
                        '{{discount}}',
                        String(discountRate * 100),
                      )}
                    </span>
                    <span className="line-through">
                      {renderPrice(subtotal)}
                    </span>
                  </div>
                )}
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm font-semibold text-text-primary">
                    {tLocal.totalPrice}
                  </span>
                  <span className="text-2xl font-extrabold tracking-tight text-[#478AF5]">
                    {renderPrice(finalAmount)}
                  </span>
                </div>
              </div>
            </aside>

            <section
              className="min-w-0 space-y-5"
              aria-label={
                showProviderSelection ? tFlow.methods : tFlow.paymentStep
              }
            >
              {showProviderSelection ? (
                <>
                  <div
                    className="rounded-2xl border border-border bg-bg-component p-5 sm:p-6"
                    data-testid="payment-provider-selector"
                  >
                    <h2 className="mb-5 text-lg font-bold text-text-primary">
                      {tFlow.methods}
                    </h2>
                    {isUpgradeBlocked && (
                      <p
                        role="alert"
                        className="mb-5 rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 text-sm text-amber-600"
                      >
                        {upgradeBlockReason}
                      </p>
                    )}
                    {planQuery === 'license' && !licenseName.trim() && (
                      <p className="mb-5 text-sm text-text-secondary">
                        {tFlow.licenseRequired}
                      </p>
                    )}
                    {error && (
                      <p
                        role="alert"
                        className="mb-5 rounded-xl border border-rose-500/20 bg-rose-500/5 p-3 text-sm text-rose-500"
                      >
                        {error}
                      </p>
                    )}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      {methods.map((method) => (
                        <button
                          key={method.id}
                          type="button"
                          data-testid={`payment-provider-${method.id}`}
                          disabled={
                            providersLoading ||
                            !method.enabled ||
                            purchaseIncomplete ||
                            payingLoading
                          }
                          onClick={
                            method.id === 'atmos'
                              ? chooseAtmos
                              : () =>
                                  handleHostedPayment(
                                    method.id as 'click' | 'payme',
                                  )
                          }
                          className="group flex min-h-[180px] flex-col items-start rounded-xl border border-border bg-bg-component p-4 text-left transition-all enabled:hover:border-[#478AF5] enabled:hover:bg-[#478AF5]/5 enabled:hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#478AF5] focus-visible:ring-offset-2 focus-visible:ring-offset-bg-component disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-[220px]"
                        >
                          <div className="mb-5 flex w-full flex-wrap items-center justify-between gap-2">
                            <span
                              className={`text-xl font-extrabold tracking-tight ${method.id === 'payme' ? 'text-[#00A69C]' : method.id === 'atmos' ? 'text-[#478AF5]' : 'text-text-primary'}`}
                            >
                              {method.name}
                            </span>
                            {!method.enabled && !providersLoading && (
                              <span className="rounded-full bg-bg-body px-2 py-1 text-[10px] font-medium text-text-secondary">
                                {tFlow.soon}
                              </span>
                            )}
                          </div>
                          <span className="mb-6 text-xs leading-relaxed text-text-secondary">
                            {method.description}
                          </span>
                          <span
                            className={`mt-auto flex w-full items-center justify-between gap-2 text-xs font-semibold ${method.enabled ? 'text-[#478AF5]' : 'text-text-secondary'}`}
                          >
                            {providersLoading ? (
                              tFlow.loading
                            ) : payingLoading && method.id !== 'atmos' ? (
                              <Loader2 className="size-4 animate-spin" />
                            ) : method.enabled ? (
                              tFlow.continueLabel
                            ) : (
                              tFlow.soon
                            )}
                            {method.enabled && !providersLoading && (
                              <ArrowRight className="size-4 shrink-0 transition-transform group-enabled:group-hover:translate-x-0.5" />
                            )}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-start justify-center gap-2 px-3 text-center text-xs leading-relaxed text-text-secondary">
                    <ShieldCheck className="mt-0.5 size-4 shrink-0 text-[#42D7E7]" />
                    <span>{tFlow.security}</span>
                  </div>
                </>
              ) : (
                <Card
                  className="space-y-5 rounded-2xl border border-border bg-bg-component p-5 sm:p-6"
                  data-testid="provider-payment-step"
                >
                  <div className="flex items-center gap-2 border-b border-border pb-4">
                    <Lock className="size-4 text-[#42D7E7]" />
                    <h2 className="text-sm font-bold text-text-primary">
                      {provider === 'atmos' ? tFlow.paymentTitle : hostedName}
                    </h2>
                  </div>
                  {(provider === 'click' || provider === 'payme') && (
                    <div className="space-y-4" role="status">
                      {error ? (
                        <p role="alert" className="text-sm text-rose-500">
                          {error}
                        </p>
                      ) : (
                        <p className="flex items-center gap-2 text-sm text-text-secondary">
                          <Loader2 className="size-4 animate-spin text-[#478AF5]" />
                          {hostedWaiting}
                        </p>
                      )}
                    </div>
                  )}
                  {provider === 'atmos' && step === 'card' && (
                    <form
                      onSubmit={handleCardSubmit}
                      className="space-y-4 sm:space-y-5"
                    >
                      {error && (
                        <div className="p-3 text-xs bg-rose-500/10 border border-rose-500/20 text-rose-500 rounded-lg">
                          {error}
                        </div>
                      )}

                      {isUpgradeBlocked && (
                        <div className="p-3.5 bg-amber-500/10 border border-amber-500/30 text-amber-600 rounded-xl flex items-start gap-2.5 text-xs">
                          <ShieldCheck className="size-4 shrink-0 text-amber-400 mt-0.5" />
                          <div className="space-y-2">
                            <p className="font-semibold text-amber-600 leading-relaxed">
                              {upgradeBlockReason}
                            </p>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 text-[11px] border-amber-500/40 text-amber-600 hover:bg-amber-500/20"
                              onClick={() => navigate(Routes.Pricing)}
                            >
                              {lang === 'ru'
                                ? 'Выбрать другой тариф'
                                : lang === 'uz'
                                  ? 'Boshqa tarifni tanlash'
                                  : 'View available plans'}
                            </Button>
                          </div>
                        </div>
                      )}

                      <div className="flex items-center gap-3 rounded-xl border border-border bg-bg-body p-4">
                        <CreditCard className="size-5 text-[#478AF5]" />
                        <span className="text-sm font-semibold text-text-primary">
                          Atmos · {getCardBrand()}
                        </span>
                      </div>

                      {/* Form Inputs */}
                      <div className="space-y-3 sm:space-y-3.5">
                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-text-secondary uppercase">
                            {tLocal.cardNumber}
                          </label>
                          <Input
                            placeholder="8600 0000 0000 0000"
                            aria-label={tLocal.cardNumber}
                            value={cardNumber}
                            onChange={(e) =>
                              handleCardNumberChange(e.target.value)
                            }
                            maxLength={19}
                            className="bg-bg-input border-border text-text-primary placeholder:text-text-secondary font-mono h-9 text-sm"
                            required
                          />
                        </div>

                        {isVisaOrMastercard ? (
                          <>
                            <div className="grid grid-cols-2 gap-3">
                              <div className="space-y-1">
                                <label className="text-xs font-semibold text-text-secondary uppercase">
                                  {tLocal.expiryDate}
                                </label>
                                <Input
                                  placeholder="MM/YY"
                                  aria-label={tLocal.expiryDate}
                                  value={expiry}
                                  onChange={(e) =>
                                    handleExpiryChange(e.target.value)
                                  }
                                  maxLength={5}
                                  className="bg-bg-input border-border text-text-primary placeholder:text-text-secondary font-mono text-center h-9 text-sm"
                                  required
                                />
                              </div>
                              <div className="space-y-1">
                                <label className="text-xs font-semibold text-text-secondary uppercase">
                                  {tLocal.cvc}
                                </label>
                                <Input
                                  type="password"
                                  placeholder="•••"
                                  aria-label={tLocal.cvc}
                                  value={cvc}
                                  onChange={(e) =>
                                    setCvc(
                                      e.target.value.replace(/[^0-9]/g, ''),
                                    )
                                  }
                                  maxLength={4}
                                  className="bg-bg-input border-border text-text-primary placeholder:text-text-secondary text-center h-9 text-sm"
                                  required
                                />
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div className="space-y-1">
                                <label className="text-xs font-semibold text-text-secondary uppercase">
                                  {tLocal.cardholderName}
                                </label>
                                <Input
                                  placeholder="JOHN DOE"
                                  aria-label={tLocal.cardholderName}
                                  value={cardName}
                                  onChange={(e) =>
                                    setCardName(e.target.value.toUpperCase())
                                  }
                                  className="bg-bg-input border-border text-text-primary placeholder:text-text-secondary h-9 text-sm"
                                  required
                                />
                              </div>
                              <div className="space-y-1">
                                <label className="text-xs font-semibold text-text-secondary uppercase">
                                  {tLocal.phone}
                                </label>
                                <Input
                                  placeholder={tLocal.phonePlaceholder}
                                  aria-label={tLocal.phone}
                                  value={cardPhone}
                                  onChange={(e) => setCardPhone(e.target.value)}
                                  className="bg-bg-input border-border text-text-primary placeholder:text-text-secondary font-mono h-9 text-sm"
                                />
                              </div>
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="grid grid-cols-2 gap-3">
                              <div className="space-y-1">
                                <label className="text-xs font-semibold text-text-secondary uppercase">
                                  {tLocal.expiryDate}
                                </label>
                                <Input
                                  placeholder="MM/YY"
                                  aria-label={tLocal.expiryDate}
                                  value={expiry}
                                  onChange={(e) =>
                                    handleExpiryChange(e.target.value)
                                  }
                                  maxLength={5}
                                  className="bg-bg-input border-border text-text-primary placeholder:text-text-secondary font-mono text-center h-9 text-sm"
                                  required
                                />
                              </div>
                              <div className="space-y-1">
                                <label className="text-xs font-semibold text-text-secondary uppercase">
                                  {tLocal.phone}
                                </label>
                                <Input
                                  placeholder={tLocal.phonePlaceholder}
                                  aria-label={tLocal.phone}
                                  value={cardPhone}
                                  onChange={(e) => setCardPhone(e.target.value)}
                                  className="bg-bg-input border-border text-text-primary placeholder:text-text-secondary font-mono h-9 text-sm"
                                />
                              </div>
                            </div>

                            <div className="space-y-1">
                              <label className="text-xs font-semibold text-text-secondary uppercase">
                                {tLocal.cardholderOptional}
                              </label>
                              <Input
                                placeholder="JOHN DOE"
                                aria-label={tLocal.cardholderName}
                                value={cardName}
                                onChange={(e) =>
                                  setCardName(e.target.value.toUpperCase())
                                }
                                className="bg-bg-input border-border text-text-primary placeholder:text-text-secondary h-9 text-sm"
                              />
                            </div>
                          </>
                        )}
                      </div>

                      <Button
                        type="submit"
                        disabled={payingLoading || purchaseIncomplete}
                        className="w-full bg-[#478AF5] hover:bg-[#3a7ae0] disabled:bg-bg-body disabled:opacity-50 text-white font-bold py-2.5 sm:py-3 rounded-xl transition-all shadow-lg shadow-none flex items-center justify-center gap-2"
                      >
                        {payingLoading ? (
                          <>
                            <Loader2 className="animate-spin size-4" />
                            {tLocal.processing}
                          </>
                        ) : isUpgradeBlocked ? (
                          <>
                            <Lock size={14} />
                            {lang === 'ru'
                              ? 'Тариф недоступен для покупки'
                              : lang === 'uz'
                                ? 'Tarif mavjud emas'
                                : 'Plan unavailable'}
                          </>
                        ) : (
                          <>
                            <Lock size={14} />
                            {tLocal.payButton}
                          </>
                        )}
                      </Button>

                      {/* Atmos Security & Privacy Guarantee */}
                      <div className="pt-2 text-center space-y-1 text-[11px] text-text-secondary">
                        <div className="flex items-center justify-center gap-1.5 text-text-secondary font-medium">
                          <ShieldCheck
                            size={14}
                            className="text-emerald-500 shrink-0"
                          />
                          <span>{tFlow.security}</span>
                        </div>
                        <p className="text-[10px] text-text-secondary leading-snug">
                          Нажимая кнопку, вы принимаете{' '}
                          <a
                            href="/privacy-policy"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#478AF5] hover:underline"
                          >
                            Условия оплаты и Политику конфиденциальности
                          </a>
                        </p>
                      </div>
                    </form>
                  )}
                  {provider === 'atmos' && step === 'otp' && (
                    <form onSubmit={handleOtpSubmit} className="space-y-6">
                      <div className="text-center space-y-2">
                        <h3 className="text-lg font-bold text-text-primary">
                          {tLocal.otpTitle}
                        </h3>
                        <p className="text-xs text-text-secondary">
                          {tLocal.otpSubtitle}{' '}
                          {maskedPhone && (
                            <span className="font-semibold text-text-secondary">
                              {maskedPhone}
                            </span>
                          )}
                        </p>
                      </div>

                      {error && (
                        <div className="p-3 text-xs bg-rose-500/10 border border-rose-500/20 text-rose-500 rounded-lg">
                          {error}
                        </div>
                      )}

                      <div className="space-y-2">
                        <label className="text-xs font-semibold text-text-secondary uppercase block text-center">
                          {tLocal.otpLabel}
                        </label>
                        <div className="flex justify-center">
                          <Input
                            placeholder={tLocal.otpPlaceholder}
                            aria-label={tLocal.otpLabel}
                            value={otp}
                            onChange={(e) =>
                              setOtp(e.target.value.replace(/[^0-9]/g, ''))
                            }
                            maxLength={6}
                            className="bg-bg-input border-border text-text-primary placeholder:text-text-secondary font-mono text-center text-2xl tracking-widest max-w-[200px]"
                            required
                            autoFocus
                          />
                        </div>
                      </div>

                      <div className="space-y-2.5 pt-2">
                        <Button
                          type="submit"
                          disabled={payingLoading}
                          className="w-full bg-[#478AF5] hover:bg-[#3a7ae0] disabled:bg-bg-body text-white font-bold py-2.5 sm:py-3 rounded-xl transition-all flex items-center justify-center gap-2 text-xs sm:text-sm"
                        >
                          {payingLoading ? (
                            <>
                              <Loader2 className="animate-spin size-4" />
                              {tLocal.processing}
                            </>
                          ) : (
                            tLocal.verifyButton
                          )}
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => {
                            setStep('card');
                            setOtp('');
                            setError('');
                          }}
                          className="w-full bg-transparent border border-border hover:bg-bg-body text-text-secondary py-2 sm:py-2.5 rounded-xl text-xs"
                        >
                          {tLocal.cancelUseAnother}
                        </Button>
                      </div>
                    </form>
                  )}
                </Card>
              )}
            </section>
          </main>
        )}
      </div>
    </div>
  );
}
