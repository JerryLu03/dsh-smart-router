# dsh-smart-router

DSH 智能双路路由插件：**图片路由**（本地 OCR / vision 子代理降级链）+ **模型分工路由**（简单任务自干 / 复杂任务委派 Pro）。启动时自动探测环境能力，**任何环境下都有可用的兜底行为**，装完即用。

## ✨ 功能

| 能力 | 说明 |
|------|------|
| 🖼️ 图片路由 | 贴图/剪贴板/文件路径按类型路由：文字类 → 本地 OCR；图形/照片类 → vision 子代理 |
| 🔀 模型分工 | 简单任务直接用当前模型完成；复杂任务（多步推理/架构设计/代码审查）委派深度子代理 |
| 🔍 能力探测 | 启动时自动检测 Tesseract OCR（路径、语言包）与视觉模型配置，生成能力快照 |
| 🪜 降级链 | OCR 不可用 → 全走 vision；vision 不可用 → 文字图照常 OCR，照片类如实说明；都没有 → 明确安装指引 |
| 🔁 vision 重试 | vision 子代理失败/内容审核误拦 → 相同 prompt 自动重试一次 |
| 🛠️ 两个工具 | `router_ocr`（本地识别）+ `router_capabilities`（环境自查），agent 会话中随时调用 |

## 📦 安装

```sh
# npm 发布后（或 GitHub 直装）：
dsh plugin --profile web add dsh-smart-router
# GitHub 直装：
dsh plugin --profile web add github:<你的用户名>/dsh-smart-router
```

安装后重启 DSH 生效。

## ⚙️ 配置

| 配置项 | 默认 | 说明 |
|--------|------|------|
| `enabled` | `true` | 总开关 |
| `injectRules` | `true` | 是否注入路由规则段（系统提示） |
| `registerTools` | `true` | 是否注册 `router_ocr` / `router_capabilities` 工具 |
| `ocrLangs` | `chi_sim+eng` | OCR 识别语言（tesseract `+` 连接语法） |
| `ocrPath` | 自动探测 | tesseract 可执行文件路径（留空自动探测常见路径 + PATH） |
| `tessdataPrefix` | 自动探测 | 语言包目录（自动探测 tesseract 同级 tessdata / 用户目录） |
| `visionProvider` / `visionModel` | 空 | 视觉模型配置（仅用于能力状态提示与规则文本，不强制） |

修改方式：编辑 `~/.dsh/profiles/web/cordis.patch.yml`（或 web profile 的 patch 层）中 `smart-router` 的 `config` 后重启。

## 🧭 工作原理

```
启动（apply）
 ├─ 1. 能力探测（异步，不阻塞）
 │     ├─ Tesseract：配置路径 → 常见安装路径 → PATH；--version / --list-langs 探测
 │     └─ 视觉模型：visionProvider + visionModel 是否已配置
 │     └─ 结果写入能力快照 capsRef
 ├─ 2. 规则注入（systemPrompt.section × 2）
 │     ├─ smart-router:image（order 110）— 图片路由 + 动态降级链
 │     └─ smart-router:model（order 111）— 模型分工路由
 │     └─ section 文本为函数：每次组装读取最新能力快照，探测完成后自动生效
 └─ 3. 工具注册（tools.register × 2）
       ├─ router_ocr：execFile 调 tesseract（无 shell，无注入面）
       └─ router_capabilities：返回当前能力状态
```

三条能力彼此独立，可分别通过配置关闭；不 patch 任何 dsh 内置服务方法。

## 🔒 环境要求与降级矩阵

| OCR | 视觉模型 | 行为 |
|-----|---------|------|
| ✅ | ✅ | 完整路由：文字 → OCR，图形 → vision |
| ✅ | ❌ | 文字图照常 OCR；照片类如实告知"未配置视觉模型"，并建议配置 |
| ❌ | ✅ | 所有图片走 vision 子代理 |
| ❌ | ❌ | 明确告知缺失项 + 安装指引，不假装识别 |

### 视觉模型配置建议（可选）

- 有 API Key：配置任意 OpenAI 兼容视觉模型（如 qwen-vl、MiniMax、Kimi）
- 无 Key：可用免费视觉模型（如 Qwen3-VL-Flash）或本地 Ollama 视觉模型
- 已配置时规则文本会提示"可委派视觉子代理"

## 🔧 开发

```sh
pnpm install        # 测试需要 @deepseek-ai/dsh-tools（宿主包，已 link 声明）
pnpm test           # 20 个用例：配置/规则/能力探测/OCR 分支/apply 冒烟
```

### 目录结构

```
dsh-smart-router/
├── package.json          # dsh.bundle manifest（cordis.patch.yml）
├── cordis.patch.yml      # bundle patch：注册 smart-router service
├── lib/
│   ├── index.js          # 插件入口 apply()：组装三能力 + 清理
│   ├── config.js         # 防御式配置解析
│   ├── capabilities.js   # 能力探测（tesseract/语言包/视觉配置）
│   ├── rules.js          # 路由规则文本生成（动态降级链）
│   ├── ocr.js            # OCR 执行（execFile，无 shell）
│   └── tools.js          # router_ocr / router_capabilities
└── test/                 # 20 个单元 + 冒烟用例（node:test，零额外依赖）
```

## ⚠️ 安全说明

- 仅注入规则与注册工具，不修改任何 dsh 内置包；
- OCR 与探测均使用 `execFile`（不经 shell），路径参数无命令注入面；
- 工具失败返回结构化错误，绝不中断宿主流程；
- 插件为第三方代码，安装前建议浏览源码。

## 📄 License

MIT
