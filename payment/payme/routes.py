import json
from quart import request
from api.apps import current_user, login_required
from api.utils.api_utils import get_json_result, get_data_error_result, get_request_json
from .config import get_config
from .protocol import MerchantHandler, PaymeError
from . import platform


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate JSON field")
        result[key] = value
    return result


def register(manager):
    @manager.route("/merchant", methods=["GET", "POST", "PUT", "DELETE", "PATCH"])
    async def merchant():
        if request.method != "POST":
            return {"id": None, "error": PaymeError(-32300).json()}
        try:
            if request.content_length and request.content_length > 65536:
                raise ValueError()
            data = await request.get_data()
            if len(data) > 65536:
                raise ValueError()
            body = json.loads(data, object_pairs_hook=unique_object)
        except (ValueError, UnicodeError):
            return {"id": None, "error": PaymeError(-32700).json()}
        try:
            config = get_config()
        except Exception:
            return {"id": body.get("id") if isinstance(body, dict) and type(body.get("id")) is int else None,
                    "error": PaymeError(-32504).json()}
        return MerchantHandler(config, platform.repository()).handle(body, request.headers.get("Authorization"))

    @manager.route("/quote", methods=["POST"])
    @login_required
    async def quote():
        try:
            return get_json_result(data=platform.quote(await get_request_json()))
        except ValueError as error:
            return get_data_error_result(message=str(error))

    @manager.route("/create", methods=["POST"])
    @login_required
    async def create():
        try:
            payload = await get_request_json()
            result = platform.create_order(current_user.id, getattr(current_user, "tenant_id", None) or current_user.id, current_user.email, payload)
            return get_json_result(data=result)
        except ValueError as error:
            return get_data_error_result(message=str(error))

    @manager.route("/orders/<order_id>", methods=["GET"])
    @login_required
    async def order(order_id):
        result = platform.own_order(order_id, current_user.id)
        return get_json_result(data=result) if result else get_data_error_result(message="Платёжный заказ не найден")
