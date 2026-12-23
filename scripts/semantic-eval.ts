// Runs the paraphrase queries of scripts/lib/semantic-eval.ts against the real model through the Workers AI REST API.
// Needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN (Workers AI: Read and Edit) in the environment. Touches no index and no board.
import { EVAL_MODEL, evalTexts, evaluate, reportOf, vectorsIn } from './lib/semantic-eval';

const { CLOUDFLARE_ACCOUNT_ID: accountID = '', CLOUDFLARE_API_TOKEN: token = '' } = process.env;

const main = async (): Promise<number> => {
  if (accountID === '' || token === '') {
    console.error('Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN (Workers AI: Read and Edit).');
    return 2;
  }
  const texts = evalTexts();
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountID}/ai/run/${EVAL_MODEL}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: texts }),
  });
  const vectors = response.ok ? vectorsIn(await response.json(), texts.length) : undefined;
  if (vectors === undefined) {
    console.error(`${EVAL_MODEL} did not answer ${texts.length} vectors of 1024 numbers (HTTP ${response.status}).`);
    return 2;
  }
  const rows = evaluate(vectors);
  process.stdout.write(`${reportOf(rows)}\n`);
  return rows.every(({ rank }) => rank === 1) ? 0 : 1;
};

process.exitCode = await main();
