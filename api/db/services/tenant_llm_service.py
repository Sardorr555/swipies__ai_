#
#  Copyright 2024 The InfiniFlow Authors. All Rights Reserved.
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
import os
import json
import logging
from peewee import IntegrityError
from langfuse import Langfuse
from common import settings
from common.constants import MINERU_DEFAULT_CONFIG, MINERU_ENV_KEYS, OPENDATALOADER_DEFAULT_CONFIG, OPENDATALOADER_ENV_KEYS, PADDLEOCR_DEFAULT_CONFIG, PADDLEOCR_ENV_KEYS, LLMType
from api.db.db_models import DB, LLMFactories, TenantLLM
from api.db.services.common_service import CommonService
from api.db.services.langfuse_service import TenantLangfuseService
from api.db.services.user_service import TenantService


class LLMFactoriesService(CommonService):
    model = LLMFactories


class TenantLLMService(CommonService):
    model = TenantLLM

    @staticmethod
    def _decode_api_key_config(raw_api_key: str) -> tuple[str, bool | None, str | None]:
        if not raw_api_key:
            return raw_api_key, None, None

        from api.utils.key_crypto import decrypt_api_key
        raw_api_key = decrypt_api_key(raw_api_key)
        if raw_api_key.startswith(("enc:v1:", "enc:v2:")):
            raise ValueError("Stored model key cannot be decrypted")
        try:
            parsed = json.loads(raw_api_key)
        except Exception:
            return raw_api_key, None, None

        if not isinstance(parsed, dict):
            return raw_api_key, None, None

        is_tools = bool(parsed["is_tools"]) if "is_tools" in parsed else None
        if set(parsed.keys()) <= {"api_key", "is_tools"}:
            key = decrypt_api_key(parsed.get("api_key", ""))
            if key.startswith(("enc:v1:", "enc:v2:")):
                raise ValueError("Stored model key cannot be decrypted")
            return key, is_tools, None

        return parsed.get("api_key", raw_api_key), is_tools, raw_api_key

    @staticmethod
    def _encode_api_key_config(raw_api_key: str, is_tools: bool | None) -> str:
        if is_tools is None:
            return raw_api_key

        try:
            parsed = json.loads(raw_api_key or "{}")
        except Exception:
            parsed = None

        if isinstance(parsed, dict):
            payload = dict(parsed)
            payload["is_tools"] = bool(is_tools)
            return json.dumps(payload)

        return json.dumps({"api_key": raw_api_key or "", "is_tools": bool(is_tools)})

    @classmethod
    @DB.connection_context()
    def get_api_key(cls, tenant_id, model_name, model_type=None):
        mdlnm, fid = TenantLLMService.split_model_name_and_factory(model_name)
        model_type_val = model_type.value if hasattr(model_type, "value") else model_type
        query_kwargs = {"tenant_id": tenant_id, "llm_name": mdlnm}
        if model_type_val is not None:
            query_kwargs["model_type"] = model_type_val
        if not fid:
            objs = cls.query(**query_kwargs)
        else:
            objs = cls.query(**query_kwargs, llm_factory=fid)

        if (not objs) and fid:
            if fid == "LocalAI":
                mdlnm += "___LocalAI"
            elif fid == "HuggingFace":
                mdlnm += "___HuggingFace"
            elif fid == "OpenAI-API-Compatible":
                mdlnm += "___OpenAI-API"
            elif fid == "VLLM":
                mdlnm += "___VLLM"
            query_kwargs["llm_name"] = mdlnm
            objs = cls.query(**query_kwargs, llm_factory=fid)
        if not objs:
            # 1. Fallback to Admin TenantLLM or TenantModelInstance
            try:
                from api.db.services.tenant_model_provider_service import TenantModelProviderService
                from api.db.services.tenant_model_instance_service import TenantModelInstanceService
                admin_tenant_id = TenantModelProviderService._get_admin_tenant_id()
                if admin_tenant_id:
                    if admin_tenant_id != tenant_id:
                        admin_objs = cls.query(tenant_id=admin_tenant_id, llm_name=mdlnm)
                        if not admin_objs and fid:
                            admin_objs = cls.query(tenant_id=admin_tenant_id, llm_factory=fid)
                        if admin_objs and admin_objs[0].api_key:
                            ao = admin_objs[0]
                            syn_tenant_llm = TenantLLM(
                                tenant_id=tenant_id,
                                llm_factory=ao.llm_factory,
                                model_type=ao.model_type or (model_type_val if model_type_val else "CHAT"),
                                llm_name=mdlnm,
                                api_key=ao.api_key,
                                api_base=ao.api_base or "",
                                max_tokens=ao.max_tokens or 8192,
                                status="1",
                            )
                            return syn_tenant_llm

                    target_factory = fid
                    if not target_factory:
                        _, target_factory = TenantLLMService.split_model_name_and_factory(mdlnm)
                    
                    if target_factory:
                        p_obj = TenantModelProviderService.get_by_tenant_id_and_provider_name(admin_tenant_id, target_factory, fallback_admin=False)
                        if p_obj:
                            inst = TenantModelInstanceService.get_by_provider_id_and_instance_name(p_obj.id, "default")
                            if inst and inst.api_key:
                                extra_dict = json.loads(inst.extra) if inst.extra else {}
                                syn_tenant_llm = TenantLLM(
                                    tenant_id=tenant_id,
                                    llm_factory=target_factory,
                                    model_type=model_type_val if model_type_val else "CHAT",
                                    llm_name=mdlnm,
                                    api_key=inst.api_key,
                                    api_base=extra_dict.get("base_url", ""),
                                    max_tokens=8192,
                                    status="1",
                                )
                                return syn_tenant_llm
            except Exception as e:
                logging.warning(f"TenantLLMService.get_api_key admin fallback exception: {e}")

            # 2. Fallback to global Admin-registered AIModel / AIProvider if tenant has no custom API key
            try:
                from api.db.db_models import AIProvider
                from api.db.services.ai_policy_service import AIModelService
                candidate_ids = [mdlnm]
                if fid:
                    candidate_ids.extend([f"{fid.lower()}/{mdlnm}", f"{fid}/{mdlnm}", f"{mdlnm}@{fid}"])

                gm = None
                for cid in candidate_ids:
                    global_models = AIModelService.query(id=cid, enabled=True)
                    if global_models and global_models[0].api_key:
                        gm = global_models[0]
                        break
                if not gm:
                    global_models = AIModelService.query(model_name=mdlnm, enabled=True)
                    if global_models and global_models[0].api_key:
                        gm = global_models[0]

                if gm and gm.api_key:
                    syn_tenant_llm = TenantLLM(
                        tenant_id=tenant_id,
                        llm_factory=gm.provider,
                        model_type=gm.model_type,
                        llm_name=gm.model_name,
                        api_key=gm.api_key,
                        api_base=gm.base_url or "",
                        max_tokens=8192,
                        status="1",
                    )
                    return syn_tenant_llm

                # Direct AIProvider check
                if fid:
                    for cand in AIProvider.select().where(AIProvider.is_global == True, AIProvider.status.in_(["active", "verified"])):
                        if cand.provider_name.lower() == fid.lower() and cand.api_key:
                            syn_tenant_llm = TenantLLM(
                                tenant_id=tenant_id,
                                llm_factory=cand.provider_name,
                                model_type=model_type_val if model_type_val else "CHAT",
                                llm_name=mdlnm,
                                api_key=cand.api_key,
                                api_base=cand.base_url or "",
                                max_tokens=8192,
                                status="1",
                            )
                            return syn_tenant_llm
            except Exception as e:
                logging.warning(f"TenantLLMService.get_api_key global fallback exception: {e}")

            # 3. Fallback to system environment variables
            env_key_map = {
                "OpenAI": ("OPENAI_API_KEY", "OPENAI_BASE_URL"),
                "DeepSeek": ("DEEPSEEK_API_KEY", "DEEPSEEK_BASE_URL"),
                "Anthropic": ("ANTHROPIC_API_KEY", "ANTHROPIC_BASE_URL"),
                "DashScope": ("DASHSCOPE_API_KEY", "DASHSCOPE_BASE_URL"),
                "Qwen": ("DASHSCOPE_API_KEY", "DASHSCOPE_BASE_URL"),
                "Zhipu AI": ("ZHIPU_API_KEY", "ZHIPU_BASE_URL"),
                "Moonshot": ("MOONSHOT_API_KEY", "MOONSHOT_BASE_URL"),
            }
            target_fid = fid
            if not target_fid:
                _, target_fid = TenantLLMService.split_model_name_and_factory(mdlnm)
            
            if target_fid in env_key_map:
                key_var, base_var = env_key_map[target_fid]
                sys_key = os.getenv(key_var)
                if sys_key:
                    syn_tenant_llm = TenantLLM(
                        tenant_id=tenant_id,
                        llm_factory=target_fid,
                        model_type=model_type_val if model_type_val else "CHAT",
                        llm_name=mdlnm,
                        api_key=sys_key,
                        api_base=os.getenv(base_var, ""),
                        max_tokens=8192,
                        status="1",
                    )
                    return syn_tenant_llm

            return None
        return objs[0]

    @classmethod
    @DB.connection_context()
    def get_my_llms(cls, tenant_id):
        fields = [cls.model.id, cls.model.llm_factory, LLMFactories.logo, LLMFactories.tags, cls.model.model_type, cls.model.llm_name, cls.model.used_tokens, cls.model.status]
        objs = list(cls.model.select(*fields).join(LLMFactories, on=(cls.model.llm_factory == LLMFactories.name)).where(cls.model.tenant_id == tenant_id, ~cls.model.api_key.is_null()).dicts())

        # Include Admin-registered global AIModels for all tenants ONLY if API key is configured
        try:
            from api.db.services.ai_policy_service import AIModelService
            global_models = AIModelService.query(enabled=True)
            factories = {f.name: (f.logo, f.tags) for f in LLMFactoriesService.query(status="1")}
            existing_keys = {(o["llm_factory"], o["llm_name"]) for o in objs}
            for gm in global_models:
                if (gm.provider, gm.model_name) not in existing_keys and gm.api_key and gm.api_key.strip():
                    logo, tags = factories.get(gm.provider, (None, None))
                    objs.append({
                        "id": gm.id,
                        "llm_factory": gm.provider,
                        "logo": logo,
                        "tags": tags,
                        "model_type": gm.model_type,
                        "llm_name": gm.model_name,
                        "used_tokens": 0,
                        "status": "1",
                    })
        except Exception as e:
            logging.warning(f"TenantLLMService.get_my_llms global fallback exception: {e}")

        return objs

    @staticmethod
    def split_model_name_and_factory(model_name):
        if not model_name:
            return model_name, None

        if "/" in model_name and "@" not in model_name:
            parts = model_name.split("/", 1)
            return parts[1], parts[0]

        arr = model_name.split("@")
        if len(arr) == 3:
            # {pure_model_name}@{instance_name}@{provider_name}
            return arr[0], arr[2]
        if len(arr) > 3:
            return "@".join(arr[0:-2]), arr[-1]
        if len(arr) == 2:
            try:
                model_factories = settings.FACTORY_LLM_INFOS
                model_providers = set([f["name"] for f in model_factories])
                if arr[-1] in model_providers:
                    return arr[0], arr[-1]
            except Exception:
                pass
            return arr[0], arr[1]

        # Model name has no @: auto-detect factory from FACTORY_LLM_INFOS
        try:
            for factory in (settings.FACTORY_LLM_INFOS or []):
                for llm in factory.get("llm", []):
                    if llm.get("llm_name") == model_name:
                        return model_name, factory.get("name")
        except Exception as e:
            logging.warning(f"TenantLLMService.split_model_name_and_factory factory lookup error: {e}")

        return model_name, None

    @classmethod
    @DB.connection_context()
    def get_model_config(cls, tenant_id, llm_type, llm_name=None):
        from api.db.services.llm_service import LLMService

        e, tenant = TenantService.get_by_id(tenant_id)
        if not e:
            raise LookupError("Tenant not found")

        if llm_type == LLMType.EMBEDDING.value:
            mdlnm = tenant.embd_id if not llm_name else llm_name
        elif llm_type == LLMType.ASR.value:
            mdlnm = tenant.asr_id if not llm_name else llm_name
        elif llm_type == LLMType.VISION.value:
            mdlnm = tenant.img2txt_id if not llm_name else llm_name
        elif llm_type == LLMType.CHAT.value:
            mdlnm = tenant.llm_id if not llm_name else llm_name
        elif llm_type == LLMType.RERANK:
            mdlnm = tenant.rerank_id if not llm_name else llm_name
        elif llm_type == LLMType.TTS:
            mdlnm = tenant.tts_id if not llm_name else llm_name
        elif llm_type == LLMType.OCR:
            if not llm_name:
                raise LookupError("OCR model name is required")
            mdlnm = llm_name
        else:
            assert False, "LLM type error"

        from api.db.services.ai_policy_service import AIPolicyManager

        # Validate AI Policy and token limits for tenant
        allowed, policy_msg, status_code = AIPolicyManager.check_model_access(tenant_id, mdlnm, llm_type)
        if not allowed:
            raise LookupError(policy_msg)

        model_config = cls.get_api_key(tenant_id, mdlnm, llm_type)
        mdlnm, fid = TenantLLMService.split_model_name_and_factory(mdlnm)
        if not model_config:  # for some cases seems fid mismatch
            model_config = cls.get_api_key(tenant_id, mdlnm, llm_type)
        if model_config:
            model_config = model_config.to_dict()
            api_key, is_tools, api_key_payload = cls._decode_api_key_config(model_config.get("api_key", ""))
            model_config["api_key"] = api_key
            if api_key_payload is not None:
                model_config["api_key_payload"] = api_key_payload
            if is_tools is not None:
                model_config["is_tools"] = is_tools
        elif llm_type == LLMType.EMBEDDING and fid == "Builtin" and "tei-" in os.getenv("COMPOSE_PROFILES", "") and mdlnm == os.getenv("TEI_MODEL", ""):
            embedding_cfg = settings.EMBEDDING_CFG
            model_config = {"llm_factory": "Builtin", "api_key": embedding_cfg["api_key"], "llm_name": mdlnm, "api_base": embedding_cfg["base_url"]}
        else:
            raise LookupError(f"Model({mdlnm}@{fid}) not authorized")

        llm = LLMService.query(llm_name=mdlnm) if not fid else LLMService.query(llm_name=mdlnm, fid=fid)
        if not llm and fid:  # for some cases seems fid mismatch
            llm = LLMService.query(llm_name=mdlnm)
        if "is_tools" not in model_config and llm:
            model_config["is_tools"] = llm[0].is_tools
        return model_config

    @classmethod
    @DB.connection_context()
    def model_instance(cls, model_config: dict, lang="Chinese", **kwargs):
        if not model_config:
            raise LookupError("Model config is required")
        from rag.llm import ChatModel, CvModel, EmbeddingModel, OcrModel, RerankModel, Seq2txtModel, TTSModel

        kwargs.update({"provider": model_config["llm_factory"]})
        api_key = model_config.get("api_key_payload", model_config["api_key"])
        if model_config["model_type"] == LLMType.EMBEDDING.value:
            if model_config["llm_factory"] not in EmbeddingModel:
                logging.error("Factory not in embedding model. Supported factories: %s", list(EmbeddingModel.keys()))
                return None
            return EmbeddingModel[model_config["llm_factory"]](api_key, model_config["llm_name"], base_url=model_config["api_base"])

        elif model_config["model_type"] == LLMType.RERANK.value:
            if model_config["llm_factory"] not in RerankModel:
                logging.error("Factory not in rerank model. Supported factories: %s", list(RerankModel.keys()))
                return None
            return RerankModel[model_config["llm_factory"]](api_key, model_config["llm_name"], base_url=model_config["api_base"], max_token=model_config.get("max_tokens"))

        elif model_config["model_type"] in [LLMType.VISION.value, LLMType.IMAGE2TEXT.value, "vision", "image2text"]:
            if model_config["llm_factory"] not in CvModel:
                logging.error("Factory not in cv model. Supported factories: %s", list(CvModel.keys()))
                return None
            return CvModel[model_config["llm_factory"]](api_key, model_config["llm_name"], lang, base_url=model_config["api_base"], **kwargs)

        elif model_config["model_type"] == LLMType.CHAT.value:
            if model_config["llm_factory"] not in ChatModel:
                logging.error("Factory not in chat model. Supported factories: %s", list(ChatModel.keys()))
                return None
            return ChatModel[model_config["llm_factory"]](api_key, model_config["llm_name"], base_url=model_config["api_base"], **kwargs)

        elif model_config["model_type"] in [LLMType.ASR.value, LLMType.SPEECH2TEXT.value, "asr", "speech2text"]:
            if model_config["llm_factory"] not in Seq2txtModel:
                logging.error("Factory not in asr model. Supported factories: %s", list(Seq2txtModel.keys()))
                return None
            return Seq2txtModel[model_config["llm_factory"]](key=api_key, model_name=model_config["llm_name"], lang=lang, base_url=model_config["api_base"])
        elif model_config["model_type"] == LLMType.TTS.value:
            if model_config["llm_factory"] not in TTSModel:
                logging.error("Factory not in tts model. Supported factories: %s", list(TTSModel.keys()))
                return None
            return TTSModel[model_config["llm_factory"]](
                api_key,
                model_config["llm_name"],
                base_url=model_config["api_base"],
            )

        elif model_config["model_type"] == LLMType.OCR.value:
            if model_config["llm_factory"] not in OcrModel:
                logging.error("Factory not in ocr model. Supported factories: %s", list(OcrModel.keys()))
                return None
            return OcrModel[model_config["llm_factory"]](
                key=api_key,
                model_name=model_config["llm_name"],
                base_url=model_config.get("api_base", ""),
                **kwargs,
            )

        return None

    @classmethod
    @DB.connection_context()
    def increase_usage(cls, tenant_id, llm_type, used_tokens, llm_name=None):
        e, tenant = TenantService.get_by_id(tenant_id)
        if not e:
            logging.error(f"Tenant not found: {tenant_id}")
            return 0

        llm_map = {
            LLMType.EMBEDDING.value: tenant.embd_id if not llm_name else llm_name,
            LLMType.ASR.value: tenant.asr_id,
            LLMType.VISION.value: tenant.img2txt_id,
            LLMType.CHAT.value: tenant.llm_id if not llm_name else llm_name,
            LLMType.RERANK.value: tenant.rerank_id if not llm_name else llm_name,
            LLMType.TTS.value: tenant.tts_id if not llm_name else llm_name,
            LLMType.OCR.value: llm_name,
        }

        mdlnm = llm_map.get(llm_type)
        if mdlnm is None:
            logging.error(f"LLM type error: {llm_type}")
            return 0

        llm_name, llm_factory = TenantLLMService.split_model_name_and_factory(mdlnm)

        try:
            num = (
                cls.model.update(used_tokens=cls.model.used_tokens + used_tokens)
                .where(cls.model.tenant_id == tenant_id, cls.model.llm_name == llm_name, cls.model.llm_factory == llm_factory if llm_factory else True)
                .execute()
            )
            from api.db.services.ai_policy_service import AIPolicyManager

            AIPolicyManager.record_token_usage(
                tenant_id=tenant_id,
                user_id=tenant_id,
                model_id=mdlnm or llm_name or "unknown",
                model_type=llm_type,
                input_tokens=0,
                output_tokens=0,
                total_tokens=used_tokens,
            )
        except Exception:
            logging.exception("TenantLLMService.increase_usage got exception,Failed to update used_tokens for tenant_id=%s, llm_name=%s", tenant_id, llm_name)
            return 0

        return num

    @classmethod
    @DB.connection_context()
    def increase_usage_by_id(cls, tenant_model_id: int, used_tokens: int):
        try:
            update_cnt = cls.model.update(used_tokens=cls.model.used_tokens + used_tokens).where(cls.model.id == tenant_model_id).execute()
        except Exception as e:
            logging.exception(f"TenantLLMService.increase_usage got exception {e}, Failed to update used_tokens for tenant_model_id {tenant_model_id}")
            return 0
        return update_cnt

    @classmethod
    @DB.connection_context()
    def get_openai_models(cls):
        objs = cls.model.select().where((cls.model.llm_factory == "OpenAI"), ~(cls.model.llm_name == "text-embedding-3-small"), ~(cls.model.llm_name == "text-embedding-3-large")).dicts()
        return list(objs)

    @classmethod
    def _collect_mineru_env_config(cls) -> dict | None:
        cfg = MINERU_DEFAULT_CONFIG
        found = False
        for key in MINERU_ENV_KEYS:
            val = os.environ.get(key)
            if val:
                found = True
                cfg[key] = val
        return cfg if found else None

    @classmethod
    @DB.connection_context()
    def ensure_mineru_from_env(cls, tenant_id: str) -> str | None:
        """
        Ensure a MinerU OCR model exists for the tenant if env variables are present.
        Return the existing or newly created llm_name, or None if env not set.
        """
        cfg = cls._collect_mineru_env_config()
        if not cfg:
            return None

        saved_mineru_models = cls.query(tenant_id=tenant_id, llm_factory="MinerU", model_type=LLMType.OCR.value)

        def _parse_api_key(raw: str) -> dict:
            try:
                return json.loads(raw or "{}")
            except Exception:
                return {}

        for item in saved_mineru_models:
            api_cfg = _parse_api_key(item.api_key)
            normalized = {k: api_cfg.get(k, MINERU_DEFAULT_CONFIG.get(k)) for k in MINERU_ENV_KEYS}
            if normalized == cfg:
                return item.llm_name

        used_names = {item.llm_name for item in saved_mineru_models}
        idx = 1
        base_name = "mineru-from-env"
        while True:
            candidate = f"{base_name}-{idx}"
            if candidate in used_names:
                idx += 1
                continue

            try:
                cls.save(
                    tenant_id=tenant_id,
                    llm_factory="MinerU",
                    llm_name=candidate,
                    model_type=LLMType.OCR.value,
                    api_key=json.dumps(cfg),
                    api_base="",
                    max_tokens=0,
                )
                return candidate
            except IntegrityError:
                logging.warning("MinerU env model %s already exists for tenant %s, retry with next name", candidate, tenant_id)
                used_names.add(candidate)
                idx += 1
                continue

    @classmethod
    def _collect_paddleocr_env_config(cls) -> dict | None:
        cfg = PADDLEOCR_DEFAULT_CONFIG
        found = False
        for key in PADDLEOCR_ENV_KEYS:
            val = os.environ.get(key)
            if val:
                found = True
                cfg[key] = val
        return cfg if found else None

    @classmethod
    @DB.connection_context()
    def ensure_paddleocr_from_env(cls, tenant_id: str) -> str | None:
        """
        Ensure a PaddleOCR model exists for the tenant if env variables are present.
        Return the existing or newly created llm_name, or None if env not set.
        """
        cfg = cls._collect_paddleocr_env_config()
        if not cfg:
            return None

        saved_paddleocr_models = cls.query(tenant_id=tenant_id, llm_factory="PaddleOCR", model_type=LLMType.OCR.value)

        def _parse_api_key(raw: str) -> dict:
            try:
                return json.loads(raw or "{}")
            except Exception:
                return {}

        for item in saved_paddleocr_models:
            api_cfg = _parse_api_key(item.api_key)
            normalized = {k: api_cfg.get(k, PADDLEOCR_DEFAULT_CONFIG.get(k)) for k in PADDLEOCR_ENV_KEYS}
            if normalized == cfg:
                return item.llm_name

        used_names = {item.llm_name for item in saved_paddleocr_models}
        idx = 1
        base_name = "paddleocr-from-env"
        while True:
            candidate = f"{base_name}-{idx}"
            if candidate in used_names:
                idx += 1
                continue

            try:
                cls.save(
                    tenant_id=tenant_id,
                    llm_factory="PaddleOCR",
                    llm_name=candidate,
                    model_type=LLMType.OCR.value,
                    api_key=json.dumps(cfg),
                    api_base="",
                    max_tokens=0,
                )
                return candidate
            except IntegrityError:
                logging.warning("PaddleOCR env model %s already exists for tenant %s, retry with next name", candidate, tenant_id)
                used_names.add(candidate)
                idx += 1
                continue

    @classmethod
    def _collect_opendataloader_env_config(cls) -> dict | None:
        cfg = dict(OPENDATALOADER_DEFAULT_CONFIG)
        found = False
        for key in OPENDATALOADER_ENV_KEYS:
            val = os.environ.get(key)
            if val:
                found = True
                cfg[key] = val
        return cfg if found else None

    @classmethod
    @DB.connection_context()
    def ensure_opendataloader_from_env(cls, tenant_id: str) -> str | None:
        """
        Ensure an OpenDataLoader OCR model exists for the tenant if env variables are present.
        Return the existing or newly created llm_name, or None if env not set.
        """
        cfg = cls._collect_opendataloader_env_config()
        if not cfg:
            return None

        saved_models = cls.query(tenant_id=tenant_id, llm_factory="OpenDataLoader", model_type=LLMType.OCR.value)

        def _parse_api_key(raw: str) -> dict:
            try:
                return json.loads(raw or "{}")
            except Exception:
                return {}

        for item in saved_models:
            api_cfg = _parse_api_key(item.api_key)
            normalized = {k: api_cfg.get(k, OPENDATALOADER_DEFAULT_CONFIG.get(k)) for k in OPENDATALOADER_ENV_KEYS}
            if normalized == cfg:
                return item.llm_name

        used_names = {item.llm_name for item in saved_models}
        idx = 1
        base_name = "opendataloader-from-env"
        while True:
            candidate = f"{base_name}-{idx}"
            if candidate in used_names:
                idx += 1
                continue
            try:
                cls.save(
                    tenant_id=tenant_id,
                    llm_factory="OpenDataLoader",
                    llm_name=candidate,
                    model_type=LLMType.OCR.value,
                    api_key=json.dumps(cfg),
                    api_base="",
                    max_tokens=0,
                )
                return candidate
            except IntegrityError:
                logging.warning("OpenDataLoader env model %s already exists for tenant %s, retry with next name", candidate, tenant_id)
                used_names.add(candidate)
                idx += 1
                continue

    @classmethod
    @DB.connection_context()
    def delete_by_tenant_id(cls, tenant_id):
        return cls.model.delete().where(cls.model.tenant_id == tenant_id).execute()

    @staticmethod
    def llm_id2llm_type(llm_id: str) -> str | None:
        from api.db.services.llm_service import LLMService

        llm_id, *_ = TenantLLMService.split_model_name_and_factory(llm_id)
        llm_factories = settings.FACTORY_LLM_INFOS
        for llm_factory in llm_factories:
            for llm in llm_factory["llm"]:
                if llm_id == llm["llm_name"]:
                    return llm["model_type"].split(",")[-1]

        for llm in LLMService.query(llm_name=llm_id):
            return llm.model_type

        llm = TenantLLMService.get_or_none(llm_name=llm_id)
        if llm:
            return llm.model_type
        for llm in TenantLLMService.query(llm_name=llm_id):
            return llm.model_type
        return None


