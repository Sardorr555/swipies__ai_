import sys
from pathlib import Path
from types import ModuleType
from unittest.mock import patch, Mock
import unittest
from urllib.parse import urlsplit, parse_qs
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'click/test'))
import test_fulfillment as fixture
from payment import atmos_hosted as hosted


class AtmosHostedTests(unittest.TestCase):
    def setUp(self):
        self.f = fixture.FulfillmentTest('test_subscription_plan_and_ledger_are_committed_exactly_once')
        self.f.setUp()
        self.old = hosted._runtime
        hosted._runtime = fixture.platform._runtime
        self.store = patch.object(hosted, 'store_id', return_value='100506'); self.store.start()

    def tearDown(self):
        self.store.stop(); hosted._runtime = self.old; self.f.tearDown()

    def order(self, **kwargs):
        o = self.f.order(**kwargs); o.gateway = 'atmos'; o.external_transaction_id = '123456'
        o.metadata = {**o.metadata, 'checkout_mode': 'hosted', 'store_id': '100506'}; o.save(); return o

    def paid_data(self, o, **kwargs):
        return {'result': {'code': 'OK'}, 'store_transaction': {'trans_id': 123456, 'store': {'id': 100506}, 'account': o.id, 'amount': o.amount_uzs * 100, 'confirmed': True, 'status_code': '0', **kwargs}}

    def test_official_redirect_preserves_order_period_and_correct_host(self):
        o = self.order(months=12); url = urlsplit(hosted.checkout_url(o)); params = parse_qs(url.query)
        self.assertEqual(url.netloc, 'checkout.pays.uz'); self.assertEqual(url.path, '/invoice/get')
        self.assertEqual(params['transactionId'], ['123456']); self.assertEqual(params['storeId'], ['100506'])
        callback = urlsplit(params['redirectLink'][0]); self.assertEqual(callback.netloc, 'api.swipies.app')
        self.assertEqual(parse_qs(callback.query)['period'], ['12']); self.assertEqual(parse_qs(callback.query)['atmos_order'], [o.id])

    def test_create_posts_exact_server_price_tiyin_and_owned_account(self):
        with patch('payment.billing.quote', return_value={'purpose': 'subscription_upgrade', 'plan_id': 'pro', 'months': 6, 'amount_uzs': 2160000, 'amount_usd': 168.75}), patch.object(hosted, 'gateway', return_value={'result': {'code': 'OK'}, 'transaction_id': 123456}) as call:
            result = hosted.create_order(self.f.user_id, self.f.tenant_id, 'fixture@example.invalid', {'purpose': 'subscription_upgrade', 'plan_id': 'pro', 'months': 6, 'amount_uzs': 1})
        self.assertEqual(result['amount_uzs'], 2160000); self.assertEqual(result['months'], 6)
        self.assertEqual(call.call_args.args[1]['amount'], 216000000); self.assertEqual(call.call_args.args[1]['account'], result['id'])

    def test_zero_status_without_confirmation_does_not_grant_purchase(self):
        o = self.order()
        with patch.object(hosted, 'gateway', return_value=self.paid_data(o, confirmed=False)):
            self.assertEqual(hosted.own_order(o.id, self.f.user_id)['status'], 'pending')
        self.assertEqual(self.f.Tenant.get().plan_type, 'free'); self.assertEqual(self.f.Ledger.select().count(), 0)

    def test_confirmed_subscription_and_duplicate_callback_grant_once(self):
        o = self.order(months=6)
        with patch.object(hosted, 'gateway', return_value=self.paid_data(o)):
            self.assertTrue(hosted.callback({'transaction_id': 123456})); self.assertTrue(hosted.callback({'transaction_id': 123456}))
        self.assertEqual(self.f.Order.get().status, 'paid'); self.assertEqual(self.f.Tenant.get().plan_type, 'pro')
        self.assertEqual(self.f.Subscription.get().plan_id, 'pro'); self.assertFalse(self.f.Subscription.get().auto_renew)
        self.assertEqual(self.f.Ledger.select().count(), 1); self.assertEqual(self.f.Ledger.get().duration_months, 6)
        self.assertEqual(self.f.Ledger.get().payment_method, 'atmos')

    def test_amount_account_store_and_transaction_mismatch_never_grant(self):
        o = self.order()
        for fields in [{'amount': 1}, {'account': 'other-order'}, {'store': {'id': 1}}, {'trans_id': 999}, {'confirmed': 'true'}, {'status_code': '1'}]:
            with self.subTest(fields=fields), patch.object(hosted, 'gateway', return_value=self.paid_data(o, **fields)):
                self.assertEqual(hosted.reconcile(o).status, 'pending')
        self.assertEqual(self.f.Ledger.select().count(), 0)

    def test_other_owner_never_queries_provider_or_receives_order(self):
        o = self.order()
        with patch.object(hosted, 'gateway') as call:self.assertIsNone(hosted.own_order(o.id, 'other-user'));call.assert_not_called()

    def test_fulfillment_error_rolls_back_paid_state_and_ledger(self):
        o = self.order(); self.f.Tenant.delete().execute()
        with patch.object(hosted, 'gateway', return_value=self.paid_data(o)), self.assertRaises(ValueError):hosted.reconcile(o)
        self.assertEqual(self.f.Order.get().status, 'pending'); self.assertEqual(self.f.Ledger.select().count(), 0)

    def test_license_key_only_returned_to_owner_after_verified_payment(self):
        o = self.order(purpose='license', months=12)
        module = ModuleType('api.utils.generate_license'); module.generate_license = Mock(return_value='synthetic-atmos-license-not-usable')
        api = ModuleType('api'); api.__path__ = []; utils = ModuleType('api.utils'); utils.__path__ = []
        with patch.dict('sys.modules', {'api': api, 'api.utils': utils, 'api.utils.generate_license': module}), patch.object(hosted, 'gateway', return_value=self.paid_data(o)):
            first = hosted.own_order(o.id, self.f.user_id); second = hosted.own_order(o.id, self.f.user_id)
        self.assertEqual(first['license_key'], 'synthetic-atmos-license-not-usable'); self.assertEqual(first, second)
        self.assertEqual(module.generate_license.call_count, 1); self.assertEqual(self.f.License.get().payment_id, 'atmos:123456')
        self.assertIsNone(hosted.own_order(o.id, 'other-owner'))

    def test_advertiser_balance_and_ledger_are_credited_once(self):
        adv = self.f.Advertiser.create(id='advertiser', user_id=self.f.user_id, tenant_id=self.f.tenant_id, balance=10)
        o = self.order(purpose='advertiser_deposit', advertiser_id=adv.id)
        with patch.object(hosted, 'gateway', return_value=self.paid_data(o)):
            hosted.reconcile(o); hosted.reconcile(o)
        self.assertEqual(self.f.Advertiser.get().balance, 41.25); self.assertEqual(self.f.AdTransaction.select().count(), 1)

    def test_unpaid_or_outage_callback_does_not_fabricate_success(self):
        o = self.order()
        with patch.object(hosted, 'gateway', return_value=self.paid_data(o, confirmed=False)):
            self.assertFalse(hosted.callback({'transaction_id': 123456}))
        with patch.object(hosted, 'gateway', side_effect=ValueError('Provider unavailable')):
            self.assertEqual(hosted.own_order(o.id, self.f.user_id)['status'], 'pending')
        self.assertEqual(self.f.Ledger.select().count(), 0)

    def test_legacy_and_unknown_callbacks_are_explicit_fallback(self):
        o = self.f.order(); o.external_transaction_id = '99999'; o.gateway = 'atmos'; o.save()
        for payload in [{}, {'transaction_id': 'not-a-number'}, {'transaction_id': 99999}, {'transaction_id': 100000}]:
            self.assertIsNone(hosted.callback(payload))


