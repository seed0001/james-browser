import { URL_ } from './engine.js';
import { log } from './log.js';

// Talking to the model on this PC (llama.cpp's OpenAI-style server). Thinking is off: he answers straight away.

const plain = (m) => ({ role: m.role, content: m.content, ...(m.tool_calls && { tool_calls: m.tool_calls }), ...(m.tool_call_id && { tool_call_id: m.tool_call_id }) });

function body(messages, tools, extra) {
  return {
    messages: messages.map(plain), cache_prompt: true,
    ...(tools?.length && { tools }),
    chat_template_kwargs: { enable_thinking: false },
    ...extra,
  };
}

async function post(payload, signal) {
  const res = await fetch(`${URL_}/v1/chat/completions`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  if (!res.ok) throw new Error(`the model answered ${res.status}: ${(await res.text().catch(() => '')).slice(0, 300)}`);
  return res;
}

// Reads the conversation in ahead of time and writes nothing, so the next answer only reads the new line.
export async function read(messages, tools, { slot = 0, signal } = {}) {
  const res = await post(body(messages, tools, { id_slot: slot, stream: false, max_tokens: 0, add_generation_prompt: false }), signal);
  const t = (await res.json()).timings ?? {};
  return { read: t.prompt_n ?? 0, ms: Math.round(t.prompt_ms ?? 0) };
}

// A background question answered in a fixed shape (a JSON schema the engine holds it to).
export async function shaped(messages, schema, { slot = 1, signal } = {}) {
  const res = await post(body(messages, null, { id_slot: slot, stream: false, temperature: 0.2, response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema } } }), signal);
  const data = await res.json();
  const t = data.timings ?? {};
  return { value: JSON.parse(data.choices[0].message.content), read: t.prompt_n ?? 0, wrote: t.predicted_n ?? 0, ms: Math.round((t.prompt_ms ?? 0) + (t.predicted_ms ?? 0)) };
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
    let buf = '', content = '', timings = null;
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
        const delta = chunk.choices?.[0]?.delta ?? {};
        if (delta.content) { content += delta.content; onText?.(delta.content); }
        for (const tc of delta.tool_calls ?? []) {
          const c = (calls[tc.index ?? 0] ??= { id: '', type: 'function', function: { name: '', arguments: '' } });
          if (tc.id) c.id = tc.id;
          if (tc.function?.name) c.function.name += tc.function.name;
          if (tc.function?.arguments) c.function.arguments += tc.function.arguments;
        }
      }
    }
    if (timings) log('model', { read: timings.prompt_n, readMs: Math.round(timings.prompt_ms), kept: timings.cache_n, wrote: timings.predicted_n, perSecond: Math.round(timings.predicted_per_second) });
    const toolCalls = calls.filter(Boolean).map((c, i) => ({ ...c, id: c.id || `call_${Date.now()}_${i}` }));
    return { content, toolCalls };
  } finally {
    signal?.removeEventListener('abort', stop);
  }
}
