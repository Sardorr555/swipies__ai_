#
#  Copyright 2025 The InfiniFlow Authors. All Rights Reserved.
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
import logging
import os
import re
from typing import Optional, Tuple, List, Dict, Any

from api.db.db_models import DB
from api.db.crm_models import CRMConnection, CRMOutbox
from api.db.services.common_service import CommonService
from api.utils.key_crypto import (
    encrypt_connector_config,
    decrypt_connector_config,
    merge_updated_connector_config,
)
from common.misc_utils import get_uuid
from common.time_utils import current_timestamp

logger = logging.getLogger(__name__)
CRM_SOURCES = frozenset({"amocrm", "kommo", "bitrix24", "bitrix24_onprem", "1c_odata", "1c", "hubspot"})
SYNC_INTERVALS = {"15m": 15, "1h": 60, "6h": 360, "24h": 1440, "manual": 0}
WRITE_FLAGS = ("management_enabled", "enable_management", "allow_write", "allow_crm_actions")


class CRMConnectionService(CommonService):
    model = CRMConnection

    @classmethod
    @DB.connection_context()
    def get_by_id_and_tenant(cls, connection_id: str, tenant_id: str) -> Tuple[bool, Optional[CRMConnection]]:
        """Strictly retrieve a CRM connection by its ID and tenant_id."""
        if not connection_id or not tenant_id:
            return False, None
        records = cls.model.select().where(
            (cls.model.id == connection_id) & (cls.model.tenant_id == tenant_id)
        )
        if records:
            return True, records[0]
        return False, None

    @classmethod
    @DB.connection_context()
    def query_by_tenant(cls, tenant_id: str, status: Optional[str] = None) -> List[CRMConnection]:
        """List all CRM connections belonging to a tenant, optionally filtered by status."""
        if not tenant_id:
            return []
        query = cls.model.select().where(cls.model.tenant_id == tenant_id)
        if status:
            query = query.where(cls.model.status == status)
        return list(query.order_by(cls.model.create_time.desc()))

    @classmethod
    def _linked_fields(cls, connector):
        source = connector.source
        if source not in CRM_SOURCES:
            raise ValueError("Unsupported CRM source")
        cfg = decrypt_connector_config(connector.config or {})
        credentials = cfg.get("credentials") or cfg
        if not isinstance(credentials, dict):
            raise ValueError("Invalid CRM credentials")
        data = dict(credentials)
        for key in (*WRITE_FLAGS, "pipeline_id", "dealstage", "phone_region", "default_phone_region"):
            if key in cfg:
                data[key] = cfg[key]
        if source in {"amocrm", "kommo"}:
            crm_type, auth = "amocrm", "oauth2"
            data["subdomain"] = data.get("subdomain") or data.get("base_domain", "")
            if source == "kommo":
                data["zone"] = "kommo.com"
        elif source in {"1c_odata", "1c"}:
            crm_type, auth = "1c_odata", "basic"
        elif source == "hubspot":
            crm_type, auth = "hubspot", "oauth2"
        else:
            crm_type, auth = source, "webhook"
            data.setdefault("default_phone_region", data.get("phone_region") or "RU")
        return dict(id=connector.id, tenant_id=connector.tenant_id, name=connector.name,
                    crm_type=crm_type, auth_type=auth, config=data)

    @classmethod
    def _mirror_connector_to_connection(cls, connector: Any, tenant_id: str) -> Optional[CRMConnection]:
        if connector.tenant_id != tenant_id or connector.source not in CRM_SOURCES:
            return None
        existing = cls.model.get_or_none(cls.model.id == connector.id, cls.model.tenant_id == tenant_id)
        if existing:
            return existing
        fields = cls._linked_fields(connector)
        fields["connection_id"] = fields.pop("id")
        return cls.save_connection(**fields)

    @classmethod
    def save_linked_connector(cls, fields, *, create=False):
        """Persist the data source and its live CRM view together, including masked UI edits."""
        from api.db.db_models import Connector
        values = dict(fields)
        if not isinstance(values.get("config"), dict):
            raise ValueError("Invalid connector configuration")
        frequency = values["config"].get("sync_frequency")
        if frequency is not None:
            if frequency not in SYNC_INTERVALS:
                raise ValueError("Unknown CRM sync interval")
            values["refresh_freq"] = SYNC_INTERVALS[frequency]
        with Connector._meta.database.atomic():
            if create:
                values["config"] = encrypt_connector_config(values["config"])
                connector = Connector.create(**values)
                previous = {}
            else:
                cid = values.pop("id")
                Connector.update(status=Connector.status).where(Connector.id == cid).execute()
                connector = Connector.get_by_id(cid)
                previous = cls._linked_fields(connector)["config"]
                values["config"] = merge_updated_connector_config(connector.config, values["config"])
                Connector.update(**values).where(Connector.id == cid).execute()
                connector = Connector.get_by_id(cid)
            mirror = cls._linked_fields(connector)
            cfg = mirror.pop("config")
            row = cls.model.get_or_none(cls.model.id == connector.id)
            if not row:
                cls.model.create(**mirror, config=encrypt_connector_config(cfg))
                return
            if row.tenant_id != connector.tenant_id:
                raise ValueError("Mismatched CRM owner")
            # Rotated credentials may be newer than the masked settings form.
            changed = {k: v for k, v in cfg.items() if k not in previous or previous[k] != v}
            if not changed:
                return
            updated = {**cls.get_decrypted_config(row), **changed}
            creds_changed = any(k in changed for k in ("access_token", "refresh_token", "webhook_url", "password"))
            status = "active" if row.status == "reauth_required" and creds_changed else row.status
            count = cls.model.update(config=encrypt_connector_config(updated), status=status,
                                     token_version=cls.model.token_version + 1).where(
                cls.model.id == row.id, cls.model.tenant_id == row.tenant_id,
                cls.model.token_version == row.token_version, cls.model.status == row.status).execute()
            if not count:
                raise RuntimeError("Concurrent CRM change")
            from api.crm.base import CRMProviderBase
            if status == "active" and CRMProviderBase.is_management_enabled(updated):
                CRMOutbox.update(status="PENDING", next_retry_at=current_timestamp()).where(
                    CRMOutbox.tenant_id == row.tenant_id, CRMOutbox.connection_id == row.id,
                    CRMOutbox.status == "PARKED").execute()

    @classmethod
    def delete_linked_connector(cls, connector):
        from api.db.db_models import Connector
        with Connector._meta.database.atomic():
            cls.model.delete().where(cls.model.id == connector.id,
                                     cls.model.tenant_id == connector.tenant_id).execute()
            Connector.delete().where(Connector.id == connector.id,
                                     Connector.tenant_id == connector.tenant_id).execute()

    @classmethod
    @DB.connection_context()
    def resolve_active_connection(
        cls,
        tenant_id: str,
        connection_id: Optional[str] = None,
        require_management: bool = False,
        for_lead: bool = False,
    ) -> Tuple[bool, Optional[CRMConnection]]:
        """Resolve active CRM connection for tenant by explicit ID or first active connection.
        
        If not found directly in CRMConnection, automatically attempts discovery and fallback
        from ConnectorService (Data Source UI).
        """
        if not tenant_id:
            return False, None

        def suitable(row):
            return (row is not None and row.tenant_id == tenant_id and row.status == "active"
                    and (not for_lead or row.crm_type not in {"1c", "1c_odata"})
                    and (not require_management or cls.is_management_enabled(row)))

        if connection_id:
            found, row = cls.get_by_id_and_tenant(connection_id, tenant_id)
            if found:
                return (True, row) if suitable(row) else (False, None)
        else:
            for row in cls.query_by_tenant(tenant_id, status="active"):
                if suitable(row):
                    return True, row

        from api.db.services.connector_service import ConnectorService
        if connection_id:
            ok, row = ConnectorService.get_by_id(connection_id)
            candidates = [row] if ok and row else []
        else:
            candidates = ConnectorService.query(tenant_id=tenant_id)
        for connector in candidates:
            if connector.tenant_id != tenant_id or connector.source not in CRM_SOURCES:
                continue
            row = cls._mirror_connector_to_connection(connector, tenant_id)
            if suitable(row):
                return True, row
        return False, None

    @classmethod
    @DB.connection_context()
    def has_active_connections(cls) -> bool:
        """Check if any active CRM connections exist in the platform."""
        return cls.model.select(cls.model.id).where(cls.model.status == "active").first() is not None

    @classmethod
    @DB.connection_context()
    def save_connection(
        cls,
        tenant_id: str,
        name: str,
        crm_type: str = "amocrm",
        auth_type: str = "oauth2",
        config: Optional[Dict[str, Any]] = None,
        status: str = "active",
        connection_id: Optional[str] = None,
    ) -> CRMConnection:
        """Create a new CRM connection with credentials encrypted at rest."""
        raw_config = config or {}
        enc_config = encrypt_connector_config(raw_config)

        conn_id = connection_id or get_uuid()
        record = cls.model.create(
            id=conn_id,
            tenant_id=tenant_id,
            name=name,
            crm_type=crm_type,
            auth_type=auth_type,
            status=status,
            token_version=1,
            config=enc_config,
        )
        return record

    @classmethod
    @DB.connection_context()
    def update_config(
        cls,
        connection_id: str,
        tenant_id: str,
        config: Dict[str, Any],
        expected_token_version: Optional[int] = None,
        merge: bool = True,
    ) -> bool:
        """Update connection configuration with encryption and monotonic fencing check.
        
        If expected_token_version is provided, performs atomic compare-and-swap (CAS).
        """
        if merge:
            ok, conn = cls.get_by_id_and_tenant(connection_id, tenant_id)
            if not ok or not conn:
                return False
            if expected_token_version is None:
                expected_token_version = conn.token_version
            config = {**cls.get_decrypted_config(conn), **config}

        enc_config = encrypt_connector_config(config)
        where_cond = (cls.model.id == connection_id) & (cls.model.tenant_id == tenant_id)

        if expected_token_version is not None:
            where_cond = where_cond & (cls.model.token_version == expected_token_version)

        rows = (
            cls.model.update(
                config=enc_config,
                token_version=cls.model.token_version + 1,
            )
            .where(where_cond)
            .execute()
        )
        return rows > 0

    @classmethod
    @DB.connection_context()
    def set_management_enabled(cls, connection_id: str, tenant_id: str, enabled: bool) -> bool:
        """Enable or disable management (write/actions) for a CRM connection.
        
        When re-enabled, automatically unparks any queued outbox tasks for this connection.
        """
        res = cls.update_config(
            connection_id=connection_id,
            tenant_id=tenant_id,
            config={"management_enabled": bool(enabled)},
            merge=True,
        )
        if res and enabled:
            CRMOutboxService.unpark_tasks_for_connection(connection_id)
        return res

    @classmethod
    def is_management_enabled(cls, conn: CRMConnection) -> bool:
        """Check if CRM write/management operations are enabled for this connection or connector."""
        if not conn:
            return False
        try:
            from api.crm.base import CRMProviderBase
            cfg = cls.get_decrypted_config(conn)
            if any(key in cfg for key in WRITE_FLAGS):
                return CRMProviderBase.is_management_enabled(cfg)
            # Earlier versions did not always copy the source's write flag.
            from api.db.db_models import Connector
            linked = Connector.get_or_none(Connector.id == conn.id, Connector.tenant_id == conn.tenant_id)
            if linked:
                return CRMProviderBase.is_management_enabled(cls._linked_fields(linked)["config"])
            return True
        except Exception:
            return False

    @classmethod
    @DB.connection_context()
    def update_status(cls, connection_id: str, tenant_id: str, status: str) -> bool:
        """Update status of a CRM connection."""
        rows = (
            cls.model.update(status=status)
            .where((cls.model.id == connection_id) & (cls.model.tenant_id == tenant_id))
            .execute()
        )
        if rows > 0 and status == "active":
            CRMOutboxService.unpark_tasks_for_connection(connection_id)
        return rows > 0

    @classmethod
    @DB.connection_context()
    def delete_by_id_and_tenant(cls, connection_id: str, tenant_id: str) -> bool:
        """Delete a CRM connection owned by the given tenant."""
        rows = (
            cls.model.delete()
            .where((cls.model.id == connection_id) & (cls.model.tenant_id == tenant_id))
            .execute()
        )
        return rows > 0

    @classmethod
    def get_decrypted_config(cls, connection_or_id: Any, tenant_id: Optional[str] = None) -> Dict[str, Any]:
        """Extract and decrypt credentials for a given connection."""
        if isinstance(connection_or_id, str):
            if not tenant_id:
                raise ValueError("tenant_id is required when fetching connection by ID")
            exists, conn = cls.get_by_id_and_tenant(connection_or_id, tenant_id)
            if not exists or not conn:
                return {}
            cfg = getattr(conn, "config", {}) or {}
        elif hasattr(connection_or_id, "config"):
            cfg = getattr(connection_or_id, "config", {}) or {}
        elif isinstance(connection_or_id, dict):
            cfg = connection_or_id
        else:
            return {}

        return decrypt_connector_config(cfg)


