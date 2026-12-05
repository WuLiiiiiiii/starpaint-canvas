import { execFile, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';

const runFile = promisify(execFile);

export async function readCodexAccountType(executable, cwd) {
  const { stdout, stderr } = await runFile(executable, ['login', 'status'], { cwd, windowsHide: true, timeout: 5000 });
  return /logged in using chatgpt/i.test(stdout + stderr) ? 'chatgpt' : null;
}

export function codexThreadConfig(mcpConfig, imageTools) {
  return { ...mcpConfig, features: { ...mcpConfig?.features, image_generation: imageTools } };
}

// One owned child per client. Credentials remain managed by Codex itself.
export class CodexAppServer {
  constructor(executable, { cwd, env = process.env, onNotification = () => {}, onServerRequest = () => {} } = {}) {
    this.pending = new Map();
    this.sequence = 0;
    this.listeners = new Set();
    this.onNotification = onNotification;
    this.child = spawn(executable, ['app-server', '--listen', 'stdio://'], {
      cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.child.stderr.on('data', () => {});
    this.lines = createInterface({ input: this.child.stdout });
    this.lines.on('line', (line) => {
      let message;
      try { message = JSON.parse(line); } catch { return; }
      if (message.id !== undefined && !message.method) {
        const request = this.pending.get(message.id);
        if (!request) return;
        this.pending.delete(message.id);
        clearTimeout(request.timer);
        if (message.error) request.reject(new Error(message.error.message || 'Codex request failed'));
        else request.resolve(message.result);
      } else if (message.method && message.id !== undefined) {
        void Promise.resolve().then(() => onServerRequest(message)).then(result => {
          if (result === undefined) this.send({ id: message.id, error: { code: -32601, message: 'This client does not support this request' } });
          else this.send({ id: message.id, result });
        }).catch(() => {
          if (!this.child.stdin.destroyed) this.send({ id: message.id, error: { code: -32603, message: 'Client could not handle request' } });
        });
      } else if (message.method) {
        this.onNotification(message);
        for (const listener of this.listeners) listener(message);
      }
    });
    const fail = () => {
      for (const request of this.pending.values()) {
        clearTimeout(request.timer);
        request.reject(new Error('Codex process disconnected'));
      }
      this.pending.clear();
      for (const listener of this.listeners) listener({ method: 'bridge/disconnected' });
    };
    this.child.on('error', fail);
    this.child.on('exit', fail);
    this.child.stdin.on('error', fail);
  }

  send(message) {
    if (this.child.stdin.destroyed) throw new Error('Codex process is closed');
    this.child.stdin.write(JSON.stringify(message) + '\n');
  }

  request(method, params = {}, timeoutMs = 30_000) {
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Codex ${method} timed out`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try { this.send({ id, method, params }); }
      catch (error) { clearTimeout(timer); this.pending.delete(id); reject(error); }
    });
  }

  async initialize({ experimentalApi = false } = {}) {
    await this.request('initialize', {
      clientInfo: { name: 'yingce_local_bridge', title: '影策本机连接器', version: '0.1.0' },
      ...(experimentalApi ? { capabilities: { experimentalApi: true } } : {}),
    });
    this.send({ method: 'initialized' });
  }

  async generate({ prompt, model, modelProvider, effort, cwd, image = false, imageTools = image, agent = false, mcpConfig, imagePaths = [], signal, onProgress = () => {}, instructions, sandbox, timeoutMs, requireManualReview = false, textOnly = false }) {
    if (signal?.aborted) throw new Error('任务已取消');
    const threadOptions = {
      model, modelProvider, cwd, ephemeral: true, sandbox: sandbox ?? (image || agent ? 'workspace-write' : 'read-only'), config: codexThreadConfig(mcpConfig, imageTools),
      ...(textOnly ? { environments: [] } : {}),
      developerInstructions: instructions ?? (agent
        ? '你是影策画布制作 Agent。只使用 yingce_local MCP 操作已授权画布，先读取 read_canvas_context 的真实内容、结构化分镜、素材和 agentBudget。用户要求制作时，自己写剧本与镜头提示词并用 append_text_node 保存；改已有剧本用 edit_production_nodes，保留未要求修改的内容。图片只通过 request_image_generation 交给 Codex 内置生图并自动导入；视频先用 list_generation_models 查询真实可用模型，再用 request_video_generation 交给影策执行器。生成必须在本轮 agentBudget 内；缺少生成预算时可整理文字和本地剪辑已有视频，不擅自付费。按依赖执行，用 read_generation_status 确认图片成功并取得真实 nodeId 后再作为视频参考。各镜头成功后，调用 request_video_composition 按剧本顺序在本地裁切、合并并登记成片；用户明确只要单镜头或文字时遵从其范围。一次最多16段，更多镜头分组后合并结果。等待时继续查询状态，不把 queued/running 当作完成；只有合并请求 success 才能报告合并成片完成。失败不重新提交，不换模型重试。不读取密钥，不访问外部付费接口，不删除素材，不执行系统命令。只添加直接用于漫剧制作的节点，不添加总结或验收节点。当前接口不保证视频质量，不能只凭标题声称画面已符合。'
          + '续做整片时先调用 film_get_run 读取当前画布制作记录，检查修订、依赖和原任务状态。已有运行只能沿用原任务或在明确终止后按已授权范围继续，不能另起重复生成或假装通过未完成检查。'
          + '连续动作须先等前段success，用extract_video_tail_frame取实际剪辑出口前末帧，返回nodeId加入后段referenceNodeIds并明确设为videoStartFrameNodeId，videoEditOperation使用image_to_video而非reference_to_video；后段再成功后才继续，禁止并行生成依赖片段。动作承接真实姿态和持物状态，不重复已发生事件。最终剪辑沿用提帧的clipEndMs。正常切镜继承状态，不强求相同画面。不扩大预算或自动重试。'
        : image
        ? '你是影策的图片制作助手。只能使用当前会话实际提供的内置 image_gen 生图工具。禁止调用付费图片 API、寻找密钥、浏览器自动化、Python 绘图或 SVG 替代。若工具不可用，明确回复 IMAGE_TOOL_UNAVAILABLE。所有交付图片必须保存在当前工作目录，最终回复图片绝对路径。'
        : '你是影策创作助手，只输出用户需要的文本。不要执行命令、访问文件、调用任何工具或外部服务。'),
    };
    const started = await this.request('thread/start', threadOptions).catch(error => {
      if (signal?.aborted || error.message !== 'workspace routing discovery timed out') throw error;
      // Codex returned an explicit discovery failure before turn/start.
      return this.request('thread/start', threadOptions);
    });
    if (requireManualReview && (started.approvalPolicy !== 'on-request' || started.approvalsReviewer !== 'user')) {
      throw new Error('本机 Codex 会话没有生效的人工审批策略');
    }
    const threadId = started.thread.id;
    const provenance = { reasoningModel: started.model, reasoningEffort: effort || started.reasoningEffort || undefined };
    let finalText = '';
    let answerText = '';
    const images = [];
    let listener;
    let abort;
    let timer;
    const completed = new Promise((resolve, reject) => {
      listener = (message) => {
        if (message.method === 'bridge/disconnected') { reject(new Error('Codex process disconnected')); return; }
        const p = message.params || {};
        if (p.threadId !== threadId && p.thread?.id !== threadId) return;
        if (message.method === 'item/agentMessage/delta') {
          finalText += p.delta || '';
          onProgress(finalText);
        }
        if (message.method === 'item/completed' && p.item?.type === 'imageGeneration') {
          images.push({ savedPath: p.item.savedPath, result: p.item.result, status: p.item.status, failure: p.item.failure, ...(p.item.revisedPrompt ? { revisedPrompt: p.item.revisedPrompt } : {}) });
          // An image-only request is fulfilled by its completed native artifact.
          // Do not lose it while waiting for optional follow-up copy commands.
          if (image && p.item.status === 'completed' && !p.item.failure && (p.item.savedPath || p.item.result)) resolve({ text: answerText || finalText, threadId, images, ...provenance });
        }
        if (message.method === 'item/completed' && p.item?.type === 'agentMessage' && p.item.phase === 'final_answer') answerText += p.item.text || '';
        if (message.method === 'turn/completed') {
          if (p.turn?.status === 'completed') resolve({ text: answerText || finalText, threadId, images, ...provenance });
          else reject(new Error(p.turn?.error?.message || `Codex 任务${p.turn?.status || '失败'}`));
        }
      };
      this.listeners.add(listener);
      abort = () => {
        this.request('turn/interrupt', { threadId, turnId: this.activeTurnId }).catch(() => {});
        reject(new Error('任务已取消'));
      };
      signal?.addEventListener('abort', abort, { once: true });
      timer = setTimeout(() => {
        this.request('turn/interrupt',{threadId,turnId:this.activeTurnId}).catch(()=>{});
        reject(new Error('Codex 处理超时，已停止本轮；请检查产物后再决定是否重试'));
      }, timeoutMs ?? (agent ? 1_200_000 : 300_000));
    });
    // Attach a rejection handler before starting the turn to avoid an unhandled abort.
    completed.catch(() => {});
    try {
      const turn = await this.request('turn/start', { threadId, ...(effort ? { effort } : {}), input: [{ type: 'text', text: prompt }, ...imagePaths.map(path => ({ type: 'localImage', path }))] });
      this.activeTurnId = turn.turn.id;
      return await completed;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      this.listeners.delete(listener);
    }
  }

  async close() {
    this.lines.close();
    this.child.stdin.end();
    if (this.child.exitCode !== null) return;
    await new Promise((resolve) => {
      const timer = setTimeout(() => { this.child.kill(); resolve(); }, 2_000);
      this.child.once('exit', () => { clearTimeout(timer); resolve(); });
    });
  }
}
