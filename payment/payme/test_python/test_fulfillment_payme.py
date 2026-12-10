from pathlib import Path
from types import SimpleNamespace, ModuleType
import base64
import sys
import unittest
from unittest.mock import Mock, patch
from urllib.parse import urlparse, parse_qs

sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'click/test'))
import test_fulfillment as click_fixture
from payment.payme import platform
from payment.payme.config import PaymeConfig
from payment.payme.repository import make_transaction_model


class PaymePurchaseTests(unittest.TestCase):
    def setUp(self):
        self.fixture=click_fixture.FulfillmentTest('test_subscription_plan_and_ledger_are_committed_exactly_once')
        self.fixture.setUp();f=self.fixture
        tx=make_transaction_model(f.Order.__bases__[0]);f.db.create_tables([tx])
        self.old=platform._runtime
        platform._runtime=SimpleNamespace(**vars(click_fixture.platform._runtime),Transaction=tx)
        self.tx=tx
        self.config=PaymeConfig('a'*24,'synthetic-production-key-for-tests',enabled=True,checkout_enabled=True)
        self.config_patch=patch.object(platform,'get_config',return_value=self.config);self.config_patch.start()

    def tearDown(self):
        self.config_patch.stop();platform._runtime=self.old;self.fixture.tearDown()

    def order(self,**kwargs):
        o=self.fixture.order(**kwargs);o.gateway='payme';o.save();return o

    def confirm(self,order):
        repo=platform.repository();params={'id':'b'*24,'time':repo.clock(),'amount':order.amount_uzs*100,'account':{'order_id':order.id}}
        repo.create(params);first=repo.perform({'id':params['id']});self.assertEqual(first,repo.perform({'id':params['id']}));return repo

    def test_subscription_and_oneoff_ledger(self):
        f=self.fixture;o=self.order(months=6);self.confirm(o)
        self.assertEqual(f.Tenant.get().plan_type,'pro');self.assertFalse(f.Subscription.get().auto_renew)
        self.assertEqual(f.Ledger.get().payment_method,'payme');self.assertEqual(f.Ledger.get().transaction_id,'payme:'+'b'*24)
        self.assertEqual(self.tx.select().count(),1);self.assertEqual(f.Ledger.select().count(),1)

    def test_advertising_balance_is_credited_once(self):
        f=self.fixture;adv=f.Advertiser.create(id='advertiser',user_id=f.user_id,tenant_id=f.tenant_id,balance=10)
        o=self.order(purpose='advertiser_deposit',advertiser_id=adv.id);self.confirm(o)
        self.assertEqual(f.Advertiser.get().balance,41.25);self.assertEqual(f.AdTransaction.select().count(),1)

    def test_license_is_owned_and_returned_only_after_payment(self):
        f=self.fixture;o=self.order(purpose='license',months=12)
        self.assertNotIn('license_key',platform.own_order(o.id,f.user_id))
        module=ModuleType('api.utils.generate_license');module.generate_license=Mock(return_value='synthetic-license-not-usable')
        api=ModuleType('api');api.__path__=[];utils=ModuleType('api.utils');utils.__path__=[]
        with patch.dict('sys.modules',{'api':api,'api.utils':utils,'api.utils.generate_license':module}):self.confirm(o)
        self.assertEqual(module.generate_license.call_count,1)
        self.assertIsNone(platform.own_order(o.id,'other-user'))
        self.assertEqual(platform.own_order(o.id,f.user_id)['license_key'],'synthetic-license-not-usable')
        self.assertEqual(f.License.get().payment_id,'payme:'+'b'*24)

    def test_missing_tenant_rolls_back_payment_and_access(self):
        f=self.fixture;o=self.order();f.Tenant.delete().execute();repo=platform.repository()
        params={'id':'b'*24,'time':repo.clock(),'amount':o.amount_uzs*100,'account':{'order_id':o.id}}
        repo.create(params)
        with self.assertRaises(ValueError):repo.perform({'id':params['id']})
        self.assertEqual(self.tx.get().state,1);self.assertEqual(f.Order.get_by_id(o.id).status,'prepared');self.assertEqual(f.Ledger.select().count(),0)

    def test_official_redirect_has_frozen_account_amount_and_safe_callback(self):
        f=self.fixture;o=self.order();view=platform.own_order(o.id,f.user_id)
        url=urlparse(view['checkout_url']);self.assertEqual(url.scheme,'https');self.assertEqual(url.netloc,'checkout.paycom.uz')
        params=dict(p.split('=',1) for p in base64.b64decode(url.path[1:]).decode().split(';'))
        self.assertEqual(params['m'],self.config.merchant_id);self.assertEqual(params['ac.order_id'],o.id);self.assertEqual(params['a'],str(o.amount_uzs*100))
        callback=urlparse(params['c']);self.assertEqual(callback.netloc,'api.swipies.app');self.assertEqual(parse_qs(callback.query)['payme_order'],[o.id])
        self.assertNotIn(self.config.secret,str(view));self.assertNotIn('account_email',view)

    def test_click_order_is_not_exposed_as_payme(self):
        o=self.fixture.order();self.assertIsNone(platform.own_order(o.id,self.fixture.user_id))

    def test_cancelled_attempt_stops_return_page_polling_but_can_retry(self):
        o=self.order();repo=platform.repository();now=repo.clock()
        params={'id':'b'*24,'time':now,'amount':o.amount_uzs*100,'account':{'order_id':o.id}}
        repo.create(params);repo.cancel({'id':params['id'],'reason':1})
        self.assertEqual(platform.own_order(o.id,self.fixture.user_id)['status'],'canceled')
        self.assertEqual(repo.check_perform(params),{'allow':True})
