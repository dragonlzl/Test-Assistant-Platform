from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    JSON,
    PrimaryKeyConstraint,
    String,
    Text,
    UniqueConstraint,
    func,
    Index,
)
from sqlalchemy.orm import deferred, relationship

from .db import Base


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(64), unique=True, nullable=False, index=True)
    password_hash = Column(String(255), nullable=False)
    role = Column(String(16), nullable=False, default="user")
    level = Column(String(16), nullable=False, default="member")
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False)
    updated_at = Column(
        DateTime(timezone=True), default=func.now(), onupdate=func.now(), nullable=False
    )

    projects = relationship("UserProject", back_populates="user", cascade="all, delete-orphan")
    sessions = relationship("UserSession", back_populates="user", cascade="all, delete-orphan")


class UserSession(Base):
    __tablename__ = "user_sessions"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    token = Column(String(255), unique=True, nullable=False, index=True)
    refresh_token = Column(String(255), unique=True, nullable=True)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    revoked = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False)

    user = relationship("User", back_populates="sessions")


class McpToken(Base):
    __tablename__ = "mcp_tokens"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(80), nullable=False)
    token_hash = Column(String(64), nullable=False, unique=True)
    token_prefix = Column(String(20), nullable=False)
    read_only = Column(Boolean, nullable=False, default=False)
    revoked = Column(Boolean, nullable=False, default=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=func.now())
    user = relationship("User")


class McpWriteReceipt(Base):
    __tablename__ = "mcp_write_receipts"
    __table_args__ = (UniqueConstraint("user_id", "request_key", name="uq_mcp_user_request"),)

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    request_key = Column(String(128), nullable=False)
    request_hash = Column(String(64), nullable=False)
    result_json = Column(JSON, nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=func.now())


class KnowledgeSource(Base):
    __tablename__ = "knowledge_sources"
    __table_args__ = (UniqueConstraint("project_id", "base_url", name="uq_knowledge_project_url"),)

    id = Column(Integer, primary_key=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(120), nullable=False)
    base_url = Column(String(2048), nullable=False)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=func.now())
    updated_at = Column(DateTime(timezone=True), nullable=False, default=func.now(), onupdate=func.now())


class Project(Base):
    __tablename__ = "projects"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(128), nullable=False, unique=True)
    description = Column(Text, nullable=True)
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False)
    updated_at = Column(
        DateTime(timezone=True), default=func.now(), onupdate=func.now(), nullable=False
    )

    versions = relationship(
        "ProjectVersion", back_populates="project", cascade="all, delete-orphan"
    )
    members = relationship("UserProject", back_populates="project", cascade="all, delete-orphan")


class ProjectVersion(Base):
    __tablename__ = "project_versions"
    __table_args__ = (UniqueConstraint("project_id", "name", name="uq_project_version_name"),)

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(128), nullable=False)
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False)
    updated_at = Column(
        DateTime(timezone=True), default=func.now(), onupdate=func.now(), nullable=False
    )

    project = relationship("Project", back_populates="versions")


class UserProject(Base):
    __tablename__ = "user_projects"
    __table_args__ = (PrimaryKeyConstraint("user_id", "project_id", name="pk_user_project"),)

    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    role_scope = Column(String(32), nullable=True)
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False)

    user = relationship("User", back_populates="projects")
    project = relationship("Project", back_populates="members")


class OperationLog(Base):
    __tablename__ = "operation_logs"
    __table_args__ = (
        Index("ix_ops_time_id", "created_at", "id"),
        Index("ix_ops_user_time_id", "user_id", "created_at", "id"),
        Index("ix_ops_action_time_id", "action", "created_at", "id"),
        Index("ix_ops_target_time_id", "target_type", "target_id", "created_at", "id"),
    )

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    action = Column(String(64), nullable=False)
    target_type = Column(String(64), nullable=True)
    target_id = Column(Integer, nullable=True)
    result = Column(String(16), nullable=False, default="success")
    detail = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False)
    user = relationship("User")


