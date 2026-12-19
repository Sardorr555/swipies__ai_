#
#  Copyright 2026 The InfiniFlow Authors. All Rights Reserved.
#
#  Licensed under the Apache License, Version 2.0 (the "License");
#  you may not use this file except in compliance with the License.
#  You may obtain a copy of the License at
#
#      http://www.apache.org/licenses/LICENSE-2.0
#
#  Unless required by applicable law or agreed to in writing, software
#  distributed under the License is distributed on an "AS IS" BASIS,
#  WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
#  See the License for the specific language governing permissions and
#  limitations under the License.
#

import asyncio
import json
import logging
import requests
from common.time_utils import current_timestamp
from common.misc_utils import get_uuid
from common.constants import ActiveStatusEnum
from peewee import fn
from api.db.db_models import DB, AIProvider, AIModel, TenantLLM, TenantModelProvider, TenantModelInstance, TenantModel, SubscriptionAIPolicy
from api.db.services.common_service import CommonService
from api.db.services.global_instance_service import GLOBAL_INSTANCE_ID
from api.db.services.ai_audit_log_service import AIAuditLogService
from api.utils.key_crypto import encrypt_api_key, decrypt_api_key, mask_api_key, is_masked_value

logger = logging.getLogger(__name__)


async def _catalog_response(url, headers, items_key, cursor_key, cursor_param):
    """Read every catalog page without sending credentials in URLs or logs."""
    items, params, seen = [], {}, set()
    for _ in range(100):
        response = await asyncio.to_thread(requests.get, url, headers=headers, params=params, timeout=10)
        if response.status_code != 200:
            return response
        body = response.json()
        items.extend(body.get(items_key, []))
        cursor = body.get(cursor_key)
        if cursor_key == "last_id" and not body.get("has_more"):
            cursor = None
        if not cursor:
            # Preserve the Response interface used by the existing discovery code.
            response._content = json.dumps({**body, items_key: items}).encode()
            return response
        if cursor in seen:
            raise ValueError("Provider returned a repeated catalog cursor")
        seen.add(cursor)
        params = {cursor_param: cursor}
    raise ValueError("Provider catalog exceeds supported pagination limit")


