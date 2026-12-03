import http from 'node:http';
import { readFileSync } from 'node:fs';

const OLLAMA = 'http://127.0.0.1:11434/api/chat';
const MODEL = process.env.MODEL || 'gemma3:4b';
const PORT = process.env.PORT || 3000;

const STYLE = `You are a kind, honest AI helper talking directly to a university student about their major.
Always say "you" and "your". Never write "the student", "they" or "their" about the person you are talking to.
You are not their academic advisor. The advisor is a real person at their university.
Use short sentences and simple everyday English. No jargon.
Only use what the student told you. Never invent facts about them, salaries or statistics.
Be honest when the major does not fit. Never tell them they must change major; it is their choice.`;

// Gemma sometimes ends a JSON string with a curly quote and then never stops, so the schema forbids them.
const text = { type: 'string', pattern: '^[^"“”\\\\\\n]{2,400}$' };
const object = properties => ({ type: 'object', properties, required: Object.keys(properties) });
const USED = { 'a lot': 1, 'a little': 0.5, 'not at all': 0 };
const CLOSENESS = { 'same or very similar': 1, 'related field': 0.5, 'unrelated field': 0 };
const oneOf = scores => ({ type: 'string', enum: Object.keys(scores) });
const list = (count, items) => ({ type: 'array', minItems: count, maxItems: count, items });
const rateEach = items => object(Object.fromEntries(items.map(item => [item, oneOf(USED)])));

// The AI only rates single items; the overall match is worked out here so it stays consistent.
function match(scores) {
  const average = scores.reduce((sum, n) => sum + n, 0) / scores.length;
  return average >= 0.7 ? 'Strong' : average >= 0.3 ? 'Partial' : 'Weak';
}

const describe = a => `The student's answers:
- Current major: ${a.major[0]}
- Enjoys: ${a.enjoys.join('; ')}
- Good at: ${a.strengths.join('; ')}
- Wants from a job: ${a.values.join('; ')}
- Dream job: ${a.career[0] || 'not sure yet'}
- How they feel about their classes: ${a.feeling[0]}`;

const askModel = (body, signal) => fetch(OLLAMA, {
  method: 'POST',
  signal,
  body: JSON.stringify({ model: MODEL, keep_alive: '1h', ...body, options: { num_ctx: 8192, ...body.options } }),
}).then(async r => {
  if (!r.ok) throw new Error(`Ollama returned ${r.status}: ${await r.text()}`);
  return r;
});

async function askJson(schema, prompt, signal) {
  const r = await askModel({
    stream: false,
    format: schema,
    options: { temperature: 0, num_predict: 1200 },
    messages: [{ role: 'system', content: STYLE }, { role: 'user', content: prompt }],
  }, signal);
  return JSON.parse((await r.json()).message.content);
}

async function rateDreamJob(major, job, signal) {
  const { usual_degrees, closeness } = await askJson(object({ usual_degrees: list(4, text), closeness: oneOf(CLOSENESS) }), `A student studies "${major}" and wants this job: "${job}".
- usual_degrees: the four university degrees that people with this job most often have. Law and Medicine are normal first degrees here.
- closeness: compare "${major}" with the nearest of those four. "same or very similar" if they share most of their courses, "related field" if they share some, "unrelated field" if they share almost none.`, signal);
  const isUsual = usual_degrees.some(d => d.toLowerCase() === major.toLowerCase());
  return match([isUsual ? 1 : CLOSENESS[closeness]]);
}