class CaseFile(Base):
    __tablename__ = "case_files"
    __table_args__ = (
        # 用例库“同名”按项目维度判定：同一项目下不允许同名用例（无论导入版本）。
        UniqueConstraint("project_id", "file_name_clean", name="uq_case_file_name_project"),
    )

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    version_id = Column(Integer, ForeignKey("project_versions.id", ondelete="SET NULL"))
    file_name_clean = Column(String(255), nullable=False)
    reuse_enabled = Column(Boolean, default=False, nullable=False)
    importer_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    updated_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    imported_at = Column(DateTime(timezone=True), default=func.now(), nullable=False)
    updated_at = Column(
        DateTime(timezone=True), default=func.now(), onupdate=func.now(), nullable=False
    )
    source = Column(String(32), nullable=True)

    items = relationship("CaseItem", back_populates="case_file", cascade="all, delete-orphan")


class CaseItem(Base):
    __tablename__ = "case_items"
    __table_args__ = (
        UniqueConstraint(
            "case_file_id",
            "module",
            "title",
            "precondition",
            "steps",
            "expected",
            name="uq_case_item_key",
        ),
        Index("ix_case_items_case_file_id", "case_file_id"),
        Index("ix_case_items_case_file_order", "case_file_id", "order_no"),
    )

    id = Column(Integer, primary_key=True, index=True)
    case_file_id = Column(Integer, ForeignKey("case_files.id", ondelete="CASCADE"), nullable=False)
    module = Column(String(255), nullable=False)
    title = Column(String(255), nullable=False)
    priority = Column(String(32), nullable=True)
    precondition = Column(Text, nullable=False, default="")
    steps = Column(Text, nullable=False, default="")
    expected = Column(Text, nullable=False)
    remark = Column(Text, nullable=True)
    ai_operations = Column(JSON, nullable=False, default=list, server_default="[]")
    order_no = Column(Integer, default=0, nullable=False)
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    updated_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False)
    updated_at = Column(
        DateTime(timezone=True), default=func.now(), onupdate=func.now(), nullable=False
    )

    case_file = relationship("CaseFile", back_populates="items")


class CaseFileAssociation(Base):
    __tablename__ = "case_file_associations"
    __table_args__ = (
        UniqueConstraint(
            "main_case_file_id",
            "sub_case_file_id",
            name="uq_case_file_assoc_main_sub",
        ),
        Index("ix_case_file_assoc_main", "main_case_file_id"),
        Index("ix_case_file_assoc_sub", "sub_case_file_id"),
        Index("ix_case_file_assoc_main_order", "main_case_file_id", "order_no"),
    )

    id = Column(Integer, primary_key=True, index=True)
    main_case_file_id = Column(
        Integer, ForeignKey("case_files.id", ondelete="CASCADE"), nullable=False
    )
    sub_case_file_id = Column(
        Integer, ForeignKey("case_files.id", ondelete="CASCADE"), nullable=False
    )
    selected_case_item_ids = Column(JSON, nullable=False, default=list)
    order_no = Column(Integer, nullable=False, default=0)
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    updated_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False)
    updated_at = Column(
        DateTime(timezone=True), default=func.now(), onupdate=func.now(), nullable=False
    )


class MissingModule(Base):
    __tablename__ = "missing_modules"
    __table_args__ = (
        UniqueConstraint("project_id", "name", name="uq_missing_module_name_project"),
        Index("ix_missing_modules_project", "project_id"),
    )

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(255), nullable=False)
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    updated_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False)
    updated_at = Column(
        DateTime(timezone=True), default=func.now(), onupdate=func.now(), nullable=False
    )

    items = relationship("MissingCaseItem", back_populates="module", cascade="all, delete-orphan")


class MissingCaseType(Base):
    __tablename__ = "missing_case_types"
    __table_args__ = (
        UniqueConstraint("project_id", "name", name="uq_missing_case_type_name_project"),
        Index("ix_missing_case_types_project", "project_id"),
    )

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(255), nullable=False)
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    updated_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False)
    updated_at = Column(
        DateTime(timezone=True), default=func.now(), onupdate=func.now(), nullable=False
    )

    items = relationship("MissingCaseItem", back_populates="type")
    items_multi = relationship(
        "MissingCaseItem",
        secondary="missing_case_item_types",
        back_populates="types",
    )


