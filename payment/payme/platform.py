from types import SimpleNamespace
from urllib.parse import urlencode
import base64
import peewee
from payment.billing import quote, create_purchase, fulfill_purchase
from .config import get_config
from .repository import MerchantRepository, make_transaction_model

_runtime = None


def runtime():
    global _runtime
    if _runtime is None:
        from api.db.db_models import DB, PaymentOrder, PaymentTransaction, Tenant, User, LicenseKey, Advertiser, AdTransaction, UserSubscription
        class PaymeBase(peewee.Model):
            class Meta:
                database = DB
        _runtime = SimpleNamespace(db=DB, Order=PaymentOrder, Ledger=PaymentTransaction, Tenant=Tenant, User=User,
                                   License=LicenseKey, Advertiser=Advertiser, AdTransaction=AdTransaction,
                                   Subscription=UserSubscription, Transaction=make_transaction_model(PaymeBase))
    return _runtime


def repository():
    r = runtime()
    return MerchantRepository(r.db, r.Order, r.Transaction, fulfill)


def initialize_schema():
    r = runtime()
    with r.db.connection_context():
        r.db.create_tables([r.Transaction], safe=True)


def checkout_url(order, config=None):
    config = config or get_config()
    meta = order.metadata or {}
    callback = config.origin + "/checkout?" + urlencode({"plan": order.plan_id if order.purpose != "advertiser_deposit" else "plus", "period": meta.get("months", 1), "payme_order": order.id})
    params = f"m={config.merchant_id};ac.order_id={order.id};a={int(order.amount_uzs) * 100};l=ru;c={callback}"
    return "https://checkout.paycom.uz/" + base64.b64encode(params.encode()).decode()


def public_order(order, include_license=False):
    r = runtime()
    # The order can accept a fresh attempt after cancellation; the return page
    # must nevertheless stop waiting for the cancelled attempt.
    cancelled = order.status == "pending" and r.Transaction.select().where((r.Transaction.order_id == order.id) & (r.Transaction.state == -1)).exists()
    result = {"order_id": order.id, "id": order.id, "gateway": "payme", "status": "canceled" if cancelled else order.status,
              "amount_uzs": int(order.amount_uzs), "amount_tiyin": int(order.amount_uzs) * 100,
              "amount_usd": float(order.amount_usd), "currency": "UZS", "purpose": order.purpose,
              "plan_id": order.plan_id, "months": (order.metadata or {}).get("months", 1),
              "checkout_url": checkout_url(order) if order.status == "pending" else None}
    if include_license and order.status == "paid" and order.purpose == "license":
        license = runtime().License.get_or_none(runtime().License.payment_id == order.external_transaction_id)
        result["license_key"] = license.license_key if license and license.user_id == order.user_id else None
    return result


def create_order(user_id, tenant_id, email, payload):
    config = get_config()
    if not config.enabled or not config.checkout_enabled:
        raise ValueError("Приём платежей Payme временно недоступен")
    return public_order(create_purchase(runtime(), repository(), user_id, tenant_id, email, payload, "payme"))


def own_order(order_id, user_id):
    r = runtime()
    repo = repository()
    with repo.connection():
        repo.expire()
        order = r.Order.get_or_none((r.Order.id == order_id) & (r.Order.user_id == user_id) & (r.Order.gateway == "payme"))
        return public_order(order, include_license=True) if order else None


def fulfill(order, transaction):
    return fulfill_purchase(runtime(), order, "payme:" + transaction.payme_id, "payme", {
        "payme_id": transaction.payme_id, "provider_time": transaction.provider_time,
        "authenticated": True, "protocol": "Merchant API",
    })
