import { API_BASE } from './apiConfig';
import { runWorkflow } from './runService';

const BASE = `${API_BASE}/planning`;

function headers(token) {
  return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

export async function generatePlan(token, onProgress) {
  return runWorkflow(token, "generate_plan", {}, onProgress);
}

export async function generateSubtasks(token, onProgress) {
  return runWorkflow(token, "generate_subtasks", {}, onProgress);
}

export async function schedulePlan(token, planId, onProgress) {
  return runWorkflow(token, "schedule_plan", { plan_id: planId }, onProgress);
}

export async function getLatestPlan(token) {
  const res = await fetch(`${BASE}/latest`, { headers: headers(token) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Failed to fetch plan (${res.status})`);
  return res.json();
}

export async function getPlan(token, planId) {
  const res = await fetch(`${BASE}/plans/${planId}`, { headers: headers(token) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Failed to fetch plan (${res.status})`);
  return res.json();
}

export async function reorderSubtasks(token, planId, taskId, subtaskIds) {
  const res = await fetch(`${BASE}/plans/${planId}/reorder`, {
    method: "POST",
    headers: headers(token),
    body: JSON.stringify({ task_id: taskId, subtask_ids: subtaskIds }),
  });
  if (!res.ok) throw new Error(`Reorder failed (${res.status})`);
  return res.json();
}

export async function updateSubtask(token, planId, subtaskId, taskId, data) {
  const res = await fetch(
    `${BASE}/plans/${planId}/subtasks/${subtaskId}?task_id=${encodeURIComponent(taskId)}`,
    { method: "PATCH", headers: headers(token), body: JSON.stringify(data) }
  );
  if (!res.ok) throw new Error(`Update failed (${res.status})`);
  return res.json();
}

export async function addSubtask(token, planId, data) {
  const res = await fetch(`${BASE}/plans/${planId}/subtasks`, {
    method: "POST",
    headers: headers(token),
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error(`Add subtask failed (${res.status})`);
  return res.json();
}

export async function deleteSubtask(token, planId, subtaskId, taskId) {
  const res = await fetch(
    `${BASE}/plans/${planId}/subtasks/${subtaskId}?task_id=${encodeURIComponent(taskId)}`,
    { method: "DELETE", headers: headers(token) }
  );
  if (!res.ok) throw new Error(`Delete failed (${res.status})`);
  return res.json();
}

export async function regeneratePlan(token, planId, onProgress) {
  return runWorkflow(token, "regenerate_plan", { plan_id: planId }, onProgress);
}

export async function getSchedule(token) {
  const res = await fetch(`${API_BASE}/schedule`, { headers: headers(token) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Failed to fetch schedule (${res.status})`);
  return res.json();
}

export async function getMixedSchedule(token) {
  const res = await fetch(`${API_BASE}/schedule/mixed`, { headers: headers(token) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Failed to fetch mixed schedule (${res.status})`);
  return res.json();
}

export async function generateMixedSchedule(token, onProgress) {
  return runWorkflow(token, "generate_mixed_schedule", {}, onProgress);
}

