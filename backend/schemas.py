from datetime import datetime, timezone
from typing import Any, List, Literal, Optional

from pydantic import BaseModel, Field, ConfigDict, field_validator


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_at: datetime
    user: "UserOut"


class LoginRequest(BaseModel):
    username: str
    password: str


class PasswordChangeRequest(BaseModel):
    old_password: str
    new_password: str = Field(min_length=8)


class UserBase(BaseModel):
    username: str
    role: str
    level: str
    is_active: bool
    model_config = ConfigDict(from_attributes=True)


class UserOut(UserBase):
    id: int
    created_at: datetime
    updated_at: datetime


class UserCreate(BaseModel):
    username: str
    password: Optional[str] = None
    role: str = "user"
    level: str = "member"
    is_active: bool = True


class UserUpdate(BaseModel):
    role: Optional[str] = None
    level: Optional[str] = None
    is_active: Optional[bool] = None


class AdminPasswordConfirm(BaseModel):
    admin_password: str


class ProjectBase(BaseModel):
    name: str
    description: Optional[str] = None
    model_config = ConfigDict(from_attributes=True)


class ProjectOut(ProjectBase):
    id: int
    created_at: datetime
    updated_at: datetime
    versions: List["ProjectVersionOut"] = []


class ProjectCreate(BaseModel):
    name: str
    description: Optional[str] = None


class ProjectUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None


class ProjectVersionOut(BaseModel):
    id: int
    project_id: int
    name: str
    created_at: datetime
    updated_at: datetime
    model_config = ConfigDict(from_attributes=True)


class ProjectVersionCreate(BaseModel):
    name: str


class UserProjectAssignment(BaseModel):
    user_id: int
    project_ids: List[int]


class UserProjectBrief(BaseModel):
    project_id: int
    project_name: str
    model_config = ConfigDict(from_attributes=True)


TokenResponse.update_forward_refs()
ProjectOut.update_forward_refs()


class CaseItemPayload(BaseModel):
    module: str
    title: str
    expected: str
    priority: Optional[str] = None
    precondition: Optional[str] = None
    steps: Optional[str] = None
    remark: Optional[str] = None


class CaseItemPatch(BaseModel):
    module: Optional[str] = None
    title: Optional[str] = None
    expected: Optional[str] = None
    priority: Optional[str] = None
    precondition: Optional[str] = None
    steps: Optional[str] = None
    remark: Optional[str] = None


class CaseFileImportRequest(BaseModel):
    project_id: int
    version_id: Optional[int] = None
    file_name: str
    source: Optional[str] = None
    reuse_enabled: Optional[bool] = None
    items: List[CaseItemPayload]


class CaseFileShareRequest(BaseModel):
    case_file_id: int
    target_project_id: int
    target_version_id: Optional[int] = None


class CaseFileChangeVersionRequest(BaseModel):
    project_id: int
    target_version_id: int
    case_file_ids: List[int]


class CaseFileOut(BaseModel):
    id: int
    project_id: int
    version_id: Optional[int]
    file_name_clean: str
    source: Optional[str] = None
    reuse_enabled: bool = False
    association_count: int = 0
    item_count: Optional[int] = None
    importer_id: Optional[int]
    importer_name: Optional[str] = None
    imported_at: datetime
    updated_at: datetime
    last_updated_by: Optional[int] = None
    last_updated_by_name: Optional[str] = None
    model_config = ConfigDict(from_attributes=True)


class CaseItemOut(BaseModel):
    id: int
    case_file_id: int
    module: str
    title: str
    expected: str
    priority: Optional[str] = None
    precondition: Optional[str] = None
    steps: Optional[str] = None
    remark: Optional[str] = None
    ai_operations: List[Literal["created", "child_added", "modified", "executed"]] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime
    model_config = ConfigDict(from_attributes=True)


class CaseFileAppendRequest(BaseModel):
    items: List[CaseItemPayload]
    overwrite_existing: bool = False


