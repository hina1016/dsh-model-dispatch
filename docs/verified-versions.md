# 已验证版本

| 类型 | 插件版本 | 宿主 | 日期 | 状态 |
|---|---|---|---|---|
| 现行记录 | 1.3.0 起 | 见下方记录 | 2026-12-15 | 现行 |

[← 文档索引](README.md)

[已验证版本](../GLOSSARY.md)是完整契约测试跑通、并留有报告的 DSH 版本。它只是证据，不是安装条件：插件能不能运行由宿主接缝决定，见 [1.3.0 说明](releases/1.3.0-host-seams.md)。本文件是唯一记录。

完整契约测试是指用 `scripts/verify-host.mjs` 在隔离的原生宿主上依次跑初始、`resume`、`historical` 三个阶段，三个阶段共用同一个 DSH 目录。每个阶段都要求：

- 宿主组装插件的客户端包，并能按客户端模块图里的地址取回它；
- 只有模拟模型应答：发往其他提供方的请求会被拒绝并计数，计数必须为 0；
- 宿主没有记下弃用警告，也没有记下关于插件客户端包的警告；
- 接缝报告为空。接缝报告只覆盖服务端的 model-lock 和 plan-switch 两项能力，客户端接缝由单元测试和 Desktop 验收覆盖。

## 记录

### 0.3.0-rc.2：通过

- 插件 1.4.0，2026-12-15，macOS，使用 DSH Desktop 自带的 Node v24.22.3 运行隔离的官方宿主。
- 初始阶段 18 个用例、`resume` 4 个、`historical` 4 个全部通过。宿主成功提供插件客户端包，服务端接缝报告为空。没有插件客户端注册警告或弃用警告。非模拟模型请求 0，模拟 Opus 派发 0。
- 在恢复重试修复前的候选构建上，原主模型恢复可用后，首次重试仍发给计划模型。相同用例在当前构建上从第一步就使用主模型。
- 两个 0.3.0 候选宿主在释放代理时都可能记录 `agent/disposed listener threw`。不加载本插件也能复现，调用栈指向宿主的 `dsh-file-reference-local` 模块。报告保留了这条警告。

### 0.3.0-rc.1：通过

- 插件 1.4.0，2026-12-15，macOS，使用 DSH Desktop 自带的 Node v24.22.3 运行隔离的官方宿主。
- 初始阶段 18 个用例、`resume` 4 个、`historical` 4 个全部通过。宿主成功提供插件客户端包，服务端接缝报告为空。没有插件客户端注册警告或弃用警告。非模拟模型请求 0，模拟 Opus 派发 0。
- 插件 1.3.2 在这个版本上不通过。2026-12-14 用上面的脚本重跑：宿主组装并提供了它的客户端包，第一个用例通过；随后插件的第一个接口请求（会话覆盖）收到 HTTP 400。这个版本的宿主在路由层先做认证，再调用处理函数；1.3.2 的处理函数仍自己调用 `connection.admit` 再认证一次。1.4.0 改为直接使用宿主认证后传来的 peer。
- 旧版脚本不检查 HTTP 状态码，把错误响应当成功解析，曾把 1.3.2 的这次运行误报为三阶段全部通过。1.4.0 的脚本先检查状态码，上面的结论是用新脚本重跑得到的。
- 1.4.0 不再使用 0.2.x 的接缝，也不再在 0.2.x 上运行契约测试。下面 0.2.x 的记录都是 1.3.x 的结果。
- 修改方式见 [1.4.0 说明](releases/1.4.0-dsh-0.3.0-seams.md)。

### 0.2.2-rc.5：通过

- 插件 1.3.2，2026-11-23，macOS 本地运行。
- 初始阶段 10 个用例、`resume` 2 个、`historical` 3 个全部通过。接缝报告为空，付费请求 0，模拟 Opus 派发 0。原生团队协作和信息按钮另在 Desktop 上实测，见 [1.3.2 说明](releases/1.3.2-native-model-options.md)。

### 0.2.2-rc.3：通过

