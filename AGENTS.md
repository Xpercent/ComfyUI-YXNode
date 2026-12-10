# AGENTS.md

## 项目结构

- 本仓库是 ComfyUI 自定义节点包。`__init__.py` 导出 `NODE_CLASS_MAPPINGS`、`NODE_DISPLAY_NAME_MAPPINGS` 和 `WEB_DIRECTORY = "./web"`，节点实现在独立的 Python 模块中。
- 在 `registration.py` 中集中注册节点类和显示名称。保持既有节点 ID、输入名、输入顺序和输出类型兼容旧工作流。
- YXNode 节点应出现在「COMFY 节点 → YXNode」。使用 `CATEGORY = "YXNode"` 和 `ESSENTIALS_CATEGORY = "YXNode"`；在当前前端仅设置 `CATEGORY` 不会把节点移出「扩展」分组。不要伪装成内置节点或修改 ComfyUI 安装目录来实现分类。
- 前端扩展放在 `web/js/`，用 `app.registerExtension` 注册，并按节点 ID 限定作用范围。覆盖节点生命周期回调时保留原回调。

## ComfyUI 兼容性

- 本机官方实现可参考 `D:\AI\ComfyUI-aki-v3.2\ComfyUI`。涉及节点参数、模型列表、条件处理或图像保存时，先核对该版本的 `nodes.py`，优先复用官方节点。节点运行时通过 `folder_paths` 获取目录，本机绝对路径仅用于查阅官方实现或配置安装脚本。
- 混合加载器的控件顺序为 `unet`、`clip`、`vae`、`type`、`checkpoint`、`mode`。`type` 与官方 `CLIPLoader` 保持一致。UNet 模式只加载独立的 UNet、CLIP 和 VAE，Checkpoint 模式只加载 checkpoint。输出类型依次为 `MODEL`、`CLIP`、`VAE`。
- `CLIPTextEncodePositiveNegative` 接收 `clip`，控件依次为正向提示词、负向提示词和条件零化开关，输出 `positive`、`negative` 两个 `CONDITIONING`。默认通过官方 `CLIPTextEncode` 分别编码两段提示词。开启零化后跳过负向文本编码，将正向条件交给 `ConditioningZeroOut` 生成 `negative`，同时保留原始 `positive`。
- `LoadSaveImage` 保留“选择文件上传”按钮并隐藏文件选择框，上传文件引用通过隐藏的 `load_image` 控件保存。优先使用已连接的 `image`，否则加载上传文件，两者都为空时静默跳过保存和依赖输出的分支。节点通过官方 `LoadImage` 加载、`SaveImage` 保存并输出实际路径。复制节点和重新加载工作流时恢复原生预览。

## 本机安装

- `install.bat` 将项目复制到 `D:\AI\ComfyUI\custom_nodes\ComfyUI-YXNode`，运行时会替换整个目标目录，并从副本中移除 `.git`、`__pycache__` 和 `output` 目录。`DEST` 是部署目标，上文的 ComfyUI 路径用于核对官方实现。

## 验证与提交

- 修改 Python 节点后至少检查语法、包导入和节点注册。涉及混合加载或条件零化时分别验证两种模式及其输出，可用模拟对象检查分支，并说明是否使用了真实模型。
- 涉及菜单分类时，检查本机 ComfyUI 前端的分组行为。修改图像保存或预览时，验证两种图像来源、实际保存路径，以及复制节点和重新加载工作流后的预览恢复。
- 不提交模型权重、本机配置、虚拟环境或 Python 缓存。
