# 模型下载与 LoRA 提取

## 模型下载

[扫描](../web/js/models/scan.js) 使用宿主已确认的缺失项，目录优先用官方分类，缺失时按明确的输入字段补全或手选。手选后再次核对本地文件。[下载控制](../web/js/models/download.js) 在切图或卸载时终止旧请求与轮询；[视图](../web/js/models/view.js) 仅向已匹配的条目提供下载按钮。

[模型路由](../backend/model_routes.py) 统一 POST `/yxnode/models/`，模型键为 `{category, path}`。`category` 是 ComfyUI 模型类型，`path` 是含后缀的相对路径。

| 操作 | 请求 | 返回 |
|---|---|---|
| scan | `{items}`，每项带可选工作流链接 `hint`，类型可为空 | `{directories, items}`，各类型的已注册目录和缺失、未分类、无效路径或正在下载的项 |
| lookup | 模型键和可选 `hint` | `{state, url?, source?}`，工作流 → Manager 清单 → 部分类型的归档匹配 |
| download | `{items}`，每项附 `url`、可选 `root` | `{items}`，按输入顺序返回任务或错误 |
| status | `{items}`，每项为模型键 | `{items}`，按输入顺序返回状态和进度 |

只接受同名的 HF 文件并重建镜像地址。`root` 必须属于该类型。带 `.aria2` 旁文件不算完成；下载器失联不重复提交。验证：`python scripts/check.py model`。

## LoRA 提取与保留的下载源码

侧边栏和包入口不再挂载旧 LoRA 下载页及其路由。以下旧下载约定仅适用于保留的模块测试。

### 工作流与页面

- [扫描](../web/js/lora/scan.js)：下载需要缺失文件的相对路径（含后缀），覆盖子图和堆栈，反斜杠统一为 /。本地检查按路径，归档查询只按文件名。不要用提取结果替代下载扫描。
- [下载页](../web/js/lora/view.js) → [下载控制](../web/js/lora/download.js)：扫描后并发查找，任务按 path 合并。查到后每行显示归档页链接（取 source）和 HF 镜像链接。失效的请求不得覆盖新图；卸载停止轮询，切换工作流清空旧结果。完成后刷新模型列表。
- [提取页](../web/js/lora/extract.js) → [collectLoras 和 addLoader](../web/js/lora/loaders.js)：官方、rgthree Power、LoRA Manager → Manager 行数据。优先当前控件；忽略禁用、旁路、动态连线、关闭条目和全零权重。同名保留首项并报告权重冲突。只新增主图节点，不自动连线或移除原节点。

### 旧 LoRA API

[注册入口](../backend/lora_routes.py)；下表路径统一加 `/yxnode/loras/`，请求体是 JSON 对象，names 为路径数组。

| 方法 | 输入 | 成功响应 |
|---|---|---|
| GET / POST settings | 无 / {directory} | {directories, directory}，无根目录时 directory 可为空 |
| POST scan | {names} | {items: [{path, name, state: pending}]}，仅缺失或进行中的项 |
| POST lookup | {name} | {path, state, url?, source?, task}，task 可能为空 |
| POST download | {names, directory?} | {items}，逐项返回任务或错误，不接受客户端指定下载 URL |
| POST status | {names} | {items}，没有任务的路径会省略 |

- [storage](../backend/lora_storage.py)：仅允许 ComfyUI 已注册的 loras 根目录；拒绝越界路径，带 .aria2 旁文件视为未完成。根目录 config.json 的 lora_download_directory 无效时回退首项，写入时保留其余字段。
- [Search.lookup](../backend/lora_search.py)：完整文件名、类型 LORA/LOCON、同名 HF 地址才返回 ready 并生成镜像地址；其余为 not_found 或 no_huggingface。按文件名合并并发查询，缓存 15 分钟，失败不缓存。
- [Downloads.submit / status](../backend/lora_tasks.py)：以相对路径去重，FluxDown JSON-RPC 地址可由 FLUXDOWN_RPC 设置。任务含 path / gid / state，进度 completed / total / speed。waiting、active、paused 持续跟踪；unavailable 表示暂时读不到状态，不重复提交；error、removed 可重试；complete 要有本地文件。

验证：`python scripts/check.py lora`。修改 JSON 字段时同时检查前端请求、后端路由和两端测试。