- 插件 1.3.1，2026-11-16，macOS 本地运行。
- 初始阶段 10 个用例、`resume` 2 个、`historical` 3 个全部通过。接缝报告为空，付费请求 0，模拟 Opus 派发 0。初始阶段比 0.2.2-rc.1 少一个用例：这个宿主已经没有旧的 `subagents.start` 入口，对应的用例按脚本设计跳过。
- 插件 1.3.0 在这个版本上不通过。宿主把启动子代理的参数从嵌套在 `spec.request` 里改成了平铺，原生 `subagent` 工具返回 `Cannot read properties of undefined (reading 'parent')`，子代理没有创建，初始阶段 0 个用例通过。
- 修复方式见 [1.3.1 说明](releases/1.3.1-dsh-0.2.2-fixes.md#子代理无法启动)。

### 0.2.2-rc.1：通过

- 插件 1.3.0，2026-11-07，macOS 本地运行。
- 初始阶段 11 个用例、`resume` 2 个、`historical` 3 个全部通过。接缝报告为空，付费请求 0，模拟 Opus 派发 0。
- 插件 1.2.3 在这个版本上不通过，且同样的问题在 1.3.0 修复前也存在。0.2.2 在步骤准备时就从会话记录里读定本步的模型，比 rc.5 更早，并且不允许 `agent/request` 再改模型，由此带来两个问题：
  - 计划自动换模晚一次请求生效：对话中途 `/plan` 后，计划阶段的第一次请求仍用主模型；批准后的第一次执行请求仍用计划模型。
  - 确认历史子代理时选了另一个模型，确认后子代理被宿主拒绝，无法继续。
- 修复方式见 [1.3.0 说明](releases/1.3.0-host-seams.md#宿主时序差异)。
- 插件 1.3.1 没有在本地重跑，由 CI 矩阵覆盖初始阶段。

### 0.2.1-rc.5：通过

- 插件 1.3.0，2026-11-07，macOS 本地运行。
- 初始阶段 11 个用例、`resume` 2 个、`historical` 3 个全部通过。接缝报告为空，付费请求 0，模拟 Opus 派发 0。
- 此前插件 1.2.3 也在这个版本上通过，见 [1.2.3 兼容说明](releases/1.2.3-compatibility.md)。
- 插件 1.3.1 没有在本地重跑，由 CI 矩阵覆盖初始阶段。

### 0.2.1-rc.3：通过（插件 1.2.3）

- 插件 1.2.3 的初始 10 个场景全部通过，见 [1.2.3 兼容说明](releases/1.2.3-compatibility.md)。1.3.0 尚未在本地重跑，由 CI 矩阵覆盖。

### 更早的版本

插件 1.2.2 及更早的版本还在 0.2.0-rc.2、0.2.1-rc.1、0.2.1-rc.2 上做过适配验证，记录见 [1.2.0 路由锁定](releases/1.2.0-route-locking.md) 和 [1.1.0 说明](releases/1.1.0-dsh-021-compatibility.md)。这些记录不再更新。

## 新增一条记录

- **CI**：手动触发 `Regression` workflow，在 `dsh_version` 里输入版本号，例如 `0.3.1-rc.1`。`native-host` 作业在 Windows 和 macOS 上依次跑三个阶段，三份报告作为 artifact 上传。
- **本地**：把官方运行时装进临时目录，然后依次跑三个阶段。初始阶段要求 `DSH_TEST_HOME` 不存在或为空；`resume` 和 `historical` 两个阶段沿用同一个目录，并通过 `DSH_TEST_PREVIOUS_REPORT` 读初始阶段的报告，初始阶段没有通过时直接报错退出：

```bash
host=$(mktemp -d) home=$(mktemp -d) reports=$(mktemp -d)
npm install --prefix "$host" --ignore-scripts @deepseek-ai/dsh@<版本> @deepseek-ai/dsh-web-app@<版本>
npm run build
export DSH_TEST_MODULE_ROOT="$host/node_modules" DSH_TEST_HOME="$home"
DSH_TEST_REPORT="$reports/initial.json" node scripts/verify-host.mjs
DSH_TEST_PHASE=resume DSH_TEST_PREVIOUS_REPORT="$reports/initial.json" DSH_TEST_REPORT="$reports/resume.json" node scripts/verify-host.mjs
DSH_TEST_PHASE=historical DSH_TEST_PREVIOUS_REPORT="$reports/initial.json" DSH_TEST_REPORT="$reports/historical.json" node scripts/verify-host.mjs
```

三个阶段都输出 `"pass":true` 后，在上面按同样格式补一条记录，写明插件版本、日期、平台、Node 版本（`node --version`）、各阶段的用例数和接缝报告。未通过也要记下来，并写明停在哪个用例、根因和影响。
