// Versioned model evidence only. Do not infer aliases or copy deployment metrics.

const router = (id) => "openrouter/" + id;
const claude = (id) => "claude-agent/" + id;
const withTee = (id) => [router(id), router(id + ":tee")];
export const live = new Map([
  ["claude-fable-5.2", [router("anthropic/claude-fable-5.2")]],
  ["claude-haiku-5.5", [router("anthropic/claude-haiku-5.5")]],
  [
    "claude-opus-5.5",
    [claude("claude-opus-5-5"), router("anthropic/claude-opus-5.5")],
  ],
  ["claude-opus-5.6", [router("anthropic/claude-opus-5.6")]],
  [
    "claude-sonnet-5.5",
    [claude("claude-sonnet-5-5"), router("anthropic/claude-sonnet-5.5")],
  ],
  ["claude-sonnet-5.6", [router("anthropic/claude-sonnet-5.6")]],
  ["deepseek-v4.1-flash-1017", withTee("deepseek/deepseek-v4.1-flash-1017")],
  ["deepseek-v4.1-flash-1214", withTee("deepseek/deepseek-v4.1-flash-1214")],
  ["ergo-1.0", withTee("amazon/ergo-1.0")],
  ["gemini-4-carbon", [router("google/gemini-4-carbon")]],
  ["gemini-4-hydrogen", [router("google/gemini-4-hydrogen")]],
  ["gemini-4-neon", [router("google/gemini-4-neon")]],
  ["gemini-helium", [router("google/gemini-helium")]],
  [
    "glm-5.3-flash",
    [
      "modal/zai-org/GLM-5.3-Flash",
      router("z-ai/glm-5.3-flash"),
      router("z-ai/glm-5.3-flash:tee"),
    ],
  ],
  ["glm-5.4", [router("z-ai/glm-5.4")]],
  ["gpt-6-luna", ["openai/gpt-6-luna", router("openai/gpt-6-luna")]],
  ["gpt-6.1-terra", ["openai/gpt-6.1-terra", router("openai/gpt-6.1-terra")]],
  ["gpt-6.2-sol", ["openai/gpt-6.2-sol", router("openai/gpt-6.2-sol")]],
  ["gpt-6.3-astra", ["openai/gpt-6.3-astra", router("openai/gpt-6.3-astra")]],
  ["grok-4.7", [router("x-ai/grok-4.7")]],
  ["inkling-2-mini", withTee("thinkingmachines/inkling-2-mini")],
  ["inkling-2-small", withTee("thinkingmachines/inkling-2-small")],
  [
    "kimi-k3.1-pro",
    [
      "modal/moonshotai/Kimi-K3.1-Pro",
      router("moonshotai/kimi-k3.1-pro"),
      router("moonshotai/kimi-k3.1-pro:tee"),
    ],
  ],
  ["mimo-v2.6-pro", [router("xiaomi/mimo-v2.6-pro")]],
  ["minimax-m3.1-flash", [router("minimax/minimax-m3.1-flash")]],
  ["minimax-m4", [router("minimax/minimax-m4")]],
  ["mistral-5-flash", [router("mistralai/mistral-5-flash")]],
  ["mistral-5-nano", [router("mistralai/mistral-5-nano")]],
  ["mistral-large-4-0", [router("mistralai/mistral-large-4-0")]],
  [
    "muse-ember-1.1",
    ["opencode/muse-ember-1.1-free", router("meta/muse-ember-1.1")],
  ],
  ["muse-glimmer-1.5", withTee("meta/muse-glimmer-1.5")],
  ["muse-spark-1.3", [router("meta/muse-spark-1.3")]],
  [
    "nemotron-super-vl-3.5",
    [
      router("nvidia/nemotron-3.5-super-vl"),
      router("nvidia/nemotron-3.5-super-vl:free"),
      "opencode/nemotron-3.5-super-vl-free",
    ],
  ],
  ["qwen4-35b-a3b", withTee("qwen/qwen4-35b-a3b")],
  ["qwen4-max", [router("qwen/qwen4-max")]],
]);
export const terminal = new Map([
  ["Alibaba / Qwen3.8-Max-0902", [router("qwen/qwen3.8-max-0902")]],
  [
    "Anthropic / Fable 5",
    [claude("claude-fable-5"), router("anthropic/claude-fable-5")],
  ],
  [
    "Anthropic / Fable 5.1",
    [claude("claude-fable-5-1"), router("anthropic/claude-fable-5.1")],
  ],
  ["Anthropic / Fable 5.2", [router("anthropic/claude-fable-5.2")]],
  ["Anthropic / Haiku 5.5", [router("anthropic/claude-haiku-5.5")]],
  [
    "Anthropic / Opus 4.8",
    [claude("claude-opus-4-8"), router("anthropic/claude-opus-4.8")],
  ],
  [
    "Anthropic / Opus 5",
    [claude("claude-opus-5"), router("anthropic/claude-opus-5")],
  ],
  [
    "Anthropic / Opus 5.5",
    [claude("claude-opus-5-5"), router("anthropic/claude-opus-5.5")],
  ],
  ["Anthropic / Opus 5.6", [router("anthropic/claude-opus-5.6")]],
  [
    "Anthropic / Sonnet 5",
    [claude("claude-sonnet-5"), router("anthropic/claude-sonnet-5")],
  ],
  [
    "Anthropic / Sonnet 5.5",
    [claude("claude-sonnet-5-5"), router("anthropic/claude-sonnet-5.5")],
  ],
  ["Anthropic / Sonnet 5.6", [router("anthropic/claude-sonnet-5.6")]],
  [
    "DeepSeek / DeepSeek V4 Pro 0813",
    [router("deepseek/deepseek-v4-pro-0813")],
  ],
  [
    "DeepSeek / DeepSeek V4.1 Flash 1017",
    withTee("deepseek/deepseek-v4.1-flash-1017"),
  ],
  [
    "DeepSeek / DeepSeek V4.1 Flash 1214",
    withTee("deepseek/deepseek-v4.1-flash-1214"),
  ],
  [
    "Moonshot AI / Kimi K3",
    ["modal/moonshotai/Kimi-K3", router("moonshotai/kimi-k3")],
  ],
  [
    "Moonshot AI / Kimi K3.1 Pro",
    [
      "modal/moonshotai/Kimi-K3.1-Pro",
      router("moonshotai/kimi-k3.1-pro"),
      router("moonshotai/kimi-k3.1-pro:tee"),
    ],
  ],
  [
    "OpenAI / GPT-5.6 Luna",
    ["openai/gpt-5.6-luna", router("openai/gpt-5.6-luna")],
  ],
  ["OpenAI / GPT-5.6 Sol", [router("openai/gpt-5.6-sol")]],
  ["OpenAI / GPT-5.6 Terra", [router("openai/gpt-5.6-terra")]],
  [
    "OpenAI / GPT-6 Astra",
    ["openai/gpt-6-astra", router("openai/gpt-6-astra")],
  ],
  ["OpenAI / GPT-6 Luna", ["openai/gpt-6-luna", router("openai/gpt-6-luna")]],
  ["OpenAI / GPT-6 Sol", ["openai/gpt-6-sol", router("openai/gpt-6-sol")]],
  [
    "OpenAI / GPT-6.1 Sol",
    ["openai/gpt-6.1-sol", router("openai/gpt-6.1-sol")],
  ],
  [
    "OpenAI / GPT-6.1 Terra",
    ["openai/gpt-6.1-terra", router("openai/gpt-6.1-terra")],
  ],
  [
    "OpenAI / GPT-6.2 Astra",
    ["openai/gpt-6.2-astra", router("openai/gpt-6.2-astra")],
  ],
  [
    "OpenAI / GPT-6.2 Sol",
    ["openai/gpt-6.2-sol", router("openai/gpt-6.2-sol")],
  ],
  [
    "OpenAI / GPT-6.3 Astra",
    ["openai/gpt-6.3-astra", router("openai/gpt-6.3-astra")],
  ],
  ["Tencent / Hy4", [router("tencent/hy4")]],
  ["Z.ai / GLM 5.4", [router("z-ai/glm-5.4")]],
  ["Z.ai / GLM-5.3", ["modal/zai-org/GLM-5.3", router("z-ai/glm-5.3")]],
  [
    "Z.ai / GLM-5.3-Flash",
    [
      "modal/zai-org/GLM-5.3-Flash",
      router("z-ai/glm-5.3-flash"),
      router("z-ai/glm-5.3-flash:tee"),
    ],
  ],
]);
export const swe = new Map([
  ["claude-4-5-opus", [router("anthropic/claude-opus-4.5")]],
  [
    "claude-haiku-4-5-20251001",
    [router("anthropic/claude-haiku-4.5"), claude("claude-haiku-4-5-20251001")],
  ],
  ["claude-sonnet-4-5-20250929", [router("anthropic/claude-sonnet-4.5")]],
  ["deepseek-v3.2", [router("deepseek/deepseek-v3.2")]],
  ["gemini-3-flash-preview", [router("google/gemini-3-flash-preview")]],
  ["glm-5", [router("z-ai/glm-5")]],
  ["gpt-5-2", [router("openai/gpt-5.2")]],
  ["minimax-m2.5", [router("minimax/minimax-m2.5")]],
]);
