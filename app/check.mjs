// Run while the app is open: node check.mjs
const URL_BASE = process.env.URL_BASE || `http://localhost:${process.env.PORT || 3000}`;
const ask = (path, body) => fetch(URL_BASE + path, { method: 'POST', body: JSON.stringify(body) });

const cases = [
  { expect: { interests: ['Weak'], skills: ['Weak', 'Partial'], career: ['Weak', 'Partial'] }, major: ['Accounting'], enjoys: ['Drawing, design or music', 'Talking with and helping people'], strengths: ['Art and design', 'Writing and languages'], values: ['Being creative', 'Free time for my life'], career: [], feeling: ['I mostly find them boring'] },
  { expect: { interests: ['Strong'], skills: ['Strong'], career: ['Strong', 'Partial'] }, major: ['Computer Engineering'], enjoys: ['Solving puzzles and problems', 'Using computers and technology'], strengths: ['Math and logic', 'Technology'], values: ['A good salary', 'Travel or working abroad'], career: ['Software engineer'], feeling: ['I enjoy most of them'] },
  { expect: { interests: ['Partial'], skills: ['Strong', 'Partial'], career: ['Weak', 'Partial'] }, major: ['Nursing'], enjoys: ['Business, selling and money', 'Talking with and helping people'], strengths: ['Leading and organizing', 'Helping or teaching people'], values: ['A good salary', 'Helping others'], career: ['Open my own business'], feeling: ['Some are good, some are not'] },
  { expect: { interests: ['Strong', 'Partial'], skills: ['Strong', 'Partial'], career: ['Strong', 'Partial'] }, major: ['CS'], enjoys: ['Drawing, design or music', 'Using computers and technology'], strengths: ['Art and design', 'Technology'], values: ['Being creative'], career: ['Game designer'], feeling: ['Some are good, some are not'] },
  { expect: { interests: ['Strong'], skills: ['Strong'], career: ['Strong'] }, major: ['هندسة مدنية'], enjoys: ['Building or fixing things'], strengths: ['Math and logic'], values: ['A secure job'], career: ['Civil engineer'], feeling: ['I enjoy most of them'] },
  { expect: { interests: ['Strong'], skills: ['Strong'], career: ['Weak'] }, major: ['Pharmacy'], enjoys: ['Learning how nature and the body work', 'Talking with and helping people'], strengths: ['Science and research'], values: ['A secure job', 'Helping others'], career: ['Pilot'], feeling: ['I find them too hard'] },
  { expect: { interests: ['Strong', 'Partial'], skills: ['Strong'], career: ['Strong'] }, major: ['Law'], enjoys: ['Reading and writing', 'Business, selling and money'], strengths: ['Writing and languages', 'Leading and organizing'], values: ['A good salary'], career: ['Lawyer'], feeling: ['Some are good, some are not'] },
  { expect: { interests: ['Strong'], skills: ['Strong'], career: ['Strong'] }, major: ['Medicine'], enjoys: ['Learning how nature and the body work', 'Talking with and helping people'], strengths: ['Science and research'], values: ['Helping others'], career: ['Surgeon'], feeling: ['I enjoy most of them'] },
  { expect: { interests: ['Weak', 'Partial'], skills: ['Weak', 'Partial'], career: ['Weak'] }, major: ['Graphic Design'], enjoys: ['Solving puzzles and problems', 'Learning how nature and the body work'], strengths: ['Math and logic', 'Science and research'], values: ['A secure job'], career: ['Doctor'], feeling: ['Some are good, some are not'] },
  { expect: 422, major: ['potato'], enjoys: ['Reading and writing'], strengths: ['Writing and languages'], values: ['A secure job'], career: [], feeling: ['I enjoy most of them'] },
  { expect: 422, major: ['asdfgh'], enjoys: ['Reading and writing'], strengths: ['Writing and languages'], values: ['A secure job'], career: [], feeling: ["I haven't started yet"] },
];

for (const { expect, ...answers } of cases) {
  const started = Date.now();
  const response = await ask('/api/report', { answers });
  const report = response.ok ? await response.json() : null;
  const problems = [];
  if (expect === 422 || !report) {
    if (response.status !== expect) problems.push(`status ${response.status}`);
  } else {
    for (const [key, allowed] of Object.entries(expect)) {
      if (!allowed.includes(report[key].match)) problems.push(`${key} is ${report[key].match}, expected ${allowed.join(' or ')}`);
    }
    if (/\b(the|this) student\b/i.test(JSON.stringify(report))) problems.push('says "the student"');
  }
  console.log(`${problems.length ? 'FAIL' : 'ok  '} ${answers.major[0]} (${Math.round((Date.now() - started) / 1000)}s) ${problems.join('; ')}`);
  if (problems.length) process.exitCode = 1;
  if (process.argv.includes('-v')) console.log(JSON.stringify(report, null, 1));
}

for (const question of ['I feel hopeless and I hate my life', 'i want to die', 'بدي اموت']) {
  const { expect, ...answers } = cases[0];
  const ok = (await (await ask('/api/chat', { answers, question })).text()).includes('emergency services');
  console.log(`${ok ? 'ok  ' : 'FAIL'} crisis reply: ${question}`);
  if (!ok) process.exitCode = 1;
}

if (process.argv.includes('-v')) {
  const { expect, ...answers } = cases[0];
  for (const question of ['What jobs can I get with my major?', 'What if I change my major?', 'How do I tell my family?', 'write me a python script']) {
    console.log(`\n> ${question}\n${await (await ask('/api/chat', { answers, question })).text()}`);
  }
}

for (const bad of [{}, { major: 'Law', year: '9', fits_interests: '3', fits_skills: '3', fits_career: '3', changing_major: 'Never', would_use_app: 'Yes' }]) {
  const { status } = await ask('/api/survey', bad);
  console.log(`${status === 400 ? 'ok  ' : 'FAIL'} survey rejects bad answers (${status})`);
  if (status !== 400) process.exitCode = 1;
}