class CaseFileAppendOut(BaseModel):
    case_file_id: int
    project_id: int
    version_id: Optional[int] = None
    file_name_clean: str
    appended: int = 0
    overwritten: int = 0
    overwritten_changed: int = 0
    skipped_payload_duplicates: int = 0
    skipped_db_conflicts: int = 0
    skipped_existing_conflicts: int = 0
    total_payload: int = 0
    total_unique: int = 0
    updated_at: datetime


class CaseFileAssociationOut(BaseModel):
    id: int
    main_case_file_id: int
    sub_case_file_id: int
    sub_case_file_name: str
    selected_case_item_ids: List[int] = []
    selected_count: int = 0
    created_at: datetime
    updated_at: datetime


class CaseFileAssociationPatch(BaseModel):
    selected_case_item_ids: List[int]


class CaseFileAssociationCreate(BaseModel):
    sub_case_file_id: int
    selected_case_item_ids: List[int]


class CaseFileAssociationCandidateOut(BaseModel):
    id: int
    project_id: int
    version_id: Optional[int] = None
    file_name_clean: str
    item_count: int = 0
    association_count: int = 0
    association_forbidden: bool = False
    forbidden_reason: Optional[str] = None


class MissingModuleCreate(BaseModel):
    project_id: int
    name: str


class MissingModulePatch(BaseModel):
    name: str


class MissingModuleOut(BaseModel):
    id: int
    project_id: int
    name: str
    item_count: Optional[int] = None
    created_at: datetime
    updated_at: datetime
    model_config = ConfigDict(from_attributes=True)


class MissingCaseTypeCreate(BaseModel):
    project_id: int
    name: str


class MissingCaseTypeOut(BaseModel):
    id: int
    project_id: int
    name: str
    item_count: Optional[int] = None
    created_at: datetime
    updated_at: datetime
    model_config = ConfigDict(from_attributes=True)


class MissingCaseItemPayload(BaseModel):
    title: Optional[str] = None
    priority: Optional[str] = None
    precondition: Optional[str] = None
    steps: Optional[str] = None
    expected: Optional[str] = None
    remark: Optional[str] = None
    type_id: Optional[int] = None
    type_ids: Optional[List[int]] = None


class MissingCaseItemPatch(BaseModel):
    title: Optional[str] = None
    priority: Optional[str] = None
    precondition: Optional[str] = None
    steps: Optional[str] = None
    expected: Optional[str] = None
    remark: Optional[str] = None
    type_id: Optional[int] = None
    type_ids: Optional[List[int]] = None


class MissingCaseItemOut(BaseModel):
    id: int
    module_id: int
    module_name: Optional[str] = None
    type_id: Optional[int] = None
    type_name: Optional[str] = None
    type_ids: Optional[List[int]] = None
    type_names: Optional[List[str]] = None
    title: str
    priority: Optional[str] = None
    precondition: str
    steps: str
    expected: str
    remark: Optional[str] = None
    created_at: datetime
    updated_at: datetime
    model_config = ConfigDict(from_attributes=True)


class ExecSetCreate(BaseModel):
    project_id: int
    version_id: Optional[int] = None
    name: str
    source: Optional[str] = None
    case_file_id: Optional[int] = None
    requirement: Optional[str] = None
    reuse_enabled: bool = False
    reuse_presets: Optional[List[Any]] = None


class ExecSetOut(BaseModel):
    id: int
    project_id: int
    version_id: Optional[int]
    source: Optional[str] = None
    case_file_id: Optional[int] = None
    name: str
    requirement: Optional[str] = None
    reuse_enabled: bool = False
    reuse_presets: Optional[Any] = None
    association_enabled: bool = False
    case_count: Optional[int] = None
    status: str
    restored_from_id: Optional[int] = None
    created_at: datetime
    updated_at: datetime
    case_file_base_updated_at: Optional[datetime] = None
    case_file_last_synced_at: Optional[datetime] = None
    case_file_last_diff_at: Optional[datetime] = None
    case_file_last_diff_json: Optional[Any] = None
    case_file_last_diff_shown_at: Optional[datetime] = None
    model_config = ConfigDict(from_attributes=True)


