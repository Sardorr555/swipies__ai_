from quart import request
from api.apps import current_user, login_required
from api.utils.api_utils import get_json_result, get_data_error_result, get_request_json
from .config import get_config
from .protocol import ShopHandler
from . import platform


def register(manager):
    @manager.route("/providers", methods=["GET"])
    async def providers():
        try:
            config = get_config()
            configured = config.enabled
            enabled = configured and config.checkout_enabled
        except Exception:
            enabled = False
            configured = False
        try:
            from payment.payme.config import get_config as get_payme_config
            payme = get_payme_config()
            payme_enabled = payme.enabled and payme.checkout_enabled
        except Exception:
            payme_enabled = False
        return get_json_result(data={"click": enabled, "click_configured": configured, "payme": payme_enabled, "atmos": True})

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
            result = platform.create_order(current_user.id, getattr(current_user, "tenant_id", None) or current_user.id,
                                           current_user.email, payload)
            return get_json_result(data=result)
        except ValueError as error:
            return get_data_error_result(message=str(error))

    @manager.route("/orders/<order_id>", methods=["GET"])
    @login_required
    async def order(order_id):
        result = platform.own_order(order_id, current_user.id)
        return get_json_result(data=result) if result else get_data_error_result(message="Платёжный заказ не найден")

    async def callback(action):
        if request.content_length and request.content_length > 16384:
            return {"error": -8, "error_note": "Error in request from click"}
        if request.mimetype != "application/x-www-form-urlencoded":
            return {"error": -8, "error_note": "Error in request from click"}
        form = await request.form
        if any(len(form.getlist(key)) != 1 for key in form):
            return {"error": -8, "error_note": "Error in request from click"}
        try:
            handler = ShopHandler(get_config(), platform.repository())
            return handler.handle(dict(form), action)
        except Exception:
            return {"error": -7, "error_note": "Failed to update user"}

    @manager.route("/prepare", methods=["POST"])
    async def prepare():
        return await callback(0)

    @manager.route("/complete", methods=["POST"])
    async def complete():
        return await callback(1)
