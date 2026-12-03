const MODEL = '@cf/ibm-granite/granite-4.0-h-micro';

const USED = { 'a lot': 1, 'a little': 0.5, 'not at all': 0 };
const object = properties => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const rateEach = items => object(Object.fromEntries(items.map(item => [item, { type: 'string', enum: Object.keys(USED) }])));
const list = (count, items) => ({ type: 'array', minItems: count, maxItems: count, items });
const text = { type: 'string' };

const average = scores => scores.reduce((sum, n) => sum + n, 0) / scores.length;
const match = score => score > 0.75 ? 'Strong' : score >= 0.3 ? 'Partial' : 'Weak';

class HttpError extends Error {
  constructor(status) { super(`HTTP ${status}`); this.status = status; }
}

const isText = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const isPicks = v => Array.isArray(v) && v.length > 0 && v.length <= 8 && v.every(item => isText(item, 50));

function readAnswers(a) {
  const job = a?.career?.[0];
  if (!isText(a?.major?.[0], 100) || !isPicks(a.enjoys) || !isPicks(a.strengths) || !isPicks(a.values) || (job && !isText(job, 100))) throw new HttpError(400);
  return { major: a.major[0], enjoys: a.enjoys, strengths: a.strengths, values: a.values, job };
}

async function askModel(env, options) {
  const { choices, usage } = await env.AI.run(MODEL, options);
  console.log(`${usage?.neurons?.toFixed(2)} neurons`);
  return choices?.[0]?.message?.content ?? '';
}

async function askJson(env, schema, prompt, max_tokens) {
  // Cloudflare does not guarantee the schema is followed, so check the reply and try once more.
  for (let attempt = 0; attempt < 2; attempt++) {
    const reply = await askModel(env, {
      messages: [{ role: 'user', content: prompt }],
      response_format: { type: 'json_schema', json_schema: schema },
      temperature: attempt * 0.3,
      max_tokens,
    });
    try {
      const value = JSON.parse(reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1));
      if (fits(schema, value)) return value;
    } catch {}
    console.error('Unusable AI reply');
  }
  throw new HttpError(502);
}

function fits(schema, value) {
  if (schema.type === 'object') return !!value && Object.entries(schema.properties).every(([key, s]) => fits(s, value[key]));
  if (schema.type === 'array') return Array.isArray(value) && value.length === schema.minItems && value.every(v => fits(schema.items, v));
  return schema.enum ? schema.enum.includes(value) : isText(value, 400);
}

function explain(ratings, labels) {
  return Object.keys(USED).map((level, i) => {
    const items = Object.keys(ratings).filter(key => ratings[key] === level);
    return items.length ? `${labels[i]}: ${items.join(', ').toLowerCase()}.` : '';
  }).filter(Boolean).join(' ');
}

async function rate(env, question, items, labels) {
  const ratings = await askJson(env, rateEach(items), `${question} Rate each: ${items.join('; ')}. Reply in JSON with "a lot", "a little" or "not at all".`, 250);
  return { match: match(average(Object.values(ratings).map(v => USED[v]))), reason: explain(ratings, labels) };
}

const COMMON_WORDS = ['science', 'sciences', 'studies', 'management', 'applied', 'general'];
const keywords = major => major.toLowerCase().split(/[^a-z]+/).filter(w => w.length > 2 && !COMMON_WORDS.includes(w)).map(w => w.slice(0, 5));

// The job is asked about without the major, because this small model otherwise calls every major a match.
async function rateJob(env, major, job) {
  const { majors } = await askJson(env, object({ majors: list(5, text) }), `Which 5 university majors best prepare someone for this job: "${job}"? Best first. Use common major names such as Law, Medicine, Computer Science, Business Administration. Reply in JSON: {"majors": [...]}`, 100);
  const { shared } = await askJson(env, object({ shared: { type: 'string', enum: ['most', 'some', 'almost none'] } }), `Are the courses in ${major} similar to the courses in ${majors[0]}? Reply in JSON: {"shared": "most"}, {"shared": "some"} or {"shared": "almost none"}.`, 20);
  const isListed = majors.some(m => keywords(m).some(w => keywords(major).includes(w)));
  return {
    match: shared === 'most' ? 'Strong' : isListed ? 'Partial' : 'Weak',
    reason: `People with this job often study ${majors[0]}, ${majors[1]} or ${majors[2]}.`,
  };
}