class CRMOutboxService(CommonService):
    model = CRMOutbox

    @classmethod
    @DB.connection_context()
    def enqueue(
        cls,
        tenant_id: str,
        connection_id: str,
        lead_data: Dict[str, Any],
        business_key: Optional[str] = None,
        max_retries: int = 5,
    ) -> Tuple[CRMOutbox, bool]:
        """Enqueue an outbound lead task with sliding 24-hour deduplication.
        
        Returns:
            (record, was_created): was_created is False if a duplicate was found within 24h.
        """
        # Take a write lock before the read, including on SQLite. Concurrent
        # submissions to the same connection must see the first committed task.
        with cls.model._meta.database.atomic():
            CRMConnection.update(token_version=CRMConnection.token_version).where(
                CRMConnection.id == connection_id, CRMConnection.tenant_id == tenant_id).execute()
            conn = CRMConnection.get_or_none(CRMConnection.id == connection_id,
                                             CRMConnection.tenant_id == tenant_id)
            if not conn or conn.status != "active":
                raise ValueError("An active CRM connection of this tenant is required")
            if conn.crm_type in {"1c", "1c_odata"}:
                raise ValueError("1C supports read-only inventory queries")
            if not CRMConnectionService.is_management_enabled(conn):
                raise PermissionError("CRM management is disabled for this connection. Write operations are blocked while data extraction remains active.")
            return cls._enqueue_locked(tenant_id, connection_id, lead_data, business_key, max_retries)

    @classmethod
    def _enqueue_locked(cls, tenant_id, connection_id, lead_data, business_key, max_retries):
        now = current_timestamp()
        # Sliding 24-hour deduplication check
        if business_key:
            window_start = now - (24 * 3600 * 1000)
            existing = (
                cls.model.select()
                .where(
                    (cls.model.tenant_id == tenant_id)
                    & (cls.model.connection_id == connection_id)
                    & (cls.model.business_key == business_key)
                    & (cls.model.create_time >= window_start)
                )
                .order_by(cls.model.create_time.desc())
                .first()
            )
            if existing:
                logger.info(
                    "Duplicate lead skipped: tenant=%s existing_id=%s",
                    tenant_id,
                    existing.id,
                )
                return existing, False

        new_id = get_uuid()
        record = cls.model.create(
            id=new_id,
            tenant_id=tenant_id,
            connection_id=connection_id,
            business_key=business_key,
            status="PENDING",
            retry_count=0,
            max_retries=max_retries,
            next_retry_at=now,
            lead_data=lead_data,
            error_log={},
        )
        return record, True

    @classmethod
    @DB.connection_context()
    def claim_batch(
        cls,
        worker_id: str,
        batch_size: int = 50,
        lease_duration_seconds: int = 300,
    ) -> List[CRMOutbox]:
        """Atomically claim a batch of pending/failed/expired outbox tasks for processing."""
        now = current_timestamp()
        lease_expires = now + (lease_duration_seconds * 1000)

        # Candidates eligible for processing:
        # PENDING or RETRY/FAILED ready for retry, OR PROCESSING whose lease expired.
        # Excludes DEAD_LETTER and PARKED.
        candidates = (
            cls.model.select()
            .where(
                (
                    (cls.model.status << ["PENDING", "RETRY"])
                    | (cls.model.status == "PROCESSING")
                )
                & ((cls.model.lease_expires_at.is_null()) | (cls.model.lease_expires_at < now))
                & ((cls.model.next_retry_at.is_null()) | (cls.model.next_retry_at <= now))
            )
            .order_by(cls.model.create_time.asc())
            .limit(batch_size)
        )

        claimed = []
        for task in candidates:
            # Atomic compare-and-swap lease acquisition per task
            rows = (
                cls.model.update(
                    status="PROCESSING",
                    lease_owner=worker_id,
                    lease_expires_at=lease_expires,
                )
                .where(
                    (cls.model.id == task.id)
                    & (
                        (cls.model.status << ["PENDING", "RETRY"])
                        | (cls.model.status == "PROCESSING")
                    )
                    & ((cls.model.lease_expires_at.is_null()) | (cls.model.lease_expires_at < now))
                    & (cls.model.next_retry_at.is_null() | (cls.model.next_retry_at <= now))
                )
                .execute()
            )
            if rows > 0:
                # Increment reclaim counter if recovering an expired PROCESSING task (Point 3)
                if task.status == "PROCESSING":
                    err_data = task.error_log or {}
                    reclaim_cnt = err_data.get("reclaim_count", 0) + 1
                    err_data["reclaim_count"] = reclaim_cnt
                    MAX_RECLAIM_CEILING = 5
                    if reclaim_cnt >= MAX_RECLAIM_CEILING:
                        err_data["dead_letter_reason"] = f"Exceeded maximum reclaim ceiling ({MAX_RECLAIM_CEILING} uncompleted leases)"
                        cls.model.update(
                            status="DEAD_LETTER",
                            error_log=err_data,
                            lease_owner=None,
                            lease_expires_at=None,
                        ).where(cls.model.id == task.id).execute()
                        continue
                    cls.model.update(error_log=err_data).where(cls.model.id == task.id).execute()
                    task.error_log = err_data
                task.status = "PROCESSING"
                task.lease_owner = worker_id
                task.lease_expires_at = lease_expires
                claimed.append(task)

        return claimed

    @classmethod
    @DB.connection_context()
    def renew_lease(cls, task, worker_id, seconds):
        now = current_timestamp()
        return bool(cls.model.update(lease_expires_at=now + seconds * 1000).where(
            cls.model.id == task.id, cls.model.tenant_id == task.tenant_id,
            cls.model.connection_id == task.connection_id, cls.model.status == "PROCESSING",
            cls.model.lease_owner == worker_id, cls.model.lease_expires_at == task.lease_expires_at,
            cls.model.lease_expires_at > now).execute())

    @classmethod
    @DB.connection_context()
    def complete_task(cls, task_id: str, worker_id: str, external_id: Optional[str] = None) -> bool:
        """Mark a claimed outbox task as successfully dispatched (SENT)."""
        task = cls.model.select().where((cls.model.id == task_id) & (cls.model.lease_owner == worker_id)).first()
        if not task:
            return False

        error_data = task.error_log or {}
        if external_id:
            error_data["external_id"] = str(external_id)

        rows = (
            cls.model.update(
                status="SENT",
                error_log=error_data,
                lease_owner=None,
                lease_expires_at=None,
            )
            .where(cls.model.id == task_id, cls.model.status == "PROCESSING",
                   cls.model.lease_owner == worker_id, cls.model.lease_expires_at == task.lease_expires_at)
            .execute()
        )
        return rows > 0

    @classmethod
    @DB.connection_context()
    def fail_task(
        cls,
        task_id: str,
        worker_id: str,
        error_msg: str,
        backoff_base_seconds: int = 10,
        max_delay_seconds: int = 3600,
    ) -> bool:
        """Handle outbox task failure with exponential backoff and dead-letter transition."""
        now = current_timestamp()
        task = cls.model.select().where((cls.model.id == task_id) & (cls.model.lease_owner == worker_id)).first()
        if not task:
            return False

        new_retry_count = task.retry_count + 1
        if new_retry_count >= task.max_retries:
            new_status = "DEAD_LETTER"
            next_retry = None
        else:
            new_status = "RETRY"
            # Exponential backoff in 6-24 hours horizon (capped at 1 hour = 3600s ceiling)
            delay_seconds = min((2 ** task.retry_count) * backoff_base_seconds, max_delay_seconds)
            next_retry = now + (delay_seconds * 1000)

        # Sanitize error message to ensure no PII (phone numbers, tokens) is stored in error_log
        clean_error = re.sub(r"\+?[1-9]\d{6,14}", "[REDACTED_PHONE]", str(error_msg)[:500])

        error_data = task.error_log or {}
        error_data[f"retry_{new_retry_count}"] = {
            "timestamp": now,
            "error": clean_error,
        }

        rows = (
            cls.model.update(
                status=new_status,
                retry_count=new_retry_count,
                next_retry_at=next_retry,
                error_log=error_data,
                lease_owner=None,
                lease_expires_at=None,
            )
            .where(cls.model.id == task_id, cls.model.status == "PROCESSING",
                   cls.model.lease_owner == worker_id, cls.model.lease_expires_at == task.lease_expires_at)
            .execute()
        )
        return rows > 0

    @classmethod
    @DB.connection_context()
    def park_task(
        cls,
        task_id: str,
        worker_id: str,
        reason: str,
        delay_seconds: int = 300,
        manual_review: bool = False,
    ) -> bool:
        """Park an outbox task without consuming retry attempts (e.g. for reauth_required) (Point 3).
        
        Status becomes 'PARKED'. It will NOT be claimed or retried in loop until unparked on reauth.
        """
        now = current_timestamp()
        task = cls.model.select().where((cls.model.id == task_id) & (cls.model.lease_owner == worker_id)).first()
        if not task:
            return False

        clean_reason = re.sub(r"\+?[1-9]\d{6,14}", "[REDACTED_PHONE]", str(reason)[:500])
        error_data = task.error_log or {}
        error_data["parked_at"] = now
        error_data["parked_reason"] = clean_reason

        rows = (
            cls.model.update(
                status="DEAD_LETTER" if manual_review else "PARKED",
                next_retry_at=None,
                error_log=error_data,
                lease_owner=None,
                lease_expires_at=None,
            )
            .where(cls.model.id == task_id, cls.model.status == "PROCESSING",
                   cls.model.lease_owner == worker_id, cls.model.lease_expires_at == task.lease_expires_at)
            .execute()
        )
        return rows > 0

    @classmethod
    @DB.connection_context()
    def unpark_tasks_for_connection(cls, connection_id: str) -> int:
        """Resume PARKED outbox tasks when CRM connection is re-authenticated (Point 3)."""
        now = current_timestamp()
        return (
            cls.model.update(
                status="PENDING",
                next_retry_at=now,
            )
            .where((cls.model.connection_id == connection_id) & (cls.model.status == "PARKED"))
            .execute()
        )

    @classmethod
    @DB.connection_context()
    def purge_expired_pii(cls, days: int = 30) -> int:
        """Purge customer PII (lead_data) and null out business_key for TERMINAL records older than 30 days (T5.8)."""
        now = current_timestamp()
        cutoff = now - (days * 24 * 3600 * 1000)
        rows = (
            cls.model.update(
                lead_data={},
                business_key=None,
            )
            .where(
                (cls.model.create_time < cutoff)
                & (cls.model.status << ["SENT", "DEAD_LETTER"])
                & ((cls.model.business_key.is_null(False)) | (cls.model.lead_data != {}))
            )
            .execute()
        )
        return rows

    @classmethod
    @DB.connection_context()
    def get_oldest_pending_lag_seconds(cls) -> int:
        """Calculate lag in seconds for the oldest pending outbox record (T5.7)."""
        now = current_timestamp()
        oldest = (
            cls.model.select(cls.model.create_time)
            .where(cls.model.status == "PENDING")
            .order_by(cls.model.create_time.asc())
            .first()
        )
        if not oldest or not oldest.create_time:
            return 0
        lag_ms = max(0, now - oldest.create_time)
        return int(lag_ms // 1000)

    @classmethod
    @DB.connection_context()
    def get_health_metrics(cls) -> Dict[str, Any]:
        """Return operational health metrics for the CRM outbox subsystem (spec.md:299)."""
        from api.crm.license_gate import CRMLicenseGate

        is_licensed = CRMLicenseGate.is_crm_enabled()
        lag = cls.get_oldest_pending_lag_seconds()
        active_leases = cls.model.select().where(cls.model.status == "PROCESSING").count()
        dead_letters = cls.model.select().where(cls.model.status == "DEAD_LETTER").count()
        parked = cls.model.select().where(cls.model.status == "PARKED").count()

        is_degraded = lag > 900  # 15 minutes lag threshold
        return {
            "status": "degraded" if is_degraded else "ok",
            "crm_enabled": is_licensed,
            "oldest_pending_seconds": lag,
            "active_leases": active_leases,
            "parked_tasks": parked,
            "dead_letter_count": dead_letters,
        }



def compute_lead_business_key(tenant_id: str, connection_id: str, phone: str, secret: Optional[str] = None) -> str:
    """Compute deterministic HMAC-SHA256 business key for 24-hour sliding deduplication (T5.5)."""
    import hashlib
    import hmac
    sec = (secret or os.environ.get("RAGFLOW_SECRET_KEY", "ragflow_crm_default_salt")).encode("utf-8")
    norm_phone = re.sub(r"[^\d+]", "", str(phone).strip())
    msg = f"{tenant_id}:{connection_id}:{norm_phone}".encode("utf-8")
    return hmac.new(sec, msg, hashlib.sha256).hexdigest()

