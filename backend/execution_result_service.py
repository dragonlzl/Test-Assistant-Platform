"""Result-only updates must never trigger execution-page library auto-binding."""
import copy
import json
import re
from datetime import datetime, timezone
from typing import Annotated, Optional, Union
from uuid import uuid4

from fastapi import HTTPException
from pydantic import AfterValidator, AnyHttpUrl, BaseModel, ConfigDict, Field, TypeAdapter

from . import models
from .ai_operations import mark_ai_operation
from .audit import log_operation
from .execution_evidence import make_failure_evidence
from .routers.exec_routes import _ensure_exec_set_access, _load_json_list, _resolve_reuse_archive_status


_HTTP_URL = TypeAdapter(AnyHttpUrl)
_LINK_ID = r"^[a-zA-Z0-9_.:-]{1,255}$"


def _validate_url(value):
    # 与执行页一致，无协议时按 HTTPS 校验，保存用户输入的原文。
    if re.search(r"[\s\x00-\x1f\x7f\\]", value) or value.lower() in ("null", "undefined"):
        raise ValueError("缺陷链接须为有效的 HTTP(S) 地址，不能包含空白")
    candidate = value if re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*:", value) else "https://" + value
    if not re.match(r"^https?://[^/?#]", candidate, re.I):
        raise ValueError("缺陷链接须为含主机名的 HTTP(S) 地址")
    parsed = _HTTP_URL.validate_python(candidate)
    if not parsed.host or not parsed.host.strip("."):
        raise ValueError("缺陷链接缺少主机名")
    return value


def _validate_legacy_url(value):
    if not value:
        return value
    if not value.startswith(("https://", "http://")):
        raise ValueError("旧 defect_link 必须以 http:// 或 https:// 开头")
    return _validate_url(value)


LegacyDefectUrl = Annotated[str, Field(max_length=2048), AfterValidator(_validate_legacy_url)]
DefectUrl = Annotated[str, Field(min_length=1, max_length=2048), AfterValidator(_validate_url)]


class DefectLink(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    url: DefectUrl
    id: Optional[str] = Field(default=None, pattern=_LINK_ID, description="可沿用回读的链接 ID，新增时省略。")


DefectLinkInput = Union[DefectUrl, DefectLink]


def _replace_links(current, links):
    existing = {entry["url"]: entry["id"] for entry in _load_json_list(current)
                if isinstance(entry, dict) and isinstance(entry.get("url"), str)
                and isinstance(entry.get("id"), str) and re.fullmatch(_LINK_ID, entry["id"])}
    result, seen, ids = [], set(), set()
    for item in links:
        url = item if isinstance(item, str) else item["url"]
        if url in seen:
            continue
        link_id = None if isinstance(item, str) else item.get("id")
        if not link_id:
            link_id = existing.get(url)
            if not link_id or link_id in ids:
                link_id = "defect-" + uuid4().hex
        if link_id in ids:
            raise HTTPException(400, "同一目标的不同缺陷链接不能使用相同 id")
        result.append({"id": link_id, "url": url})
        ids.add(link_id)
        seen.add(url)
    return result


def record_result(db, user, row, fields, reuse_detail_id=None, reuse_note=None, failure_evidence=None):
    parent = _ensure_exec_set_access(db, user, row.exec_set_id)
    fields = dict(fields)
    recording = "status" in fields
    detail = evidence = None
    now = datetime.now(timezone.utc)
    if parent.reuse_enabled and (recording or reuse_detail_id is not None):
        details = copy.deepcopy(_load_json_list(row.reuse_details))
        detail = next((item for item in details if isinstance(item, dict) and not item.get("removed")
                       and item.get("id") is not None and str(item["id"]) == reuse_detail_id), None)
        if detail is None:
            raise HTTPException(400, "复用用例须指定有效的 reuse_detail_id；请先读取执行明细，未配置时可用 add_execution_reuse_presets 新增预设子项")
        if recording:
            evidence = make_failure_evidence(user, row, fields, detail, failure_evidence, now)
            detail["status"] = fields["status"]
            detail.pop("statusOrigin", None)
            detail.pop("statusOriginProfile", None)
            if reuse_note is not None:
                detail["note"] = reuse_note
            fields["status"] = _resolve_reuse_archive_status(details)
        fields["reuse_details"] = details
    elif reuse_detail_id is not None or reuse_note is not None:
        raise HTTPException(400, "当前执行集未开启复用")
    elif recording:
        evidence = make_failure_evidence(user, row, fields, None, failure_evidence, now)
    if "defect_links" in fields:
        if detail is not None:
            detail["defectLinks"] = _replace_links(detail.get("defectLinks"), fields.pop("defect_links"))
        else:
            fields["defect_links"] = _replace_links(row.defect_links, fields["defect_links"])
            # 页面合并读取新旧字段，替换通用链接时必须同时移除旧单值。
            fields["defect_link"] = None
    changed = []
    if evidence is not None:
        row.failure_evidence.insert(0, evidence)
        changed.append("failure_evidence")
    for key in ("status", "actual_result", "remark", "defect_link", "defect_links", "reuse_details"):
        if key not in fields or fields[key] == getattr(row, key):
            continue
        old_value, new_value = getattr(row, key), fields[key]
        if key in ("reuse_details", "defect_links"):
            if old_value is not None:
                old_value = json.dumps(old_value, ensure_ascii=False)
            new_value = json.dumps(new_value, ensure_ascii=False)
        db.add(models.ExecCaseHistory(exec_case_id=row.id, field_changed=key, old_value=old_value,
                                      new_value=new_value, changed_by=user.id, changed_at=now))
        setattr(row, key, fields[key])
        changed.append(key)
    if changed:
        row.updated_at = now
        row.updated_by = user.id
        if recording:
            row.executor_id = user.id
            mark_ai_operation(db, row, "executed", [reuse_detail_id] if reuse_detail_id else [])
        log_operation(db, user.id, "update_exec_case", "exec_case", row.id,
                      detail={"exec_set_id": parent.id, "exec_set_name": parent.name,
                              "changed_fields": changed, "result_only": recording,
                              **({"status": row.status} if recording else {"links_only": True}),
                              "reuse_detail_id": reuse_detail_id})
        db.flush()
    return row
