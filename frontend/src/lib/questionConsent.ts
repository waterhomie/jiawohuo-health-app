import type { Question, QueryPlan, QueryResult } from '../api.ts';

function hasWeight(plan?: QueryPlan) {
  return plan?.by === 'weight' || !!plan?.metrics.includes('weight');
}

export function sensitiveQuestion(input: Pick<Question, "question" | "previous">) {
  return hasWeight(input.previous) || /体重|称重|公斤|千克|斤|weight|kg/i.test(input.question);
}

export function automaticSummary(input: Question, result: QueryResult) {
  const { plan, rows, message } = result;
  const first = new Date(input.date + 'T00:00:00Z');
  first.setUTCDate(first.getUTCDate() - input.days + 1);
  return !!message && !sensitiveQuestion(input) && !hasWeight(plan) &&
    !rows.some(row => row.metric === 'weight') && !result.comparisons.weight &&
    plan.start >= first.toISOString().slice(0, 10) && plan.start <= plan.end && plan.end <= input.date &&
    rows.some(row => row.eligible && row.cells.every(cell => Object.keys(cell.samples).length >= 5));
}