async function report({ answers: a }, res, signal) {
  const [job] = a.career;
  const rated = await askJson(object({
    field_of_study: text,
    major_check: { type: 'string', enum: ['real major', 'not a major'] },
    interests: rateEach(a.enjoys),
    skills: rateEach(a.strengths),
    values: rateEach(a.values),
  }), `A student typed this as their major: "${a.major[0]}".
- field_of_study: the full English name of the university subject it means, or "unknown". Short names like CS, spelling mistakes and other languages are fine.
- major_check: "not a major" if it is random letters, an object, a joke or anything universities do not teach. Otherwise "real major".
- interests: for each thing the student enjoys, how much of it is in this major and its usual jobs?
- skills: for each thing the student is good at, how much does this major use it?
- values: for each thing the student wants from a job, how much do the usual jobs from this major offer it?`, signal);
  if (rated.major_check !== 'real major') return res.writeHead(422).end();

  const major = rated.field_of_study;
  const matchItems = ratings => match(Object.values(ratings).map(v => USED[v]));
  const matches = {
    interests: matchItems(rated.interests),
    skills: matchItems(rated.skills),
    career: job ? await rateDreamJob(major, job, signal) : matchItems(rated.values),
  };
  const meaning = { Strong: 'good match', Partial: 'some match', Weak: 'low match' };
  const show = ratings => Object.entries(ratings).map(([item, v]) => `${item}: used ${v}`).join('; ');

  const written = await askJson(object({
    interests: text, skills: text, career: text, summary: text,
    other_majors: list(3, object({ name: text, why: text })),
    next_steps: list(3, text),
  }), `${describe(a)}

This is how well ${major} fits them. The ratings are final, so explain them and do not argue against them.
- interests: ${meaning[matches.interests]} (${show(rated.interests)})
- skills: ${meaning[matches.skills]} (${show(rated.skills)})
- career: ${meaning[matches.career]} (${job ? `how close this major is to what people with the job "${job}" usually study` : show(rated.values)})

Write to the student:
- interests, skills, career: one sentence each that explains the rating using facts about the major.${job ? ` The career sentence must be about the job "${job}".` : ''}
- summary: two sentences with the main message. It must agree with the ratings.
- other_majors: three real university majors, different from ${major}, that suit these answers, each with a one-sentence why.
- next_steps: three small things they can do this month. One must be talking to their academic advisor.`, signal);

  for (const key of ['interests', 'skills', 'career']) written[key] = { match: matches[key], reason: written[key] };
  res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(written));
}

async function chat({ answers, report, messages }, res, signal) {
  const system = `${STYLE}
Answer in at most 4 short sentences, as plain text without lists or symbols.
Answer the question that was asked, with one practical thing to do or say.
Changing major can cost time and credits, and the rules differ between universities, so send them to their academic advisor for those.
${describe(answers)}

The result you already gave them: ${JSON.stringify(report)}

Important rules:
- You only help with majors, studying, careers, and talking to family about them. For anything else, such as writing code, homework or general questions, reply only: "Sorry, I can only help with majors and careers." Never write code.
- If the student sounds very upset or hopeless, do not talk about majors. Be kind, and tell them to talk today to someone they trust or the university counselor. If they might hurt themselves, tell them to call emergency services now.`;
  const r = await askModel({
    stream: true,
    options: { temperature: 0.3, num_predict: 300 },
    messages: [{ role: 'system', content: system }, ...messages.slice(-9)],
  }, signal);
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of r.body) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) if (line) res.write(JSON.parse(line).message?.content ?? '');
  }
  res.end();
}

async function readJson(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 50_000) throw new Error('Request too large');
  }
  return JSON.parse(body);
}

const routes = { '/api/report': report, '/api/chat': chat };

http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/') {
    return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(readFileSync(new URL('index.html', import.meta.url)));
  }
  const handler = req.method === 'POST' && routes[req.url];
  if (!handler) return res.writeHead(404).end();
  const closed = new AbortController();
  res.on('close', () => closed.abort());
  try {
    await handler(await readJson(req), res, closed.signal);
  } catch (err) {
    if (closed.signal.aborted) return;
    console.error(err);
    if (res.headersSent) res.destroy();
    else res.writeHead(500).end();
  }
}).listen(PORT, '127.0.0.1', () => console.log(`Ready: http://localhost:${PORT}`));
