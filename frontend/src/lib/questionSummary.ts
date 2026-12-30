import type { QueryResult, QueryRow } from '../api.ts';

function mean(row: QueryRow, value: string) {
  if (row.metric === 'sleep') {
    const [hours, mins] = value.split(':');
    return `平均睡了 ${hours} 小时 ${Number(mins)} 分钟`;
  }
  if (row.metric === 'short') return `不足 6 小时的晚数为 ${value}（短睡晚数/总晚数）`;
  if (row.metric === 'bed' || row.metric === 'wake') return `平均${row.label}时间为 ${value}`;
  return `平均${row.label}为 ${value} ${row.unit}`;
}

function difference(row: QueryRow) {
  const change = row.change!;
  const label = row.metric === 'short' ? '短睡占比' : row.label;
  if (change === '持平') return label + change;
  if (row.metric === 'bed' || row.metric === 'wake') return label + change + '钟';
  if (row.metric === 'sleep') return (change.startsWith('+') ? '平均多睡 ' : '平均少睡 ') + change.slice(1) + '钟';
  const direction = change.startsWith('+') ? '增加' : '减少';
  const unit = row.metric === 'short' ? '' : ` ${row.unit}`;
  return label + direction + ' ' + change.slice(1) + unit;
}

// Use only the confirmed table, never the rejected text or a new model call.
export function questionSummary({ plan, groups, rows, timing }: Pick<QueryResult, 'plan' | 'groups' | 'rows' | 'timing'>) {
  const paired = groups.length === 2;
  const valid = rows.filter(r => r.eligible && r.cells.length === groups.length && (!paired || r.change));
  if (!valid.length) return '';
  if (!paired) return valid.slice(0, 3).map(r => mean(r, r.cells[0].value)).join('，') + '。';
  const short = plan.mode === 'compare_short_sleep';
  const sleep = valid.find(r => r.metric === 'sleep');
  let intro = '';
  if (short && sleep) {
    const cell = sleep.cells[1];
    intro = `有 ${Object.keys(cell.samples).length} 晚没睡满 6 小时，${mean(sleep, cell.value)}。`;
  }
  if (timing) return intro + timing;
  const scope = plan.split ? '后段比前段' : short && sleep ? '这几晚与睡满 6 小时的夜晚相比' : `「${groups[1]}」与「${groups[0]}」相比`;
  return intro + scope + '，' + valid.slice(0, 3).map(difference).join('，') + '。';
}
