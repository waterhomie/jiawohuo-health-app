import type { ReactNode } from 'react';

function inlineText(text: string) {
  return text.split(/(\*\*[^*\n]+\*\*|__[^_\n]+__|`[^`\n]+`)/g).map((part, i) => {
    if (i % 2 === 0) return part;
    return part.startsWith('`') ? <code key={i}>{part.slice(1,-1)}</code> : <b key={i}>{part.slice(2,-2)}</b>;
  });
}

export function InlineText({ text }: { text: string }) { return inlineText(text); }

export function ReplyText({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  const lines = text.trim().split(/\r?\n/).map(line => line.trim());
  const list = /^(?:(\d{1,4})[.)]|[-+*])\s+(.+)$/;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const heading = line.match(/^#{1,6}\s+(.+)$/) ?? line.match(/^\*\*([^*]+)\*\*$/);
    if (heading) {
      blocks.push(<h5 key={i}>{inlineText(heading[1])}</h5>);
      continue;
    }
    const item = line.match(list);
    if (item) {
      const items = [<li key={i}>{inlineText(item[2])}</li>];
      while (i + 1 < lines.length) {
        const next = lines[i + 1].match(list);
        if (!next || !!next[1] !== !!item[1]) break;
        items.push(<li key={++i}>{inlineText(next[2])}</li>);
      }
      blocks.push(item[1] ? <ol key={i} start={Number(item[1])}>{items}</ol> : <ul key={i}>{items}</ul>);
      continue;
    }
    blocks.push(<p key={i}>{inlineText(line)}</p>);
  }
  return <div className="reply-text">{blocks}</div>;
}
