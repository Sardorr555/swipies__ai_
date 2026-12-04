import importlib.util
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock
from hashlib import md5
import secrets
import uuid
import peewee
from playhouse.sqlite_ext import JSONField

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "click" if (ROOT / "click/__init__.py").exists() else ROOT
spec = importlib.util.spec_from_file_location("swipies_click", SOURCE / "__init__.py", submodule_search_locations=[str(SOURCE)])
package = importlib.util.module_from_spec(spec)
sys.modules["swipies_click"] = package
spec.loader.exec_module(package)
from swipies_click.config import ClickConfig
from swipies_click.protocol import ShopHandler, amount_tiyin, ClickError
from swipies_click.repository import ShopRepository, make_attempt_model


class ShopTest(unittest.TestCase):
    def setUp(self):
        self.db = peewee.SqliteDatabase(":memory:")
        db = self.db
        class Base(peewee.Model):
            class Meta:
                database = db
        class Order(Base):
            id = peewee.CharField(primary_key=True)
            gateway = peewee.CharField(default="click")
            amount_uzs = peewee.BigIntegerField(default=199000)
            status = peewee.CharField(default="pending")
            metadata = JSONField(default=dict)
            external_transaction_id = peewee.CharField(null=True)
            update_time = peewee.BigIntegerField(null=True)
        class Access(Base):
            order_id = peewee.CharField(unique=True)
        self.Order, self.Access = Order, Access
        self.Attempt = make_attempt_model(Base)
        self.db.connect()
        self.db.create_tables([Order, Access, self.Attempt])
        self.config = ClickConfig("12345", "123", "456", secrets.token_hex(20))
        self.order_id = uuid.uuid4().hex
        self.Order.create(id=self.order_id)
        self.fulfill = Mock(side_effect=lambda o, c: self.Access.create(order_id=o.id))
        self.repo = ShopRepository(self.db, self.Order, self.Attempt, self.fulfill, clock=lambda: 1800000000000)
        self.shop = ShopHandler(self.config, self.repo)

    def tearDown(self):
        self.db.close()

    def payload(self, action=0, **overrides):
        data = {"click_trans_id": "1000001", "service_id": self.config.service_id, "click_paydoc_id": "2000001",
                "merchant_trans_id": self.order_id, "amount": "199000.00", "action": str(action), "error": "0",
                "error_note": "Success", "sign_time": "2026-12-04 15:00:00"}
        if action == 1:
            data["merchant_prepare_id"] = "1"
        data.update(overrides)
        parts = [data["click_trans_id"], data["service_id"], self.config.secret, data["merchant_trans_id"]]
        if str(action) == "1": parts.append(data["merchant_prepare_id"])
        parts += [data["amount"], data["action"], data["sign_time"]]
        data["sign_string"] = md5("".join(parts).encode()).hexdigest()
        return data

    def prepared(self):
        result = self.shop.handle(self.payload(), 0)
        self.assertEqual(result["error"], 0)
        return result

    def test_prepare_reserves_without_grant(self):
        self.assertEqual(self.prepared()["merchant_prepare_id"], 1)
        self.assertEqual(self.Order.get_by_id(self.order_id).status, "prepared")
        self.assertEqual(self.Access.select().count(), 0)

    def test_duplicate_prepare_is_stable(self):
        first = self.prepared()
        self.assertEqual(self.shop.handle(self.payload(), 0), first)
        self.assertEqual(self.Attempt.select().count(), 1)

    def test_complete_grants_once_and_retries_are_stable(self):
        self.prepared()
        first = self.shop.handle(self.payload(1), 1)
        self.assertEqual(first["error"], 0)
        self.assertEqual(self.shop.handle(self.payload(1), 1), first)
        self.assertEqual(self.Access.select().count(), 1)
        self.assertEqual(self.fulfill.call_count, 1)
        self.assertEqual(self.Order.get_by_id(self.order_id).status, "paid")

    def test_signed_cancellation_persists_and_never_grants(self):
        self.prepared()
        self.assertEqual(self.shop.handle(self.payload(1, error="-1"), 1)["error"], -9)
        self.assertEqual(self.Attempt.get_by_id(1).state, "cancelled")
        self.assertEqual(self.Order.get_by_id(self.order_id).status, "canceled")
        self.assertEqual(self.shop.handle(self.payload(1), 1)["error"], -9)
        self.assertEqual(self.Access.select().count(), 0)

    def test_late_negative_retry_does_not_revoke_confirmed_purchase(self):
        self.prepared(); self.shop.handle(self.payload(1), 1)
        self.assertEqual(self.shop.handle(self.payload(1, error="-1"), 1)["error"], 0)
        self.assertEqual(self.Order.get_by_id(self.order_id).status, "paid")

    def test_tampering_fails_before_storage(self):
        for field, value in [("amount", "1.00"), ("merchant_trans_id", uuid.uuid4().hex), ("sign_string", "0" * 32)]:
            p = self.payload(); p[field] = value
            self.assertEqual(self.shop.handle(p, 0)["error"], -1)
        self.assertEqual(self.Attempt.select().count(), 0)

    def test_signed_wrong_amount_rejected(self):
        self.assertEqual(self.shop.handle(self.payload(amount="100.00"), 0)["error"], -2)
        self.prepared()
        self.assertEqual(self.shop.handle(self.payload(1, amount="100.00"), 1)["error"], -2)

    def test_decimal_amount_formats_keep_original_signature(self):
        for amount in ["199000", "199000.0", "199000.00"]:
            self.assertEqual(self.shop.handle(self.payload(amount=amount), 0)["error"], 0)
        for raw in ["1e3", "NaN", "199000.001", "0", "-1", " 199000.00"]:
            with self.assertRaises(ClickError): amount_tiyin(raw)

    def test_wrong_service_and_wrong_route_action(self):
        self.assertEqual(self.shop.handle(self.payload(service_id="99999"), 0)["error"], -8)
        self.assertEqual(self.shop.handle(self.payload(1), 0)["error"], -3)
        self.assertEqual(self.shop.handle(self.payload(action="9"), 0)["error"], -3)

    def test_unknown_order_and_wrong_gateway(self):
        self.assertEqual(self.shop.handle(self.payload(merchant_trans_id=uuid.uuid4().hex), 0)["error"], -5)
        self.Order.update(gateway="atmos").execute()
        self.assertEqual(self.shop.handle(self.payload(), 0)["error"], -5)

    def test_unknown_prepare_and_mismatched_click_or_paydoc(self):
        self.prepared()
        for args in [{"merchant_prepare_id": "99"}, {"click_trans_id": "1000002"}, {"click_paydoc_id": "2000002"}]:
            self.assertEqual(self.shop.handle(self.payload(1, **args), 1)["error"], -6)

    def test_cross_order_prepare_reuse_is_rejected(self):
        self.prepared()
        another = uuid.uuid4().hex; self.Order.create(id=another)
        self.assertEqual(self.shop.handle(self.payload(merchant_trans_id=another), 0)["error"], -8)
        self.assertEqual(self.shop.handle(self.payload(1, merchant_trans_id=another), 1)["error"], -6)

    def test_a_second_active_transaction_cannot_reserve_the_order(self):
        self.prepared()
        self.assertEqual(self.shop.handle(self.payload(click_trans_id="1000002", click_paydoc_id="2000002"), 0)["error"], -8)

    def test_storage_failure_rolls_back_access_order_and_transaction(self):
        self.prepared()
        def fail(order, callback):
            self.Access.create(order_id=order.id)
            raise RuntimeError("synthetic failure")
        self.repo.fulfill = fail
        self.assertEqual(self.shop.handle(self.payload(1), 1)["error"], -7)
        self.assertEqual(self.Access.select().count(), 0)
        self.assertEqual(self.Attempt.get_by_id(1).state, "prepared")
        self.assertEqual(self.Order.get_by_id(self.order_id).status, "prepared")
        self.repo.fulfill = self.fulfill
        self.assertEqual(self.shop.handle(self.payload(1), 1)["error"], 0)

    def test_expired_unprepared_order_is_rejected_but_reserved_order_can_complete(self):
        self.Order.update(metadata={"expires_at": 1}).execute()
        self.assertEqual(self.shop.handle(self.payload(), 0)["error"], -5)
        self.Order.update(metadata={}).execute(); self.prepared()
        self.Order.update(metadata={"expires_at": 1}).execute()
        self.assertEqual(self.shop.handle(self.payload(1), 1)["error"], 0)

    def test_paid_order_cannot_be_prepared_again(self):
        self.prepared(); self.shop.handle(self.payload(1), 1)
        self.assertEqual(self.shop.handle(self.payload(), 0)["error"], -4)
        self.assertEqual(self.shop.handle(self.payload(click_trans_id="1000002"), 0)["error"], -4)

    def test_invalid_callback_types_and_positive_error_never_pay(self):
        for p in [[], {}, self.payload(error="1"), self.payload(sign_time="invalid"), self.payload(click_trans_id="0")]:
            self.assertLess(self.shop.handle(p, 0)["error"], 0)
        self.assertEqual(self.Access.select().count(), 0)

    def test_disabled_service_rejects_callbacks(self):
        disabled = ClickConfig(self.config.service_id, self.config.merchant_id, self.config.merchant_user_id, self.config.secret, enabled=False)
        self.assertEqual(ShopHandler(disabled, self.repo).handle(self.payload(), 0)["error"], -8)

    def test_config_hides_the_secret_and_requires_https(self):
        self.assertNotIn(self.config.secret, repr(self.config))
        with self.assertRaises(ValueError):ClickConfig("1", "2", "3", "", enabled=True)
        with self.assertRaises(ValueError):ClickConfig("1", "2", "3", self.config.secret, origin="http://merchant.test")


if __name__ == "__main__":
    unittest.main()
