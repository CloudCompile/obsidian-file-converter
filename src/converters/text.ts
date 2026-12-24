export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderInline(text: string): string {
  let out = escapeHtml(text);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, '<img alt="$1" src="$2">');
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  out = out.replace(/(^|[^_])_([^_\n]+)_/g, '$1<em>$2</em>');
  out = out.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  return out;
}

interface ListItem {
  indent: number;
  ordered: boolean;
  text: string;
}

function renderList(items: ListItem[]): string {
  let html = '';
  const stack: { ordered: boolean; indent: number }[] = [];
  const close = () => {
    const item = stack.pop();
    if (item) html += item.ordered ? '</ol>' : '</ul>';
  };
  for (const item of items) {
    while (stack.length && item.indent < stack[stack.length - 1].indent) close();
    const top = stack[stack.length - 1];
    if (!top || item.indent > top.indent) {
      stack.push({ ordered: item.ordered, indent: item.indent });
      html += item.ordered ? '<ol>' : '<ul>';
    } else if (top.ordered !== item.ordered) {
      close();
      stack.push({ ordered: item.ordered, indent: item.indent });
      html += item.ordered ? '<ol>' : '<ul>';
    }
    html += `<li>${renderInline(item.text)}</li>`;
  }
  while (stack.length) close();
  return html;
}

const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;

