# AGENTS.md

## 项目结构

- 本仓库是 ComfyUI 自定义节点包。`__init__.py` 只导出 `NODE_CLASS_MAPPINGS` 和 `NODE_DISPLAY_NAME_MAPPINGS`，不写节点实现。
- 新节点放在独立的 Python 模块中；在 `registration.py` 中集中注册节点类和显示名称。避免随意改动既有节点 ID、输入名、输入顺序和输出类型，以免旧工作流失效。
- YXNode 节点应出现在「COMFY 节点 → YXNode」。使用 `CATEGORY = "YXNode"` 和 `ESSENTIALS_CATEGORY = "YXNode"`；在当前前端仅设置 `CATEGORY` 不会把节点移出「扩展」分组。不要伪装成内置节点或修改 ComfyUI 安装目录来实现分类。

## ComfyUI 兼容性

- 本机官方实现参考：`D:\AI\ComfyUI-aki-v3.2\ComfyUI`。涉及节点参数、模型列表或加载行为时，先核对该版本的 `nodes.py`，尽量直接复用官方加载器。不要把本机绝对路径写进节点运行代码。
- 混合加载器的控件顺序为 `unet`、`clip`、`vae`、`type`、`checkpoint`、`mode`；`type` 与官方 `CLIPLoader` 保持一致。UNet 模式只加载独立的 UNet、CLIP 和 VAE；Checkpoint 模式只加载 checkpoint。输出类型依次为 `MODEL`、`CLIP`、`VAE`。

## 验证与提交

- 修改后至少检查 Python 语法、包导入和节点注册。涉及加载行为时，分别验证两个模式及其输出；可用模拟加载器检查分支，没有用真实模型验证时应明确说明。涉及菜单分类时，检查本机 ComfyUI 前端的分组行为。
- 不提交模型权重、本机配置、虚拟环境或 Python 缓存。