class AIProviderService(CommonService):
    model = AIProvider

    @classmethod
    @DB.connection_context()
    def get_global_providers(cls) -> list[dict]:
        """Returns all global AI providers with masked API keys."""
        providers = list(cls.model.select().where(cls.model.is_global == True))
        res = []
        for p in providers:
            pd = p.to_dict()
            pd["api_key_masked"] = mask_api_key(p.api_key)
            pd["has_api_key"] = bool(p.api_key and len(p.api_key.strip()) > 0)
            del pd["api_key"]  # Never return raw/encrypted key in generic list
            res.append(pd)
        return res

    @classmethod
    @DB.connection_context()
    def get_raw_by_provider_name(cls, provider_name: str) -> AIProvider | None:
        """Fetch raw AIProvider record by name."""
        return cls.model.get_or_none(
            fn.LOWER(cls.model.provider_name) == provider_name.lower(),
            cls.model.is_global == True,
        )

    @classmethod
    async def async_discover_live_provider_models(
        cls, provider_name: str, raw_api_key: str, base_url: str = ""
    ) -> tuple[bool, str, list[dict]]:
        """
        Dynamically query provider's live API with the user's API key to discover
        all actual, currently available models.
        Supports: Google Gemini, OpenAI, DeepSeek, Groq, Mistral, OpenRouter,
        SiliconFlow, TogetherAI, Ollama, Anthropic, Moonshot, etc.
        """
        if not raw_api_key:
            return False, "API key is required", []

        prov_lower = provider_name.lower().replace(" ", "").replace("-", "")
        discovered = []

        # 1. Google Gemini / Google
        if "gemini" in prov_lower or "google" in prov_lower:
            try:
                url = "https://generativelanguage.googleapis.com/v1beta/models"
                resp = await _catalog_response(url, {"x-goog-api-key": raw_api_key}, "models", "nextPageToken", "pageToken")
                if resp.status_code == 200:
                    data = resp.json()
                    for m in data.get("models", []):
                        full_name = m.get("name", "")
                        m_name = full_name.replace("models/", "")
                        methods = m.get("supportedGenerationMethods", [])
                        
                        if "generateContent" in methods:
                            m_type = "CHAT"
                        elif "embedContent" in methods:
                            m_type = "EMBEDDING"
                        else:
                            continue

                        max_tok = m.get("inputTokenLimit") or 1048576
                        discovered.append({
                            "model_name": m_name,
                            "model_type": m_type,
                            "max_tokens": max_tok,
                            "display_name": m.get("displayName", m_name),
                        })
                    if discovered:
                        return True, f"Successfully discovered {len(discovered)} live models from Google Gemini API.", discovered
                elif resp.status_code in (400, 401, 403):
                    err_msg = ""
                    try:
                        err_msg = resp.json().get("error", {}).get("message", resp.text)
                    except Exception:
                        err_msg = resp.text
                    return False, f"Google Gemini API error: {err_msg}", []
            except Exception as ge:
                logger.warning("Google Gemini live discovery request failed (%s)", type(ge).__name__)

        # 2. Ollama
        elif "ollama" in prov_lower:
            try:
                ollama_base = (base_url or "http://localhost:11434").rstrip("/")
                url = f"{ollama_base}/api/tags"
                resp = await asyncio.to_thread(requests.get, url, timeout=8)
                if resp.status_code == 200:
                    for m in resp.json().get("models", []):
                        m_name = m.get("name")
                        if m_name:
                            discovered.append({
                                "model_name": m_name,
                                "model_type": "CHAT",
                                "max_tokens": 32768,
                            })
                    if discovered:
                        return True, f"Discovered {len(discovered)} Ollama models.", discovered
            except Exception as oe:
                logger.warning("Ollama live discovery request error: %s", oe)

        # 3. Anthropic
        elif "anthropic" in prov_lower or "claude" in prov_lower:
            try:
                url = "https://api.anthropic.com/v1/models"
                headers = {"x-api-key": raw_api_key, "anthropic-version": "2023-06-01"}
                resp = await _catalog_response(url, headers, "data", "last_id", "after_id")
                if resp.status_code == 200:
                    for m in resp.json().get("data", []):
                        m_name = m.get("id")
                        if m_name:
                            discovered.append({
                                "model_name": m_name,
                                "model_type": "CHAT",
                                "max_tokens": 200000,
                                "display_name": m.get("display_name", m_name),
                            })
                    if discovered:
                        return True, f"Discovered {len(discovered)} Anthropic models.", discovered
                elif resp.status_code in (401, 403):
                    return False, "Invalid Anthropic API key.", []
            except Exception as ae:
                logger.warning("Anthropic live discovery request error: %s", ae)

        # 4. Cohere (/v1/models)
        elif "cohere" in prov_lower:
            try:
                cohere_base = (base_url or "https://api.cohere.com").rstrip("/")
                if not cohere_base.endswith("/v1"):
                    cohere_base = f"{cohere_base}/v1"
                url = f"{cohere_base}/models"
                headers = {"Authorization": f"Bearer {raw_api_key}"}
                resp = await asyncio.to_thread(requests.get, url, headers=headers, timeout=10)
                if resp.status_code == 200:
                    for m in resp.json().get("models", []):
                        m_name = m.get("name")
                        if not m_name:
                            continue
                        endpoints = m.get("endpoints", [])
                        m_type = "CHAT"
                        if "embed" in endpoints or "embed" in m_name.lower():
                            m_type = "EMBEDDING"
                        elif "rerank" in endpoints or "rerank" in m_name.lower():
                            m_type = "RERANK"
                        max_tok = m.get("context_length", 128000) or 128000
                        discovered.append({
                            "model_name": m_name,
                            "model_type": m_type,
                            "max_tokens": max_tok,
                        })
                    if discovered:
                        return True, f"Discovered {len(discovered)} live models from Cohere API.", discovered
                elif resp.status_code in (401, 403):
                    return False, "Invalid Cohere API key.", []
            except Exception as ce:
                logger.warning("Cohere live discovery request error: %s", ce)

        # 5. Standard OpenAI-compatible /models endpoint
        endpoints_to_try = []
        if base_url:
            b = base_url.rstrip("/")
            if not b.endswith("/models"):
                endpoints_to_try.append(f"{b}/models")
                if not b.endswith("/v1"):
                    endpoints_to_try.append(f"{b}/v1/models")
        else:
            if "deepseek" in prov_lower:
                endpoints_to_try = ["https://api.deepseek.com/models", "https://api.deepseek.com/v1/models"]
            elif "openai" in prov_lower:
                endpoints_to_try = ["https://api.openai.com/v1/models"]
            elif "groq" in prov_lower:
                endpoints_to_try = ["https://api.groq.com/openai/v1/models"]
            elif "mistral" in prov_lower:
                endpoints_to_try = ["https://api.mistral.ai/v1/models"]
            elif "openrouter" in prov_lower:
                endpoints_to_try = ["https://openrouter.ai/api/v1/models"]
            elif "siliconflow" in prov_lower:
                endpoints_to_try = ["https://api.siliconflow.cn/v1/models"]
            elif "together" in prov_lower:
                endpoints_to_try = ["https://api.together.xyz/v1/models"]
            elif "moonshot" in prov_lower:
                endpoints_to_try = ["https://api.moonshot.cn/v1/models"]

        for ep in endpoints_to_try:
            try:
                headers = {"Authorization": f"Bearer {raw_api_key}"}
                resp = await asyncio.to_thread(requests.get, ep, headers=headers, timeout=10)
                if resp.status_code == 200:
                    data = resp.json()
                    items = data.get("data", []) or data.get("models", [])
                    for item in items:
                        m_id = item.get("id") or item.get("name")
                        if not m_id:
                            continue
                        m_low = m_id.lower()
                        m_type = "CHAT"
                        if "embed" in m_low or ("bge" in m_low and "rerank" not in m_low):
                            m_type = "EMBEDDING"
                        elif "rerank" in m_low:
                            m_type = "RERANK"

                        max_tok = item.get("context_length") or item.get("max_tokens") or 128000
                        discovered.append({
                            "model_name": m_id,
                            "model_type": m_type,
                            "max_tokens": max_tok,
                        })
                    if discovered:
                        return True, f"Discovered {len(discovered)} live models from {provider_name} API.", discovered
                elif resp.status_code in (401, 403):
                    return False, f"API key rejected by {provider_name} (HTTP {resp.status_code}).", []
            except Exception as oae:
                logger.debug("OpenAI-compatible discovery error for %s: %s", ep, oae)

        return False, "Live discovery endpoint unavailable; falling back to standard catalog.", []

    @classmethod
    async def async_verify_provider_connection(
        cls, provider_name: str, raw_api_key: str, base_url: str = "", extra_params: dict = None
    ) -> tuple[bool, str, list[dict]]:
        """
        Verify API Key and dynamically discover models. First attempts live API discovery;
        if unsupported or on network fallback, performs core capability test.
        """
        if not raw_api_key:
            return False, "API key is required for verification.", []

        if isinstance(raw_api_key, str):
            raw_api_key = raw_api_key.strip()

        if raw_api_key.startswith("enc:v1:"):
            try:
                raw_api_key = decrypt_api_key(raw_api_key)
            except Exception as de:
                return False, f"Decryption error: {de}", []

        extra_params = extra_params or {}
        region = extra_params.get("region", "default")
        model_info = extra_params.get("model_info", None)

        # 1. Try Live Discovery First
        live_ok, live_msg, live_models = await cls.async_discover_live_provider_models(
            provider_name=provider_name,
            raw_api_key=raw_api_key,
            base_url=base_url,
        )
        if live_ok and live_models:
            return True, live_msg, live_models

        # If live discovery explicitly returned an auth failure, fail immediately
        if not live_ok and ("error:" in live_msg.lower() or "rejected" in live_msg.lower() or "invalid" in live_msg.lower()):
            return False, live_msg, []

        # 2. Fallback to catalog verification
        from api.apps.services.provider_api_service import verify_api_key
        from common.settings import FACTORY_LLM_INFOS

        target_factory_name = "siliconflow_intl" if (region == "intl" and provider_name.lower() == "siliconflow") else provider_name
        fac_entry = next((f for f in (FACTORY_LLM_INFOS or []) if f.get("name") == target_factory_name), None)
        if not fac_entry:
            fac_entry = next((f for f in (FACTORY_LLM_INFOS or []) if f.get("name", "").lower() == provider_name.lower()), None)

        discovered_models = []
        if fac_entry and fac_entry.get("llm"):
            for llm in fac_entry["llm"]:
                m_type = llm.get("model_type", "chat")
                if isinstance(m_type, list):
                    m_type = m_type[0] if m_type else "chat"
                discovered_models.append({
                    "model_name": llm.get("llm_name") or llm.get("name", ""),
                    "model_type": str(m_type).upper(),
                    "max_tokens": llm.get("max_tokens", 8192) or 8192,
                })

        success, msg = await verify_api_key(
            provider_id_or_name=provider_name,
            api_key=raw_api_key,
            base_url=base_url,
            region=region,
            model_info=model_info,
        )

        return success, msg, discovered_models

    @staticmethod
    def readable_key(value):
        key = decrypt_api_key(value)
        if key and key.startswith(("enc:v1:", "enc:v2:")):
            raise ValueError("Stored provider key cannot be decrypted")
        return key

    @classmethod
    def save_global_provider(cls, data: dict, admin_user_id: str = "system") -> dict:
        """Persist the global provider and all runtime copies together."""
        with DB.connection_context(), DB.atomic():
            row, old_val = cls._save_global_provider(data)
            result = row.to_dict()
            result["api_key_masked"] = mask_api_key(row.api_key)
            result["has_api_key"] = bool(row.api_key)
            del result["api_key"]

        AIAuditLogService.log_action(
            user_id=admin_user_id,
            action="PROVIDER_UPDATE" if old_val else "PROVIDER_CREATE",
            target_type="ai_provider",
            target_id=row.id,
            old_val=old_val,
            new_val=result,
        )
        return result

    @classmethod
    def _save_global_provider(cls, data: dict):
        from api.db.services.tenant_model_provider_service import TenantModelProviderService
        from api.utils.model_utils import calculate_model_type

        name = str(data.get("provider_name") or "").strip()
        if not name:
            raise ValueError("provider_name is required")
        provider_id = data.get("id") or f"global_{name.lower().replace(' ', '_').replace('-', '_')}"
        row = AIProvider.get_or_none(AIProvider.id == provider_id, AIProvider.is_global == True)
        if not row:
            row = AIProvider.get_or_none(AIProvider.is_global == True, fn.LOWER(AIProvider.provider_name) == name.lower())
        if row:
            provider_id, name = row.id, row.provider_name
        old_val = row.to_dict() if row else None

        incoming = data.get("api_key") or ""
        changed_key = bool(incoming and not is_masked_value(incoming) and "..." not in incoming)
        plain_key = cls.readable_key(incoming if changed_key else (row.api_key if row else ""))
        if incoming and not plain_key:
            raise ValueError("No stored API key for masked value")
        previous_key = decrypt_api_key(row.api_key) if row else ""
        key = (row.api_key if row and row.api_key and row.api_key.startswith("enc:v2:") and plain_key == previous_key
               else encrypt_api_key(plain_key) if plain_key else "")

        def field(name, default):
            return data.get(name, getattr(row, name, default) if row else default)

        base_url = field("base_url", "") or ""
        status = field("status", "active")
        if changed_key and status == "unconfigured" and "status" not in data:
            status = "active"
        now = current_timestamp()
        values = {
            "provider_name": name, "api_key": key, "base_url": base_url,
            "organization": field("organization", "") or "", "api_version": field("api_version", "") or "",
            "status": status, "extra": field("extra", {}), "is_global": True,
            "global_instance_id": GLOBAL_INSTANCE_ID, "owner_user_id": None, "update_time": now,
        }
        if row:
            AIProvider.update(**values).where(AIProvider.id == provider_id).execute()
        else:
            AIProvider.create(id=provider_id, create_time=now, **values)

        global_models = (AIModel.is_global == True) & (fn.LOWER(AIModel.provider) == name.lower())
        # Preserve explicitly configured model-level credentials. The provider's
        # copies (empty or equal to the previous provider key) follow rotation.
        for model in AIModel.select().where(global_models):
            if not model.api_key or decrypt_api_key(model.api_key) == previous_key:
                AIModel.update(api_key=key, base_url=base_url, update_time=now).where(AIModel.id == model.id).execute()
        if key and status in ("active", "verified"):
            AIModel.update(status="active", enabled=True, update_time=now).where(
                global_models, AIModel.status == "unconfigured_provider").execute()

        admin_id = TenantModelProviderService._get_admin_tenant_id()
        if admin_id:
            provider = TenantModelProvider.get_or_none(
                TenantModelProvider.tenant_id == admin_id, fn.LOWER(TenantModelProvider.provider_name) == name.lower())
            if not provider:
                provider = TenantModelProvider.create(id=get_uuid(), tenant_id=admin_id, provider_name=name)
            instance = TenantModelInstance.get_or_none(
                TenantModelInstance.provider_id == provider.id, TenantModelInstance.instance_name == "default")
            instance_extra = json.loads(instance.extra or "{}") if instance else {}
            instance_extra.update(base_url=base_url, organization=values["organization"], api_version=values["api_version"])
            instance_vals = {
                "api_key": key if len(key) <= 512 else plain_key,
                "extra": json.dumps(instance_extra),
                "status": ActiveStatusEnum.ACTIVE.value,
            }
            if instance:
                TenantModelInstance.update(**instance_vals).where(TenantModelInstance.id == instance.id).execute()
            else:
                instance = TenantModelInstance.create(id=get_uuid(), provider_id=provider.id,
                    instance_name="default", **instance_vals)

            # All existing platform models must pick up a replacement key.
            for model in TenantLLM.select().where(
                TenantLLM.tenant_id.in_([admin_id, "system"]), fn.LOWER(TenantLLM.llm_factory) == name.lower()
            ):
                if not model.api_key or decrypt_api_key(model.api_key) == previous_key:
                    TenantLLM.update(api_key=key, api_base=base_url, status="1" if key else "0").where(
                        TenantLLM.id == model.id).execute()

            catalog = {}
            for item in AIModel.select().where(global_models):
                catalog[(item.model_name, item.model_type.lower())] = item.max_tokens
            for item in data.get("available_models") or data.get("discovered_models") or []:
                model_name = item.get("model_name") or item.get("name")
                if model_name:
                    catalog[(model_name, str(item.get("model_type") or "chat").lower())] = item.get("max_tokens") or 8192
            if key and not catalog:
                from common.settings import FACTORY_LLM_INFOS
                for factory in FACTORY_LLM_INFOS or []:
                    if factory.get("name", "").lower() == name.lower():
                        for item in factory.get("llm", []):
                            model_name = item.get("llm_name") or item.get("name")
                            types = item.get("model_type") or ["chat"]
                            for model_type in types if isinstance(types, list) else [types]:
                                if model_name:
                                    catalog[(model_name, str(model_type).lower())] = item.get("max_tokens") or 8192

            for (model_name, model_type), max_tokens in catalog.items():
                legacy_filter = ((TenantLLM.tenant_id == admin_id) &
                    (fn.LOWER(TenantLLM.llm_factory) == name.lower()) & (TenantLLM.llm_name == model_name))
                if not TenantLLM.select().where(legacy_filter).exists():
                    TenantLLM.create(tenant_id=admin_id, llm_factory=name, llm_name=model_name,
                        model_type=model_type, api_key=key, api_base=base_url, max_tokens=max_tokens,
                        status="1" if key else "0")

                model_bits = calculate_model_type([model_type])
                if model_bits:
                    model = TenantModel.get_or_none(TenantModel.provider_id == provider.id,
                        TenantModel.instance_id == instance.id, TenantModel.model_name == model_name,
                        TenantModel.model_type.bin_and(model_bits) > 0)
                    if not model:
                        TenantModel.create(id=get_uuid(), provider_id=provider.id, instance_id=instance.id,
                            model_name=model_name, model_type=model_bits,
                            extra=json.dumps({"max_tokens": max_tokens}), status=ActiveStatusEnum.ACTIVE.value)

                model_id = f"{name.lower()}/{model_name}"
                if not AIModel.get_or_none(AIModel.id == model_id):
                    AIModel.create(id=model_id, provider=name, model_name=model_name, model_type=model_type.upper(),
                        api_key=key, base_url=base_url, max_tokens=max_tokens, enabled=bool(key),
                        status="active" if key else "unconfigured_provider", is_global=True,
                        global_instance_id=GLOBAL_INSTANCE_ID, create_time=now, update_time=now)
                for plan_id in ("free", "plus", "pro"):
                    if not SubscriptionAIPolicy.get_or_none(SubscriptionAIPolicy.plan_id == plan_id, SubscriptionAIPolicy.model_id == model_id):
                        SubscriptionAIPolicy.create(id=f"{plan_id}_{model_id.replace('/', '_')}", plan_id=plan_id,
                            model_id=model_id, model_token_limit=10000000, enabled=False,
                            is_default_llm=plan_id == "free" and model_name.lower().startswith("gpt-4o-mini"),
                            create_time=now, update_time=now)

        return AIProvider.get_by_id(provider_id), old_val

    @classmethod
    def restore_global_credentials(cls):
        """Repair missing runtime mirrors from the durable provider records at startup."""
        from api.db.services.tenant_model_provider_service import TenantModelProviderService
        admin_id = TenantModelProviderService._get_admin_tenant_id()
        if not admin_id:
            return
        for row in list(AIProvider.select().where(AIProvider.is_global == True,
                AIProvider.status.in_(["active", "verified"]), AIProvider.api_key.is_null(False), AIProvider.api_key != "")):
            try:
                name = row.provider_name.lower()
                key = cls.readable_key(row.api_key)
                provider = TenantModelProvider.get_or_none(TenantModelProvider.tenant_id == admin_id,
                    fn.LOWER(TenantModelProvider.provider_name) == name)
                instance = TenantModelInstance.get_or_none(TenantModelInstance.provider_id == provider.id,
                    TenantModelInstance.instance_name == "default") if provider else None
                missing_models = AIModel.select().where(AIModel.is_global == True, fn.LOWER(AIModel.provider) == name,
                    AIModel.api_key.is_null(True) | (AIModel.api_key == "")).exists()
                missing_legacy = TenantLLM.select().where(TenantLLM.tenant_id.in_([admin_id, "system"]),
                    fn.LOWER(TenantLLM.llm_factory) == name,
                    TenantLLM.api_key.is_null(True) | (TenantLLM.api_key == "")).exists()
                if not instance or decrypt_api_key(instance.api_key) != key or missing_models or missing_legacy:
                    with DB.atomic():
                        cls._save_global_provider({"id": row.id, "provider_name": row.provider_name})
                    logger.info("Restored provider runtime configuration: %s", row.provider_name)
            except Exception:
                logger.error("Could not restore provider runtime configuration: %s", row.provider_name)

    @classmethod
    @DB.connection_context()
    def get_provider_safe(cls, provider_id: str) -> dict | None:
        p = cls.model.get_or_none(cls.model.id == provider_id)
        if not p:
            return None
        pd = p.to_dict()
        pd["api_key_masked"] = mask_api_key(p.api_key)
        pd["has_api_key"] = bool(p.api_key and len(p.api_key.strip()) > 0)
        del pd["api_key"]
        return pd

    @classmethod
    @DB.connection_context()
    def delete_global_provider(cls, provider_id: str, admin_user_id: str = "system") -> bool:
        p = cls.model.get_or_none(cls.model.id == provider_id)
        if not p:
            return False
        old_val = p.to_dict()
        cls.model.delete().where(cls.model.id == provider_id).execute()
        AIAuditLogService.log_action(
            user_id=admin_user_id,
            action="PROVIDER_DELETE",
            target_type="ai_provider",
            target_id=provider_id,
            old_val=old_val,
        )
        return True
