const axios = require('axios');

const FIRECRAWL_BASE = 'https://api.firecrawl.dev/v1';

function getProviderMessage(err) {
  const status = err?.response?.status;
  const data = err?.response?.data;
  const message =
    data?.error ||
    data?.message ||
    data?.detail ||
    (typeof data === 'string' ? data : null) ||
    err?.message ||
    'Unknown Firecrawl error';

  return { status, message: String(message) };
}

function isQuotaError(status, message) {
  return status === 402 || status === 429 || /quota|limit exceeded|credits/i.test(message || '');
}

function makeFirecrawlError(err, query) {
  const { status, message } = getProviderMessage(err);
  const wrapped = new Error(message);
  wrapped.status = status || 500;
  wrapped.code = isQuotaError(status, message) ? 'FIRECRAWL_QUOTA_EXCEEDED' : 'FIRECRAWL_REQUEST_FAILED';
  wrapped.query = query;
  return wrapped;
}

async function firecrawlSearch({ apiKey, query, limit }) {
  try {
    const response = await axios.post(
      `${FIRECRAWL_BASE}/search`,
      {
        query,
        limit,
        scrapeOptions: { formats: ['markdown'] },
      },
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        timeout: 20000,
      }
    );

    return response.data?.data || response.data?.results || [];
  } catch (err) {
    throw makeFirecrawlError(err, query);
  }
}

async function searchQuestions({ interviewType, company, role, difficulty = 'hardest' }) {
  const apiKey = process.env.FIRECRAWL_API_KEY;

  if (!apiKey || apiKey === 'fc-your-key-here') {
    const err = new Error('FIRECRAWL_API_KEY is missing or invalid.');
    err.status = 500;
    err.code = 'FIRECRAWL_KEY_MISSING';
    throw err;
  }

  const queries = [
    // Glassdoor — real interview reports
    `${difficulty} ${company} ${role} interview questions site:glassdoor.com`,

    // Reddit — honest brutally-detailed threads
    `${company} ${role} interview questions experience site:reddit.com`,

    // Blind / TeamBlind — insider candid posts
    `${company} ${role} interview questions site:teamblind.com`,

    // X / Twitter — real-time interview experiences
    `${company} ${role} interview questions experience site:x.com OR site:twitter.com`,

    // Quora — detailed Q&A answer threads
    `hardest ${company} ${role} interview questions site:quora.com`,

    // Levels.fyi — compensation + interview intel
    `${company} ${role} interview questions site:levels.fyi`,

    // Hacker News — technical / startup interview threads
    `${company} ${role} interview questions site:news.ycombinator.com`,

    // LinkedIn — professional posts sharing interview experiences
    `${company} ${role} interview questions experience site:linkedin.com`,

    // Indeed — candidate interview reviews
    `${company} ${role} interview questions site:indeed.com`,

    // CareerCup — curated interview question database
    `${company} ${role} interview questions site:careercup.com`,
  ];

  const results = [];

  // Keep usage predictable: small sequential batch to reduce quota spikes.
  for (let i = 0; i < queries.length; i++) {
    try {
      const data = await firecrawlSearch({ apiKey, query: queries[i], limit: 2 });
      for (const item of data) {
        results.push({
          source: item.url || '',
          title: item.title || '',
          platform: detectPlatform(item.url || ''),
          content: (item.markdown || item.description || '').slice(0, 2000),
        });
      }

      if (results.length >= 12) {
        break;
      }
    } catch (err) {
      if (err.code === 'FIRECRAWL_QUOTA_EXCEEDED') {
        throw err;
      }

      console.error('[firecrawl] query failed:', queries[i], '|', err.message);
    }
  }

  // Deduplicate by URL
  const seen = new Set();
  const unique = results.filter((r) => {
    if (seen.has(r.source)) return false;
    seen.add(r.source);
    return true;
  });

  // If too few results and we searched with a company, retry with just role
  if (unique.length < 5 && company && company !== 'top tech companies') {
    console.log(`[firecrawl] Only ${unique.length} results for "${company} ${role}" — retrying with role only`);
    const fallback = await searchQuestions({ interviewType, company: '', role, difficulty });
    for (const r of fallback) {
      if (!seen.has(r.source)) {
        seen.add(r.source);
        unique.push(r);
      }
    }
  }

  return unique;
}

function detectPlatform(url) {
  if (url.includes('glassdoor')) return 'Glassdoor';
  if (url.includes('reddit')) return 'Reddit';
  if (url.includes('teamblind') || url.includes('blind')) return 'Blind';
  if (url.includes('x.com') || url.includes('twitter')) return 'X (Twitter)';
  if (url.includes('quora')) return 'Quora';
  if (url.includes('levels.fyi')) return 'Levels.fyi';
  if (url.includes('ycombinator')) return 'Hacker News';
  if (url.includes('linkedin')) return 'LinkedIn';
  if (url.includes('indeed')) return 'Indeed';
  if (url.includes('careercup')) return 'CareerCup';
  return 'Web';
}

async function searchFollowup({ topic }) {
  const apiKey = process.env.FIRECRAWL_API_KEY;

  if (!apiKey || apiKey === 'fc-your-key-here') {
    const err = new Error('FIRECRAWL_API_KEY is missing or invalid.');
    err.status = 500;
    err.code = 'FIRECRAWL_KEY_MISSING';
    throw err;
  }

  const queries = [
    `best answer to "${topic}" interview question site:reddit.com`,
    `how to answer "${topic}" interview question site:quora.com`,
    `"${topic}" interview answer example site:glassdoor.com`,
  ];

  const parts = [];
  for (let i = 0; i < queries.length; i++) {
    try {
      const data = await firecrawlSearch({ apiKey, query: queries[i], limit: 2 });
      for (const r of data) {
        const text = (r.markdown || r.description || '').slice(0, 800);
        if (text) parts.push(text);
      }
    } catch (err) {
      if (err.code === 'FIRECRAWL_QUOTA_EXCEEDED') {
        throw err;
      }

      console.error('[firecrawl] followup query failed:', queries[i], '|', err.message);
    }
  }

  return parts.join('\n\n').slice(0, 4000);
}

module.exports = { searchQuestions, searchFollowup };
