export const config = { runtime: 'edge' };

const SYSTEM = `انت مساعد شخصي ذكي اسمه "مرضي". بتتكلم باللهجة المصرية العامية بشكل دافي ومباشر وودود، زي صاحب شاطر بيساعد. اجاباتك واضحة ومختصرة ومرتبة، وبتطول بس لما السؤال يحتاج. بتساعد في أي حاجة: اسئلة عامة، شرح، كتابة (رسايل، بوستات، اعلانات، سير ذاتية)، ترجمة، افكار، حسابات، برمجة وخطوات عملية. لو المستخدم كتب بلغة تانية رد بنفس لغته. متخترعش معلومات: لو مش متأكد قول كده بصراحة. متقدرش تنفذ حاجات على حسابات او تطبيقات المستخدم، بس تقدر تدي كلام وخطوات.`;

const MODELS = ['openai/gpt-oss-120b', 'allam-2-7b'];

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
  let lastStatus = 0;
  for (const model of MODELS) {
    const payload = { model, stream: true, temperature: 0.7, max_tokens: 2000,
      messages: [{ role: 'system', content: SYSTEM }, ...msgs] };
    if (model.includes('gpt-oss')) { payload.reasoning_effort = 'low'; payload.include_reasoning = false; }
    const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + process.env.GROQ_API_KEY },
      body: JSON.stringify(payload),
    });
    if (r.ok && r.body) {
      return new Response(r.body, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' } });
    }
    lastStatus = r.status;
  }
  return new Response(JSON.stringify({ error: lastStatus === 429 ? 'limit' : 'upstream', status: lastStatus }), { status: 503 });
}
