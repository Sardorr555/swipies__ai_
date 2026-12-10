"""Authoritative Swipies order pricing and transactional Click fulfillment."""
from types import SimpleNamespace
from urllib.parse import urlencode
import peewee
from payment.billing import decimal_amount, quote, create_purchase, fulfill_purchase
from .config import get_config
from .repository import ShopRepository, make_attempt_model

_runtime = None


def runtime():
    global _runtime
    if _runtime is None:
        from api.db.db_models import DB, PaymentOrder, PaymentTransaction, Tenant, User, LicenseKey, Advertiser, AdTransaction, UserSubscription
        class ClickBase(peewee.Model):
            class Meta:
                database = DB
        _runtime = SimpleNamespace(db=DB, Order=PaymentOrder, Ledger=PaymentTransaction, Tenant=Tenant, User=User,
                                   License=LicenseKey, Advertiser=Advertiser, AdTransaction=AdTransaction,
                                   Subscription=UserSubscription,
                                   Attempt=make_attempt_model(ClickBase))
    return _runtime


def repository():
    r = runtime()
    return ShopRepository(r.db, r.Order, r.Attempt, fulfill)


def initialize_schema():
    r = runtime()
    with r.db.connection_context():
        r.db.create_tables([r.Attempt], safe=True)








def click_url(order, config=None):
    config = config or get_config()
    metadata = order.metadata or {}
    params = {"service_id": config.service_id, "merchant_id": config.merchant_id,
              "merchant_user_id": config.merchant_user_id, "amount": f"{int(order.amount_uzs)}.00",
              "transaction_param": order.id,
              "return_url": config.origin + "/checkout?" + urlencode({"plan": order.plan_id if order.purpose != "advertiser_deposit" else "plus", "period": metadata.get("months", 1), "click_order": order.id})}
    return "https://my.click.uz/services/pay/?" + urlencode(params)


def public_order(order, include_license=False):
    result = {"order_id": order.id, "id": order.id, "gateway": "click", "status": order.status,
              "amount_uzs": int(order.amount_uzs), "amount_usd": float(order.amount_usd), "currency": "UZS",
              "purpose": order.purpose, "plan_id": order.plan_id, "months": (order.metadata or {}).get("months", 1),
              "checkout_url": click_url(order) if order.status == "pending" else None}
    if include_license and order.status == "paid" and order.purpose == "license":
        license = runtime().License.get_or_none(runtime().License.payment_id == order.external_transaction_id)
        result["license_key"] = license.license_key if license and license.user_id == order.user_id else None
    return result


def create_order(user_id, tenant_id, email, payload):
    config = get_config()
    if not config.enabled or not config.checkout_enabled:
        raise ValueError("Ожидаем подтверждение callback-адресов и данных сервиса от Click")
    r = runtime()
    order = create_purchase(r, repository(), user_id, tenant_id, email, payload, "click")
    return public_order(order)


def own_order(order_id, user_id):
    r = runtime()
    with repository().connection():
        order = r.Order.get_or_none((r.Order.id == order_id) & (r.Order.user_id == user_id) & (r.Order.gateway == "click"))
        return public_order(order, include_license=True) if order else None


def fulfill(order, callback):
    # The caller holds the order lock and database transaction.
    return fulfill_purchase(runtime(), order, "click:" + callback.click_id, "click", {
        "click_trans_id": callback.click_id, "click_paydoc_id": callback.paydoc_id,
        "merchant_prepare_id": callback.prepare_id, "signature_verified": True,
    })
