# ComfyUI-YXNode

ComfyUI 自定义节点包，提供模型加载、图像加载/保存、正负向文本编码，以及缺失节点工作流修复建议。

## 功能

### UNet / Checkpoint 混合加载器

根据 `mode` 在两种加载路径间切换：

- **UNet 模式**：分别加载独立 UNet、CLIP 和 VAE。
- **Checkpoint 模式**：加载 checkpoint 并输出 MODEL、CLIP、VAE。

### Load Save Image

- 优先使用连接到 `image` 的图像；未连接时使用 `load_image` 选择的图像。
- 保存图像，输出图像和实际保存路径。
- 两种图像来源都没有时，不执行依赖图像的分支。

### CLIP 正向/负向文本编码

一次输入正向和负向提示词，输出两路 CONDITIONING。启用条件零化时，以正向条件生成零化后的负向条件，不编码负向文本。

### 缺失节点替换

从左侧菜单打开 **YXNode → 缺失节点替换**，查看当前工作流（包括子图）中的缺失节点和悬空端口引用。加载有问题的工作流时，也可从提醒直接打开此页。面板提供：

- **按名称初筛** / **按接口初筛**，用于切换缺失节点候选池。
- 候选节点的名称相似度、接口匹配度及可能断开的连线数量。
- 用户选择替代节点后，在修复副本中应用替换，原工作流不直接修改。
- 在副本中清理悬空端口引用。

接口初筛根据节点注册信息的接口元数据构建候选；如果缺少接口信息或没有匹配候选，可切换到名称初筛。此功能只处理缺失节点和悬空端口引用，不扫描或修复缺失模型文件。

### 缺失 LoRA 下载

从左侧菜单打开 **YXNode → LoRA 下载**，点击 **扫描当前工作流**。扫描包含子图和 LoRA 堆栈控件，按工作流中的相对路径检查本地文件。

- 查询时去掉目录前缀，在 `civitaiarchive.com` 按完整文件名精确匹配。
- 只有同名 Hugging Face 文件提供下载链接，链接自动转换为 `https://hf-mirror.net/.../resolve/...?download=true`。
- 每项右侧可单独下载，顶部 **全部下载** 提交所有可下载项。没有 Hugging Face 镜像、未找到和查询失败的项目显示在底部。
- 通过 FluxDown 的 aria2 JSON-RPC 下载，显示排队、进度和失败原因。**下载目录**仅列出 ComfyUI 已注册的 LoRA 目录，默认使用第一个；文件保留工作流中的相对子目录。所选目录保存在节点根目录的 `config.json`，不写入工作流或 ComfyUI 全局配置。

使用前启动 FluxDown，在 **设置 → API 服务** 开启 **aria2 RPC 兼容**。默认 RPC 地址为 `http://127.0.0.1:17800/jsonrpc`，可在启动 ComfyUI 前用环境变量 `FLUXDOWN_RPC` 覆盖。下载完成后面板会刷新节点模型列表。

### LoRA 提取

从左侧菜单打开 **YXNode → LoRA 提取**，点击 **提取并添加 LoRA 加载器**。从当前画布（含启用的子图）读取 LoRA Manager、rgthree Power LoRA Loader 和官方 LoRA 加载器的配置，包括尚未保存的修改。禁用和旁路节点、未启用的条目，以及由连线提供的动态 LoRA 参数不会提取。

同名 LoRA 只写入一次；权重不同则保留首次遇到的配置并提示。需要安装 LoRA Manager。新加载器添加到主画布，不自动连线，也不删除或修改原有的节点和连线。

## 安装

将仓库目录放入 ComfyUI 的 `custom_nodes` 目录，例如：

```text
ComfyUI/custom_nodes/ComfyUI-YXNode
```

重启 ComfyUI。

Windows 下 `install.bat` 调用 Python 3.10+ 安装到 `D:\AI\ComfyUI\custom_nodes\ComfyUI-YXNode`。只复制运行文件并清理旧版前端入口，保留目标目录的 config.json，不覆盖 Git 仓库。其他路径可执行 `python scripts/install.py "路径/custom_nodes/ComfyUI-YXNode"`。不要同时安装两份插件。

开发入口：[任务索引](docs/INDEX.md) · [无浏览器验证](docs/testing.md)。

## 节点分类

节点类别为 `YXNode`，在 ComfyUI 节点菜单中位于 **COMFY 节点 → YXNode**。
