// Short caption cues from the narration: each clip is cut at sentence ends and commas into pieces of up to MAX
// letters, and a clip's time is shared between its pieces by their length (so a cue may be off by a fraction of a second).
const MAX = 62;
const time = s => new Date(Math.round(s * 1000)).toISOString().slice(11, 23);
export function pieces(text) {
  const out = [];
  for (const sentence of text.match(/[^.?!]+[.?!]*\s*/g) || [text]) {
    let cur = '';
    for (const part of sentence.trim().match(/[^,:]+[,:]?\s*/g) || []) {
      if (cur && (cur + part).trim().length > MAX) { out.push(cur.trim()); cur = ''; }
      cur += part;
    }
    if (cur.trim()) out.push(cur.trim());
  }
  return out;
}
export function captions(clips) {
  const cues = [];
  for (const { start, dur, text } of clips) {
    const ps = pieces(text), w = ps.map(p => p.length + 6), sum = w.reduce((a, b) => a + b, 0);
    let t = start;
    ps.forEach((p, i) => { const e = t + dur * w[i] / sum; cues.push(`${cues.length + 1}\n${time(t)} --> ${time(e)}\n${p}\n`); t = e; });
  }
  return 'WEBVTT\n\n' + cues.join('\n');
}
