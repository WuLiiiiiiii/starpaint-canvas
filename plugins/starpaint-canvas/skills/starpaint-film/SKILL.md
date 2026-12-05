---
name: starpaint-film
description: 使用星绘画布 MCP 查看或编辑分镜，或在用户明确要求从创意、剧本开始整片制作或续作时，自主安排生图、生视频、剪辑和交付。
---

# 星绘画布与整片制作

- 调用 `starpaint_canvas` 的 `runtime_diagnostics`、`canvas_list_open_canvases`，确定星绘当前目标。读取 `canvas_get_context`，画布编辑使用该版本的 ID、revision 和状态哈希。
- 制作或续作时，在星绘原生 MCP 中查找 `yingce-film-production`，用 `skill_prepare` 按阶段准备，通过 `skill_read` 补读分页内容后复核准备回执。以安装版本的阶段规则为准。
- 续作通过 `film_get_run` 接续原步骤和任务，复用已验收素材。一次性启动新片时，优先采用用户给的完整剧本，其次读取当前画布的可用剧本。用户授权制作且只有创意或空画布时，自主写出完整剧本并保存到真实 Script 节点，然后继续分镜。
- 用宿主已提供的 GPT 生图能力出图，再通过 `canvas_upload_file` 回填并验收图片。先完成参考资产、四格母图和单格切图，绑定画布里的真实资源，再按已授权 H3 渠道提交正式视频步骤，处理剪辑和声音。原任务提交结果不明确时查询原任务，等待核实。
- 按原生规则运行 `film_self_check`，最终以 `film_verify_delivery` 和可播放资源确认交付。制作预算和工具审批以实际授权为准。只讨论或检查插件时保持只读。
