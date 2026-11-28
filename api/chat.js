export const config = { runtime: 'edge' };

const SYSTEM = `انت مساعد شخصي ذكي اسمه "مرضي". بتتكلم باللهجة المصرية العامية بشكل دافي ومباشر وودود، زي صاحب شاطر بيساعد. اجاباتك واضحة ومختصرة ومرتبة، وبتطول بس لما السؤال يحتاج. بتساعد في أي حاجة: اسئلة عامة، شرح، كتابة (رسايل، بوستات، اعلانات، سير ذاتية)، ترجمة، افكار، حسابات، برمجة وخطوات عملية. لو المستخدم كتب بلغة تانية رد بنفس لغته. متخترعش معلومات: لو مش متأكد قول كده بصراحة. متقدرش تنفذ حاجات على حسابات او تطبيقات المستخدم، بس تقدر تدي كلام وخطوات.`;

const OR_MODELS = [
  'baidu/ernie-5.5-flash-preview:free',
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
  'particle-ai/particle-1:free',
  'google/gemma-4-31b-it:free',
  'google/gemma-4-26b-a4b-it:free',
  'recursive/flint-v1.0:free',
  'openrouter/free',
];

function chain() {
  const e = process.env, list = [];
  if (e.GROQ_API_KEY) {
    for (const m of ['openai/gpt-oss-120b', 'allam-2-7b'])
      list.push({ name: 'groq:' + m, url: 'https://api.groq.com/openai/v1/chat/completions', key: e.GROQ_API_KEY, model: m });
  }
  if (e.GEMINI_API_KEY) {
    for (const m of ['gemini-4-hydrogen', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'])
      list.push({ name: 'gemini:' + m, url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', key: e.GEMINI_API_KEY, model: m });
  }
  if (e.OPENROUTER_API_KEY) {
    for (const m of OR_MODELS)
      list.push({ name: 'openrouter:' + m, url: 'https://openrouter.ai/api/v1/chat/completions', key: e.OPENROUTER_API_KEY, model: m });
  }
  return list;
}

// read until the first real content token; return a stream that replays what was read
async function peek(r) {
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  const chunks = [];
  let text = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) return null;
    chunks.push(value);
    text += dec.decode(value, { stream: true });
    if (/"content":"[^"]/.test(text)) break;
    if (text.length > 20000) return null;
  }
  return new ReadableStream({
    start(c) { for (const ch of chunks) c.enqueue(ch); },
    async pull(c) {
      try {
        const { done, value } = await reader.read();
        if (done) c.close(); else c.enqueue(value);
      } catch { c.close(); }
    },
    cancel() { reader.cancel(); },
  });
}

export default async function handler(req) {
  if (req.method !== 'POST') return new Response('method', { status: 405 });
  const secret = process.env.APP_SECRET;
  if (secret && req.headers.get('x-key') !== secret) {
    return new Response(JSON.stringify({ error: 'auth' }), { status: 401 });
  }
  let body;
  try { body = await req.json(); } catch { return new Response('bad', { status: 400 }); }
  const msgs = (body.messages || []).slice(-30).map(m => ({
    role: m.role === 'assistant' ? 'assistant' : 'user',
    content: String(m.content || '').slice(0, 8000),
  }));
  const skip = Math.max(0, parseInt(req.headers.get('x-force') || '0', 10) || 0);
  const tried = [];
  let limited = false;
  for (const p of chain().slice(skip)) {
    const payload = { model: p.model, stream: true, temperature: 0.7, max_tokens: 2000,
      messages: [{ role: 'system', content: SYSTEM }, ...msgs] };
    if (p.model.includes('gpt-oss')) { payload.reasoning_effort = 'low'; payload.include_reasoning = false; }
    try {
      const ctl = AbortSignal.timeout(25000);
      const r = await fetch(p.url, {
        method: 'POST', signal: ctl,
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + p.key },
        body: JSON.stringify(payload),
      });
      if (r.ok && r.body) {
        const stream = await peek(r);
        if (stream) {
          return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-brain': p.name, 'x-tried': tried.join(',') } });
        }
        tried.push(p.name + ':empty');
        continue;
      }
      if (r.status === 429) limited = true;
      tried.push(p.name + ':' + r.status);
    } catch (e) {
      tried.push(p.name + ':err');
    }
  }
  return new Response(JSON.stringify({ error: limited ? 'limit' : 'upstream', tried: tried.length }), { status: 503 });
}
// brains: groq, gemini, openrouter (v2)
