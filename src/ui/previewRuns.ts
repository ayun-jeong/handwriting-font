export function previewRuns(text: string, written: Set<string>, composable: Set<string>) {
  const out: { kind: 'have' | 'comp' | 'miss'; text: string }[] = []
  for (const c of text) {
    const kind = !c.trim() || written.has(c) ? 'have' : composable.has(c) ? 'comp' : 'miss'
    const last = out[out.length - 1]
    if (last && last.kind === kind) last.text += c
    else out.push({ kind, text: c })
  }
  return out
}
