from contextlib import contextmanager
from time import time
import uuid
import peewee
from .protocol import TTL, PaymeError, require, integer, transaction_id


def make_transaction_model(base):
    class PaymePaymentTransaction(base):
        id = peewee.CharField(max_length=32, primary_key=True)
        payme_id = peewee.CharField(max_length=24, unique=True)
        order_id = peewee.CharField(max_length=32, index=True)
        amount_tiyin = peewee.BigIntegerField()
        provider_time = peewee.BigIntegerField(index=True)
        create_time = peewee.BigIntegerField()
        perform_time = peewee.BigIntegerField(default=0)
        cancel_time = peewee.BigIntegerField(default=0)
        state = peewee.IntegerField(default=1, index=True)
        reason = peewee.IntegerField(null=True)

        class Meta:
            table_name = "payme_payment_transactions"
    return PaymePaymentTransaction


def created(t):
    return {"transaction": t.id, "create_time": t.create_time, "state": t.state}


def checked(t):
    return {**created(t), "perform_time": t.perform_time, "cancel_time": t.cancel_time, "reason": t.reason}


class MerchantRepository:
    def __init__(self, db, order_model, transaction_model, fulfill, clock=None):
        self.db, self.Order, self.Transaction, self.fulfill = db, order_model, transaction_model, fulfill
        self.clock = clock or (lambda: int(time() * 1000))

    @contextmanager
    def connection(self):
        opened = self.db.is_closed()
        if opened:
            self.db.connect(reuse_if_open=True)
        try:
            yield
        finally:
            if opened:
                self.db.close()

    def lock(self, query):
        return query if isinstance(self.db, peewee.SqliteDatabase) else query.for_update()

    def order(self, value):
        order = self.lock(self.Order.select().where((self.Order.id == value) & (self.Order.gateway == "payme"))).first()
        require(order is not None, -31050, "order_id")
        return order

    def account(self, params):
        account = params.get("account")
        require(isinstance(account, dict) and set(account) == {"order_id"} and isinstance(account.get("order_id"), str) and len(account["order_id"]) <= 100, -31050, "order_id")
        order = self.order(account["order_id"])
        require(integer(params.get("amount"), 1) and params["amount"] == int(order.amount_uzs) * 100, -31001)
        return order

    def payable(self, order):
        expiry = (order.metadata or {}).get("expires_at")
        require(order.status == "pending" and (not expiry or self.clock() <= int(expiry)), -31008)

    def check_perform(self, params):
        with self.connection(), self.db.atomic():
            self.payable(self.account(params))
            return {"allow": True}

    def create(self, params):
        payme_id = transaction_id(params.get("id"))
        require(integer(params.get("time"), 1) and params["time"] <= self.clock() + 300_000)
        with self.connection(), self.db.atomic():
            order = self.account(params)
            t = self.Transaction.get_or_none(self.Transaction.payme_id == payme_id)
            if t:
                require(t.order_id == order.id and t.amount_tiyin == params["amount"] and t.provider_time == params["time"] and t.state == 1, -31008)
                return created(t)
            self.payable(order)
            require(self.clock() - params["time"] < TTL, -31008)
            require(not self.Transaction.select().where((self.Transaction.order_id == order.id) & self.Transaction.state.in_([1, 2])).exists(), -31008)
            t = self.Transaction.create(id=uuid.uuid4().hex, payme_id=payme_id, order_id=order.id, amount_tiyin=params["amount"], provider_time=params["time"], create_time=self.clock(), state=1)
            order.status, order.update_time = "prepared", self.clock()
            order.save()
            return created(t)

    def find(self, payme_id):
        # Always lock the order before its transaction, including methods without account.
        candidate = self.Transaction.get_or_none(self.Transaction.payme_id == payme_id)
        require(candidate is not None, -31003)
        order = self.order(candidate.order_id)
        t = self.lock(self.Transaction.select().where(self.Transaction.payme_id == payme_id)).first()
        require(t is not None, -31003)
        return order, t

    def perform(self, params):
        payme_id = transaction_id(params.get("id"))
        with self.connection(), self.db.atomic():
            order, t = self.find(payme_id)
            if t.state == 2:
                return {"transaction": t.id, "perform_time": t.perform_time, "state": t.state}
            require(t.state == 1 and order.status == "prepared", -31008)
            self.fulfill(order, t)
            t.state, t.perform_time = 2, self.clock()
            t.save()
            order.status, order.external_transaction_id, order.update_time = "paid", "payme:" + t.payme_id, self.clock()
            order.save()
            return {"transaction": t.id, "perform_time": t.perform_time, "state": t.state}

    def cancel(self, params):
        payme_id = transaction_id(params.get("id"))
        require(type(params.get("reason")) is int and params["reason"] in [1, 2, 3, 4, 5, 10])
        with self.connection(), self.db.atomic():
            order, t = self.find(payme_id)
            if t.state < 0:
                return {"transaction": t.id, "cancel_time": t.cancel_time, "state": t.state}
            # Perform atomically delivers the digital purchase. Payme explicitly
            # permits -31007 once the goods/service have been fully supplied.
            require(t.state != 2, -31007)
            t.state, t.reason, t.cancel_time = -1, params["reason"], self.clock()
            t.save()
            order.status, order.update_time = "pending", self.clock()
            order.save()
            return {"transaction": t.id, "cancel_time": t.cancel_time, "state": t.state}

    def check(self, params):
        payme_id = transaction_id(params.get("id"))
        with self.connection(), self.db.atomic():
            return checked(self.find(payme_id)[1])

    def statement(self, params):
        require(integer(params.get("from")) and integer(params.get("to")) and params["from"] <= params["to"])
        with self.connection():
            rows = self.Transaction.select().where((self.Transaction.provider_time >= params["from"]) & (self.Transaction.provider_time <= params["to"])).order_by(self.Transaction.provider_time, self.Transaction.payme_id)
            return {"transactions": [{"id": t.payme_id, "time": t.provider_time, "amount": t.amount_tiyin, "account": {"order_id": t.order_id}, **checked(t)} for t in rows]}

    def expire(self):
        with self.connection():
            expired = list(self.Transaction.select(self.Transaction.payme_id).where((self.Transaction.state == 1) & (self.Transaction.provider_time <= self.clock() - TTL)))
            for candidate in expired:
                with self.db.atomic():
                    order, t = self.find(candidate.payme_id)
                    if t.state != 1 or t.provider_time > self.clock() - TTL:
                        continue
                    t.state, t.reason, t.cancel_time = -1, 4, self.clock()
                    t.save()
                    order.status, order.update_time = "pending", self.clock()
                    order.save()
