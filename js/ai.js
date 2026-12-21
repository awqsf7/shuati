// 1:1 port of AiExplanationClient.kt & AI_PRESETS from AiConfigDialog.kt
window.AiExplanationClient = (() => {
  const PRESETS = [
    { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat' },
    { label: '通义千问', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
    { label: '硅基流动', baseUrl: 'https://api.siliconflow.cn/v1', model: 'deepseek-ai/DeepSeek-V3' },
    { label: 'Kimi', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' },
    { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' }
  ];

  function isConfigured(cfg) {
    return !!(cfg && cfg.baseUrl && cfg.baseUrl.trim() && cfg.apiKey && cfg.apiKey.trim() && cfg.model && cfg.model.trim());
  }

  function resolveEndpoint(rawBaseUrl) {
    const trimmed = String(rawBaseUrl || '').trim().replace(/\/+$/, '');
    if (!trimmed) return '';
    if (trimmed.endsWith('/chat/completions')) return trimmed;
    if (trimmed.endsWith('/v1') || trimmed.endsWith('/compatible-mode/v1')) return `${trimmed}/chat/completions`;
    return `${trimmed}/v1/chat/completions`;
  }

  async function callChatCompletion(config, systemPrompt, userPrompt, maxTokens) {
    const endpoint = resolveEndpoint(config.baseUrl);
    if (!endpoint.startsWith('http://') && !endpoint.startsWith('https://')) {
      return { ok: false, message: 'API 地址必须以 https:// 或 http:// 开头' };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Authorization': `Bearer ${config.apiKey.trim()}`,
          'Accept': 'application/json'
        },
        body: JSON.stringify({
          model: config.model.trim(),
          temperature: 0.3,
          max_tokens: maxTokens,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt }
          ]
        }),
        signal: controller.signal
      });

      const text = await res.text();
      if (res.ok) {
        let json;
        try { json = JSON.parse(text); } catch { json = null; }
        const content = json?.choices?.[0]?.message?.content?.trim() || '';
        if (content) return { ok: true, text: content };
        return { ok: false, message: 'AI 返回内容为空，请检查模型名称是否正确' };
      }

      let apiErrMsg = '';
      try { apiErrMsg = JSON.parse(text)?.error?.message || ''; } catch {}
      const friendly = {
        401: 'API Key 无效或未授权 (401)',
        402: 'API 账户余额不足 (402)',
        404: '接口地址或模型名不存在 (404)',
        429: '请求过于频繁或额度受限 (429)'
      }[res.status] || `请求失败 (HTTP ${res.status})`;
      const detail = apiErrMsg ? `：${apiErrMsg.slice(0, 80)}` : '';
      return { ok: false, message: `${friendly}${detail}` };
    } catch (e) {
      if (e.name === 'AbortError') return { ok: false, message: '请求超时，请检查网络连接' };
      return { ok: false, message: `连接失败：${e.message || '网络异常或接口未开启 CORS'}` };
    } finally {
      clearTimeout(timer);
    }
  }

  function typeLabel(type) {
    if (type === 'MULTIPLE') return '多选题';
    if (type === 'TRUE_FALSE') return '判断题';
    return '单选题';
  }

  async function explainQuestion(config, question, userSelectedSet) {
    if (!isConfigured(config)) {
      return { ok: false, message: '请先填写完整的 API 地址、API Key 和模型名称' };
    }
    const optionsBlock = question.options.map((opt, idx) => `${String.fromCharCode(65 + idx)}. ${opt}`).join('\n');
    const correctLetters = question.answers.map(i => String.fromCharCode(65 + i)).join('、');
    const selectedSorted = Array.from(userSelectedSet || []).sort((a, b) => a - b);
    const answersSorted = [...question.answers].sort((a, b) => a - b);
    const same = selectedSorted.length === answersSorted.length && selectedSorted.every((v, i) => v === answersSorted[i]);
    const userNote = selectedSorted.length > 0 && !same
      ? `\n我刚才误选了：${selectedSorted.map(i => String.fromCharCode(65 + i)).join('、')}，请顺便指出我误选的原因。`
      : '';

    const systemPrompt =
      '你是一位专业、简洁的考试辅导老师。请用清晰易懂的中文解析这道题：' +
      '先直接点明正确答案的核心考点，再简明说明主要干扰项错在哪里。' +
      '控制在 150～240 字左右，纯文本分段即可，不要使用 Markdown 标题符号（#）或多余寒暄。';

    const userPrompt =
      `【章节】${question.chapter}\n` +
      `【题型】${typeLabel(question.type)}\n` +
      `【题目】${question.stem}\n` +
      `【选项】\n${optionsBlock}\n` +
      `【正确答案】${correctLetters}${userNote}`;

    return callChatCompletion(config, systemPrompt, userPrompt, 450);
  }

  async function testConnection(config) {
    if (!isConfigured(config)) {
      return { ok: false, message: '请先填写 API 地址、API Key 和模型名称' };
    }
    return callChatCompletion(config, '你是一个连通性测试助手。', '请只回复：连接成功', 20);
  }

  return { PRESETS, isConfigured, resolveEndpoint, explainQuestion, testConnection };
})();
