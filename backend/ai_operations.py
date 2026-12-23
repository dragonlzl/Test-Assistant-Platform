"""Persistent, cumulative MCP provenance; business text and execution results stay separate."""
from datetime import datetime, timezone

from sqlalchemy import and_, or_

from . import models


AI_OPERATIONS = ("created", "child_added", "modified", "executed")


def merge_ai_operations(*values):
    found = {value for items in values if isinstance(items, list) for value in items if isinstance(value, str)}
    return [value for value in AI_OPERATIONS if value in found]


def content_ai_operations(*values):
    """Only content provenance can travel through a shared library case."""
    return [value for value in merge_ai_operations(*values) if value != "executed"]


def inherit_ai_operations(own, source):
    return merge_ai_operations(own, content_ai_operations(source))


def sync_content_ai_operations(row, source):
    flags = content_ai_operations(row.ai_operations, source.ai_operations)
    row.ai_operations = inherit_ai_operations(row.ai_operations, flags)
    source.ai_operations = flags


def mark_ai_operation(db, row, operation, reuse_detail_ids=None):
    """Called only after a successful MCP mutation, inside its receipt transaction."""
    if operation not in AI_OPERATIONS:
        raise ValueError("Unknown AI operation")
    if operation == "executed":
        if not isinstance(row, models.ExecCase):
            raise ValueError("AI execution belongs to an execution case")
        row.ai_operations = merge_ai_operations(row.ai_operations, [operation])
        ids = list(row.ai_execution_detail_ids or [])
        for detail_id in reuse_detail_ids or []:
            if detail_id and str(detail_id) not in ids:
                ids.append(str(detail_id))
        row.ai_execution_detail_ids = ids
        row.updated_at = datetime.now(timezone.utc)
        db.flush()
        return
    if isinstance(row, models.CaseItem):
        source = row
    else:
        source_id = row.case_item_id or row.case_item_source_id
        source = db.get(models.CaseItem, source_id) if source_id else None
        # SQLite can reuse a deleted ID. A historical reference must not mark a newer case.
        if source is not None and not row.case_item_id and source.created_at.replace(tzinfo=timezone.utc) > row.created_at.replace(tzinfo=timezone.utc):
            source = None
    rows = [row]
    if source is not None and operation != "created":
        rows = [source] + db.query(models.ExecCase).filter(or_(
            models.ExecCase.case_item_id == source.id,
            and_(models.ExecCase.case_item_source_id == source.id, models.ExecCase.created_at >= source.created_at),
        )).all()
    flags = content_ai_operations([operation], *[item.ai_operations for item in rows])
    now = datetime.now(timezone.utc)
    for item in rows:
        local_flags = inherit_ai_operations(item.ai_operations, flags) if isinstance(item, models.ExecCase) else flags
        if item.ai_operations != local_flags:
            item.ai_operations = list(local_flags)
            item.updated_at = now
    db.flush()
