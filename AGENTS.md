# Repository Guidelines

## 项目结构与目录说明
- 仓库主体：`index.html`（入口）、`style.css`（样式）；页面脚本集中在 `scripts/` 下：`base/`（`state.js`、`utils.js`）、`core/`（各 *Core.js）、`handlers/`（各 *Handlers.js 与布局交互）、`modules/`（app/页面逻辑）、`vendor/jszip.min.js`、`legacy/`（wrap/inject 备份）。入口按顺序 defer 加载 vendor→config→core→handlers→base→modules→bootstrap，保持与旧版一致。
- 配置/服务：`config/constants.js` 提供默认配置，`services/` 内含存储与模型调用封装。
- 备份片段：`models_block_restore.txt`、`models_module.tmp` 记录拆分前的模型/配置块，便于对照或紧急恢复（不建议直接改写）。
- 资源类文件：`debug_*.txt`、`casegen_*.txt`、`.xmind/.docx` 等是案例或需求素材，不建议直接改写；若需新增资源，请与 `index.html` 同级或放入 `assets/` 并合理命名。

## 构建、开发与测试命令
- `python3 -m http.server 8080`：启动轻量 HTTP 服务并访问 `http://localhost:8080/index.html`，保证文件 API 可用。
- 一键启动（后端 + 静态页）：macOS/Linux 运行 `./start.sh`，Windows 运行 `start.bat`。可用环境变量：`APP_DB_FILE`、`API_HOST`、`API_PORT`、`ADMIN_USER`、`ADMIN_PASS`、`DEFAULT_USER_PASS`、`RELOAD`。
- `node --check scripts/base/state.js scripts/base/utils.js scripts/modules/app.js scripts/modules/bootstrap.js`：快速语法检查，避免旧浏览器报错。
- `node tests/node/reuse_applicability_core.test.js`：验证复用预设获取/解锁方式识别、自动不适用、人工结果保护与恢复规则。
- `npm run test:ui -- tests/ui/xmind_structure_view_buttons.spec.js tests/ui/xmind_structure_view_selection.spec.js --workers=1`：使用本地 API mock 验证用例库/执行页 XMind 结构的左右节点可达、缩放、全屏复原、边界拖动和原生滚动后重绘保留视口，不连接正式数据库或真实模型。
- `npm run test:ui -- tests/ui/xmind_structure_execution.spec.js --workers=1`：使用本地静态页及 API mock 验证执行页 XMind 执行模式、五种右键结果、分叉批量执行、末端图标结果标签、左右分支/折叠汇总/原始字体和分支配色保留、结果切换布局稳定、列表勾选隔离、复用子项切换及缺失/移除子项隔离、固定统计面板、结果标题逐条循环定位/自动展开/复用子项隔离/重复结构计数/结果变化后定位/键盘操作、专注区用例切换与列表同步/执行模式保留/子项隔离、专注区名称与条数单行/搜索框左侧展开收起/状态和滚动位置保留、长列表滚动和窄屏布局、编辑草稿保护、刷新恢复、主题/全屏、结果右键多链接草稿/打开/校验/数量气泡/取消、复用子项链接与列表展开区同步/添加测试项左侧缺陷链接按钮/子项选择与下方链接展示/外部链接按钮联动实际结果展开收起与批量选择/主行高度保持/通用链接隔离、重复结构与折叠结果选择具体用例、过期目标保护，以及既有 PATCH 合并保存/失败重试；不连接正式数据库或真实模型。
- `node tests/node/xmind_case_dedupe_core.test.js`、`node tests/node/xmind_dedupe_batch_core.test.js`、`node tests/node/case_page_ai_dedupe.test.js`：验证 AI 去重稳定 ID、删除与保留关系、跨批引用、合法删空和异常结果保护。`npm run test:ui -- tests/ui/xmind_casegen_flow.spec.js tests/ui/case_library_ai_gen.spec.js tests/ui/tempexec_ai_gen.spec.js --grep '去重|生成用例后可勾选|追加生成用例后显示' --workers=1`：本地 API/模型 mock 验证 XMind、用例库和执行页的回写、失败保留与警告统计，不连接正式数据库或真实模型。
- `node tests/node/xmind_coverage_supplement_core.test.js`：验证需求覆盖补充的分类标记拼接、重复段落定位、已有用例携带和原文保护。`npm run test:ui -- tests/ui/xmind_coverage_supplement.spec.js --workers=1`：使用本地 API/模型 mock 验证待补充标记及批量撤回、刷新恢复、确认/取消、现有及新模块追加、关闭界面后自动重分析、累计“后补充”标识、固定操作区布局，以及对应用例删除确认、连续删除、基线用例隔离和撤销，不连接正式数据库或真实模型。
- `npm run test:ui -- tests/ui/xmind_coverage_supplement.spec.js --grep '需求覆盖滚轮交互' --workers=1`：使用本地 API/模型 mock 验证原文与对应用例独立滚轮滚动、顶底边界不穿透、固定操作区、键盘及触摸事件放行、关闭重开和背景滚动锁，不连接正式数据库或真实模型。
- `npm run test:ui -- tests/ui/xlsx_requirement_core.spec.js tests/ui/xmind_casegen_flow.spec.js --grep 'Excel|xls' --workers=1`：使用合成 OOXML 和本地 API/模型 mock 验证 XMind 需求 Excel（.xlsx）的多工作表与行列阅读顺序、富文本/合并/数值格式、配图锚点与发送、文件选择/拖拽、格式错误保护和异步导入隔离，不连接真实模型或正式数据库。
- `npm run test:ui -- tests/ui/requirement_media_store.spec.js --workers=1`：验证需求图片通过浏览器 IndexedDB 保存、跨页/刷新后按引用恢复、按当前账号隔离、未引用缓存回收及缓存不可用提示；上述 Excel 回归命令另覆盖刷新/跨页切换模型后的图片恢复和旧缓存失效提示，不连接真实模型或正式数据库。
- `npm run test:ui -- tests/ui/xmind_casegen_flow.spec.js --grep '关闭最后一个已生成的文档页签' --workers=1`：使用本地 API/模型 mock 验证关闭最后一个已生成的文档页签后，收起重开、切页返回及刷新均保持无页签空态，并保留同页旧流程缓存；不连接正式数据库或真实模型。
- `npm run test:ui -- tests/ui/workflow_cache_recovery.spec.js tests/ui/xmind_casegen_flow.spec.js --grep '有效大文档生成快照|删光旧页签后新建并正常生成|异常过大的本地生成快照|生成快照超限时' --workers=1`：使用本地 API/模型 mock 验证删光后新建生成的页签及用例跨页、刷新保留，有效大快照不因超过 150 万字符被清空，损坏超大缓存仍正常清理；不连接正式数据库或真实模型。
- `npm run test:ui -- tests/ui/models_vision_support.spec.js tests/ui/model_vision_probe.spec.js tests/ui/xmind_casegen_flow.spec.js --grep '视觉|无配图' --workers=1`：使用本地 API/模型 mock 验证每个模型的视觉支持选择与持久化、实际图片识别验证、模型拒绝或忽略图片、错误分类和取消，以及生成前弹窗中止/无视觉继续、图片不参与识别提示和纯文本跳过验证；不连接真实模型或正式数据库。
- `python3 -m unittest discover -s tests/python -p test_model_gateway.py`：验证模型网关的非流式连接关闭、SSE 分块读取、仅 packycode 类型启用最小请求、其他类型协议不变（仅使用本地模拟服务，不连接模型供应商或数据库）。
- `python3 -m unittest discover -s tests/python -p 'test_*code*.py'`：验证 Packycode 代理完成判定与重启后禁止重复请求（本地模拟服务、数据库会话 mock）。
- `npm run test:ui -- tests/ui/packycode.spec.js`：验证 Packycode 配置、文本/双图协议和单次/分批生成不自动重试。
- `npm run test:ui -- tests/ui/tempexec_reuse_applicability.spec.js`：验证执行页预设方式选择、批量应用与手工结果接管。
- `npm run test:ui -- tests/ui/tempexec_reuse_pending_badge.spec.js tests/ui/tempexec_reuse_status_no_jitter.spec.js`：使用本地 API mock 验证复用未执行提示、未执行/失败重叠命中、全部有效子项通过、筛选计数与列表一致、人工结果更新和 DOM 稳定，不连接正式库。
- `API_BASE_URL=http://127.0.0.1:8080 npm run test:api -- tests/api/exec_reuse_applicability.spec.js`：验证适用性批量保存与失败原子性（后端必须使用测试库启动）。
- 数据库（本地）：后端默认使用 `data/app.db`（正式）。任何测试/造数必须使用测试库（如 `data/apitest.db`），启动示例：`APP_DB_FILE=apitest.db uvicorn backend.main:app --reload --host 0.0.0.0 --port 8080`。
- 数据库备份：后端启动后自动维护当前库同目录下 `backups/<完整库文件名>/short.db`（24 小时）及 `long.db`（7 天），各保留一份；初始化缺失备份、停机到期补做、失败保留旧快照。测试应使用临时目录并连同备份目录清理，禁止读取或覆盖正式库及其备份。
- `.venv/bin/python -m unittest discover -s tests/python -p test_database_backup.py -v`：临时 SQLite 测试库验证短/长轮换、WAL 一致性、原子替换失败、重启续算、多进程锁、异常重试、启停及静态访问隔离。
- 若需要 GUI 预览，也可使用 `npx serve` 等静态服务器；新增工具务必在此文件补充说明。

