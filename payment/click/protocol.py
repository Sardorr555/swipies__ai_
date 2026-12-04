from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal, InvalidOperation
from hashlib import md5
from hmac import compare_digest
import re

NOTES = {0: "Success", -1: "SIGN CHECK FAILED!", -2: "Incorrect parameter amount", -3: "Action not found", -4: "Already paid", -5: "User does not exist", -6: "Transaction does not exist", -7: "Failed to update user", -8: "Error in request from click", -9: "Transaction cancelled"}


class ClickError(Exception):
    def __init__(self, code):
        self.code = code
        super().__init__(NOTES[code])


def amount_tiyin(raw):
    # Signature validation uses the ORIGINAL string, never this normalized amount.
    if not isinstance(raw, str) or not re.fullmatch(r"[0-9]{1,12}(?:\.[0-9]{1,2})?", raw):
        raise ClickError(-2)
    try:
        amount = Decimal(raw) * 100
        if amount <= 0 or amount != amount.to_integral_value():
            raise ClickError(-2)
        return int(amount)
    except InvalidOperation:
        raise ClickError(-2)


def positive_id(value):
    if not isinstance(value, str) or not re.fullmatch(r"[1-9][0-9]{0,18}", value) or int(value) > 9223372036854775807:
        raise ClickError(-8)
    return value


@dataclass(frozen=True)
class Callback:
    click_id: str
    paydoc_id: str
    order_id: str
    amount: int
    action: int
    error: int
    prepare_id: int = 0


def validate(payload, config, expected_action):
    if not isinstance(payload, dict) or any(not isinstance(v, str) for v in payload.values()):
        raise ClickError(-8)
    if payload.get("action") not in ["0", "1"] or int(payload["action"]) != expected_action:
        raise ClickError(-3)
    required = ["click_trans_id", "service_id", "click_paydoc_id", "merchant_trans_id", "amount", "action", "error", "sign_time", "sign_string"]
    if expected_action == 1:
        required.append("merchant_prepare_id")
    if any(name not in payload or len(payload[name]) > 200 for name in required):
        raise ClickError(-8)
    click_id = positive_id(payload["click_trans_id"])
    paydoc_id = positive_id(payload["click_paydoc_id"])
    if payload["service_id"] != config.service_id or not config.enabled:
        raise ClickError(-8)
    parts = [click_id, payload["service_id"], config.secret, payload["merchant_trans_id"]]
    prepare_id = 0
    if expected_action == 1:
        prepare_id = int(positive_id(payload["merchant_prepare_id"]))
        parts.append(payload["merchant_prepare_id"])
    parts += [payload["amount"], payload["action"], payload["sign_time"]]
    signature = md5("".join(parts).encode("utf-8")).hexdigest()
    if not re.fullmatch(r"[a-fA-F0-9]{32}", payload["sign_string"]) or not compare_digest(signature, payload["sign_string"].lower()):
        raise ClickError(-1)
    try:
        datetime.strptime(payload["sign_time"], "%Y-%m-%d %H:%M:%S")
    except ValueError:
        raise ClickError(-8)
    if not re.fullmatch(r"-?[0-9]{1,6}", payload["error"]):
        raise ClickError(-8)
    if int(payload["error"]) > 0:
        raise ClickError(-8)
    if not re.fullmatch(r"[a-f0-9]{32}", payload["merchant_trans_id"]):
        raise ClickError(-5)
    return Callback(click_id, paydoc_id, payload["merchant_trans_id"], amount_tiyin(payload["amount"]), expected_action, int(payload["error"]), prepare_id)


class ShopHandler:
    def __init__(self, config, repository):
        self.config, self.repository = config, repository

    def handle(self, payload, action):
        try:
            callback = validate(payload, self.config, action)
            result = self.repository.prepare(callback) if action == 0 else self.repository.complete(callback)
            return {"click_trans_id": int(callback.click_id), "merchant_trans_id": callback.order_id,
                    "merchant_prepare_id" if action == 0 else "merchant_confirm_id": result,
                    "error": 0, "error_note": NOTES[0]}
        except ClickError as error:
            return {"error": error.code, "error_note": NOTES[error.code]}
        except Exception:
            # Never log a callback, key, payer details or exception text here.
            import logging
            logging.getLogger(__name__).error("Click billing operation failed; retry/reconciliation required")
            return {"error": -7, "error_note": NOTES[-7]}