class ExecSetByCaseFileOut(BaseModel):
    case_file_id: int
    exec_set_id: Optional[int] = None
    active_users: List[str] = []


class CaseLibraryCaseSnapshot(BaseModel):
    module: str
    title: str
    priority: Optional[str] = None
    precondition: str = ""
    steps: str = ""
    expected: str
    remark: Optional[str] = None


class ExecCaseLibraryDiffEntry(BaseModel):
    kind: str
    case_item_id: Optional[int] = None
    changed_fields: List[str] = []
    old: Optional[CaseLibraryCaseSnapshot] = None
    new: Optional[CaseLibraryCaseSnapshot] = None


class ExecCaseLibraryDiffSummary(BaseModel):
    appended: int = 0
    added: int = 0
    updated: int = 0
    deleted: int = 0


class ExecCaseLibraryDiffHistoryBatch(BaseModel):
    diff_at: datetime
    operator: Optional[str] = None
    summary: ExecCaseLibraryDiffSummary
    diff: List[ExecCaseLibraryDiffEntry] = []


class ExecCaseLibrarySyncOut(BaseModel):
    exec_set_id: int
    case_file_id: int
    case_file_updated_at: datetime
    base_updated_at: Optional[datetime] = None
    last_diff_at: Optional[datetime] = None
    last_shown_at: Optional[datetime] = None
    ever_changed: bool = False
    has_new_diff: bool = False
    should_auto_popup: bool = False
    summary: ExecCaseLibraryDiffSummary
    diff: List[ExecCaseLibraryDiffEntry] = []
    history: List[ExecCaseLibraryDiffHistoryBatch] = []


class CaseLibraryChangeFileOut(BaseModel):
    project_id: int
    file_name_clean: str
    case_file_id: Optional[int] = None
    version_id: Optional[int] = None
    is_deleted: bool = False
    last_changed_at: datetime
    last_operator: Optional[str] = None
    importer_name: Optional[str] = None
    imported_at: Optional[datetime] = None
    last_updated_by_name: Optional[str] = None
    updated_at: Optional[datetime] = None
    total_events: int = 0


class CaseLibraryChangeEntryOut(BaseModel):
    id: int
    kind: str
    changed_at: datetime
    operator: Optional[str] = None
    changed_fields: List[str] = []
    old: Optional[CaseLibraryCaseSnapshot] = None
    new: Optional[CaseLibraryCaseSnapshot] = None
    meta: Optional[Any] = None


class CaseLibraryChangeHistoryOut(BaseModel):
    project_id: int
    file_name_clean: str
    case_file_id: Optional[int] = None
    version_id: Optional[int] = None
    is_deleted: bool = False
    history: List[CaseLibraryChangeEntryOut] = []


class ExecCaseCreateFromLibrary(BaseModel):
    case_item_ids: List[int]


class ExecFailureEvidenceSummary(BaseModel):
    id: int
    reuse_detail_id: Optional[str] = None
    reuse_detail_name: Optional[str] = None
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)

    @field_validator("created_at")
    @classmethod
    def utc_timestamp(cls, value):
        return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value


class ExecFailureEvidenceOut(ExecFailureEvidenceSummary):
    case_title: str
    reason: str
    screenshot: Optional[str] = None
    executor_name: str


class ExecCaseOut(BaseModel):
    id: int
    exec_set_id: int
    case_item_id: Optional[int]
    case_item_source_id: Optional[int] = None
    module: str
    title: str
    expected: str
    priority: Optional[str] = None
    precondition: Optional[str] = None
    steps: Optional[str] = None
    actual_result: Optional[str]
    defect_link: Optional[str]
    reuse_details: Optional[Any] = None
    defect_links: Optional[Any] = None
    remark: Optional[str]
    ai_operations: List[Literal["created", "child_added", "modified", "executed"]] = Field(default_factory=list)
    failure_evidence: List[ExecFailureEvidenceSummary] = Field(default_factory=list)
    ai_execution_detail_ids: List[str] = Field(default_factory=list)
    status: str
    order_no: int
    executor_id: Optional[int]
    created_at: datetime
    updated_at: datetime
    model_config = ConfigDict(from_attributes=True)


