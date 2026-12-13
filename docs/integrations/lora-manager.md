# ComfyUI-Lora-Manager 集成卡片

本页记录 YXNode 模型下载扫描所依赖的窄接口，帮助快速定位证据；它不是 LoRA Manager 的完整说明，也不保证其他安装版本具有相同行为。

## 本地组件位置与证据快照

本次核验的本机副本：

```text
D:\AI\ComfyUI\custom_nodes\ComfyUI-Lora-Manager
```

本地 Git 提交：`942567968dc25ef03c4a0f50419014c71edb6c44`；关键源码和样本文件无本地改动。核验日期：2026-12-13。该位置和提交仅描述本次检查的副本；开发任务必须先定位其目标运行环境中的真实安装，不能因这里有记录就跳过检查。

需要理解节点数据时，优先读这两个最小入口：

- `py/nodes/lora_loader.py`：节点类型 `Lora Loader (LoraManager)`、`loras` 输入，以及 `_collect_widget_entries` 使用行的 `active`、`name` 字段。
- `example_workflows/Lora_Manager_Basic.json`：节点保存数据的工作流样本。

不要先读整个仓库、README 或管理器 UI。若目标副本版本不同，重新核对这两个文件及注册映射；只有它们无法解释项目依赖时再扩查。

## YXNode 当前依赖的行为

- [模型扫描](../../web/js/models/scan.js)只补扫类型为 `Lora Loader (LoraManager)` 的节点，不代表支持 Manager 中所有节点或管理器所有 LoRA 列表。
- 读取启用行的 `name`；忽略 inactive/bypass 节点、关闭行、非字符串名称，以及通过 `loras` 连线提供的动态 stack。主图和可达子图都会扫描。优先读取当前控件，其次读取序列化值。
- 名称会规范化路径分隔符。没有文件后缀的名称以 `managerName: true` 进入 `loras` 查询；只有唯一匹配时才自动解析，歧义不猜。下载使用查询返回的带后缀路径。
- 这些是**模型下载扫描**的规则，不应推导为 LoRA 提取功能或 Manager 其他节点的支持规则。

实现和回归证据：[scan.js](../../web/js/models/scan.js)、[模型下载测试](../../tests/js/model-download.test.js)，运行 `python scripts/check.py model`。

## 维护条件

当扫描范围、依赖字段或后缀解析行为改变时，先按本地优先流程核对目标安装，更新本页的依赖事实与快照，再同步索引、代码和测试。若目标安装与这里记录的提交不同，以本次核对的目标版本为准，并说明版本差异；不需要因上游每次提交而更新本卡片。
