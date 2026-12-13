# 模型下载与 LoRA 提取

## 模型下载

[扫描](../../web/js/models/scan.js) 使用宿主已确认的缺失项，并补扫明确支持的第三方节点。修改外部节点适配前先读[本地集成卡片](../integrations/lora-manager.md)，再按[本地优先定位](../integrations/comfyui.md#本地优先定位)核对当前机器的安装版本；卡片不是对其他版本的保证。

扫描在切图或卸载时终止旧请求与轮询；[视图](../../web/js/models/view.js) 仅向已匹配的条目提供下载按钮。

[模型路由](../../backend/model_routes.py) 统一 POST `/yxnode/models/`，模型键为 `{category, path}`。`category` 是 ComfyUI 模型类型，`path` 是含后缀的相对路径。仅 `scan` 和 `lookup` 接受 `category: "loras"` 且 `managerName: true` 的无后缀名称；匹配成功后用 `lookup` 返回的完整 `path` 下载。

| 操作 | 请求 | 返回 |
|---|---|---|
| scan | `{items}`，每项带可选工作流链接 `hint`，类型可为空 | `{directories, defaults, items}`，已注册目录、各类型默认目录和待处理项；空数组只读目录设置 |
| settings | `{category, root}` | `{directories, defaults}`，保存该类型的默认目录 |
| lookup | 模型键和可选 `hint`，类型可为空 | `{state, url?, source?, matchedCategory?}`，工作流 → Manager 清单 → 归档匹配 |
| download | `{items}`，每项附 `url`、可选 `root` | `{items}`，按输入顺序返回任务或错误 |
| status | `{items}`，每项为模型键 | `{items}`，按输入顺序返回状态和进度 |

未知类型按文件名查询，Manager 多类型同名时提示选择类型。查到链接不等于选定类型；单项与批量下载均要求明确类型。手选后复查本地文件，匹配类型冲突则重新查找。

只接受同名的 HF 文件并重建镜像地址。`root` 必须属于该类型。逐行指定优先于 `config.json` 的 `model_download_directories`，未配置或失效时回退该类型首项。带 `.aria2` 旁文件不算完成；下载器失联不重复提交。验证：`python scripts/check.py model`。

## LoRA 提取

[提取页](../../web/js/lora/extract.js) → [collectLoras 和 addLoader](../../web/js/lora/loaders.js)：官方、rgthree Power、LoRA Manager → Manager 行数据。优先当前控件；忽略禁用、旁路、动态连线、关闭条目和全零权重。同名保留首项并报告权重冲突。只新增主图节点，不自动连线或移除原节点。

LoRA 提取支持范围与模型下载扫描并不相同；改动某一项时分别检查其调用方和测试，不能从一种功能推断另一种也支持相同节点状态。

验证：`python scripts/check.py lora`。