class ExecCaseUpdate(BaseModel):
    module: Optional[str] = None
    title: Optional[str] = None
    expected: Optional[str] = None
    priority: Optional[str] = None
    precondition: Optional[str] = None
    steps: Optional[str] = None
    actual_result: Optional[str] = None
    defect_link: Optional[str] = None
    reuse_details: Optional[Any] = None
    defect_links: Optional[Any] = None
    remark: Optional[str] = None
    status: Optional[str] = None
    executor_id: Optional[int] = None


class ExecCaseCreate(BaseModel):
    case_item_id: Optional[int] = None
    module: Optional[str] = None
    title: Optional[str] = None
    expected: Optional[str] = None
    priority: Optional[str] = None
    precondition: Optional[str] = None
    steps: Optional[str] = None
    remark: Optional[str] = None
    status: Optional[str] = None
    reuse_details: Optional[Any] = None
    defect_links: Optional[Any] = None
    after_case_id: Optional[int] = None


class ExecSetUpdate(BaseModel):
    status: Optional[str] = None
    requirement: Optional[str] = None
    reuse_enabled: Optional[bool] = None
    reuse_presets: Optional[Any] = None
    association_enabled: Optional[bool] = None


class ExecReuseApplicabilityCaseUpdate(BaseModel):
    case_id: int
    reuse_details: List[Any]
    status: str


class ExecReuseApplicabilityApply(BaseModel):
    reuse_presets: List[Any]
    cases: List[ExecReuseApplicabilityCaseUpdate]


class ExecReuseApplicabilityApplyOut(BaseModel):
    exec_set_id: int
    updated_cases: int
    updated_case_ids: List[int]
    reuse_presets: List[Any]


class ExecSetArchiveRequest(BaseModel):
    reason: Optional[str] = None


class ExecArchiveListItemOut(BaseModel):
    exec_set_id: int
    project_id: int
    project_name: str
    version_id: Optional[int] = None
    version_name: Optional[str] = None
    name: str
    case_count: int = 0
    reuse_enabled: bool = False
    rearchive_count: int = 0
    archive_state: Optional[str] = None
    imported_by: Optional[int] = None
    imported_by_name: Optional[str] = None
    imported_at: datetime
    archived_by: Optional[int] = None
    archived_by_name: Optional[str] = None
    archived_at: Optional[datetime] = None
    archived_reason: Optional[str] = None


class ExecArchiveDetailOut(ExecArchiveListItemOut):
    cases: List[ExecCaseOut] = []


class ExecArchiveRestoreOut(BaseModel):
    archive_exec_set_id: int
    restored_exec_set_id: int
    project_id: int
    version_id: Optional[int] = None
    version_name: Optional[str] = None
    version_box_existed: bool = False


class ExecImportCasePayload(BaseModel):
    module: str
    title: str
    expected: str
    priority: Optional[str] = None
    precondition: Optional[str] = None
    steps: Optional[str] = None
    remark: Optional[str] = None
    status: Optional[str] = None
    reuse_details: Optional[Any] = None
    defect_links: Optional[Any] = None


class ExecSetFromCaseFileRequest(BaseModel):
    case_file_id: int
    # 执行版本：用于执行页分组/归档等展示口径；不传则默认沿用用例库导入版本。
    exec_version_id: Optional[int] = None
    mode: str = "replace"
    preserve_results: bool = True
    prefer_result_source: str = "db"
    import_cases: Optional[List[ExecImportCasePayload]] = None
    requirement: Optional[str] = None
    reuse_enabled: Optional[bool] = None
    reuse_presets: Optional[Any] = None
    association_enabled: Optional[bool] = None


