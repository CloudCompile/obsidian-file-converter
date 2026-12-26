const SRT_TIME = /(\d{2}:\d{2}:\d{2}),(\d{3})/g;
const VTT_TIME = /(\d{2}:)?\d{2}:\d{2}\.\d{3}/;
const TIMING_LINE = /^\s*(?:\d{2}:)?\d{2}:\d{2}[,.]\d{3}\s*-->\s*(?:\d{2}:)?\d{2}:\d{2}[,.]\d{3}/;

export function srtToVtt(text: string): string {
  const body = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(SRT_TIME, '$1.$2')
    .trim();
  return `WEBVTT\n\n${body}\n`;
}

export function vttToSrt(text: string): string {
  const body = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/^\s*WEBVTT[^\n]*\n?/, '')
    .replace(/(\d{2}:\d{2}:\d{2})\.(\d{3})/g, '$1,$2')
    .replace(/(\d{2}:\d{2})\.(\d{3})/g, '00:$1,$2')
    .trim();
  const cues = body
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block, index) => {
      const lines = block.split('\n');
      if (lines.length && !TIMING_LINE.test(lines[0]) && TIMING_LINE.test(lines[1] ?? '')) lines.shift();
      return `${index + 1}\n${lines.join('\n')}`;
    });
  return `${cues.join('\n\n')}\n`;
}

export function subtitlesToText(text: string): string {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (/^WEBVTT/i.test(line) || /^NOTE\b/.test(line)) continue;
    if (TIMING_LINE.test(line)) continue;
    if (/^\d+$/.test(line)) continue;
    out.push(line.replace(/<[^>]+>/g, '').replace(/\{[^}]*\}/g, '').trim());
  }
  return out.filter(Boolean).join('\n') + '\n';
}

export { VTT_TIME };
