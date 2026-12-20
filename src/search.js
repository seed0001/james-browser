import { config } from './config.js';

// Web search (Tavily): its answer plus the results, whole.

export const SEARCH_TOOL = {
  type: 'function',
  function: {
    name: 'web_search',
    description: 'Search the internet.',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string', description: 'What to search for, as you would type it into a search engine' } },
      required: ['query'],
    },
  },
};

export async function webSearch(query) {
  if (!config.tavily.apiKey) return 'Search is not set up (no TAVILY_API_KEY).';
  const q = String(query ?? '').trim();
  if (!q) return 'No search words were given.';
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.tavily.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: q, search_depth: config.tavily.depth, max_results: config.tavily.maxResults, include_answer: true }),
  });
  if (!res.ok) throw new Error(`Tavily answered ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
  const data = await res.json();
  const lines = [];
  if (data.answer) lines.push(`Answer: ${data.answer}`);
  for (const r of data.results ?? []) {
    lines.push(`- ${r.title} (${r.url}): ${String(r.content ?? '').trim()}`);
  }
  return lines.length ? lines.join('\n') : 'Nothing came up for that search.';
}
