import { API_BASE } from "./apiConfig";

const RUN_BASE = `${API_BASE}/runs`;
const POLL_INTERVAL_MS = 1200;
const MAX_WAIT_MS = 20 * 60 * 1000;

function authHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
}

async function readJson(response, message) {
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.detail || `${message} (${response.status})`);
  }
  return response.json();
}

export async function runWorkflow(token, workflow, inputData = {}, onProgress) {
  const idempotencyKey =
    globalThis.crypto?.randomUUID?.() ||
    `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const started = await readJson(
    await fetch(RUN_BASE, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify({
        workflow,
        input_data: inputData,
        idempotency_key: idempotencyKey,
      }),
    }),
    "Could not start workflow"
  );

  const startedAt = Date.now();
  const seenEvents = new Set();
  while (Date.now() - startedAt < MAX_WAIT_MS) {
    const [run, eventResponse] = await Promise.all([
      fetch(`${RUN_BASE}/${encodeURIComponent(started.run_id)}`, {
        headers: authHeaders(token),
      }).then((response) => readJson(response, "Could not read workflow status")),
      fetch(`${RUN_BASE}/${encodeURIComponent(started.run_id)}/events`, {
        headers: authHeaders(token),
      }).then((response) => readJson(response, "Could not read workflow progress")),
    ]);

    if (onProgress) {
      for (const event of eventResponse.events || []) {
        if (!seenEvents.has(event.event_id)) {
          seenEvents.add(event.event_id);
          onProgress(event);
        }
      }
    }

    if (run.status === "completed") return run.result;
    if (run.status === "failed") {
      throw new Error(run.error || "Workflow failed.");
    }

    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }

  const error = new Error("Workflow is still running; check its run status and try again.");
  error.runId = started.run_id;
  throw error;
}
