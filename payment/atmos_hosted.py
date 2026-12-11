"""Official Atmos checkout for authoritative platform purchases; no card handling."""
from contextlib import contextmanager
from types import SimpleNamespace
from urllib.parse import urlencode
import logging
import re
import time
import peewee
import requests
from payment.billing import create_purchase, fulfill_purchase

_runtime = None
_token = None
_token_expires = 0
logger = logging.getLogger(__name__)


def runtime():
    global _runtime
    if _runtime is None:
        from api.db.db_models import DB, PaymentOrder, PaymentTransaction, Tenant, User, LicenseKey, Advertiser, AdTransaction, UserSubscription
        _runtime = SimpleNamespace(db=DB, Order=PaymentOrder, Ledger=PaymentTransaction, Tenant=Tenant, User=User,
                                   License=LicenseKey, Advertiser=Advertiser, AdTransaction=AdTransaction, Subscription=UserSubscription)
    return _runtime


class Repository:
    @contextmanager
    def connection(self):
        db = runtime().db
        opened = db.is_closed()
        if opened:
            db.connect(reuse_if_open=True)
        try:
            yield
        finally:
            if opened:
                db.close()


def gateway(method, payload):
    global _token, _token_expires
    from api.db.services.payment_service import AtmosService
    conf = AtmosService._get_config()
    if conf["mock_mode"]:
        raise ValueError("Официальная оплата Atmos недоступна в тестовом режиме")
    try:
        if not _token or time.monotonic() >= _token_expires:
            response = requests.post(conf["base_url"].rstrip("/") + "/token", auth=(conf["key"], conf["secret"]),
                                     data={"grant_type": "client_credentials"}, timeout=(4, 15))
            token_data = response.json()
            if response.status_code != 200 or not token_data.get("access_token"):
                raise ValueError()
            _token = token_data["access_token"]
            _token_expires = time.monotonic() + max(30, int(token_data.get("expires_in", 3600)) - 300)
        response = requests.post(conf["base_url"].rstrip("/") + "/merchant/pay/" + method,
                                 headers={"Authorization": "Bearer " + _token, "Content-Type": "application/json"},
                                 json={**payload, "store_id": str(conf["store_id"])}, timeout=(4, 15))
        data = response.json()
        if response.status_code != 200 or not isinstance(data, dict):
            if response.status_code == 401:
                _token = None
            raise ValueError()
        return data
    except Exception:
        logger.warning("Atmos hosted gateway request failed; no payment was granted")
        raise ValueError("Atmos временно не отвечает. Выберите Click или повторите попытку позже.") from None


def store_id():
    from api.db.services.payment_service import AtmosService
    return str(AtmosService._get_config()["store_id"])


def checkout_url(order):
    if not re.fullmatch(r"[0-9]+", str(order.external_transaction_id or "")):
        return None
    meta = order.metadata or {}
    callback = "https://api.swipies.app/checkout?" + urlencode({"plan": order.plan_id if order.purpose != "advertiser_deposit" else "plus", "period": meta.get("months", 1), "atmos_order": order.id})
    return "https://checkout.pays.uz/invoice/get?" + urlencode({"storeId": meta["store_id"], "transactionId": order.external_transaction_id, "redirectLink": callback})


def public_order(order, include_license=False):
    result = {"id": order.id, "order_id": order.id, "gateway": "atmos", "status": order.status, "purpose": order.purpose,
              "plan_id": order.plan_id, "months": (order.metadata or {}).get("months", 1), "amount_uzs": int(order.amount_uzs),
              "amount_tiyin": int(order.amount_uzs) * 100, "currency": "UZS", "checkout_url": checkout_url(order) if order.status == "pending" else None}
    if include_license and order.status == "paid" and order.purpose == "license":
        r = runtime()
        license = r.License.get_or_none((r.License.payment_id == "atmos:" + str(order.external_transaction_id)) & (r.License.user_id == order.user_id))
        result["license_key"] = license.license_key if license else None
    return result


