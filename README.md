# ComfyUI-YXNode

ComfyUI 自定义节点包，提供模型加载、图像加载/保存、多字符串拼接、正则提取、Markdown 备注、正负向文本编码，以及缺失节点工作流修复建议。

## 功能

### UNet / Checkpoint 混合加载器

根据 `mode` 在两种加载路径间切换：

- **UNet 模式**：分别加载独立 UNet、CLIP 和 VAE。
- **Checkpoint 模式**：加载 checkpoint 并输出 MODEL、CLIP、VAE。

### Load Save Image

- `image` 有连线时保存连接图像，并输出图像和实际保存路径。
- `image` 未连线时，加载 `load_image` 选择的图像并输出原文件路径，不重复另存。
- 两种来源都没有时，不执行依赖图像的分支。

### Join String Multiple

- `string_count` 控制 2–20 个 `STRING` 输入端口。
- 输入端口可留空；已连接的字符串按端口编号顺序用 `delimiter` 拼接。
- 输出一个 `STRING`。

### String Regex Extract

- 输入口 `string` 只接受连线，`regex` 填完整的 Python 正则。
- 提取全部匹配，多个匹配按换行拼接；没有匹配时输出空字符串。

### String Markdown Note

- `string` 入口可以不连：未连接时在节点里直接写 markdown，连接时显示上游输出。
- 节点没有输出端口，每次执行都会把文本回传并刷新显示。

### CLIP 正向/负向文本编码

一次输入正向和负向提示词，输出两路 CONDITIONING。启用条件零化时，以正向条件生成零化后的负向条件，不编码负向文本。

### 缺失节点替换

从左侧菜单打开 **YXNode → 缺失节点替换**，查看当前工作流（包括子图）中的缺失节点和悬空端口引用。加载有问题的工作流时，也可从提醒直接打开此页。面板提供：

- **按名称初筛** / **按接口初筛**，用于切换缺失节点候选池。
- 候选节点的名称相似度、接口匹配度及可能断开的连线数量。
- 用户选择替代节点后，在修复副本中应用替换，原工作流不直接修改。
- 在副本中清理悬空端口引用。

接口初筛根据节点注册信息的接口元数据构建候选；如果缺少接口信息或没有匹配候选，可切换到名称初筛。此功能只处理缺失节点和悬空端口引用，不扫描或修复缺失模型文件。

### 模型下载

打开 **YXNode → 模型下载 → 扫描当前工作流**。使用 ComfyUI「工作流总览 → 问题」的缺失模型检测，需当前前端提供 `app.refreshMissingModels()`；另补扫已启用的 Lora Manager 条目。其他未被官方识别的自定义堆栈不在扫描范围内。

- 支持 diffusion_models、checkpoints、text_encoders、vae、loras、upscale_models、controlnet、clip_vision 等。未知类型也会立即查找链接，但下载按钮不可用，**全部下载** 会跳过它。选择类型后先核对本地文件，来源类型不匹配时重新查询。
- 优先用工作流的同名 Hugging Face 文件，再查 ComfyUI-Manager 模型清单；部分类型还会查 CivArchive。只有能匹配的文件提供 HF 镜像链接；没有链接的条目仍会列出。请核对来源，仅下载可信模型。
- 在 **默认目录** 中为每种模型选择 ComfyUI 已注册的下载目录，修改自动保存到插件根目录 `config.json` 的 `model_download_directories`。未设置或原目录失效时使用该类型第一个注册目录。旧的 `lora_download_directory` 不再读取，请在这里重新选择 `loras`。
- 单行目录选择只覆盖本次下载，不修改默认值。单独下载和 **全部下载** 都保留工作流中的相对子目录；切换工作流不会取消已提交给下载器的任务。

使用前启动 FluxDown，在 **设置 → API 服务** 开启 **aria2 RPC 兼容**。默认 RPC 地址为 `http://127.0.0.1:17800/jsonrpc`，可在启动 ComfyUI 前用环境变量 `FLUXDOWN_RPC` 覆盖。下载完成后面板会刷新节点模型列表和缺失模型检测。

### LoRA 提取

从左侧菜单打开 **YXNode → LoRA 提取**，点击 **提取并添加 LoRA 加载器**。从当前画布（含启用的子图）读取 LoRA Manager、rgthree Power LoRA Loader 和官方 LoRA 加载器的配置，包括尚未保存的修改。禁用和旁路节点、未启用的条目，以及由连线提供的动态 LoRA 参数不会提取。

同名 LoRA 只写入一次；权重不同则保留首次遇到的配置并提示。需要安装 LoRA Manager。新加载器添加到主画布，不自动连线，也不删除或修改原有的节点和连线。

## 安装

将仓库目录放入 ComfyUI 的 `custom_nodes` 目录，例如：

```text
ComfyUI/custom_nodes/ComfyUI-YXNode
```

重启 ComfyUI。

Windows 下 `install.bat` 调用 Python 3.10+ 安装到 `D:\AI\ComfyUI\custom_nodes\ComfyUI-YXNode`。只复制运行文件并清理旧版前端入口和旧 LoRA 下载模块，保留目标目录的 config.json，不覆盖 Git 仓库。其他路径可执行 `python scripts/install.py "路径/custom_nodes/ComfyUI-YXNode"`。不要同时安装两份插件。

开发入口：[任务索引](docs/INDEX.md) · [无浏览器验证](docs/development/testing.md)。

## 节点分类

节点类别为 `YXNode`，在 ComfyUI 节点菜单中位于 **COMFY 节点 → YXNode**。
