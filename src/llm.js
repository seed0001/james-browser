import { config } from './config.js';
import { URL_ } from './engine.js';
import { log } from './log.js';

// Talking to the model: the one on this PC (llama.cpp's OpenAI-style server), or one at OpenRouter or NVIDIA when that
// is chosen on his Model page (both speak the same OpenAI-style chat). Thinking is off: he answers straight away.

const AWAY = config.away, away = Boolean(AWAY), OR = AWAY?.id === 'openrouter';
const plain = (m) => ({ role: m.role, content: m.content, ...(m.tool_calls && { tool_calls: m.tool_calls }), ...(m.tool_call_id && { tool_call_id: m.tool_call_id }) });
// The engine's own settings (which slot, keep what was read) mean nothing anywhere else and are left out there.
const LOCAL_ONLY = ['id_slot', 'timings_per_token', 'add_generation_prompt', 'cache_prompt', 'chat_template_kwargs'];

function body(messages, tools, extra) {
  const b = {
    messages: messages.map(plain), cache_prompt: true,
    ...(tools?.length && { tools }),
    chat_template_kwargs: { enable_thinking: false },
    ...extra,
  };
  if (!away) return b;
  for (const k of LOCAL_ONLY) delete b[k];
  // Thinking off and the token counts are asked for the way each place takes them.
  return { ...b, model: AWAY.model, ...(OR && { reasoning: { enabled: false } }), ...(b.stream && (OR ? { usage: { include: true } } : { stream_options: { include_usage: true } })) };
}

async function post(payload, signal) {
  const res = await fetch(`${away ? AWAY.url : URL_}${away ? '' : '/v1'}/chat/completions`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', ...(away && { Authorization: `Bearer ${AWAY.key}` }), ...(OR && { 'X-Title': 'James' }) }, body: JSON.stringify(payload) });
  if (!res.ok) {
    const said = (await res.text().catch(() => '')).slice(0, 300);
    if (away && (res.status === 401 || res.status === 403)) throw new Error(`${AWAY.name} refused the key. Check it on his Model page.`);
    if (away && res.status === 402) throw new Error(`${AWAY.name} says the account is out of credit.`);
    if (away && res.status === 429) throw new Error(`${AWAY.name} says that's too many requests just now.`);
    // A model whose thinking can't be switched off: asked again as it is.
    if (away && payload.reasoning && res.status === 400) { const { reasoning: _off, ...rest } = payload; return post(rest, signal); }
    throw new Error(`the model answered ${res.status}: ${said}`);
  }
  return res;
}

// Reads the conversation in ahead of time and writes nothing, so the next answer only reads the new line.
// (Only the engine on this PC can; anywhere else there is nothing to read ahead into.)
export async function read(messages, tools, { slot = 0, signal } = {}) {
  if (away) return { read: 0, ms: 0 };
  const res = await post(body(messages, tools, { id_slot: slot, stream: false, max_tokens: 0, add_generation_prompt: false }), signal);
  const t = (await res.json()).timings ?? {};
  return { read: t.prompt_n ?? 0, ms: Math.round(t.prompt_ms ?? 0) };
}

// A background question answered in a fixed shape (a JSON schema the engine holds it to).
export async function shaped(messages, schema, { slot = 1, signal } = {}) {
  let res;
  try { res = await post(body(messages, null, { id_slot: slot, stream: false, temperature: 0.2, response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema } } }), signal); } catch (err) {
    // Not every model out there can be held to a shape: then it is asked for the shape in words.
    if (!away || signal?.aborted || /the key|out of credit|too many requests/.test(err.message)) throw err;
    const last = messages.at(-1), told = [...messages.slice(0, -1), { ...last, content: `${last.content}\n\nAnswer with only a JSON object that fits this schema, and nothing else:\n${JSON.stringify(schema)}` }];
    res = await post(body(told, null, { stream: false, temperature: 0.2 }), signal);
  }
  const data = await res.json();
  if (data.error) throw new Error(`the model failed: ${data.error.message ?? JSON.stringify(data.error)}`);
  const t = data.timings ?? {}, u = data.usage ?? {};
  // A model that wraps its answer in a code fence still counts.
  const text = String(data.choices?.[0]?.message?.content ?? '').trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  return { value: JSON.parse(text), read: t.prompt_n ?? u.prompt_tokens ?? 0, wrote: t.predicted_n ?? u.completion_tokens ?? 0, ms: Math.round((t.prompt_ms ?? 0) + (t.predicted_ms ?? 0)) };
}

// One step of an answer, streamed. onText gets each piece of what he says as it comes. Returns what he said and the
// tool calls he made (if any).
export async function step(messages, tools, { slot = 0, signal, onText } = {}) {
  const ctrl = new AbortController();
  const stop = () => ctrl.abort();
  if (signal?.aborted) stop();
  signal?.addEventListener('abort', stop, { once: true });
  try {
    const res = await post(body(messages, tools, { id_slot: slot, stream: true, timings_per_token: true }), ctrl.signal);
    const dec = new TextDecoder();
    let buf = '', content = '', timings = null, usage = null, first = 0; const began = Date.now();
    const calls = [];
    for await (const bytes of res.body) {
      buf += dec.decode(bytes, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') continue;
        const chunk = JSON.parse(data);
        if (chunk.error) throw new Error(`the model failed: ${chunk.error.message ?? JSON.stringify(chunk.error)}`);
        if (chunk.timings) timings = chunk.timings;
        if (chunk.usage) usage = chunk.usage;
        const delta = chunk.choices?.[0]?.delta ?? {};
        if (delta.content) { first ||= Date.now(); content += delta.content; onText?.(delta.content); }
        for (const tc of delta.tool_calls ?? []) {
          const c = (calls[tc.index ?? 0] ??= { id: '', type: 'function', function: { name: '', arguments: '' } });
          if (tc.id) c.id = tc.id;
          if (tc.function?.name) c.function.name += tc.function.name;
          if (tc.function?.arguments) c.function.arguments += tc.function.arguments;
        }
      }
    }
    if (timings) log('model', { read: timings.prompt_n, readMs: Math.round(timings.prompt_ms), kept: timings.cache_n, wrote: timings.predicted_n, perSecond: Math.round(timings.predicted_per_second) });
    else if (usage) { const secs = Math.max(0.05, (Date.now() - (first || began)) / 1000); log('model', { read: usage.prompt_tokens, readMs: (first || Date.now()) - began, kept: usage.prompt_tokens_details?.cached_tokens ?? 0, wrote: usage.completion_tokens, perSecond: Math.round((usage.completion_tokens ?? 0) / secs) }); }
    const toolCalls = calls.filter(Boolean).map((c, i) => ({ ...c, id: c.id || `call_${Date.now()}_${i}` }));
    return { content, toolCalls };
  } finally {
    signal?.removeEventListener('abort', stop);
  }
}