class ExecOverviewOut(BaseModel):
    project_id: int
    version_id: Optional[int]
    user_id: Optional[int]
    username: Optional[str] = None
    total: int
    pending: int
    passed: int
    failed: int
    blocked: int
    not_applicable: int


class ExecOverviewExecSetOut(BaseModel):
    exec_set_id: int
    exec_set_name: str
    version_id: Optional[int]
    status: str
    requirement: Optional[str] = None
    total: int
    pending: int
    passed: int
    failed: int
    blocked: int
    not_applicable: int
    created_at: datetime
    updated_at: datetime


class ExecOverviewVersionStatOut(BaseModel):
    version_id: Optional[int]
    total: int
    pending: int
    passed: int
    failed: int
    blocked: int
    not_applicable: int


class ExecOverviewUserLayoutOut(BaseModel):
    project_id: int
    version_id: Optional[int]
    user_id: int
    username: str
    level: Optional[str] = None
    user_created_at: datetime
    total: int
    pending: int
    passed: int
    failed: int
    blocked: int
    not_applicable: int
    ui_placement: Optional[Any] = None
    exec_sets: List[ExecOverviewExecSetOut] = Field(default_factory=list)
    version_stats: Optional[List[ExecOverviewVersionStatOut]] = None


class ExecOverviewCaseOut(BaseModel):
    exec_case_id: int
    exec_set_id: int
    exec_set_name: str
    version_id: Optional[int]
    module: str
    title: str
    status: str
    updated_at: datetime


class SettingItem(BaseModel):
    key: str
    value_json: Optional[Any] = None


class SettingsUpdateRequest(BaseModel):
    scope: str = "user"
    items: List[SettingItem]


class SettingOut(BaseModel):
    id: int
    scope: str
    owner_id: Optional[int]
    key: str
    value_json: Optional[Any] = None
    updated_at: datetime
    model_config = ConfigDict(from_attributes=True)


class ModelConfigBase(BaseModel):
    name: str
    config_json: Optional[Any] = None
    is_active: bool = True


class ModelConfigCreate(ModelConfigBase):
    scope: str = "user"


class ModelConfigUpdate(BaseModel):
    name: Optional[str] = None
    config_json: Optional[Any] = None
    is_active: Optional[bool] = None


class ModelProxyRequest(BaseModel):
    base_url: str
    provider: Optional[str] = None
    api_key: Optional[str] = None
    payload: Optional[Any] = None
    timeout_sec: Optional[int] = 60


class ModelProxyListingRequest(BaseModel):
    base_url: str
    api_key: Optional[str] = None
    timeout_sec: Optional[int] = 60


class ModelTaskCreate(BaseModel):
    model_config_id: int
    payload: Optional[Any] = None
    timeout_sec: Optional[int] = 60
    scene: str = "generation"
    owner_key: str
    idempotency_key: str
    resume_only: bool = False


class ModelTaskOut(BaseModel):
    id: str
    user_id: int
    model_config_id: Optional[int]
    scene: str
    owner_key: str
    idempotency_key: str
    status: str
    timeout_sec: int
    configured_model: Optional[str] = None
    request_model: Optional[str] = None
    request_endpoint: Optional[str] = None
    upstream_status: Optional[int] = None
    response_content_type: Optional[str] = None
    response_body: Optional[str] = None
    response_status: Optional[str] = None
    finish_reason: Optional[str] = None
    incomplete_details: Optional[Any] = None
    usage_json: Optional[Any] = None
    error: Optional[str] = None
    attempt_count: int = 0
    cancel_requested_at: Optional[datetime] = None
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime
    model_config = ConfigDict(from_attributes=True)


class ModelTaskCancelByOwner(BaseModel):
    owner_key: str


class ModelTaskCancelOut(BaseModel):
    cancelled_count: int = 0
    task_ids: List[str] = Field(default_factory=list)


