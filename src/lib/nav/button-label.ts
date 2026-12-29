/** One decorative icon per button, including editable labels and emoji clusters. */
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const emoji = /\p{Extended_Pictographic}|\p{Emoji_Presentation}|\p{Regional_Indicator}|[0-9#*]\uFE0F?\u20E3/u;

export function plainButtonLabel(raw: string): string {
  let label = raw.trim();
  for (;;) {
    const token = /^\{e:[a-z0-9_]+\}\s*/i.exec(label);
    if (token) { label = label.slice(token[0].length).trimStart(); continue; }
    const first = graphemes.segment(label)[Symbol.iterator]().next().value?.segment;
    if (!first || !emoji.test(first)) break;
    label = label.slice(first.length).trimStart();
  }
  return label;
}

export function singleButtonLabel(raw: string, unicode?: string): string {
  if (!unicode) return raw;
  const body = plainButtonLabel(raw);
  return body ? unicode + " " + body : unicode;
}