class MissingCaseItemType(Base):
    __tablename__ = "missing_case_item_types"
    __table_args__ = (
        Index("ix_missing_case_item_types_item_id", "item_id"),
        Index("ix_missing_case_item_types_type_id", "type_id"),
    )

    item_id = Column(
        Integer, ForeignKey("missing_case_items.id", ondelete="CASCADE"), primary_key=True
    )
    type_id = Column(
        Integer, ForeignKey("missing_case_types.id", ondelete="CASCADE"), primary_key=True
    )


class MissingCaseItem(Base):
    __tablename__ = "missing_case_items"
    __table_args__ = (
        Index("ix_missing_case_items_module_id", "module_id"),
        Index("ix_missing_case_items_module_order", "module_id", "order_no"),
        Index("ix_missing_case_items_type_id", "type_id"),
    )

    id = Column(Integer, primary_key=True, index=True)
    module_id = Column(Integer, ForeignKey("missing_modules.id", ondelete="CASCADE"), nullable=False)
    type_id = Column(Integer, ForeignKey("missing_case_types.id", ondelete="SET NULL"), nullable=True)
    title = Column(String(255), nullable=False, default="")
    priority = Column(String(32), nullable=True)
    precondition = Column(Text, nullable=False, default="")
    steps = Column(Text, nullable=False, default="")
    expected = Column(Text, nullable=False, default="")
    remark = Column(Text, nullable=True)
    order_no = Column(Integer, default=0, nullable=False)
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    updated_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False)
    updated_at = Column(
        DateTime(timezone=True), default=func.now(), onupdate=func.now(), nullable=False
    )

    module = relationship("MissingModule", back_populates="items")
    type = relationship("MissingCaseType", back_populates="items")
    types = relationship(
        "MissingCaseType",
        secondary="missing_case_item_types",
        back_populates="items_multi",
    )


class CaseLibraryChangeEvent(Base):
    __tablename__ = "case_library_change_events"
    __table_args__ = (
        Index("ix_case_lib_change_proj_file_time", "project_id", "file_name_clean", "created_at"),
        Index("ix_case_lib_change_project_time", "project_id", "created_at"),
    )

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, nullable=False, index=True)
    version_id = Column(Integer, nullable=True)
    file_name_clean = Column(String(255), nullable=False, index=True)
    case_file_id = Column(Integer, nullable=True)
    case_item_id = Column(Integer, nullable=True)
    kind = Column(String(32), nullable=False)
    operator_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    operator_name = Column(String(64), nullable=True)
    old_json = Column(JSON, nullable=True)
    new_json = Column(JSON, nullable=True)
    meta_json = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False)

    operator = relationship("User")


class ExecSet(Base):
    __tablename__ = "exec_sets"

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    version_id = Column(Integer, ForeignKey("project_versions.id", ondelete="SET NULL"))
    case_file_id = Column(Integer, ForeignKey("case_files.id", ondelete="SET NULL"))
    source = Column(String(64), nullable=True)
    name = Column(String(255), nullable=False)
    requirement = Column(String(255), nullable=True)
    reuse_enabled = Column(Boolean, default=False, nullable=False)
    reuse_presets = Column(JSON, nullable=True)
    association_enabled = Column(Boolean, default=False, nullable=False)
    status = Column(String(32), nullable=False, default="active")
    archived_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    archived_at = Column(DateTime(timezone=True), nullable=True)
    archived_reason = Column(Text, nullable=True)
    # 归档恢复来源（仅对恢复后的执行集生效）。
    restored_from_id = Column(Integer, nullable=True)
    # 归档重执后重新归档次数。
    rearchive_count = Column(Integer, nullable=False, default=0)
    case_file_base_updated_at = Column(DateTime(timezone=True), nullable=True)
    case_file_last_synced_at = Column(DateTime(timezone=True), nullable=True)
    case_file_last_diff_at = Column(DateTime(timezone=True), nullable=True)
    case_file_last_diff_json = Column(JSON, nullable=True)
    case_file_last_diff_shown_at = Column(DateTime(timezone=True), nullable=True)
    # 记录执行期间“用例库变更 diff”历史（最新在前），用于执行页 Diff 抽屉展示累计变更。
    case_file_diff_history_json = Column(JSON, nullable=True)
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False)
    updated_at = Column(
        DateTime(timezone=True), default=func.now(), onupdate=func.now(), nullable=False
    )

    cases = relationship("ExecCase", back_populates="exec_set", cascade="all, delete-orphan")