class KnowledgeBaseManifestSummary(BaseModel):
    generated_at: Optional[str] = None
    knowledge_version: str = ""
    topics_path: str = ""
    docs_dir: Optional[str] = None
    index_path: Optional[str] = None
    doc_count: int = 0
    entry_count: int = 0
    manifest_doc_count: int = 0
    indexed_doc_count: int = 0


class KnowledgeBaseIssueItem(BaseModel):
    path: str = ""
    detail: str = ""


class KnowledgeBaseManifestExample(BaseModel):
    title: str = ""
    relative_path: str = ""


class KnowledgeBaseTarget(BaseModel):
    base_url: Optional[str] = None
    knowledge_base_id: Optional[int] = Field(default=None, gt=0)
    project_id: Optional[int] = Field(default=None, gt=0)


class KnowledgeBaseValidateRequest(KnowledgeBaseTarget):
    timeout_sec: Optional[int] = 15
    force_refresh: bool = False
    deep_check: bool = True


class KnowledgeBaseVersionRequest(KnowledgeBaseTarget):
    timeout_sec: Optional[int] = 15


class KnowledgeBaseVersionResponse(BaseModel):
    knowledge_version: str = ""
    topics_available: bool = False


class KnowledgeBaseValidateResponse(BaseModel):
    ok: bool = False
    base_url: str = ""
    normalized_base_url: str = ""
    manifest: KnowledgeBaseManifestSummary = Field(default_factory=KnowledgeBaseManifestSummary)
    checked_doc_count: int = 0
    missing_files: List[KnowledgeBaseIssueItem] = Field(default_factory=list)
    invalid_paths: List[KnowledgeBaseIssueItem] = Field(default_factory=list)
    warnings: List[str] = Field(default_factory=list)
    manifest_examples: List[KnowledgeBaseManifestExample] = Field(default_factory=list)
    lookup_size: int = 0


class KnowledgeBaseCandidateOut(BaseModel):
    candidate_id: str
    doc_id: str
    module: str = ""
    title: str = ""
    heading: str = ""
    summary: str = ""
    snippet: str = ""
    clean_path: str = ""
    relative_path: str = ""
    source_url: str = ""
    chunk_index: int = 0
    score: float = 0
    matched_terms: List[str] = Field(default_factory=list)
    document_excerpt: str = ""


class KnowledgeBaseTopicOut(BaseModel):
    topic_id: str
    doc_id: str = ""
    module: str = ""
    title: str = ""
    heading_path: List[str] = Field(default_factory=list)
    aliases: List[str] = Field(default_factory=list)
    summary: str = ""
    kind: str = ""
    related_topic_ids: List[str] = Field(default_factory=list)
    warnings: List[str] = Field(default_factory=list)
    source_url: str = ""
    source_revision_id: str = ""
    source_revision_timestamp: str = ""


class KnowledgeBaseCatalogItemOut(BaseModel):
    doc_id: str
    module: str = ""
    title: str = ""
    aliases: List[str] = Field(default_factory=list)
    keywords: List[str] = Field(default_factory=list)
    summary: str = ""
    relative_path: str = ""
    clean_path: str = ""
    source_url: str = ""
    source_revision_id: str = ""
    source_revision_timestamp: str = ""
    heading_samples: List[str] = Field(default_factory=list)
    topics: List[KnowledgeBaseTopicOut] = Field(default_factory=list)


class KnowledgeBaseCatalogRequest(KnowledgeBaseTarget):
    timeout_sec: Optional[int] = 15
    force_refresh: bool = False
    max_docs: Optional[int] = None


class KnowledgeBaseCatalogResponse(BaseModel):
    base_url: str = ""
    normalized_base_url: str = ""
    manifest: KnowledgeBaseManifestSummary = Field(default_factory=KnowledgeBaseManifestSummary)
    documents: List[KnowledgeBaseCatalogItemOut] = Field(default_factory=list)
    doc_count: int = 0
    warnings: List[str] = Field(default_factory=list)


