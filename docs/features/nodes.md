# Python 节点

入口：[注册表](../../registration.py) → [yx_nodes](../../yx_nodes/)。新节点显式填两张表，ID 相同；节点类声明 INPUT_TYPES、FUNCTION、RETURN_TYPES、CATEGORY 与 ESSENTIALS_CATEGORY。优先调用宿主已有节点，不复制其实现。

| 节点与入口 | 不能破坏的行为 |
|---|---|
| [UNetCheckpointMixedLoader.load_models](../../yx_nodes/mixed_loader.py) | 控件 unet / clip / vae / type / checkpoint / mode。mode=false 分别加载三件，UNet dtype=default，type 来自 CLIPLoader；true 只读 checkpoint。输出 MODEL、CLIP、VAE。 |
| [CLIPTextEncodePositiveNegative.encode](../../yx_nodes/clip_text_encode.py) | clip + positive / negative / zero_out → 两路 CONDITIONING。始终编码正向；零化模式对正向结果调用 ConditioningZeroOut，保留正向，不编码负向。 |
| [JoinStringMultiple.join_strings](../../yx_nodes/join_string_multiple.py) | `delimiter` 指定分隔符，`string_count` 设置 2–20 个输入口；输入口不在 INPUT_TYPES 中声明，由前端扩展创建，按编号拼接所有已连接的字符串，输出 STRING。 |
| [StringRegexExtract.extract](../../yx_nodes/string_regex_extract.py) | 输入口 `string` 只接受连线，`regex` 填完整 Python 正则；按 findall 语义提取全部匹配，多个匹配用换行拼接，没有匹配时输出空字符串。节点 ID 不能与宿主节点重名，否则加载自定义节点时会被静默跳过。 |
| [StringMarkdownNote.note](../../yx_nodes/string_markdown_note.py) | 可选输入口 `string` 可以不连；未连接时在节点内直接写 markdown，连接时显示上游输出。没有输出端口，靠 `OUTPUT_NODE` 参与执行并回传 `ui.text`。 |
| [LoadSaveImage.load_save_image](../../yx_nodes/load_save_image.py) | 连接的 image 优先并保存；未连接时只加载 load_image 上传文件，预览并传出源路径，不额外另存；两者都没有则 ExecutionBlocker(None)。保存分支保留 prompt、extra_pnginfo，路径取 SaveImage 返回的第一张实际输出而非前缀推算。 |

[图片扩展](../../web/js/load_save_image.js) 只应用于 LoadSaveImage。连接有效时不提交旧上传路径，避免宿主提前校验。隐藏的 __yx_saved_preview 持久化预览元数据；加载或复制时异步恢复到各自节点实例，不写共享 nodeOutputs。新上传、执行或再次配置会使旧的异步恢复失效。

[动态字符串输入](../../web/js/join_string_multiple.js) 只应用于 JoinStringMultiple，根据 `string_count` 增减输入口并让节点高度贴合端口；数量最多 20。未连接的输入口会跳过，已连接的空字符串仍按一个字段拼接。

[Markdown 备注扩展](../../web/js/string_markdown_note.js) 只应用于 StringMarkdownNote：隐藏宿主为 `string` 生成的文本控件，改用宿主 `ComfyWidgets.MARKDOWN` 渲染和编辑，编辑内容写回 `string` 控件，执行后用 `ui.text` 刷新显示；新建节点默认取宿主黄色配色，已保存的工作流沿用其中的颜色。官方 MarkdownNote 是没有输入口的前端虚拟节点，节点 ID 不要与之重名。

验证：`python scripts/check.py nodes`。用 [Python 宿主替身](../../tests/python/test_nodes.py) 断言调用和结果；用 [JS 测试](../../tests/js/nodes.test.js) 检查预览生命周期和动态输入端口。新增节点 ID 同步 [实机探测](../../scripts/check.py) 的输出类型表。
