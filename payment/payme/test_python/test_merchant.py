import base64
import json
import secrets
import unittest
import uuid
import peewee
from playhouse.sqlite_ext import JSONField
from payment.payme.config import PaymeConfig
from payment.payme.protocol import MerchantHandler, TTL
from payment.payme.repository import MerchantRepository, make_transaction_model


class MerchantTests(unittest.TestCase):
    def setUp(self):
        self.db = peewee.SqliteDatabase(':memory:')
        db = self.db
        class Base(peewee.Model):
            class Meta: database = db
        class Order(Base):
            id = peewee.CharField(primary_key=True)
            gateway = peewee.CharField(default='payme')
            amount_uzs = peewee.BigIntegerField(default=1000)
            status = peewee.CharField(default='pending')
            metadata = JSONField(default=dict)
            external_transaction_id = peewee.CharField(null=True)
            update_time = peewee.BigIntegerField(null=True)
        class Access(Base):
            order_id = peewee.CharField(unique=True)
        self.Order, self.Access = Order, Access
        self.Transaction = make_transaction_model(Base)
        self.db.connect();self.db.create_tables([Order, Access, self.Transaction])
        self.now = 1_796_700_000_000
        self.order = Order.create(id=uuid.uuid4().hex, metadata={'expires_at':self.now+1800000})
        self.repo = MerchantRepository(self.db, Order, self.Transaction, lambda order, tx: Access.create(order_id=order.id), clock=lambda:self.now)
        self.config = PaymeConfig('a'*24,secrets.token_hex(24),enabled=True,checkout_enabled=True)
        self.auth = 'Basic '+base64.b64encode(('Paycom:'+self.config.secret).encode()).decode()
        self.handler = MerchantHandler(self.config,self.repo)
        self.txid = 'b'*24

    def tearDown(self):
        self.db.close()

    def call(self,method,params=None,auth=None):
        return self.handler.handle({'id':7,'method':method,'params':params or {}},self.auth if auth is None else auth)

    def params(self,**extra):
        return {'id':self.txid,'time':self.now,'amount':100000,'account':{'order_id':self.order.id},**extra}

    def create(self):
        response=self.call('CreateTransaction',self.params());self.assertIn('result',response);return response

    def error(self,response,code):
        self.assertEqual(response.get('error',{}).get('code'),code,response)

    def test_valid_account_allows_payment(self):
        self.assertEqual(self.call('CheckPerformTransaction',self.params())['result'],{'allow':True})

    def test_invalid_key_and_sandbox_key_are_rejected(self):
        for auth in ['', 'Basic !!!', 'Bearer token', 'Basic '+base64.b64encode(b'Paycom:other-key').decode()]:
            self.error(self.call('CheckPerformTransaction',self.params(),auth),-32504)

    def test_disabled_gateway_rejects_authorization(self):
        self.handler.config=PaymeConfig('a'*24,self.config.secret,enabled=False)
        self.error(self.call('CheckPerformTransaction',self.params()),-32504)

    def test_invalid_request_and_unknown_method(self):
        self.error(self.handler.handle([],self.auth),-32600)
        self.error(self.handler.handle({'id':True,'method':'GetStatement','params':{}},self.auth),-32600)
        self.error(self.call('NotAMethod'),-32601)

    def test_wrong_amount_and_noninteger_amount(self):
        for amount in [99999,True,100000.0,'100000',-1,0]:
            self.error(self.call('CheckPerformTransaction',self.params(amount=amount)),-31001)

    def test_unknown_or_malformed_account(self):
        for account in [{},{'order_id':'unknown'},{'order_id':self.order.id,'extra':1},[],None]:
            response=self.call('CheckPerformTransaction',self.params(account=account));self.error(response,-31050)
            self.assertEqual(response['error']['data'],'order_id')

    def test_other_gateway_order_cannot_be_paid(self):
        self.Order.update(gateway='click').execute()
        self.error(self.call('CheckPerformTransaction',self.params()),-31050)

    def test_expired_quote_cannot_be_paid(self):
        self.now+=1800001
        self.error(self.call('CheckPerformTransaction',self.params()),-31008)

    def test_create_is_idempotent_and_does_not_grant_access(self):
        first=self.create();self.now+=1000
        repeated=self.call('CreateTransaction',self.params(time=self.now-1000))
        self.assertEqual(first,repeated);self.assertEqual(self.Transaction.select().count(),1)
        self.assertEqual(self.Access.select().count(),0);self.assertEqual(self.Order.get().status,'prepared')

    def test_repeated_create_binds_amount_time_and_account(self):
        self.create()
        self.error(self.call('CreateTransaction',self.params(time=self.now-1)),-31008)
        other=self.Order.create(id=uuid.uuid4().hex)
        self.error(self.call('CreateTransaction',self.params(account={'order_id':other.id})),-31008)
        self.error(self.call('CreateTransaction',self.params(amount=200000)),-31001)

    def test_second_active_transaction_is_rejected(self):
        self.create();self.error(self.call('CreateTransaction',self.params(id='c'*24)),-31008)

    def test_bad_provider_id_and_time_are_rejected(self):
        for value in [True,'bad',None,12]:self.error(self.call('CreateTransaction',self.params(id=value)),-32600)
        for value in [True,'1',-1,self.now+300001]:self.error(self.call('CreateTransaction',self.params(time=value)),-32600)

    def test_twelve_hour_old_transaction_cannot_be_created(self):
        self.error(self.call('CreateTransaction',self.params(time=self.now-TTL)),-31008)

    def test_perform_and_check_are_idempotent(self):
        self.create();result=self.call('PerformTransaction',{'id':self.txid});self.now+=1000
        self.assertEqual(result,self.call('PerformTransaction',{'id':self.txid}))
        self.assertEqual(result['result']['state'],2);self.assertEqual(self.Access.select().count(),1)
        self.assertEqual(self.Order.get().status,'paid');self.assertEqual(self.Order.get().external_transaction_id,'payme:'+self.txid)
        checked=self.call('CheckTransaction',{'id':self.txid})['result'];self.assertEqual(checked['state'],2);self.assertEqual(checked['cancel_time'],0)

    def test_unknown_transaction(self):
        for method in ['CheckTransaction','PerformTransaction','CancelTransaction']:
            self.error(self.call(method,{'id':self.txid,'reason':1}),-31003)

    def test_unpaid_cancel_is_idempotent_and_blocks_perform(self):
        self.create();first=self.call('CancelTransaction',{'id':self.txid,'reason':1});self.now+=1000
        self.assertEqual(first,self.call('CancelTransaction',{'id':self.txid,'reason':5}))
        self.assertEqual(first['result']['state'],-1);self.assertEqual(self.Order.get().status,'pending')
        self.assertEqual(self.Transaction.get().reason,1)
        self.error(self.call('PerformTransaction',{'id':self.txid}),-31008)
        self.assertEqual(self.Access.select().count(),0)

    def test_invalid_cancel_reason_cannot_mutate_state(self):
        self.create()
        for value in [True,0,'1',None,99]:self.error(self.call('CancelTransaction',{'id':self.txid,'reason':value}),-32600)
        self.assertEqual(self.Transaction.get().state,1)

    def test_delivered_digital_purchase_cannot_be_silently_refunded(self):
        self.create();self.call('PerformTransaction',{'id':self.txid})
        self.error(self.call('CancelTransaction',{'id':self.txid,'reason':5}),-31007)
        self.assertEqual(self.Transaction.get().state,2);self.assertEqual(self.Access.select().count(),1)

    def test_timeout_commits_even_when_next_operation_fails(self):
        self.create();self.now+=TTL
        self.error(self.call('CreateTransaction',self.params(amount=1)),-31001)
        tx=self.Transaction.get();self.assertEqual(tx.state,-1);self.assertEqual(tx.reason,4)
        self.assertEqual(self.Order.get().status,'pending');self.error(self.call('PerformTransaction',{'id':self.txid}),-31008)

    def test_statement_uses_provider_times_and_exact_account(self):
        self.create();self.call('PerformTransaction',{'id':self.txid})
        rows=self.call('GetStatement',{'from':self.now,'to':self.now})['result']['transactions']
        self.assertEqual(len(rows),1);self.assertEqual(rows[0]['id'],self.txid);self.assertEqual(rows[0]['account'],{'order_id':self.order.id})
        self.assertEqual(rows[0]['amount'],100000)
        self.assertEqual(self.call('GetStatement',{'from':self.now+1,'to':self.now+2})['result']['transactions'],[])

    def test_invalid_statement_range(self):
        for params in [{'from':True,'to':self.now},{'from':2,'to':1},{'from':-1,'to':2},{}]:self.error(self.call('GetStatement',params),-32600)

    def test_fulfillment_failure_rolls_back_everything_and_can_retry(self):
        self.create()
        def fail(order,tx):
            self.Access.create(order_id=order.id)
            raise ValueError('synthetic failure')
        self.repo.fulfill=fail
        self.error(self.call('PerformTransaction',{'id':self.txid}),-32400)
        self.assertEqual(self.Access.select().count(),0);self.assertEqual(self.Transaction.get().state,1)
        self.assertEqual(self.Order.get().status,'prepared')
        self.repo.fulfill=lambda order,tx:self.Access.create(order_id=order.id)
        self.assertEqual(self.call('PerformTransaction',{'id':self.txid})['result']['state'],2)

    def test_cancelled_transaction_id_cannot_be_reused(self):
        self.create();self.call('CancelTransaction',{'id':self.txid,'reason':1})
        self.error(self.call('CreateTransaction',self.params()),-31008)
        self.assertEqual(self.call('CreateTransaction',self.params(id='d'*24))['result']['state'],1)


if __name__=='__main__':unittest.main()
