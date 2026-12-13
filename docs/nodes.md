# Python 节点

入口：[注册表](../registration.py) → [yx_nodes](../yx_nodes/)。新节点显式填两张表，ID 相同；节点类声明 INPUT_TYPES、FUNCTION、RETURN_TYPES、CATEGORY 与 ESSENTIALS_CATEGORY。优先调用宿主已有节点，不复制其实现。

| 节点与入口 | 不能破坏的行为 |
|---|---|
| [UNetCheckpointMixedLoader.load_models](../yx_nodes/mixed_loader.py) | 控件 unet / clip / vae / type / checkpoint / mode。mode=false 分别加载三件，UNet dtype=default，type 来自 CLIPLoader；true 只读 checkpoint。输出 MODEL、CLIP、VAE。 |
| [CLIPTextEncodePositiveNegative.encode](../yx_nodes/clip_text_encode.py) | clip + positive / negative / zero_out → 两路 CONDITIONING。始终编码正向；零化模式对正向结果调用 ConditioningZeroOut，保留正向，不编码负向。 |
| [LoadSaveImage.load_save_image](../yx_nodes/load_save_image.py) | 连接的 image 优先并保存；未连接时只加载 load_image 上传文件，预览并传出源路径，不额外另存；两者都没有则 ExecutionBlocker(None)。保存分支保留 prompt、extra_pnginfo，路径取 SaveImage 返回的第一张实际输出而非前缀推算。 |

[图片扩展](../web/js/load_save_image.js) 只应用于 LoadSaveImage。连接有效时不提交旧上传路径，避免宿主提前校验。隐藏的 __yx_saved_preview 持久化预览元数据；加载或复制时异步恢复到各自节点实例，不写共享 nodeOutputs。新上传、执行或再次配置会使旧的异步恢复失效。

验证：`python scripts/check.py nodes`。用 [Python 宿主替身](../tests/python/test_nodes.py) 断言调用和结果；用 [JS 生命周期测试](../tests/js/nodes.test.js) 检查序列化及预览恢复。新增 ID 同步 [实机探测](../scripts/check.py) 的输出类型表。
