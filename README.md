# 星绘画布 · Starpaint Canvas

面向 AI 影视、短剧和创意视频制作的可视化创作工作台。在同一张无限画布内完成剧本、分镜、媒体生成、剪辑与成片管理。

## 主要功能

- 无限画布、素材库、剧本与结构化分镜。
- Codex 创作助手，按已授权的制作范围自动接续工作流。
- GPT 生图、视频模型渠道接入、参考图管理与镜头生成。
- 一键成片、时间线剪辑、MP4 导出及分阶段质量检查。
- MCP 画布控制及内置影视制作技能。

## 本地使用（Windows x64）

准备 Node.js 24+、Bun 和 FFmpeg（PATH 可访问）。使用 Agent 或内置 GPT 生图时还需要安装并登录 Codex；图像分析等附加工具需要按自己的环境安装相应的 Python/模型依赖。依赖均由使用者自行安装，仓库不包含任何账号凭证。

在仓库根目录运行：

```powershell
cd web
bun install --frozen-lockfile
bun run build
cd ../canvas-agent
bun install
cd ..
node runtime/start-local.mjs
```

打开 [http://127.0.0.1:18551](http://127.0.0.1:18551)。后台和画布 Agent 分别使用本机端口 18552、18571。保持启动终端运行，按 Ctrl+C 结束本次启动的服务。首次启动自动创建独立的本地数据和控制服务配置；在设置页接入自己的模型和 API Key。

如果 Codex 不在 PATH，启动前将 `STARPAINT_CODEX_EXE` 设置为自己的 `codex.exe` 完整路径。项目仅面向可信本机环境，不应直接暴露为公网免登录服务。

## 连接 Codex MCP 插件

完整的星绘 Codex 插件位于 [`plugins/starpaint-canvas`](plugins/starpaint-canvas)，包括插件清单、启动入口和整片制作技能。先完成上述项目依赖安装，在项目根目录执行：

```powershell
node runtime/install-codex-plugin.mjs
```

脚本使用 Codex 官方 marketplace 与 plugin 命令注册 `starpaint-canvas@starpaint-project`。它生成本机目录绑定（不进入 Git），不写入 API Key，也不修改全局审批规则。启动星绘后，在新的 Codex 对话中选择 **@星绘画布**，点击一键成片或输入完整剧本启动制作。插件通过本地 MCP 使用画布上下文、分镜、素材、原生制作规则、视频任务、质量检查与导出能力。若已经安装过另一份星绘插件，请只启用与当前运行目录对应的插件，避免同名 MCP 连接冲突。

## 测试

```powershell
node --test runtime/film-launch.test.mjs runtime/plugin-binding.test.mjs
```

本地回归与媒体生成流程已进行测试；不同账号、模型供应商的额度与可用性需要各自核验。目前不支持音频输入的 Codex 模型不能完成声音语义的自动听审，成片仍可预览和导出，不会把未听审的音轨标记为已通过。

## 代码与第三方声明

本仓库包含前端源码、工作流及插件、画布 Agent JavaScript 构建、Windows 本地后端程序。运行生成的数据库、媒体、日志、账户配置与密钥不随仓库分发。后端程序的来源及许可证见 [第三方声明](THIRD_PARTY_NOTICES.md) 和 [LICENSE](LICENSE)。
