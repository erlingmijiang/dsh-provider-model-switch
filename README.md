[以下内容由deepseek harness编写]

# dsh-provider-model-switch — 供应商级「总开关」

## 安装

<!-- dsh-plugin-upload:install:start -->

从 npm 下载：

```bash
npm install dsh-provider-model-switch
```

在 DSH 中安装并启用（DSH 会通过 npm registry / pnpm 把包装进当前 profile）：

```bash
plugin_manager install_bundle target="dsh-provider-model-switch"
plugin_manager set_plugin target="include:dsh-provider-model-switch" enabled=true
```

要求 DSH `>=0.3.0-rc.1`（`engines.dsh`）。

安装后如界面未刷新，重开 DSH 窗口或刷新页面。

npm 页面：<https://www.npmjs.com/package/dsh-provider-model-switch>

<!-- dsh-plugin-upload:install:end -->

> 本插件分两步生效：先用上面的命令安装 Host 插件，再双击包目录里的 `1-应用补丁.bat` 给内置界面打补丁
> （开关需要修改 `app.asar` 里的两处内置代码才能显示，详见下文「怎么用」）。

## 它做什么

给 DSH「设置 → 模型」页里**每个供应商标题行**（「编辑 / 删除」按钮旁边）加一个滑块开关。
关掉某个供应商后，它下面的全部模型从**所有选模型入口**消失——主界面输入框的模型选择器、`/model` 弹层、
设置里的子智能体模型选择卡片；而供应商配置、模型清单、API Key 全部保留，随时可以再打开。

适用场景：某个供应商的套餐用光了但不想充值，也不愿意删掉配置（删了以后还要重新贴 API Key），
留着又占列表空间、找模型时碍事。

## 目录

```
dsh-provider-model-switch\
├─ 1-应用补丁.bat         ← 一键应用（自动备份 + 关应用 + 替换 + 重启）
├─ 2-一键恢复.bat         ← 一键还原 app.asar 到打补丁之前
├─ index.js               ← Host 插件：开关状态文件 + 同源 JSON 路由 + 刷新广播
├─ cordis.patch.yml       ← Loader 行（Host 半侧，无客户端 bundle）
├─ package.json
└─ patch\
   ├─ patch-asar.cjs      ← 生成 app.asar.new（两处最小插入 + 自检 + 校验）
   ├─ backup-asar.cjs     ← 备份决策（首次备份 / 升级后换备份）
   ├─ verify-asar.cjs     ← SHA256 核对
   └─ patch-report.json   ← 最近一次生成补丁的报告（本机运行脚本后生成）
```

## 怎么用

1. 先按「安装」章节装好 Host 插件（`plugin_manager install_bundle`）。
2. 双击插件目录里的 `1-应用补丁.bat`。它会：生成补丁包 → 备份原版 `app.asar`（`app.asar.orig`）→ 关闭 DSH →
   替换 `app.asar` → 校验 SHA256 → 重新启动 DSH。当前会话会中断，重启后会话记录还在，可以接着聊。
   - 脚本默认 DSH 安装目录是 `D:\DeepSeek Harness`；装在别处时，先在同目录的 `.bat` 里改 `INSTALL_DIR`，
     或先设置环境变量 `DSH_INSTALL_DIR` 指向你的 DSH 安装目录。
3. 打开「设置 → 模型」：每个供应商行右侧多一组 `显示中 [开关]`。点一下变成 `已关闭`，
   它的模型立刻从上面三个入口消失（页面不用刷新，插件会广播 `llm/adapters-updated`）。
4. 再点一下恢复。

**DeepSeek 账号**（登录后自动出现的那一行）没有开关：关掉它等于把自己的登录身份藏起来，不是这个功能的用途。

## 怎么撤销

- 只想去掉开关、保留插件：双击 `2-一键恢复.bat`（`app.asar` 还原到补丁前，逐字节一致）。
- 想彻底移除插件：先在「设置 → 插件」里停用 `dsh-provider-model-switch`，再双击恢复脚本。

## DSH 升级之后

升级会整体覆盖 `app.asar`，开关随之消失，插件还在。重新双击 `1-应用补丁.bat` 即可：

- 脚本会重新生成补丁包；**锚点失配就安全中止**（新版内置代码变了时不会写坏文件，也不会替换）。
- `backup-asar.cjs` 会识别「升级换过新 asar」，用新版本覆盖备份，旧备份另存为 `app.asar.orig.prev`。

## 数据与语义

- 关闭清单存在 `<DSH_HOME>\dsh-model-switch\state.json`（`DSH_HOME` 存在时用它，否则为 `%USERPROFILE%\.dsh`）：
  ```json
  { "version": 1, "disabled": ["aliyun", "lm-studio"] }
  ```
- 按供应商**路由 id** 记录（与显示名无关）；`deepseek-account` 会被过滤掉，永远关不掉。
- 删掉 `state.json` 等于全部打开；文件损坏也按「全部打开」处理（宁可多显示，不至于让模型列表消失）。
- 开关只影响「可选模型列表」，不碰供应商配置、模型清单、API Key，也不改当前会话已选中的模型：
  已在使用某供应商模型的会话照常跑完，切走之后就回不去了。

## 改了内置插件的哪两处

1. `@deepseek-ai/dsh-api-settings-controller` 的 `buildModelCatalog`：取供应商列表时过滤掉
   `state.json` 里关闭的路由，`groups / routableProviders / failures` 一并消失。这是所有
   「选模型入口」的共同数据源，所以一处过滤、处处生效。
2. `@deepseek-ai/dsh-client-ui-settings-models` 的浏览器 bundle：在供应商标题行 `rowActions`
   子元素列表最前面插入 `DshModelSwitchToggle`（`role="switch"`），状态通过
   `/__dsh-model-switch/api` 读写。

两处都是最小插入，带 `__dshModelSwitchV1` 标记便于识别与幂等重打；`patch-asar.cjs` 在替换前会做
「无改动重打包必须与原件逐字节一致」的自检，以及结构、读回、语法三重校验。

## 安全说明

- `/__dsh-model-switch/api` 是仅监听本机 DSH Web 服务的同源 JSON 路由，做了 `Origin` 同源校验与
  请求体大小限制（64 KB）；不返回、不接收任何 API Key。
- 补丁脚本只修改 `app.asar` 中上述两处内置模块，并在替换前备份原版 `app.asar.orig` 供一键恢复。

## 验收清单

1. 设置 → 模型：除 DeepSeek 账号外，每个供应商行右侧有开关，默认「显示中」。
2. 点一下变「已关闭」→ 主界面选择器、`/model`、子智能体模型选择卡片里该供应商整组消失；设置页仍能看到它和它的模型。
3. 再点一下恢复，三个入口立刻回来。
4. 关掉「当前默认模型」所属的供应商：应用不崩、默认模型设置不被自动改写，正在跑的会话继续可用。
5. 双击 `2-一键恢复.bat`：`app.asar` 与备份哈希一致，开关消失，DSH 正常启动。

## 排查

- 开关点了没反应 / 显示「已关闭」但列表没变：多半是 Host 插件没加载（`设置 → 插件` 里看 `dsh-provider-model-switch` 是否启用），
  插件没加载时开关会保持灰色不可点，不会写坏任何东西。
- `1-应用补丁.bat` 报「替换失败：app.asar 仍被占用」：还有 DSH 进程没退干净，结束它再跑一次；
  已生成的 `app.asar.new` 会复用。
- 应用起不来：双击 `2-一键恢复.bat`。如果连它都跑不了，手动把 `resources\app.asar.orig` 复制成 `app.asar`。