function isBlockStart(line: string): boolean {
  return (
    /^```/.test(line) ||
    HEADING.test(line) ||
    RULE.test(line) ||
    /^>\s?/.test(line) ||
    LIST_ITEM.test(line)
  );
}

function renderBlocks(lines: string[]): string {
  const html: string[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];

    if (/^```/.test(line)) {
      const lang = line.slice(3).trim();
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !/^```/.test(lines[index])) {
        code.push(lines[index]);
        index += 1;
      }
      index += 1;
      const language = lang ? ` class="language-${escapeHtml(lang)}"` : '';
      html.push(`<pre><code${language}>${escapeHtml(code.join('\n'))}</code></pre>`);
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      const level = heading[1].length;
      html.push(`<h${level}>${renderInline(heading[2])}</h${level}>`);
      index += 1;
      continue;
    }

    if (RULE.test(line)) {
      html.push('<hr>');
      index += 1;
      continue;
    }

    if (/^>\s?/.test(line)) {
      const quoted: string[] = [];
      while (index < lines.length && /^>\s?/.test(lines[index])) {
        quoted.push(lines[index].replace(/^>\s?/, ''));
        index += 1;
      }
      html.push(`<blockquote>${renderBlocks(quoted)}</blockquote>`);
      continue;
    }

    if (LIST_ITEM.test(line)) {
      const items: ListItem[] = [];
      while (index < lines.length) {
        const match = LIST_ITEM.exec(lines[index]);
        if (!match) break;
        items.push({
          indent: match[1].replace(/\t/g, '  ').length,
          ordered: /\d/.test(match[2]),
          text: match[3],
        });
        index += 1;
      }
      html.push(renderList(items));
      continue;
    }

    if (line.trim() === '') {
      index += 1;
      continue;
    }

    const paragraph: string[] = [];
    while (index < lines.length && lines[index].trim() !== '' && !isBlockStart(lines[index])) {
      paragraph.push(lines[index].trim());
      index += 1;
    }
    html.push(`<p>${renderInline(paragraph.join(' '))}</p>`);
  }
  return html.join('\n');
}

const PAGE_STYLE = `
body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; line-height: 1.6; max-width: 46rem; margin: 2rem auto; padding: 0 1.25rem; color: #1f2328; }
pre { background: #f6f8fa; padding: 1rem; border-radius: 6px; overflow-x: auto; }
code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; background: #f6f8fa; padding: 0.1em 0.3em; border-radius: 4px; }
pre code { padding: 0; background: none; }
img { max-width: 100%; }
blockquote { margin: 0; padding-left: 1rem; border-left: 4px solid #d0d7de; color: #57606a; }
table { border-collapse: collapse; }
th, td { border: 1px solid #d0d7de; padding: 0.3rem 0.6rem; }
`;

export function markdownToHtml(markdown: string, title = 'Document'): string {
  const body = renderBlocks(markdown.replace(/\r\n?/g, '\n').split('\n'));
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${PAGE_STYLE}</style>
</head>
<body>
${body}
</body>
</html>
`;
}

export function plainTextToHtml(text: string, title = 'Document'): string {
  const paragraphs = text
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br>')}</p>`)
    .join('\n');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${PAGE_STYLE}</style>
</head>
<body>
${paragraphs}
</body>
</html>
`;
}

export function markdownToPlainText(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let inCode = false;
  for (const line of lines) {
    if (/^```/.test(line)) {
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      out.push(line);
      continue;
    }
    if (RULE.test(line)) {
      out.push('');
      continue;
    }
    let text = line
      .replace(/^#{1,6}\s+/, '')
      .replace(/^>\s?/, '')
      .replace(/^(\s*)[-*+]\s+/, '$1')
      .replace(/^(\s*)\d+[.)]\s+/, '$1');
    text = text
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      .replace(/\*([^*\n]+)\*/g, '$1')
      .replace(/(^|[^_])_([^_\n]+)_/g, '$1$2')
      .replace(/~~([^~]+)~~/g, '$1');
    out.push(text);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

function stripTags(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<head[\s\S]*?<\/head>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

export function htmlToPlainText(html: string): string {
  if (typeof DOMParser === 'undefined') {
    return stripTags(html).replace(/\n{3,}/g, '\n\n').trim() + '\n';
  }
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script, style, head').forEach((node) => node.remove());
  doc.querySelectorAll('br').forEach((node) => node.replaceWith('\n'));
  doc.querySelectorAll('p, div, li, tr, h1, h2, h3, h4, h5, h6, pre, blockquote').forEach((node) => {
    node.append('\n');
  });
  return (doc.body.textContent ?? '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

const HTML_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' };

function decodeEntities(value: string): string {
  return value.replace(/&(#?\w+);/g, (match, name: string) => HTML_ENTITIES[name] ?? match);
}

function nodeToMarkdown(node: Node): string {
  if (node.nodeType === 3) return (node.textContent ?? '').replace(/\s+/g, ' ');
  if (node.nodeType !== 1) return '';
  const element = node as HTMLElement;
  const children = () => Array.from(element.childNodes).map(nodeToMarkdown).join('');
  const tag = element.tagName.toLowerCase();
  switch (tag) {
    case 'h1': return `# ${children().trim()}\n\n`;
    case 'h2': return `## ${children().trim()}\n\n`;
    case 'h3': return `### ${children().trim()}\n\n`;
    case 'h4': return `#### ${children().trim()}\n\n`;
    case 'h5': return `##### ${children().trim()}\n\n`;
    case 'h6': return `###### ${children().trim()}\n\n`;
    case 'p': return `${children().trim()}\n\n`;
    case 'br': return '\n';
    case 'hr': return '---\n\n';
    case 'strong': case 'b': return `**${children().trim()}**`;
    case 'em': case 'i': return `*${children().trim()}*`;
    case 'del': case 's': return `~~${children().trim()}~~`;
    case 'code': return `\`${children()}\``;
    case 'pre': return `\`\`\`\n${element.textContent ?? ''}\n\`\`\`\n\n`;
    case 'a': return `[${children().trim()}](${element.getAttribute('href') ?? ''})`;
    case 'img': return `![${element.getAttribute('alt') ?? ''}](${element.getAttribute('src') ?? ''})`;
    case 'blockquote': return `${children().trim().split('\n').map((line) => `> ${line}`).join('\n')}\n\n`;
    case 'ul': case 'ol': {
      const ordered = tag === 'ol';
      const items = Array.from(element.children).filter((child) => child.tagName.toLowerCase() === 'li');
      return items
        .map((item, index) => `${ordered ? `${index + 1}.` : '-'} ${Array.from(item.childNodes).map(nodeToMarkdown).join('').trim()}`)
        .join('\n') + '\n\n';
    }
    case 'table': {
      const rows = Array.from(element.querySelectorAll('tr')).map((row) =>
        Array.from(row.children).map((cell) => Array.from(cell.childNodes).map(nodeToMarkdown).join('').trim()),
      );
      if (!rows.length) return '';
      const [header, ...body] = rows;
      const lines = [
        `| ${header.join(' | ')} |`,
        `| ${header.map(() => '---').join(' | ')} |`,
        ...body.map((row) => `| ${row.join(' | ')} |`),
      ];
      return lines.join('\n') + '\n\n';
    }
    case 'script': case 'style': case 'head': return '';
    default: return children();
  }
}

export function htmlToMarkdown(html: string): string {
  if (typeof DOMParser === 'undefined') {
    const text = stripTags(html).replace(/[ \t]+/g, ' ').trim();
    return `${text}\n`;
  }
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const markdown = nodeToMarkdown(doc.body);
  return `${markdown.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/\n+$/, '')}\n`;
}

export { decodeEntities };