class ExecCase(Base):
    __tablename__ = "exec_cases"
    __table_args__ = (Index("ix_exec_cases_exec_set_id", "exec_set_id"),)

    id = Column(Integer, primary_key=True, index=True)
    exec_set_id = Column(Integer, ForeignKey("exec_sets.id", ondelete="CASCADE"), nullable=False)
    case_item_id = Column(Integer, ForeignKey("case_items.id", ondelete="SET NULL"))
    # 保留用例库条目 ID 的“原始值”，避免 case_item 被删除后 FK 置空导致无法判断 deleted diff。
    case_item_source_id = Column(Integer, nullable=True)
    module = Column(String(255), nullable=False)
    title = Column(String(255), nullable=False)
    expected = Column(Text, nullable=False)
    priority = Column(String(32), nullable=True)
    precondition = Column(Text, nullable=True)
    steps = Column(Text, nullable=True)
    actual_result = Column(Text, nullable=True)
    defect_link = Column(Text, nullable=True)
    reuse_details = Column(JSON, nullable=True)
    defect_links = Column(JSON, nullable=True)
    remark = Column(Text, nullable=True)
    ai_operations = Column(JSON, nullable=False, default=list, server_default="[]")
    ai_execution_detail_ids = Column(JSON, nullable=False, default=list, server_default="[]")
    status = Column(String(32), nullable=False, default="未执行")
    order_no = Column(Integer, default=0, nullable=False)
    executor_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    updated_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False)
    updated_at = Column(
        DateTime(timezone=True), default=func.now(), onupdate=func.now(), nullable=False
    )

    exec_set = relationship("ExecSet", back_populates="cases")
    failure_evidence = relationship(
        "ExecFailureEvidence", cascade="all, delete-orphan", lazy="selectin",
        order_by="(ExecFailureEvidence.created_at.desc(), ExecFailureEvidence.id.desc())",
    )


class ExecFailureEvidence(Base):
    __tablename__ = "exec_failure_evidence"

    id = Column(Integer, primary_key=True)
    exec_case_id = Column(Integer, ForeignKey("exec_cases.id", ondelete="CASCADE"), nullable=False, index=True)
    reuse_detail_id = Column(String(255), nullable=True)
    reuse_detail_name = Column(Text, nullable=True)
    case_title = Column(Text, nullable=False)
    reason = deferred(Column(Text, nullable=False))
    screenshot = deferred(Column(Text, nullable=True))
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    executor_name = Column(String(64), nullable=False)
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False)


class ExecCaseHistory(Base):
    __tablename__ = "exec_case_history"
    __table_args__ = (Index("ix_exec_case_history_exec_case_id", "exec_case_id"),)

    id = Column(Integer, primary_key=True, index=True)
    exec_case_id = Column(
        Integer, ForeignKey("exec_cases.id", ondelete="CASCADE"), nullable=False
    )
    field_changed = Column(String(64), nullable=False)
    old_value = Column(Text, nullable=True)
    new_value = Column(Text, nullable=True)
    changed_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    changed_at = Column(DateTime(timezone=True), default=func.now(), nullable=False)


