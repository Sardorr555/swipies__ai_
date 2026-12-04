"""Thin platform entrypoint; implementation lives in payment/click."""
from payment.click.routes import register

page_name = "click"
register(manager)  # noqa: F821 -- injected by the platform blueprint loader
