# 无浏览器验证

在项目根目录执行。Python 3.10+、Node.js 22+，无 npm 依赖。首次准备需可用的 aiohttp 安装源或离线 wheel：

```bat
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
python scripts/check.py
```

POSIX 用 `.venv/bin/python`。未激活虚拟环境时检查脚本优先使用本项目 `.venv` 运行 Python 单测。缺依赖、缺测试文件、断言失败都应非零退出。

| `python scripts/check.py` 后缀 | 范围 |
|---|---|
| 无 / all | docs + python + js，离线，不启动宿主、浏览器或 GPU |
| nodes | 宿主替身下导入包、模型与图像分支、预览生命周期、扩展加载 |
| model | 官方缺失结果、未知类型查源、按类型保存默认目录、下载状态、切换工作流 |
| lora | LoRA 提取、权重合并和新增加载器（仅 JavaScript） |
| repair | 缺失识别、候选、连线、修复副本 |
| python / js | 分语言运行 unittest / node:test |
| docs | AGENTS 行数、仓库内 Markdown 文件链接、INDEX 反引号路径；不验证段落锚点、外部事实新鲜度或业务语义 |
| integration | 显式读取已安装宿主的 object_info 并发送空模型扫描；默认 http://127.0.0.1:8188，环境变量 COMFYUI_URL 可覆盖 |

新增用例：`tests/python/test_<功能>*.py`、`tests/js/<功能>*.test.js`。可在虚拟环境下用 `python -m unittest discover -s tests/python -p test_nodes.py` 或 `node --test tests/js/nodes.test.js` 定位。更多命令见[验证入口](../../scripts/check.py)。

测试只在临时目录操作模型与配置；网络用模拟响应或回环服务。新工作流样本只保留必要的图、槽、链接和控件，去除隐私和真实路径。异步测试控制响应顺序而非等待实际轮询。

`check.py` 逐个运行 JS 测试文件，单文件进程超过 10 秒就报错并给出文件名。断言已通过但进程仍未退出时，先查未清理的轮询、计时器和服务。创建资源后立即用 `t.after()` 注册清理，保证断言失败也能释放。不要用强制退出掩盖泄漏。

## 文档如何保持可信

`python scripts/check.py docs` 是机械检查，不会证明专题结论仍然正确。新增或更新集成资料时，标明实际检查的本地组件版本/提交、源码位置、依赖范围和核验日期；后续改动要重新核对目标安装，不可仅引用旧卡片。若本地副本没有版本信息或不能读取，明确写出未验证部分。

仅在新信息对未来任务有复用价值时新增内容；优先更新既有专题或集成卡片，不保存搜索日志、整段外部源码或一次性过程。索引应直达实现、相关测试和外部依赖说明。完成文档改动后运行 docs 检查，并人工核对事实、范围与链接目标。

**边界**：离线模拟不证明宿主真实渲染、菜单位置、拖拽、模型推理、第三方站点或 FluxDown 可用。integration 也不提交工作流、不下载模型。涉及视觉变更时需在实际宿主另行验收。
