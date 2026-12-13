# 宿主与外部组件

涉及 ComfyUI 或第三方节点时，先确认实际运行的安装与版本。用户环境中的本地源码比未经核对的最新版上游更能说明目标行为。

## 本地优先定位

按顺序执行；找到可读且与目标运行环境对应的副本后，先读本地源码，不要继续联网找“更方便”的同名仓库。

1. **使用用户给出的路径。** 对路径及其版本做只读核对；不可读时说明具体阻碍。
2. **确定 ComfyUI 根目录。** 使用用户提供的 `COMFYUI_ROOT`、本机配置或 `install.bat` 的 `DEST`；本仓库安装示例为 `D:\AI\ComfyUI\custom_nodes\ComfyUI-YXNode`，应验证而非盲信默认值。若当前仓库位于 `custom_nodes`，宿主在上一级，其他扩展是同级目录。
3. **在已知的 `custom_nodes` 目录浅层定位目标扩展。** 按节点注册名、显示名或仓库名确认，不要递归扫描整块磁盘，也不要因为路径大小写或仓库名不同就认定缺失。当前开发机已核验的 Lora Manager 位置记录在 [集成卡片](lora-manager.md)，其他机器必须重新确认。
4. **核对目标版本和相关本地改动。** 优先读取组件自身版本信息或 Git 提交；Git 工作区存在相关修改时再查看对应差异。随后只读与本项目调用点相关的注册、输入定义、实现和必要工作流样本。不要运行安装、更新、迁移或修改用户数据的脚本。
5. **本地副本确实不存在、缺关键文件，或任务要求比较版本时才查上游。** 尽量固定到与目标环境相同的 tag / commit，并明确区分本地已验证事实与上游推断。资料无法对应目标版本时，说明不确定性，不把它写成已验证行为。

针对第三方节点，先从其注册映射定位实际 Python 类、`INPUT_TYPES` / 控件定义，再检查前端扩展（若涉及）和最小工作流样本。README 和节点显示标题是导航线索，不是接口证据。查到可复用结论时，将源码位置、版本和范围记入对应专题；不要复制整份上游文档。

## ComfyUI 运行行为

- 插件入口 [__init__.py](../../__init__.py) 导出 NODE_CLASS_MAPPINGS、NODE_DISPLAY_NAME_MAPPINGS、WEB_DIRECTORY，并向 PromptServer.instance.routes 注册路由。不要在普通算法模块执行注册。
- 未在 INPUT_TYPES 声明的输入不参与 `validate_inputs` 校验，但 `get_input_data` 仍会解析其连线并以关键字参数传给节点函数；前端 configure 把这类端口当作动态输入保留。动态端口由 JS 增删即可，不要靠声明全部可选输入占位，否则宿主按全部端口计算初始尺寸。
- 自定义节点 ID 与宿主内置节点重名时可能被静默跳过：ComfyUI 加载路径会把启动时已注册的内置节点名作为 ignore 传给自定义节点加载器。官方 `comfy_extras.nodes_string` 已有 RegexExtract（显示名 Extract Text），新增节点 ID 要避开。Python 节点只在启动时注册，改完要重启宿主。
- CATEGORY 和 ESSENTIALS_CATEGORY 都设为 YXNode；后者影响前端「COMFY 节点」分组。不要修改宿主或伪装成内置节点。
- 核对模型选择时看目标版本的 CLIPLoader.INPUT_TYPES、VAELoader.vae_list、`folder_paths.get_filename_list`；不要硬编码模型类型。图像路径取 SaveImage.save_images 返回的 `ui.images`。
- Web 根由宿主挂载在 `/extensions/包名/`；`web/js/` 下通过 `../../../scripts/app.js` 引用宿主，深一层再多一个 `../`。宿主会加载所有部署的 JS，只有扩展入口应主动注册。
- [侧边栏](../../web/js/sidebar.js) 用 registerSidebarTab；切换工作流 beforeLoadGraph 失效旧请求，afterLoadGraph 复查，destroy 取消轮询。宿主对象不可当作普通 JSON 深拷贝，修改工作流要从序列化数据创建副本。
- [安装器](../../scripts/install.py) 只发布 RUNTIME 清单。若增加包、资源类型或改名，检查部署清单和旧 JS 入口，防止重复注册。

## 缺失模型检测的版本边界

已知核对基线：[ComfyUI frontend v1.57.6 的 `app.refreshMissingModels`](https://github.com/Comfy-Org/ComfyUI_frontend/blob/v1.57.6/src/scripts/app.ts) 和[问题面板检测流程](https://github.com/Comfy-Org/ComfyUI_frontend/blob/v1.57.6/src/platform/missingModel/missingModelPipeline.ts)。该链接只证明这个基线版本的行为，不代表其他安装版本。修改宿主集成时按上面的步骤检查目标前端实际源码。

在该基线中，`confirmedCandidates` 包含无链接条目；`missingModels` 只含同时有 URL 和目录的项。后续异步验证的远程控件可能不在本次返回中。YXNode 以 `confirmedCandidates` 为基础，并只对其明确支持的第三方数据补扫；当前 LoRA Manager 行为见[集成卡片](lora-manager.md)。不要用节点名或任意字符串后缀代替宿主检测。
