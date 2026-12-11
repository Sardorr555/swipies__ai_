"""Authoritative pricing, owned orders and atomic purchase grants shared by hosted gateways."""
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
import os
import uuid
import time
import peewee

def decimal_amount(value):
    try:
        result = Decimal(str(value))
        if not result.is_finite() or result <= 0 or result > 1_000_000_000:
            raise ValueError()
        return result
    except (ValueError, InvalidOperation):
        raise ValueError("Некорректная сумма")


def quote(payload):
    if not isinstance(payload, dict):
        raise ValueError("Некорректный запрос")
    purpose = payload.get("purpose", "subscription_upgrade")
    plan = str(payload.get("plan_id", "")).lower()
    raw_months = payload.get("months", 1)
    if isinstance(raw_months, bool) or str(raw_months) not in [str(i) for i in range(1, 61)]:
        raise ValueError("Некорректный срок покупки")
    months = int(raw_months)
    rate = decimal_amount(os.getenv("USD_TO_UZS_RATE", "12800"))
    if payload.get("promo_code"):
        raise ValueError("Для оплаты с промокодом пока выберите Atmos")
    if purpose == "subscription_upgrade":
        if plan not in ["plus", "pro"]:
            raise ValueError("Выберите тариф Plus или Pro")
        from api.db.services.payment_transaction_service import PaymentTransactionService
        amount = PaymentTransactionService.calculate_expected_amount_uzs(plan, months)
    elif purpose == "license":
        plan = "license"
        from api.db.services.license_key_service import LicenseKeyService
        prices = LicenseKeyService.get_license_pricing()
        amount = prices.get("price_6_months", 300000) if months == 6 else prices.get("price_12_months", 500000) if months == 12 else decimal_amount(prices.get("price_per_month_custom", 50000)) * months
    elif purpose == "advertiser_deposit":
        plan = "advertiser_deposit"
        if payload.get("amount_uzs") is not None:
            amount = decimal_amount(payload["amount_uzs"])
        else:
            amount = decimal_amount(payload.get("amount_usd")) * rate
        months = 1
        if amount < 1000:
            raise ValueError("Минимальная сумма пополнения — 1000 сум")
    else:
        raise ValueError("Неизвестный тип покупки")
    amount = int(decimal_amount(amount).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    return {"purpose": purpose, "plan_id": plan, "months": months, "amount_uzs": amount,
            "amount_usd": float((Decimal(amount) / rate).quantize(Decimal("0.01"))), "currency": "UZS"}


def create_purchase(r, repo, user_id, tenant_id, email, payload, gateway):
    if gateway not in ["click", "payme", "atmos"]:
        raise ValueError("Unsupported gateway")
    allowed = {"purpose", "plan_id", "months", "license_name", "amount_uzs", "amount_usd", "advertiser_id", "promo_code", "lang"}
    if not isinstance(payload, dict) or set(payload) - allowed:
        raise ValueError("Запрос содержит неизвестные поля")
    values = quote(payload)
    name = str(payload.get("license_name", "")).strip()
    if values["purpose"] == "license" and (not name or len(name) > 120):
        raise ValueError("Укажите название лицензии, до 120 символов")
    now = int(time.time() * 1000)
    with repo.connection(), r.db.atomic():
        if not r.User.get_or_none(r.User.id == user_id):
            raise ValueError("Пользователь не найден")
        tenant = r.Tenant.get_or_none(r.Tenant.id == tenant_id)
        if values["purpose"] == "subscription_upgrade":
            if not tenant:
                raise ValueError("Рабочее пространство не найдено")
            ranks = {"free": 0, "plus": 1, "pro": 2}
            expiry = tenant.plan_expiry_date
            if expiry and expiry.replace(tzinfo=None) > datetime.now(timezone.utc).replace(tzinfo=None) and ranks.get(tenant.plan_type, 0) >= ranks[values["plan_id"]]:
                raise ValueError("Этот или более высокий тариф уже активен")
        advertiser_id = None
        if values["purpose"] == "advertiser_deposit":
            query = r.Advertiser.select().where(r.Advertiser.user_id == user_id)
            if payload.get("advertiser_id"):
                query = query.where(r.Advertiser.id == payload["advertiser_id"])
            advertiser = query.first()
            if not advertiser:
                raise ValueError("Рекламный аккаунт не найден или принадлежит другому пользователю")
            advertiser_id = advertiser.id
        order = r.Order.create(id=uuid.uuid4().hex, user_id=user_id, tenant_id=tenant_id, gateway=gateway,
                               purpose=values["purpose"], plan_id=values["plan_id"], advertiser_id=advertiser_id,
                               amount_uzs=values["amount_uzs"], amount_usd=values["amount_usd"], currency="UZS", status="pending",
                               metadata={"months": values["months"], "license_name": name, "account_email": email,
                                         "expires_at": now + 30 * 60 * 1000, "auto_renew": False},
                               create_time=now, update_time=now)
        return order


def fulfill_purchase(r, order, external_id, gateway, gateway_response):
    if order.gateway != gateway or gateway not in ["click", "payme", "atmos"] or not external_id.startswith(gateway + ":"):
        raise ValueError("Payment gateway mismatch")
    def locked(query):
        return query if isinstance(r.db, peewee.SqliteDatabase) else query.for_update()
    meta = dict(order.metadata or {})
    months = int(meta.get("months", 1))
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    now_ts = int(time.time() * 1000)
    if r.Ledger.get_or_none(r.Ledger.transaction_id == external_id):
        raise ValueError("Payment ledger reference already exists")
    if order.purpose == "subscription_upgrade":
        tenant = locked(r.Tenant.select().where(r.Tenant.id == order.tenant_id)).first()
        if not tenant:
            raise ValueError("Tenant not found")
        old_expiry = tenant.plan_expiry_date.replace(tzinfo=None) if tenant.plan_expiry_date else now
        tenant.plan_expiry_date = max(now, old_expiry) + timedelta(days=30 * months)
        tenant.plan_type = order.plan_id
        tenant.save()
        # Hosted checkout is a one-off payment, without automatic debits.
        subscription = locked(r.Subscription.select().where((r.Subscription.user_id == order.user_id) & (r.Subscription.tenant_id == order.tenant_id))).first()
        values = {"plan_id": order.plan_id, "status": "active", "auto_renew": False,
                  "current_period_start": now_ts, "current_period_end": int(tenant.plan_expiry_date.replace(tzinfo=timezone.utc).timestamp() * 1000),
                  "last_billing_time": now_ts, "next_billing_time": None, "cancel_at_period_end": False,
                  "price_usd": float(order.amount_usd) / months, "update_time": now_ts}
        if subscription:
            r.Subscription.update(**values).where(r.Subscription.id == subscription.id).execute()
        else:
            r.Subscription.create(id=uuid.uuid4().hex, user_id=order.user_id, tenant_id=order.tenant_id, create_time=now_ts, **values)
    elif order.purpose == "license":
        try:
            from api.utils.generate_license import generate_license
        except ImportError:
            from generate_license import generate_license
        expiry = now + timedelta(days=30 * months)
        key = generate_license(owner=meta["account_email"], expiry=expiry.strftime("%Y-%m-%d"),
                               lic_type="yearly" if months >= 12 else "6_months", nonce=uuid.uuid4().hex[:16])
        r.License.create(id=uuid.uuid4().hex, user_id=order.user_id, name=meta["license_name"], license_key=key,
                         amount=order.amount_uzs, duration_months=months, expiry_date=expiry,
                         payment_id=external_id, is_paid=True, status="active", create_time=now_ts, update_time=now_ts)
    elif order.purpose == "advertiser_deposit":
        advertiser = locked(r.Advertiser.select().where((r.Advertiser.id == order.advertiser_id) & (r.Advertiser.user_id == order.user_id))).first()
        if not advertiser:
            raise ValueError("Advertiser not found")
        advertiser.balance = float(Decimal(str(advertiser.balance or 0)) + Decimal(str(order.amount_usd)))
        advertiser.update_time = now_ts
        advertiser.save()
        r.AdTransaction.create(id=uuid.uuid4().hex, advertiser_id=advertiser.id, amount=order.amount_usd, type="deposit",
                               description="Пополнение через " + {"click": "Click", "payme": "Payme", "atmos": "Atmos"}[gateway], reference_id=order.id, create_time=now_ts, update_time=now_ts)
    else:
        raise ValueError("Unsupported fulfillment purpose")
    r.Ledger.create(id=uuid.uuid4().hex, transaction_id=external_id, user_id=order.user_id, tenant_id=order.tenant_id,
                    account_email=meta["account_email"], plan_type=order.plan_id, duration_months=months,
                    expected_amount_uzs=order.amount_uzs, paid_amount_uzs=order.amount_uzs, status="PAID", payment_method=gateway,
                    gateway_response=gateway_response,
                    is_provisioned=True, provisioned_at=now, create_time=now_ts, update_time=now_ts)
    meta["fulfilled_at"] = now_ts
    order.metadata = meta