class LegacyCardBoundaryTests(unittest.TestCase):
    def invoke(self, method, args):
        import ast
        from types import SimpleNamespace
        source = Path(__file__).resolve().parents[2] / 'api/db/services/payment_service.py'
        tree = ast.parse(source.read_text())
        cls = next(n for n in tree.body if isinstance(n, ast.ClassDef) and n.name == 'AtmosService')
        function = next(n for n in cls.body if isinstance(n, ast.FunctionDef) and n.name == method)
        function.decorator_list = []
        module = ast.Module(body=[ast.ImportFrom(module='__future__', names=[ast.alias(name='annotations')], level=0), function], type_ignores=[])
        ast.fix_missing_locations(module)
        order = SimpleNamespace(id='owned-order', user_id='owner', gateway='atmos', metadata={'checkout_mode': 'hosted'}, status='pending')
        model = SimpleNamespace(id='', get_or_none=lambda *a: order)
        namespace = {'PaymentOrder': model}
        exec(compile(module, '<actual-legacy-atmos-handler>', 'exec'), namespace)
        service = type('LegacyService', (), {method: classmethod(namespace[method]), '_get_config': classmethod(lambda cls: {})})
        result = getattr(service, method)(**args)
        self.assertFalse(result[0]); self.assertIn('официальную страницу Atmos', result[1])

    def test_legacy_preapply_cannot_take_over_hosted_order(self):
        self.invoke('pre_apply_card', {'order_id': 'owned-order', 'card_number': '0000000000000000', 'expiry': '12/30', 'user_id': 'owner'})

    def test_legacy_otp_cannot_fulfill_hosted_order(self):
        self.invoke('apply_otp', {'order_id': 'owned-order', 'otp': '000000', 'user_id': 'owner'})
