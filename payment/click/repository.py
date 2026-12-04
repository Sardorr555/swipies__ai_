from contextlib import contextmanager
from time import time
import peewee
from .protocol import ClickError


def make_attempt_model(base):
    class ClickPaymentAttempt(base):
        id = peewee.AutoField()
        click_id = peewee.CharField(max_length=32, unique=True)
        paydoc_id = peewee.CharField(max_length=32)
        order_id = peewee.CharField(max_length=32, index=True)
        amount_tiyin = peewee.BigIntegerField()
        state = peewee.CharField(max_length=20, default="prepared", index=True)
        created_at = peewee.BigIntegerField()
        completed_at = peewee.BigIntegerField(null=True)
        provider_error = peewee.IntegerField(default=0)

        class Meta:
            table_name = "click_payment_attempts"
    return ClickPaymentAttempt


class ShopRepository:
    def __init__(self, database, order_model, attempt_model, fulfill, clock=None):
        self.db, self.Order, self.Attempt, self.fulfill = database, order_model, attempt_model, fulfill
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

    def order(self, order_id):
        order = self.lock(self.Order.select().where((self.Order.id == order_id) & (self.Order.gateway == "click"))).first()
        if not order:
            raise ClickError(-5)
        return order

    def prepare(self, callback):
        with self.connection(), self.db.atomic():
            order = self.order(callback.order_id)
            if int(order.amount_uzs) * 100 != callback.amount:
                raise ClickError(-2)
            attempt = self.Attempt.get_or_none(self.Attempt.click_id == callback.click_id)
            if attempt:
                if attempt.order_id != order.id or attempt.paydoc_id != callback.paydoc_id or attempt.amount_tiyin != callback.amount:
                    raise ClickError(-8)
                if attempt.state == "cancelled":
                    raise ClickError(-9)
                if attempt.state == "confirmed":
                    raise ClickError(-4)
                return attempt.id
            if order.status == "paid":
                raise ClickError(-4)
            if order.status not in ["pending", "prepared"]:
                raise ClickError(-9)
            if self.Attempt.select().where((self.Attempt.order_id == order.id) & (self.Attempt.state == "prepared")).exists():
                raise ClickError(-8)
            if callback.error < 0:
                raise ClickError(-9)
            expires = (order.metadata or {}).get("expires_at")
            if expires and self.clock() > int(expires):
                raise ClickError(-5)
            attempt = self.Attempt.create(click_id=callback.click_id, paydoc_id=callback.paydoc_id, order_id=order.id,
                                          amount_tiyin=callback.amount, state="prepared", created_at=self.clock())
            order.status = "prepared"
            order.update_time = self.clock()
            order.save()
            return attempt.id

    def complete(self, callback):
        cancelled = False
        with self.connection(), self.db.atomic():
            order = self.order(callback.order_id)
            attempt = self.lock(self.Attempt.select().where(self.Attempt.id == callback.prepare_id)).first()
            if not attempt or attempt.click_id != callback.click_id or attempt.order_id != order.id or attempt.paydoc_id != callback.paydoc_id:
                raise ClickError(-6)
            if callback.amount != attempt.amount_tiyin or callback.amount != int(order.amount_uzs) * 100:
                raise ClickError(-2)
            if attempt.state == "confirmed":
                return attempt.id
            if attempt.state == "cancelled":
                raise ClickError(-9)
            if order.status == "paid":
                raise ClickError(-4)
            if callback.error < 0:
                attempt.state = "cancelled"
                attempt.provider_error = callback.error
                attempt.completed_at = self.clock()
                attempt.save()
                order.status = "canceled"
                order.update_time = self.clock()
                order.save()
                cancelled = True
            else:
                # Fulfillment and all status changes commit together under the order lock.
                self.fulfill(order, callback)
                attempt.state = "confirmed"
                attempt.completed_at = self.clock()
                attempt.save()
                order.status = "paid"
                order.external_transaction_id = "click:" + callback.click_id
                order.update_time = self.clock()
                order.save()
        if cancelled:
            raise ClickError(-9)
        return attempt.id
