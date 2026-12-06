function stripInlineMarkdown(text) {
  return text
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/__([^_\n]+)__/g, '$1')
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=$|[\s.,;:!? )])/g, '$1$2')
    .replace(/`([^`\n]+)`/g, '$1');
}

function normalizeAssistantReplyText(value) {
  if (typeof value !== 'string') return '';
  const normalizedLines = value
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(line => stripInlineMarkdown(line
      .replace(/^\s*#{1,6}\s+/, '')
      .replace(/^(\s*)[*•]\s+/, '$1- '))
      .replace(/[ \t]+$/g, ''));

  const mergedLines = [];
  for (const line of normalizedLines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (mergedLines.length && mergedLines[mergedLines.length - 1] !== '') {
        mergedLines.push('');
      }
      continue;
    }
    const previous = mergedLines[mergedLines.length - 1];
    const isListOrSection = /^(-|\d+[.)])\s/.test(trimmed) || trimmed.endsWith(':');
    const previousEndsSentence = !previous
      || previous === ''
      || /[.:!?…)]$/.test(previous)
      || /^(-|\d+[.)])\s/.test(previous);
    if (!isListOrSection && !previousEndsSentence && /^[a-zàáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ]/.test(trimmed)) {
      mergedLines[mergedLines.length - 1] = stripInlineMarkdown(`${previous} ${trimmed}`);
    } else {
      mergedLines.push(stripInlineMarkdown(trimmed));
    }
  }

  return mergedLines.join('\n').trim();
}

function formatAssistantPreviewText(value) {
  const cleaned = normalizeAssistantReplyText(value);
  if (!cleaned) return '';
  return cleaned.replace(/\s*\n+\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

module.exports = {
  formatAssistantPreviewText,
  normalizeAssistantReplyText,
};