## 代码风格与命名约定
- JavaScript 必须兼容 ES2019：禁用可选链、空值合并、逻辑赋值等新语法，统一使用显式判空。
- HTML/CSS 采用 2 空格缩进，JS 语句以分号结尾；DOM ID、函数名使用 lowerCamelCase。
- 复杂函数可在前一行加一句简短中文注释，说明用途；外部库需本地 vendoring，不默认引入 npm。

## 测试指引
- 当前无自动化测试；每次修改需手工走完核心流程，并在 Chrome/Safari 中验证拖拽、剪贴板、文件保存。
- 提交脚本前执行语法检查，必要时记录关键交互的控制台输出或截图。
- 若增补自动化测试（如 Playwright），统一放入 `tests/` 目录并在此文档新增命令说明。

## 提交与合并规范
- Commit message 采用祈使句，总结核心改动，如 “Fix legacy browser syntax errors”、“Add case-generation hints”；若关联任务单，请在尾部追加 `(#123)`。
- Pull Request 需包含：改动摘要、验证步骤（命令输出或界面截图）、潜在风险与跨浏览器注意事项；若引入新资源/配置，写明部署影响。
- 在评审描述中强调是否需要重新下载静态资源或清理浏览器缓存，方便使用者快速复现。

## MCP 与知识库权限验证
- `.venv\Scripts\python.exe scripts/knowledge_topics_tool.py build F:\share\sk [--dry-run]`：从完整 Markdown 构建派生主题索引并更新知识库清单，不改原始资料；Wiki 同步后需重新构建，部署方式见 `KNOWLEDGE_BASE_GUIDE.md`。macOS/Linux 使用 `.venv/bin/python`。
- `.venv\Scripts\python.exe -m unittest discover -s tests/python -p "test_knowledge_topics*.py" -v`、`node tests/node/knowledge_topics_pipeline.test.js`、`npm run test:ui -- tests/ui/xmind_knowledge_base.spec.js --workers=1`：验证主题完整性、脚注/数值与冲突保留、版本和权限隔离、AI 主题选择及整主题预算、生成注入和缓存失效；仅使用临时文件/本地 HTTP/API 与模型 mock，不连接正式数据库或真实模型。
- `npm run test:ui -- tests/ui/models_settings.spec.js --grep '功能指派页只展示保留能力并使用最新基础文案'`：验证默认 XMind/用例库提示词包含人类风格、复杂度自检、按独立目标拆分及必要连续操作保留规则。
- `.venv/bin/python -m unittest discover -s tests/python -p test_case_similarity.py -v`：临时测试库验证 MCP 新增相似检查、对比后修改/新增/跳过、令牌与版本校验、权限隔离、并发幂等和混合写入回滚；不调用真实模型。
- `.venv/bin/python -m unittest discover -s tests/python -p test_execution_reuse.py -v`：临时测试库验证 MCP/HTTP 复用子项新增及“AI新增子项”独立标识、解锁方式配置、快速执行、人工结果保护、权限/只读、幂等并发/冲突及整体回滚，并与浏览器规则进行一致性比较（需 Node）。
- `.venv/bin/python -m unittest discover -s tests/python -p test_execution_evidence.py -v`：临时测试库验证 MCP 失败凭证、关键截图裁剪、无图原因、复用子项隔离、人工改通过保留、归档恢复、权限、幂等并发和事务回滚；需安装最新后端依赖（Pillow），不连接正式库。
- `.venv\Scripts\python.exe -m unittest discover -s tests/python -p test_execution_defect_links.py -v`：临时测试库验证 MCP 缺陷链接参数、单独补链、随执行结果写入、旧字段兼容、替换与清空、主行和复用子项隔离、权限、回读、冲突、审计及回滚，不连接正式库。
- `.venv\Scripts\python.exe -m unittest discover -s tests/python -p "test_ai_execution*.py" -v`、`npm run test:ui -- tests/ui/test_ai_execution_scope.spec.js --workers=1`：仅使用临时测试库和本地 API mock，验证“AI执行”的人员/版本/执行集/复用子项隔离、内容来源传播、人工编辑保护、归档恢复及旧误标迁移；迁移只依据当前条目的实际 MCP 变更证据，不修改执行结果或凭证。
- `npm run test:ui -- tests/ui/case_library_edit_focus.spec.js tests/ui/tempexec_edit_defer_save.spec.js tests/ui/tempexec_reuse_align.spec.js tests/ui/tempexec_view_empty.spec.js`：验证用例库不展示“AI操作”列、编辑焦点与优先级保存，以及执行页 AI 标识空值/多标识、人工编辑后保留、列顺序、复用对齐和执行空态，使用本地 API mock。
- `.venv/bin/python -m unittest discover -s tests/python -p test_operation_query.py -v`：临时测试库验证操作记录筛选、游标快照、大详情分段、SQL 贡献汇总、HTTP/MCP 管理员权限和索引。
- `npm run test:ui -- tests/ui/ops_log.spec.js tests/ui/ops_log_drawer_restore.spec.js tests/ui/ops_log_exec_case_run.spec.js tests/ui/ops_activity.spec.js tests/ui/ops_contribution.spec.js tests/ui/ops_exec_contribution.spec.js --workers=1`：操作记录分页、详情、恢复与统计图回归；需先安装后端依赖到 `.venv`，UI 夹具调用内存 SQLite 查询适配器，不连接正式库。
- `.venv/bin/python -m unittest discover -s tests/python -p test_mcp_service.py -v`：自动创建临时测试库并启动独立后端，覆盖 MCP 握手、人工编写风格上下文、用例字段协议兼容、工具链路、凭据撤销、权限实时变化、知识库跨项目隔离、幂等重试、并发冲突及事务回滚。测试结束自动清理，不使用正式数据库。
- `API_BASE_URL=http://127.0.0.1:8080 npm run test:api -- tests/api/knowledge_base.spec.js`：知识库 API 回归，先以测试库启动；测试会先为来源登记项目授权。
- MCP 地址为 `/mcp`，部署与 Codex App/CLI 接入见 `MCP_GUIDE.md`。个人凭据与项目知识库登记在“设置 → AI 与知识库”管理。
- 公开静态文件采用白名单。新增网页资源目录时需同步检查允许范围，禁止公开数据库、后端配置、隐藏文件或凭据。
- `.venv\Scripts\python.exe -m unittest discover -s tests/python -p test_static_files.py -v`（Windows；macOS/Linux 使用 `.venv/bin/python`）：不连接数据库，以临时文件验证静态 ASGI 请求、Windows/POSIX 路径兼容、页面资源正常加载及私有文件/路径穿越隔离。
