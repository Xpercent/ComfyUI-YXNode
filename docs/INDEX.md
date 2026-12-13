# 开发任务索引

从任务找到实现、调用方、测试和对应的检查命令。外部依赖任务先看[本地优先定位](integrations/comfyui.md#本地优先定位)，不要从上游仓库猜目标环境。

## 按任务定位

| 任务 | 专题 / 外部接口 | 实现入口与测试 | 检查 |
|---|---|---|---|
| 新增节点、注册、分类 | [节点](features/nodes.md)、[宿主](integrations/comfyui.md) | `registration.py`、`yx_nodes/`、`tests/python/test_nodes.py` | nodes |
| UNet / Checkpoint 加载、模型列表 | [节点](features/nodes.md) | `yx_nodes/mixed_loader.py`、`tests/python/test_nodes.py` | nodes |
| CLIP 编码、负向零化 | [节点](features/nodes.md) | `yx_nodes/clip_text_encode.py`、`tests/python/test_nodes.py` | nodes |
| 字符串拼接、正则、Markdown 备注 | [节点](features/nodes.md) | `yx_nodes/`、`web/js/join_string_multiple.js`、`web/js/string_markdown_note.js` | nodes |
| 图片上传、保存、预览恢复 | [节点](features/nodes.md)、[宿主](integrations/comfyui.md) | `yx_nodes/load_save_image.py`、`web/js/load_save_image.js` | nodes |
| 页面导航、控件、样式、宿主回调 | [宿主](integrations/comfyui.md) | `web/js/sidebar.js`、`web/js/dom.js`、`web/css/sidebar.css` | js |
| 缺失模型扫描与来源匹配 | [模型下载](features/lora.md)、[ComfyUI](integrations/comfyui.md)、[LoRA Manager 集成](integrations/lora-manager.md) | `web/js/models/scan.js`、`web/js/models/view.js`、`tests/js/model-download.test.js` | model |
| 模型目录、HTTP 路由与下载任务 | [模型下载](features/lora.md) | `backend/model_storage.py`、`backend/model_search.py`、`backend/model_tasks.py`、`backend/model_routes.py` | model |
| LoRA 提取与加载器创建 | [LoRA 提取](features/lora.md) | `web/js/lora/loaders.js`、`web/js/lora/extract.js` | lora |
| 通用下载、FluxDown RPC、进度 | [架构](development/architecture.md) | `backend/download.py` | python |
| 缺失节点识别、匹配与排序 | [修复](features/repair.md) | `web/js/repair/scan.js`、`web/js/repair/match.js` | repair |
| 修复副本、端口与连线 | [修复](features/repair.md) | `web/js/repair/replace.js`、`web/js/repair/view.js` | repair |
| 安装器部署范围 | [宿主](integrations/comfyui.md) | `install.bat`、`scripts/install.py`、`tests/python/test_install.py` | python |
| 文档、架构或约束是否过时 | [架构与取舍](development/architecture.md)、[开发规则](../AGENTS.md)、[文档检查](development/testing.md) | 先核对相关实现与测试；把已确认且可复用的事实更新到专题 | docs |

## 外部组件入口

| 组件 | 先读 | 本项目依赖点 |
|---|---|---|
| ComfyUI 宿主 | [本地优先定位与宿主行为](integrations/comfyui.md) | 节点注册、前端生命周期、缺失模型检测、安装范围 |
| ComfyUI-Lora-Manager | [本地集成卡片](integrations/lora-manager.md) | 工作流 LoRA 扫描；`web/js/models/scan.js` 与模型下载测试 |
| 其他第三方节点 / 插件 | [本地优先定位](integrations/comfyui.md#本地优先定位) | 先确认具体调用点和目标版本，再补充最窄必要资料 |

## 验证入口

- 测试范围、依赖和实机验证边界见[测试说明](development/testing.md)。
- 专题任务通常运行对应目标；文档变更运行 `python scripts/check.py docs`。
- Python 用例为 `tests/python/test_<功能>*.py`；JavaScript 用例为 `tests/js/<功能>*.test.js`。

索引只负责路由。实现细节以当前代码和测试为准；外部接口以本次核对的目标安装为准。若本表与仓库不一致，修正索引而不是绕过失效入口。