class LLM4Tenant:
    def __init__(self, tenant_id: str, model_config: dict, lang="Chinese", **kwargs):
        self.trace_context = kwargs.pop("trace_context", None) or {}
        self.langfuse_session_id = kwargs.pop("langfuse_session_id", None)
        self.tenant_id = tenant_id
        self.user_id = kwargs.pop("user_id", None) or (model_config.get("user_id") if isinstance(model_config, dict) else None)
        self.lang = lang
        self.llm_name = model_config["llm_name"]
        self.model_config = model_config

        if tenant_id and tenant_id != "system":
            from api.db.services.ai_policy_service import AIPolicyManager
            allowed, policy_msg, status_code = AIPolicyManager.check_model_access(
                tenant_id=tenant_id,
                model_name=self.llm_name,
                model_type=model_config.get("model_type"),
                user_id=self.user_id,
            )
            if not allowed:
                raise LookupError(f"[{status_code}] {policy_msg}")

        self.mdl = TenantLLMService.model_instance(model_config, lang=lang, **kwargs)
        assert self.mdl, "Can't find model for {}/{}/{}".format(tenant_id, model_config["model_type"], model_config["llm_name"])
        try:
            self.mdl.tenant_id = tenant_id
            if self.user_id:
                self.mdl.user_id = self.user_id
        except Exception:
            pass
        self.max_length = model_config.get("max_tokens") or 8192

        self.is_tools = model_config.get("is_tools", False)
        self.verbose_tool_use = kwargs.get("verbose_tool_use")

        langfuse_keys = TenantLangfuseService.filter_by_tenant(tenant_id=tenant_id)
        self.langfuse = None
        if langfuse_keys:
            langfuse = Langfuse(public_key=langfuse_keys.public_key, secret_key=langfuse_keys.secret_key, host=langfuse_keys.host)
            try:
                if langfuse.auth_check():
                    self.langfuse = langfuse
                    if not self.trace_context:
                        trace_id = self.langfuse.create_trace_id()
                        self.trace_context = {"trace_id": trace_id}
            except Exception:
                # Skip langfuse tracing if connection fails
                pass

    def close(self):
        """Release resources held by this LLM4Tenant instance.

        IMPORTANT: do NOT call ``langfuse.flush()`` or ``langfuse.shutdown()``
        here. ``close()`` runs once per task, synchronously, on the asyncio
        event-loop thread of the task executor. Two problems follow:

        - ``flush()`` blocks on an unbounded ``queue.join()`` in the underlying
          OpenTelemetry span processor. If the exporter cannot drain (slow or
          unreachable Langfuse, or an already-shutdown processor) it never
          returns.
        - ``shutdown()`` permanently tears down the process-wide Langfuse /
          OpenTelemetry tracer provider that every ``LLMBundle`` shares. After
          the first task shuts it down, every subsequent ``flush()`` blocks
          forever.

        Because this runs on the event loop, a single stuck ``flush()`` freezes
        the entire task executor: all in-flight parse tasks stop making
        progress and no new tasks are ever picked up (observed as document
        parsing being stuck with every executor thread parked on a lock).

        Langfuse already exports spans from its own background processor and
        flushes at process exit, so releasing the reference is sufficient here.
        """
        # Release the Langfuse client reference. ``Langfuse.flush()`` waits on
        # ``Queue.join()`` with no timeout, so we never call it here: the shared
        # ``LangfuseResourceManager`` flushes its queues at process exit, and
        # a per-task ``flush()`` would block the task executor indefinitely
        # if a consumer is wedged. ``self.langfuse = None`` drops our handle so
        # the next ``LLM4Tenant`` reuses the same shared client.
        self.langfuse = None

        # Release underlying model instance if it has a close method
        if self.mdl and hasattr(self.mdl, "close") and callable(getattr(self.mdl, "close")):
            try:
                self.mdl.close()
            except Exception:
                logging.warning("LLM4Tenant.close: error while closing model instance", exc_info=True)
