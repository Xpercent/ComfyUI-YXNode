# 任务索引

路径相对仓库根目录。先看对应专题，再打开目标文件与同名测试。最后一列是 `python scripts/check.py` 的参数。

| 任务 | 专题 | 实现入口 | 验证 |
|---|---|---|---|
| 新增节点、注册、分类 | [节点](nodes.md) | `registration.py`、`yx_nodes/` | nodes |
| UNet / Checkpoint 加载、模型列表 | [节点](nodes.md) | `yx_nodes/mixed_loader.py` | nodes |
| CLIP 编码、负向零化 | [节点](nodes.md) | `yx_nodes/clip_text_encode.py` | nodes |
| 多字符串拼接 | [节点](nodes.md) | `yx_nodes/join_string_multiple.py`、`web/js/join_string_multiple.js` | nodes |
| 正则提取 | [节点](nodes.md) | `yx_nodes/string_regex_extract.py` | nodes |
| Markdown 备注 | [节点](nodes.md) | `yx_nodes/string_markdown_note.py`、`web/js/string_markdown_note.js` | nodes |
| 图片上传、保存、预览恢复 | [节点](nodes.md) | `yx_nodes/load_save_image.py`、`web/js/load_save_image.js` | nodes |
| 页面导航、控件、样式、宿主回调 | [宿主](comfyui.md) | `web/js/sidebar.js`、`web/js/dom.js`、`web/css/sidebar.css` | js |
| 缺失模型检测、下载 UI、轮询 | [模型](lora.md) | `web/js/models/scan.js`、`web/js/models/view.js`、`web/js/models/download.js` | model |
| LoRA Manager 漏扫、无后缀名称 | [模型](lora.md)、[本地定位](comfyui.md#本地定位) | `web/js/models/scan.js`、`tests/js/model-download.test.js`、`tests/python/test_model_download.py` | model |
| 模型目录、来源、下载与路由 | [模型](lora.md) | `backend/model_storage.py`、`backend/model_search.py`、`backend/model_tasks.py`、`backend/model_routes.py` | model |
| LoRA 提取 | [LoRA](lora.md) | `web/js/lora/loaders.js`、`web/js/lora/extract.js` | lora |
| 通用下载、FluxDown RPC、进度 | [架构](architecture.md) | `backend/download.py` | python |
| 缺失节点、匹配与排序 | [修复](repair.md) | `web/js/repair/scan.js`、`web/js/repair/match.js` | repair |
| 修复副本、端口与连线 | [修复](repair.md) | `web/js/repair/replace.js`、`web/js/repair/view.js` | repair |
| 部署文件范围 | [宿主](comfyui.md) | `install.bat`、`scripts/install.py`、`tests/python/test_install.py` | python |
| 测试入口、文档一致性 | [测试](testing.md) | `scripts/check.py`、`scripts/check_docs.py` | all |

[依赖方向](architecture.md) · [用户功能与安装](../README.md) · [开发规范](../AGENTS.md)

用例：`tests/python/` 下 test_功能名开头；`tests/js/` 下功能名开头。节点与侧边栏入口测试归 nodes；安装测试归 python。