class KnowledgeBaseSectionOut(BaseModel):
    section_id: str
    heading: str = ""
    content: str = ""
    order: int = 0
    char_count: int = 0


class KnowledgeBaseDocumentOut(BaseModel):
    doc_id: str
    topic_id: str = ""
    module: str = ""
    title: str = ""
    relative_path: str = ""
    clean_path: str = ""
    source_url: str = ""
    source_revision_id: str = ""
    source_revision_timestamp: str = ""
    heading_path: List[str] = Field(default_factory=list)
    aliases: List[str] = Field(default_factory=list)
    summary: str = ""
    kind: str = ""
    related_topic_ids: List[str] = Field(default_factory=list)
    warnings: List[str] = Field(default_factory=list)
    section_count: int = 0
    sections: List[KnowledgeBaseSectionOut] = Field(default_factory=list)


class KnowledgeBaseDocumentsRequest(KnowledgeBaseTarget):
    doc_ids: List[str] = Field(default_factory=list)
    topic_ids: List[str] = Field(default_factory=list)
    knowledge_version: Optional[str] = None
    timeout_sec: Optional[int] = 15
    force_refresh: bool = False


class KnowledgeBaseDocumentsResponse(BaseModel):
    base_url: str = ""
    normalized_base_url: str = ""
    manifest: KnowledgeBaseManifestSummary = Field(default_factory=KnowledgeBaseManifestSummary)
    documents: List[KnowledgeBaseDocumentOut] = Field(default_factory=list)
    doc_count: int = 0
    warnings: List[str] = Field(default_factory=list)


class KnowledgeBaseSearchRequest(KnowledgeBaseTarget):
    workspace_id: Optional[str] = None
    request_id: Optional[str] = None
    timeout_sec: Optional[int] = 15
    force_refresh: bool = False
    max_candidates: Optional[int] = 12
    requirement_label: Optional[str] = None
    requirement_text: Optional[str] = None
    requirement_supplement: Optional[str] = None
    requirement_mode: Optional[str] = None
    operation_type: Optional[str] = None
    target_module: Optional[str] = None
    visible_modules: Optional[List[Any]] = None
    visible_cases: Optional[List[Any]] = None
    operation_contract: Optional[Any] = None


class KnowledgeBaseSearchResponse(BaseModel):
    base_url: str = ""
    normalized_base_url: str = ""
    workspace_id: str = ""
    request_id: str = ""
    query_summary: str = ""
    manifest: KnowledgeBaseManifestSummary = Field(default_factory=KnowledgeBaseManifestSummary)
    candidates: List[KnowledgeBaseCandidateOut] = Field(default_factory=list)
    candidate_count: int = 0
    warnings: List[str] = Field(default_factory=list)


class ModelConfigOut(ModelConfigBase):
    id: int
    owner_id: Optional[int]
    created_at: datetime
    updated_at: datetime
    model_config = ConfigDict(from_attributes=True)


class FeatureAssignmentBase(BaseModel):
    name: str
    config_json: Optional[Any] = None


class FeatureAssignmentCreate(FeatureAssignmentBase):
    scope: str = "user"


class FeatureAssignmentUpdate(BaseModel):
    name: Optional[str] = None
    config_json: Optional[Any] = None


class FeatureAssignmentOut(FeatureAssignmentBase):
    id: int
    owner_id: Optional[int]
    created_at: datetime
    updated_at: datetime
    model_config = ConfigDict(from_attributes=True)


class OperationLogOut(BaseModel):
    id: int
    user_id: Optional[int]
    username: Optional[str] = None
    action: str
    target_type: Optional[str] = None
    target_id: Optional[int] = None
    result: str
    detail: Optional[Any] = None
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)


class OperationLogEventIn(BaseModel):
    action: str
    target_type: Optional[str] = None
    target_id: Optional[int] = None
    result: str = "success"
    detail: Optional[Any] = None