async function report({ answers }, env) {
  const a = readAnswers(answers);
  const { subject } = await askJson(env, object({ subject: text }), `Which university major does "${a.major}" mean? It may be a short name, misspelled or in another language. Reply in JSON: {"subject": "full English name"}. If it is not something universities teach, use "none".`, 40);
  if (/^(none|unknown)\b/i.test(subject)) throw new HttpError(422);

  const [interests, skills, career, ideas] = await Promise.all([
    rate(env, `How much do students of ${subject} do these things in their classes and jobs?`, a.enjoys, [`A big part of ${subject}`, 'A small part', 'Not really part of it']),
    rate(env, `How much does studying ${subject} need these skills?`, a.strengths, [`Very useful in ${subject}`, 'A little useful', 'Not really needed']),
    a.job ? rateJob(env, subject, a.job) : rate(env, `How much do the usual jobs after studying ${subject} offer these things?`, a.values, ['Common in jobs from this major', 'Sometimes', 'Not common']),
    askJson(env, object({ other_majors: list(3, object({ name: text, why: text })), next_steps: list(2, text) }), `A student of ${subject} enjoys: ${a.enjoys.join('; ')}. Good at: ${a.strengths.join('; ')}.${a.job ? ` Dream job: ${a.job}.` : ''}
Reply in JSON, in simple English, speaking to the student as "you".
other_majors: 3 university majors, not ${subject}, that suit them. why: at most 10 words.
next_steps: 2 small things to try this month, at most 12 words each. Do not mention advisors.`, 250),
  ]);
  return Response.json({ interests, skills, career, ...ideas });
}

// Fixed reply, because the small model sometimes leaves out the emergency advice.
const CRISIS = /hopeless|suicid|self.?harm|(kill|hurt|harm|cut)(ing)? my ?self|(end|hate|ending) my life|(want|wanna|going) (to )?die|don.?t want to (live|be alive)|انتحار|انتحر|[اأ]قتل نفسي|[اأ]ريد [اأ]ن [اأ]موت|بدي [اأ]موت/i;
const CRISIS_REPLY = "I'm really sorry you feel this way. You don't have to handle it alone. Please talk to someone you trust or a counselor today. If you might hurt yourself, call emergency services now.";

async function chat({ answers, question }, env) {
  const a = readAnswers(answers);
  if (!isText(question, 300)) throw new HttpError(400);
  if (CRISIS.test(question)) return new Response(CRISIS_REPLY);
  const reply = await askModel(env, {
    messages: [
      { role: 'system', content: `You help a university student with majors, studying, careers and telling family about them. Reply in 1 or 2 short, simple sentences with a direct answer. No lists. Do not send them to an advisor. Changing major is possible but can cost time and credits.
If asked for anything else, such as code or homework, reply only: "Sorry, I can only help with majors and careers."
If they sound hopeless or very upset, be kind and tell them to talk to someone they trust today, and to call emergency services if they might hurt themselves.
Student: studies ${a.major}; enjoys ${a.enjoys.join(', ')}${a.job ? `; wants to be: ${a.job}` : ''}.` },
      { role: 'user', content: question },
    ],
    temperature: 0.3,
    max_tokens: 90,
  });
  if (!isText(reply, 2000)) throw new HttpError(502);
  return new Response(reply.trim());
}

const oneOf = (...options) => v => options.includes(v);
const optional = max => v => v === undefined || isText(v, max);
const SURVEY = {
  major: v => isText(v, 100),
  year: oneOf('1', '2', '3', '4', '5+'),
  reasons: optional(300),
  fits_interests: oneOf('1', '2', '3', '4', '5'),
  fits_skills: oneOf('1', '2', '3', '4', '5'),
  fits_career: oneOf('1', '2', '3', '4', '5'),
  changing_major: oneOf('Never', 'Sometimes', 'Seriously', 'Already changed'),
  strengths: optional(300),
  career_goal: optional(200),
  would_use_app: oneOf('Yes', 'Maybe', 'No'),
  app_wish: optional(2000),
  email: optional(254),
};

async function survey(data, env) {
  const names = Object.keys(SURVEY);
  if (!names.every(name => SURVEY[name](data[name]))) throw new HttpError(400);
  await env.DB.prepare(`INSERT INTO answers (${names}) VALUES (${names.map(() => '?')})`).bind(...names.map(name => data[name] ?? null)).run();
  // The survey page is on GitHub Pages, so the browser needs permission to read this reply.
  return new Response('ok', { headers: { 'Access-Control-Allow-Origin': 'https://majdhail.github.io' } });
}

const routes = { '/api/report': report, '/api/chat': chat, '/api/survey': survey };

export default {
  async fetch(request, env) {
    const handler = request.method === 'POST' && routes[new URL(request.url).pathname];
    if (!handler) return new Response(null, { status: 404 });
    try {
      // ponytail: per-IP, so a class on one Wi-Fi shares it; add Turnstile if someone drains the daily allowance.
      const { success } = await env.LIMITER.limit({ key: request.headers.get('cf-connecting-ip') || 'local' });
      if (!success) throw new HttpError(429);
      const body = await request.text();
      if (body.length > 5000) throw new HttpError(413);
      let data;
      try { data = JSON.parse(body); } catch { throw new HttpError(400); }
      return await handler(data ?? {}, env);
    } catch (err) {
      if (err instanceof HttpError) return new Response(null, { status: err.status });
      console.error(err);
      return new Response(null, { status: /4006|daily free allocation/i.test(err.message) ? 503 : 500 });
    }
  },
};
