import asyncio
import importlib
import json
from types import ModuleType,SimpleNamespace
import unittest
from unittest.mock import patch
from quart import Quart,Blueprint,request
import test_merchant


class HttpTests(unittest.TestCase):
    def setUp(self):
        self.f=test_merchant.MerchantTests();self.f.setUp()
        app=ModuleType('api.apps');app.current_user=SimpleNamespace(id='fixture-user',tenant_id='fixture-tenant',email='fixture@example.invalid');app.login_required=lambda f:f
        utils=ModuleType('api.utils.api_utils')
        utils.get_json_result=lambda data=None,**kw:{'code':0,'data':data}
        utils.get_data_error_result=lambda message:{'code':102,'message':message}
        async def get_json():return await request.get_json()
        utils.get_request_json=get_json
        with patch.dict('sys.modules',{'api.apps':app,'api.utils.api_utils':utils}):
            self.routes=importlib.import_module('payment.payme.routes')
        self.config_patch=patch.object(self.routes,'get_config',return_value=self.f.config);self.config_patch.start()
        self.repo_patch=patch.object(self.routes.platform,'repository',return_value=self.f.repo);self.repo_patch.start()
        self.app=Quart('payme-http-test');bp=Blueprint('payme-test',__name__);self.routes.register(bp);self.app.register_blueprint(bp,url_prefix='/payme')

    def tearDown(self):
        self.repo_patch.stop();self.config_patch.stop();self.f.tearDown()

    def test_public_rpc_always_returns_json_http_200_and_preserves_id(self):
        async def run():
            client=self.app.test_client()
            result=await client.post('/payme/merchant',json={'id':9,'method':'CheckPerformTransaction','params':self.f.params()},headers={'Authorization':self.f.auth})
            self.assertEqual(result.status_code,200);self.assertEqual(await result.get_json(),{'id':9,'result':{'allow':True}})
            denied=await client.post('/payme/merchant',json={'id':8,'method':'CheckPerformTransaction','params':self.f.params()})
            self.assertEqual(denied.status_code,200);self.assertEqual((await denied.get_json())['error']['code'],-32504)
        asyncio.run(run())

    def test_invalid_json_duplicate_fields_and_get_return_protocol_errors(self):
        async def run():
            client=self.app.test_client()
            for data in ['{bad','{"id":1,"id":2}','x'*65537]:
                result=await client.post('/payme/merchant',data=data,headers={'Authorization':self.f.auth,'Content-Type':'application/json'})
                self.assertEqual(result.status_code,200);self.assertEqual((await result.get_json())['error']['code'],-32700)
            result=await client.get('/payme/merchant');self.assertEqual(result.status_code,200);self.assertEqual((await result.get_json())['error']['code'],-32300)
        asyncio.run(run())
