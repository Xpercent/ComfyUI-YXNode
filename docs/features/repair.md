# 缺失节点替换

1. [scan](../../web/js/repair/scan.js) 读实时图和注册表；查主图及子图，优先使用 last_serialization.type，排除子图引用及资源 ID。悬空引用只依据本作用域内的链接 ID，比较时统一转字符串。
2. [nodeChoices](../../web/js/repair/match.js) 初筛：名称按词和相邻字符匹配，接口依赖注册元数据。预览实际候选后优先保留连线，再按模式评分，最多展示 6 项。接口分数高不表示一定能迁移。
3. [replacement](../../web/js/repair/replace.js) 对已连接端口优先同名兼容映射，退而求其次只接受唯一可匹配的类型。参数优先按名称，缺少名称时按位置，枚举不接受无效值。返回数据、保留或丢弃的链接和参数重置标志。
4. [view](../../web/js/repair/view.js) 在点击时重新核对节点身份和候选，调用 repairCopy + applyChoice 或 clearOrphans。新增断线或参数重置时要求复查。生成新工作流 ID 后打开副本，不直接写原图。

**修改连线时**：区分主图与 definitions.subgraphs；ID 可重复。兼容数组和对象两种链接；同步对端输入输出、floatingLinks、reroutes、linkExtensions 和 linkPresentation。浮动端点要更新槽位但不可接入普通槽。序列化结果可能与实时对象共享嵌套字段，只替换变化的字段。

验证：`python scripts/check.py repair`。最小图：[repair.json](../../tests/fixtures/repair.json)；回归：[repair.test.js](../../tests/js/repair.test.js)。
