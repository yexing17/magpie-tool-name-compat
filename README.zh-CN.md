# 工具名称路由

[English](README.md)

这是一个非官方 Magpie 插件。所选 Agent 的 MCP 工具名超过上游长度限制时，网关发送短别名，再把模型返回的工具调用恢复成原名。无需额外账号，插件页面服务由 Magpie 管理。

![深色模式下的设置页](docs/settings-zh.png)

## 安装

```sh
magpie plugin add github:yexing17/magpie-tool-name-compat
```

也可以在下载好的项目根目录执行 `magpie plugin add .`。两种方式二选一。本地目录安装会直接引用源文件，安装后不要移动目录。

在 Magpie 侧边栏 **插件 → 工具名称路由** 打开页面。已经安装旧版本地插件但看不到入口时，重新打开 Magpie。

## 选择 Agent

在「设置」中直接勾选 Claude Code、Codex 等 Agent，再点「保存」。插件打开时和切回页面时读取 `magpie ls`，也可点「刷新」。页面通过 `magpie <显示名> --help` 获取实际 ID。未找到 CLI 的条目不可新选。全选包括未配置的 Agent，清空并保存可停用映射。刷新会保留当前选择，列表读取失败时禁止保存。

Magpie 的插件宿主在 `127.0.0.1:37541` 提供本地页面及只读列表。列表只返回 ID、显示名、是否有配置值和 CLI 缺失标记，不返回路径、模型、会话或密钥。同机运行多个 Magpie 实例时，请分别设置不同的 `agentPort`，以免读取另一实例的列表。Magpie Web 使用宿主提供的服务地址。设置通过 Magpie 窗口保存。

## 看懂一次转换

**映射预览**：每行输入一个名称，选中表格里的工具即可比较原名、别名和还原结果。预览默认展示语义模式，只在本地计算，不代表网关已切换策略。

| 阶段 | 示例 | 长度 |
| --- | --- | ---: |
| 客户端 | `mcp__plugin_example-development_example-tools-lsp__code_diagnostics` | 67 |
| 上游 | `mcp__example-tools-lsp__code_diagnostics_9bf1d007b0e5` | 53 |
| 响应 | `mcp__plugin_example-development_example-tools-lsp__code_diagnostics` | 67 |

**设置**：只有保存后才会影响新请求。

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `strategy` | `legacy` | 旧版保留前缀；`semantic` 优先保留操作名和服务名 |
| `max_length` | `64` | 16–256 的整数，无效值回退到 64 |
| `agents` | `["claude"]` | 勾选的 Magpie Agent ID，留空停用 |
| `trace` | `false` | 是否向 Magpie 应用日志写入脱敏追踪事件 |

映射只存在于当前请求。先保留原名，再按排序生成别名，使用 SHA-256 的前 12 位十六进制作为后缀。遇到冲突会延长后缀，必要时使用计数器重试。名称集合变化可能影响碰撞时的别名。插件名包含下划线时，服务名只能按规则推断。切换策略或长度可能影响提示缓存。

**追踪回放**：临时开启追踪，发起测试请求，运行以下命令，把过滤出的 `TNC1` 行粘贴到页面。排查后可关闭追踪。

```sh
magpie log -n 1000 | sed -n 's/^.*\[info\]: \(TNC1 .*\)$/\1/p'
```

事件只包含时间、临时关联号、策略、阶段、数量及最多 24 组长度。Magpie 自身的日志前缀可能包含本地路径，请勿分享完整日志。插件不记录原名、别名、参数、正文、模型或凭据。页面不申请 Magpie 数据权限，输入和回放仅保留在页面内存中；本地只读列表服务见上文。

回放按临时关联号整理最近 500 条有效事件，并非实时流。请求统计不同的映射名，响应统计被还原的调用或引用。工具声明后不一定被调用，日志限流或轮转也可能造成缺失。记录不代表上游实际收到了请求，也不能推断最终模型。

## 边界和测试

- 支持 Anthropic Messages、OpenAI Responses、Chat Completions 和 Gemini 的工具定义、显式工具选择、历史调用和响应还原。支持 JSON 及单行 `data:` 的 SSE，包括没有 `event:` 的事件。
- 仅处理经 Magpie 网关且能识别 Agent 的请求。Chat 分片按候选和工具索引拼接。若首段恰好等于已声明的短工具名，会优先原样发送，后续片段无法追溯还原。
- 不改写正文、描述、参数结构、调用 ID、工具参数（包括 `ToolSearch` 查询）或参数流片段。其他工具参数中的别名不会自动还原。
- 不修复长度合规但字符非法的名称。Magpie 若透传压缩响应或多行 SSE 而未调用 Hook，插件无法还原。
- Node.js 20+ 执行 `npm test`。安装 Magpie CLI 后可运行 `npm run test:gateway`，使用独立配置及本地模拟上游对照验证，不请求真实模型。

## 许可证

MIT。本插件是非官方社区插件，列在 Magpie 的 **插件 → 发现 → 非官方** 中，未经 Magpie 官方审核。

## 回退

本地目录安装时，请使用 `magpie plugin list` 显示的实际路径替代下列 GitHub 标识。

停用：

```sh
magpie plugin off github:yexing17/magpie-tool-name-compat
```

恢复：

```sh
magpie plugin on github:yexing17/magpie-tool-name-compat
```

卸载：

```sh
magpie plugin rm github:yexing17/magpie-tool-name-compat
```
