export const config = { runtime: 'edge' };

export default async function handler(req) {
  if (req.method !== 'POST') return new Response('method', { status: 405 });
  const secret = process.env.APP_SECRET;
  if (secret && req.headers.get('x-key') !== secret) {
    return new Response(JSON.stringify({ error: 'auth' }), { status: 401 });
  }
  let body;
  try { body = await req.json(); } catch { return new Response('bad', { status: 400 }); }
  const ask = String(body.prompt || '').slice(0, 600);
  let prompt = ask;
  try {
    const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + process.env.GROQ_API_KEY },
      body: JSON.stringify({
        model: 'openai/gpt-oss-120b', temperature: 0.6, max_tokens: 400,
        reasoning_effort: 'low', include_reasoning: false,
        messages: [
          { role: 'system', content: 'You turn a user image request (Arabic or any language) into ONE vivid English prompt for an AI image generator. Keep the subject exactly as requested, add helpful style, lighting and detail words. Output only the prompt, max 60 words, no quotes.' },
          { role: 'user', content: ask },
        ],
      }),
    });
    if (r.ok) {
      const j = await r.json();
      const t = (j.choices?.[0]?.message?.content || '').trim();
      if (t) prompt = t.slice(0, 500);
    }
  } catch {}
  const seed = Math.floor(Math.random() * 1e6);
  const url = 'https://image.pollinations.ai/prompt/' + encodeURIComponent(prompt) +
    '?width=768&height=768&nologo=true&model=flux&seed=' + seed;
  return new Response(JSON.stringify({ url, prompt }), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}