class ExecOverviewStats(Base):
    __tablename__ = "exec_overview_stats"
    __table_args__ = (
        Index("ix_exec_overview_proj_ver_user", "project_id", "version_id", "user_id"),
    )

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    version_id = Column(Integer, ForeignKey("project_versions.id", ondelete="SET NULL"))
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    total = Column(Integer, default=0, nullable=False)
    pending = Column(Integer, default=0, nullable=False)
    passed = Column(Integer, default=0, nullable=False)
    failed = Column(Integer, default=0, nullable=False)
    blocked = Column(Integer, default=0, nullable=False)
    not_applicable = Column(Integer, default=0, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=func.now(), onupdate=func.now(), nullable=False)


class Setting(Base):
    __tablename__ = "settings"
    __table_args__ = (UniqueConstraint("scope", "owner_id", "key", name="uq_settings_scope_key"),)

    id = Column(Integer, primary_key=True, index=True)
    scope = Column(String(16), nullable=False, default="user")
    owner_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True)
    key = Column(String(128), nullable=False)
    value_json = Column(JSON, nullable=True)
    updated_at = Column(
        DateTime(timezone=True), default=func.now(), onupdate=func.now(), nullable=False
    )


class ModelConfig(Base):
    __tablename__ = "model_configs"
    __table_args__ = (UniqueConstraint("owner_id", "name", name="uq_model_config_name"),)

    id = Column(Integer, primary_key=True, index=True)
    owner_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    name = Column(String(128), nullable=False)
    config_json = Column(JSON, nullable=True)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False)
    updated_at = Column(
        DateTime(timezone=True), default=func.now(), onupdate=func.now(), nullable=False
    )


class ModelTask(Base):
    __tablename__ = "model_tasks"
    __table_args__ = (
        UniqueConstraint("user_id", "idempotency_key", name="uq_model_task_user_idempotency"),
        Index("ix_model_tasks_user_status", "user_id", "status"),
        Index("ix_model_tasks_owner_status", "owner_key", "status"),
    )

    id = Column(String(64), primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    model_config_id = Column(
        Integer, ForeignKey("model_configs.id", ondelete="SET NULL"), nullable=True
    )
    scene = Column(String(64), nullable=False, default="generation")
    owner_key = Column(String(255), nullable=False)
    idempotency_key = Column(String(255), nullable=False)
    status = Column(String(32), nullable=False, default="queued")
    request_json = Column(JSON, nullable=False, default=dict)
    timeout_sec = Column(Integer, nullable=False, default=60)
    configured_model = Column(String(128), nullable=True)
    request_model = Column(String(128), nullable=True)
    request_endpoint = Column(Text, nullable=True)
    upstream_status = Column(Integer, nullable=True)
    response_content_type = Column(String(255), nullable=True)
    response_body = Column(Text, nullable=True)
    response_status = Column(String(64), nullable=True)
    finish_reason = Column(String(128), nullable=True)
    incomplete_details = Column(JSON, nullable=True)
    usage_json = Column(JSON, nullable=True)
    error = Column(Text, nullable=True)
    attempt_count = Column(Integer, nullable=False, default=0)
    worker_id = Column(String(128), nullable=True)
    cancel_requested_at = Column(DateTime(timezone=True), nullable=True)
    started_at = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False)
    updated_at = Column(
        DateTime(timezone=True), default=func.now(), onupdate=func.now(), nullable=False
    )


class FeatureAssignment(Base):
    __tablename__ = "feature_assignments"
    __table_args__ = (UniqueConstraint("owner_id", "name", name="uq_feature_assignment_name"),)

    id = Column(Integer, primary_key=True, index=True)
    owner_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    name = Column(String(128), nullable=False)
    config_json = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False)
    updated_at = Column(
        DateTime(timezone=True), default=func.now(), onupdate=func.now(), nullable=False
    )
    user = relationship("User")


class Attachment(Base):
    __tablename__ = "attachments"

    id = Column(Integer, primary_key=True, index=True)
    path_or_blob = Column(Text, nullable=False)
    owner_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    created_at = Column(DateTime(timezone=True), default=func.now(), nullable=False)
