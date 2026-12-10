import base64
import binascii
import logging
import re
from hmac import compare_digest

TTL = 43_200_000
MAX_INTEGER = 9_007_199_254_740_991
NOTES = {
    -32300: "Request must use POST", -32504: "Insufficient privileges", -32700: "Parse error",
    -32600: "Invalid request", -32601: "Method not found", -32400: "Internal error",
    -31001: "Incorrect amount", -31003: "Transaction not found", -31007: "Order already delivered; cancellation is not possible",
    -31008: "Operation is not possible", -31050: "Order not found or invalid account",
}


class PaymeError(Exception):
    def __init__(self, code, data=None):
        self.code, self.data = code, data
        super().__init__(NOTES[code])

    def json(self):
        result = {"code": self.code, "message": {"ru": NOTES[self.code], "uz": NOTES[self.code], "en": NOTES[self.code]}}
        if self.data is not None:
            result["data"] = self.data
        return result


def require(ok, code=-32600, data=None):
    if not ok:
        raise PaymeError(code, data)


def integer(value, minimum=0):
    return type(value) is int and minimum <= value <= MAX_INTEGER


def authorized(header, config):
    if not config.enabled or not isinstance(header, str) or len(header) > 2048:
        return False
    match = re.fullmatch(r"Basic ([A-Za-z0-9+/]+={0,2})", header, re.I)
    if not match:
        return False
    try:
        actual = base64.b64decode(match[1], validate=True)
    except (ValueError, binascii.Error):
        return False
    return compare_digest(actual, (config.login + ":" + config.secret).encode())


def transaction_id(value):
    require(isinstance(value, str) and re.fullmatch(r"[a-fA-F0-9]{24}", value) is not None)
    return value.lower()


class MerchantHandler:
    def __init__(self, config, repository):
        self.config, self.repository = config, repository

    def handle(self, body, authorization):
        request_id = body.get("id") if isinstance(body, dict) and type(body.get("id")) is int and abs(body["id"]) <= MAX_INTEGER else None
        try:
            require(authorized(authorization, self.config), -32504)
            require(isinstance(body, dict) and request_id is not None and isinstance(body.get("method"), str) and isinstance(body.get("params"), dict))
            methods = {
                "CheckPerformTransaction": self.repository.check_perform,
                "CreateTransaction": self.repository.create,
                "PerformTransaction": self.repository.perform,
                "CancelTransaction": self.repository.cancel,
                "CheckTransaction": self.repository.check,
                "GetStatement": self.repository.statement,
            }
            require(body["method"] in methods, -32601, body["method"])
            self.repository.expire()
            return {"id": request_id, "result": methods[body["method"]](body["params"])}
        except PaymeError as error:
            return {"id": request_id, "error": error.json()}
        except Exception:
            logging.getLogger(__name__).error("Payme billing operation failed; retry or reconciliation required")
            return {"id": request_id, "error": PaymeError(-32400).json()}
