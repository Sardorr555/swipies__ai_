from datetime import datetime, timedelta
from types import SimpleNamespace, ModuleType
from unittest.mock import patch, Mock
import unittest
import uuid
import peewee
from playhouse.sqlite_ext import JSONField
import test_shop  # Initializes the isolated provider import path.
from swipies_click import platform
from swipies_click.protocol import Callback


class FulfillmentTest(unittest.TestCase):
    def setUp(self):
        self.db = peewee.SqliteDatabase(":memory:")
        db = self.db
        class Base(peewee.Model):
            class Meta: database = db
        def model(name, fields):
            return type(name, (Base,), {"id": peewee.CharField(primary_key=True), **fields})
        char = lambda: peewee.CharField(null=True)
        integer = lambda: peewee.BigIntegerField(null=True)
        self.Tenant = model('Tenant', {'plan_type': char(), 'plan_expiry_date': peewee.DateTimeField(null=True)})
        self.User = model('User', {'email': char()})
        self.Order = model('Order', {'user_id': char(), 'tenant_id': char(), 'gateway': char(), 'purpose': char(), 'plan_id': char(), 'advertiser_id': char(),
            'amount_uzs': integer(), 'amount_usd': peewee.FloatField(null=True), 'currency': char(), 'status': char(), 'metadata': JSONField(default=dict), 'external_transaction_id': char(), 'create_time': integer(), 'update_time': integer()})
        self.Ledger = model('Ledger', {**{k:char() for k in ['transaction_id','user_id','tenant_id','account_email','plan_type','status','payment_method']},
            **{k:integer() for k in ['duration_months','expected_amount_uzs','paid_amount_uzs','create_time','update_time']},
            'gateway_response': JSONField(null=True), 'is_provisioned': peewee.BooleanField(default=False), 'provisioned_at': peewee.DateTimeField(null=True)})
        self.Subscription = model('Subscription', {**{k:char() for k in ['user_id','tenant_id','plan_id','status']},
            **{k:integer() for k in ['current_period_start','current_period_end','last_billing_time','next_billing_time','create_time','update_time']},
            'auto_renew': peewee.BooleanField(), 'cancel_at_period_end': peewee.BooleanField(), 'price_usd': peewee.FloatField()})
        self.License = model('License', {**{k:char() for k in ['user_id','name','license_key','payment_id','status']},
            **{k:integer() for k in ['amount','duration_months','create_time','update_time']},'expiry_date':peewee.DateTimeField(null=True),'is_paid':peewee.BooleanField(default=False)})
        self.Advertiser = model('Advertiser', {'user_id':char(),'tenant_id':char(),'balance':peewee.FloatField(default=0),'update_time':integer()})
        self.AdTransaction = model('AdTransaction', {**{k:char() for k in ['advertiser_id','type','description','reference_id']},'amount':peewee.FloatField(), 'create_time':integer(),'update_time':integer()})
        self.Attempt = platform.make_attempt_model(Base)
        self.db.connect(); self.db.create_tables([self.Tenant,self.User,self.Order,self.Ledger,self.Subscription,self.License,self.Advertiser,self.AdTransaction,self.Attempt])
        self.original_runtime = platform._runtime
        platform._runtime = SimpleNamespace(db=self.db, Tenant=self.Tenant, User=self.User, Order=self.Order, Ledger=self.Ledger, Subscription=self.Subscription,
                                            License=self.License, Advertiser=self.Advertiser, AdTransaction=self.AdTransaction, Attempt=self.Attempt)
        self.user_id, self.tenant_id = uuid.uuid4().hex, uuid.uuid4().hex
        self.User.create(id=self.user_id, email='synthetic-click@example.invalid')
        self.Tenant.create(id=self.tenant_id, plan_type='free')

    def tearDown(self):
        platform._runtime = self.original_runtime
        self.db.close()

    def order(self, purpose='subscription_upgrade', months=1, **extra):
        return self.Order.create(id=uuid.uuid4().hex,user_id=self.user_id,tenant_id=self.tenant_id,gateway='click',purpose=purpose,plan_id='pro',amount_uzs=400000,amount_usd=31.25,status='pending',
            metadata={'months':months,'account_email':'synthetic-click@example.invalid','license_name':'Synthetic license'},**extra)

    def confirm(self, order):
        repo=platform.repository()
        callback=Callback('1000001','2000001',order.id,order.amount_uzs*100,0,0)
        pid=repo.prepare(callback)
        done=Callback(callback.click_id,callback.paydoc_id,order.id,callback.amount,1,0,pid)
        repo.complete(done)
        return repo,done

    def test_subscription_plan_and_ledger_are_committed_exactly_once(self):
        order=self.order(months=6)
        repo,done=self.confirm(order)
        tenant=self.Tenant.get_by_id(self.tenant_id)
        self.assertEqual(tenant.plan_type,'pro')
        self.assertGreater(tenant.plan_expiry_date,datetime.utcnow()+timedelta(days=179))
        self.assertFalse(self.Subscription.get().auto_renew)
        self.assertEqual(self.Ledger.get().payment_method,'click')
        self.assertTrue(self.Ledger.get().is_provisioned)
        repo.complete(done)
        self.assertEqual(self.Tenant.get_by_id(self.tenant_id).plan_expiry_date,tenant.plan_expiry_date)
        self.assertEqual(self.Ledger.select().count(),1)

    def test_existing_renewal_does_not_trigger_automatic_click_debits(self):
        self.Subscription.create(id=uuid.uuid4().hex,user_id=self.user_id,tenant_id=self.tenant_id,plan_id='plus',status='active',auto_renew=True,cancel_at_period_end=False,price_usd=20)
        self.confirm(self.order())
        self.assertFalse(self.Subscription.get().auto_renew)
        self.assertEqual(self.Subscription.get().plan_id,'pro')

    def test_advertising_balance_and_ledger_are_credited_once(self):
        adv=self.Advertiser.create(id=uuid.uuid4().hex,user_id=self.user_id,tenant_id=self.tenant_id,balance=10)
        repo,done=self.confirm(self.order(purpose='advertiser_deposit',advertiser_id=adv.id))
        self.assertEqual(self.Advertiser.get_by_id(adv.id).balance,41.25)
        repo.complete(done)
        self.assertEqual(self.Advertiser.get_by_id(adv.id).balance,41.25)
        self.assertEqual(self.AdTransaction.select().count(),1)

    def test_another_users_advertiser_cannot_receive_the_payment(self):
        adv=self.Advertiser.create(id=uuid.uuid4().hex,user_id='other-user',tenant_id='other-tenant',balance=10)
        order=self.order(purpose='advertiser_deposit',advertiser_id=adv.id)
        with self.assertRaises(ValueError):self.confirm(order)
        self.assertEqual(self.Advertiser.get_by_id(adv.id).balance,10)
        self.assertEqual(self.Ledger.select().count(),0)
        self.assertEqual(self.Order.get_by_id(order.id).status,'prepared')

    def test_license_is_generated_for_the_order_owner_once(self):
        module=ModuleType('api.utils.generate_license');module.generate_license=Mock(return_value='synthetic-license-key')
        api=ModuleType('api');api.__path__=[]
        utils=ModuleType('api.utils');utils.__path__=[]
        with patch.dict('sys.modules',{'api':api,'api.utils':utils,'api.utils.generate_license':module}):
            repo,done=self.confirm(self.order(purpose='license',months=12))
            repo.complete(done)
        self.assertEqual(self.License.select().count(),1)
        self.assertEqual(self.License.get().user_id,self.user_id)
        self.assertTrue(self.License.get().is_paid)
        self.assertEqual(module.generate_license.call_count,1)
        self.assertEqual(module.generate_license.call_args.kwargs['owner'],'synthetic-click@example.invalid')

    def test_missing_tenant_rolls_back_confirmation_and_ledger(self):
        self.Tenant.delete().execute()
        order=self.order()
        with self.assertRaises(ValueError):self.confirm(order)
        self.assertEqual(self.Ledger.select().count(),0)
        self.assertEqual(self.Order.get_by_id(order.id).status,'prepared')
        self.assertEqual(self.Attempt.get().state,'prepared')

    def test_invalid_purchase_durations_are_rejected(self):
        for value in [True,0,-1,1.5,61,'1e1']:
            with self.assertRaises(ValueError):platform.quote({'months':value})

    def test_server_pricing_ignores_client_plan_amount(self):
        fake=ModuleType('api.db.services.payment_transaction_service')
        fake.PaymentTransactionService=SimpleNamespace(calculate_expected_amount_uzs=lambda plan,months:400000*months)
        with patch.dict('sys.modules',{'api.db.services.payment_transaction_service':fake}):
            result=platform.quote({'purpose':'subscription_upgrade','plan_id':'pro','months':1,'amount_uzs':1,'amount_usd':0.01})
        self.assertEqual(result['amount_uzs'],400000)


if __name__=='__main__':unittest.main()