def create_order(user_id, tenant_id, email, payload):
    # Persist ownership and server price before asking the provider for a draft.
    r = runtime()
    order = create_purchase(r, Repository(), user_id, tenant_id, email, payload, "atmos")
    try:
        data = gateway("create", {"amount": int(order.amount_uzs) * 100, "account": order.id, "lang": "ru"})
        tx = data.get("transaction_id")
        if data.get("result", {}).get("code") != "OK" or not re.fullmatch(r"[0-9]+", str(tx or "")):
            raise ValueError("Atmos не смог создать платёж. Повторите попытку немного позже.")
        with Repository().connection(), r.db.atomic():
            order.external_transaction_id = str(tx)
            order.metadata = {**(order.metadata or {}), "checkout_mode": "hosted", "store_id": store_id(),
                              "store_transaction_id": str((data.get("store_transaction") or {}).get("trans_id") or tx)}
            order.save()
        return public_order(order)
    except Exception as error:
        with Repository().connection():
            r.Order.update(status="failed").where(r.Order.id == order.id).execute()
        if isinstance(error, ValueError):
            raise
        raise ValueError("Не удалось подготовить оплату Atmos") from None


def confirmed(order, data):
    tx = data.get("store_transaction") or {}
    return (data.get("result", {}).get("code") in ["OK", "STPIMS-ERR-092"]
            and tx.get("confirmed") is True and str(tx.get("status_code")) == "0"
            and str(tx.get("trans_id")) == str((order.metadata or {}).get("store_transaction_id") or order.external_transaction_id)
            and str((tx.get("store") or {}).get("id")) == str((order.metadata or {}).get("store_id"))
            and tx.get("account") == order.id and type(tx.get("amount")) is int and tx["amount"] == int(order.amount_uzs) * 100)


def reconcile(order):
    if order.status == "paid":
        return order
    data = gateway("get", {"transaction_id": int(order.external_transaction_id)})
    if not confirmed(order, data):
        return order
    r = runtime()
    with Repository().connection(), r.db.atomic():
        query = r.Order.select().where((r.Order.id == order.id) & (r.Order.gateway == "atmos"))
        locked = (query if isinstance(r.db, peewee.SqliteDatabase) else query.for_update()).first()
        if locked.status == "paid":
            return locked
        if locked.status != "pending" or not confirmed(locked, data):
            raise ValueError("Payment state mismatch")
        fulfill_purchase(r, locked, "atmos:" + str(locked.external_transaction_id), "atmos", {"confirmed": True, "verified_via": "merchant/pay/get"})
        locked.status, locked.update_time = "paid", int(time.time() * 1000)
        locked.save()
        return locked


def own_order(order_id, user_id):
    r = runtime()
    with Repository().connection():
        order = r.Order.get_or_none((r.Order.id == order_id) & (r.Order.user_id == user_id) & (r.Order.gateway == "atmos"))
        if not order or (order.metadata or {}).get("checkout_mode") != "hosted":
            return None
        if order.status == "pending":
            try:
                order = reconcile(order)
            except ValueError:
                # A provider outage must never turn an unconfirmed payment into success.
                logger.warning("Atmos status verification temporarily unavailable")
        return public_order(order, include_license=True)


def callback(payload):
    if not isinstance(payload, dict) or not re.fullmatch(r"[0-9]{1,24}", str(payload.get("transaction_id", ""))):
        return None
    r = runtime()
    with Repository().connection():
        order = None
        if re.fullmatch(r"[a-f0-9]{32}", str(payload.get("invoice", ""))):
            order = r.Order.get_or_none((r.Order.id == payload["invoice"]) & (r.Order.gateway == "atmos"))
        if order is None:
            order = r.Order.get_or_none((r.Order.external_transaction_id == str(payload["transaction_id"])) & (r.Order.gateway == "atmos"))
        if not order or (order.metadata or {}).get("checkout_mode") != "hosted":
            return None
        # The callback is a notification only. Independently read the provider's
        # authenticated status and bind transaction, merchant, account and amount.
        return reconcile(order).status == "paid"
