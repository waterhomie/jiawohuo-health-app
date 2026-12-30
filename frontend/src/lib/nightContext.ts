import type { SleepDetail } from '../api.ts';

export type NightAnswer = { scope: SleepDetail[]; rows: SleepDetail[]; text: string };
const numeral = (s: string) => s === '两' ? 2 : Number(s) || '零一二三四五六七八九十'.indexOf(s);
export function nightDuration(minutes: number) {
  return `${Math.floor(minutes / 60)}小时${minutes % 60 ? `${minutes % 60}分` : ''}`;
}
const day = (n: SleepDetail) => n.day.slice(5).replace('-', '.');
const bedtime = (n: SleepDetail) => n.bed < '12:00' ? `1${n.bed}` : `0${n.bed}`;

// Resolve references against the visible finding, not a fresh three-month query.
export function nightContext(question: string, all: SleepDetail[], prior?: SleepDetail[], fromComparison = false): NightAnswer | undefined {
  const q = question.replace(/\s/g, '');
  if (!all.length || /为什么|为啥|自然醒|正常吗|怎么回事|怎么会|如何改善|怎么调整|怎么改善|怎么做|怎么办|建议|原因|影响|危险|死|疼|不舒服|呼吸|体重|运动|步数|饮食|热量|药|病|比较|相比|还是|对比/.test(q)) return;
  const count = q.replace(/哪一/g, '哪').replace(/(?:最近|近|最后)14天/g, '').match(/(?:那|这|其中|总共|全部|另外|剩下的?|之前的?)?(\d+|[一二两三四五六七八九十])个?(?:晚|夜|天)/)?.[1];
  const n = count ? numeral(count) : undefined;
  const recent = all.filter(r => r.recent), earlier = all.filter(r => !r.recent);
  const recentOnly = /(?:近|最后|最近)(?:两|2)周|(?:近|最后|最近)14天/.test(q);
  const earlierOnly = /此前|之前的|剩下|另外|其余/.test(q);
  const explicitAll = /全部|所有|全期|整个|三个月/.test(q);
  const extreme = /最短|最少|最长|最多|最早醒|最晚醒|醒.{0,3}最[早晚]|入睡最[早晚]|最[早晚]入睡/.test(q);
  const filter = /排除周末|不算周末|去掉周末|只看工作日|只看周末/.test(q);
  if (filter && fromComparison && !n && !extreme && !/明细|逐晚|分别|哪几晚/.test(q)) return;
  const ref = /(?:那|这|哪|几)(?:几|些|个)?(?:个)?(?:晚|天|夜)|没睡满|不足6小时|短睡|睡得短|睡不够/.test(q);
  if (!(n || ref || recentOnly || earlierOnly || prior)) return;
  if (!prior && !n && !/没睡满|不足6小时|短睡|睡得短|睡不够|那几晚|这几晚|哪几晚|那些夜晚/.test(q)) return;
  if (/(?:最近|过去|连续|近)(?!14天)\d+天|(?:近|过去)[一二两三四五六七八九十]+天/.test(q)) return;
  if (!(/具体|详情|明细|情况|哪[天晚几些]|哪些|那几|另[外两]|剩下|哪一|怎样|如何|怎么样|怎么[样的]|列出|分别|日期|几点|多久|怎么样|看一下|看看|睡了多少|平均|记录|入睡时间|醒来时间/.test(q) || extreme || (n && /^(那|这).{1,4}(晚|夜)上?呢?[？?]?$/.test(q)) || (filter && prior))) return;
  if (!prior && !ref && !/那|这|睡|醒|晚上|夜晚/.test(q)) return;
  if (/\d+月|昨天|今天|前天|上周|本周|过去\d+天/.test(q)) return;
  let scope = explicitAll ? all : earlierOnly ? earlier : recentOnly ? recent : prior ?? all;
  if (n && !recentOnly && !earlierOnly && !explicitAll && n !== scope.length) {
    const matches = [all, recent, earlier].filter(set => set.length === n);
    if (matches.length === 1) scope = matches[0];
    else return {scope: prior ?? all, rows: [], text: `这段时间共 ${all.length} 晚不足 6 小时，最后两周有 ${recent.length} 晚。你想看哪个时段？`};
  }
  if (filter) scope = scope.filter(r => [0,6].includes(new Date(r.day).getUTCDay()) === q.includes('只看周末'));
  if (!scope.length) return {scope: prior ?? all, rows: [], text: '这组里没有符合条件的夜晚。'};
  const rows = [...scope].sort((a,b) => a.day.localeCompare(b.day));
  const range = scope === recent ? '最后两周的' : scope === earlier ? '此前的' : '';
  if (extreme) {
    const measure = q.includes('醒') ? '醒来' : q.includes('入睡') ? '入睡' : '睡眠时长';
    const value = (r: SleepDetail) => measure === '醒来' ? r.wake : measure === '入睡' ? bedtime(r) : r.minutes;
    const high = /最长|最多|最晚/.test(q);
    const best = rows.reduce((a,b) => (high ? value(a) > value(b) : value(a) < value(b)) ? a : b);
    const selected = rows.filter(r => value(r) === value(best));
    const label = measure === '睡眠时长' ? (high ? '睡得最长' : '睡得最短') : measure + (high ? '最晚' : '最早');
    return {scope, rows:selected, text:`这 ${scope.length} 晚里，${selected.map(day).join('、')}${label}，${measure === '睡眠时长' ? nightDuration(best.minutes) : measure === '醒来' ? best.wake : best.bed}。`};
  }
  const avg = Math.round(rows.reduce((sum,r) => sum + r.minutes,0) / rows.length);
  const latest = rows.reduce((a,b) => a.wake > b.wake ? a : b);
  return {scope, rows, text:`${range}这 ${rows.length} 晚平均睡了 ${nightDuration(avg)}。` + (rows.length > 1 ? `最晚醒来是 ${latest.wake}。` : '')};
}
