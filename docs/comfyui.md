# 宿主速查

## 本地定位

优先用用户给出的路径。仓库位于 `custom_nodes` 下时，宿主在上一级，同级目录是其他插件。独立克隆可从本机 `COMFYUI_ROOT` 或 [install.bat](../install.bat) 的 `DEST` 推断位置，先确认目录和版本，别运行安装脚本。没有本地副本也可用仓库测试样本核对已记录的字段。

宿主节点看 `nodes.py`，第三方节点从 `custom_nodes/<插件>/` 内按注册名定位输入定义和控件。工作流样本只提取目标节点的 `type`、`inputs` 和控件值。

## 宿主行为

- 插件入口 [__init__.py](../__init__.py) 导出 NODE_CLASS_MAPPINGS、NODE_DISPLAY_NAME_MAPPINGS、WEB_DIRECTORY，并向 PromptServer.instance.routes 注册路由。不要在普通算法模块执行注册。
- 未在 INPUT_TYPES 声明的输入不参与 validate_inputs 校验，但 get_input_data 仍会解析其连线并以关键字参数传给节点函数；前端 configure 把这类端口当作动态输入保留。动态端口由 JS 增删即可，不要靠声明全部可选输入占位，否则宿主按全部端口计算初始尺寸。
- 自定义节点的 ID 与宿主内置节点重名时会被静默跳过：init_external_custom_nodes 把启动时已注册的内置节点名作为 ignore 传给 load_custom_node，命中即不注册。官方 comfy_extras.nodes_string 已有 RegexExtract（显示名 Extract Text），新增节点 ID 要避开。Python 节点只在启动时注册，改完要重启宿主。
- CATEGORY 和 ESSENTIALS_CATEGORY 都设为 YXNode；后者影响前端「COMFY 节点」分组。不要修改宿主或伪装成内置节点。
- 核对模型选择时看 CLIPLoader.INPUT_TYPES、VAELoader.vae_list、folder_paths.get_filename_list；不要硬编码模型类型。图像路径取 SaveImage.save_images 返回的 ui.images。
- 缺失模型核对前端 [v1.57.6 的 app.refreshMissingModels](https://github.com/Comfy-Org/ComfyUI_frontend/blob/v1.57.6/src/scripts/app.ts) 与 [问题面板检测流程](https://github.com/Comfy-Org/ComfyUI_frontend/blob/v1.57.6/src/platform/missingModel/missingModelPipeline.ts)。`confirmedCandidates` 包含无链接条目；`missingModels` 只含同时有 URL 和目录的项。后续异步验证的远程控件可能不在本次返回中。不要用节点名或任意字符串后缀代替宿主检测。
- Web 根由宿主挂载在 /extensions/包名/；js/ 下通过 ../../../scripts/app.js 引用宿主，深一层再多一个 ../。宿主会加载所有部署的 JS，只有扩展入口应主动注册。
- [侧边栏](../web/js/sidebar.js) 用 registerSidebarTab；切换工作流 beforeLoadGraph 失效旧请求，afterLoadGraph 复查，destroy 取消轮询。宿主对象不可当作普通 JSON 深拷贝，修改工作流要从序列化数据创建副本。
- [安装器](../scripts/install.py) 只发布 RUNTIME 清单。若增加包、资源类型或改名，检查部署清单和旧 JS 入口，防止重复注册。
