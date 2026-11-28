// Run against a non-production server only: LOAD_URL=http://localhost:8787 npm run load -w server
// Creates 100 independent T1-style conversations and reports answer latency.
const base = process.env.LOAD_URL || "http://localhost:8787";
const concurrency = Number(process.env.LOAD_CONCURRENCY || 100);
if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 500) throw new Error("LOAD_CONCURRENCY must be 1-500");
const host = new URL(base).hostname;
if (!['localhost', '127.0.0.1', '::1'].includes(host) && process.env.LOAD_ALLOW_REMOTE !== 'yes') {
  throw new Error("Remote load tests require LOAD_ALLOW_REMOTE=yes");
}
const post = async (path, body) => {
  const response = await fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.json();
};
const results = await Promise.allSettled(Array.from({ length: concurrency }, async () => {
  const started = performance.now();
  const session = await post("/api/session", { phone: "9000000001" });
  const found = await post(`/api/session/${session.sessionId}/turn`, { text: "Kal shaam medical store pe 450 rupaye kate", confidence: 0.95 });
  if (found.phase !== "confirm") throw new Error(`unexpected phase: ${found.phase}`);
  const answer = await post(`/api/session/${session.sessionId}/turn`, { text: "haan", confidence: 0.95 });
  if (answer.card !== "green") throw new Error(`unexpected answer card: ${answer.card}`);
  return performance.now() - started;
}));
const times = results.filter((item) => item.status === "fulfilled").map((item) => item.value).sort((a, b) => a - b);
const failures = results.filter((item) => item.status === "rejected");
const percentile = (p) => times.length ? Math.round(times[Math.min(times.length - 1, Math.ceil(p * times.length) - 1)]) : null;
console.log(JSON.stringify({ requests: concurrency, succeeded: times.length, failed: failures.length,
  answerLatencyMs: { p50: percentile(0.5), p90: percentile(0.9), p99: percentile(0.99) },
  sampleError: failures[0]?.reason?.message ?? null }, null, 2));
if (failures.length) process.exitCode = 1;
