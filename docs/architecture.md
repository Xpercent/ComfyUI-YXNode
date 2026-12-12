# 依赖与数据流

| 入口 | 调用方向 | 状态归属 |
|---|---|---|
| [包入口](../__init__.py) | [注册表](../registration.py) → [三个节点](nodes.md) → 官方 nodes | 节点实例；禁止导入时预加载模型 |
| [包入口](../__init__.py) | [模型路由](../backend/model_routes.py) → [搜索](../backend/model_search.py)、[任务](../backend/model_tasks.py)、[目录](../backend/model_storage.py) | 每次注册独立清单缓存和下载任务，按类型持久化默认目录，单行可临时覆盖 |
| [侧边栏](../web/js/sidebar.js) | 页面视图 → 宿主缺失检测、匹配、任务控制；请求经宿主 API 发往 /yxnode/models | 侧边栏维护页签和挂载容器，功能页管理各自状态 |
| [预览](../web/js/load_save_image.js) | 宿主生命周期 → 上传控件 / nodeOutputs | 每个节点的隐藏预览值和待执行帧 |

- 运行时目录是 Python 包和 web；不打包、不生成代码，测试环境不是部署依赖。
- backend/ 下通用模块按能力命名，专属逻辑加功能前缀。复用 [download.py](../backend/download.py) 时调用方先校验 URL 和目标 Path，再用 `submit(url, target)` 获取 gid、`task_status(gid)` 读取进度。两者均为阻塞调用，异步路由通过 asyncio.to_thread 调用。业务侧负责去重及核对落盘文件。
- 工作流有两种表示：实时图对象有方法、Map 和未保存控件；序列化数据有节点数组、links 与 definitions.subgraphs。不要把两者混用。
- 行为以测试和专题约束为准。跨模块先看输入输出是否改变，再同步调用方；不要建独立的模型层、注册框架或统一事件总线。
