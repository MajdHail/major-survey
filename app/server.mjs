// Runs the Cloudflare Worker on this computer, with Ollama in place of Cloudflare's AI.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import worker from './worker.mjs';

const MODEL = process.env.MODEL || 'granite4:micro-h';
const PORT = process.env.PORT || 3000;

const env = {
  LIMITER: { limit: async () => ({ success: true }) },
  AI: {
    async run(_, { messages, response_format, temperature, max_tokens }) {
      const r = await fetch('http://127.0.0.1:11434/api/chat', {
        method: 'POST',
        body: JSON.stringify({ model: MODEL, stream: false, keep_alive: '1h', messages, format: response_format?.json_schema, options: { temperature, num_predict: max_tokens, num_ctx: 4096 } }),
      });
      if (!r.ok) throw new Error(`Ollama returned ${r.status}: ${await r.text()}`);
      const { message, prompt_eval_count: input, eval_count: output } = await r.json();
      return { choices: [{ message }], usage: { neurons: (input * 1542 + output * 10158) / 1e6 } };
    },
  },
};

http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/') {
    return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(readFileSync(new URL('public/index.html', import.meta.url)));
  }
  if (req.method === 'GET' && req.url === '/logo.jpg') {
    return res.writeHead(200, { 'Content-Type': 'image/jpeg' }).end(readFileSync(new URL('public/logo.jpg', import.meta.url)));
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = req.method === 'POST' ? Buffer.concat(chunks) : undefined;
  const response = await worker.fetch(new Request(`http://localhost${req.url}`, { method: req.method, body }), env);
  res.writeHead(response.status, Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));
}).listen(PORT, '127.0.0.1', () => console.log(`Ready: http://localhost:${PORT}`));
