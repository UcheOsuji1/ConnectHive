export function messageExcerpt(value, format, limit = 140) {
  let text = String(value ?? '');
  if (format === 'markdown') {
    text = text.replace(/<\/?u>/gi, '')
      .replace(/^\s*(?:>\s*|[-*+]\s+|\d+\.\s+)/gm, '')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1 ($2)')
      .replace(/(\*\*|__|~~)(.*?)(\1)/gs, '$2')
      .replace(/(^|[\s(])([*_])([^\n]+?)\2(?=$|[\s.,!?;)])/g, '$1$3')
      .replace(/```[\w-]*\n|`+/g, '');
  }
  return text.replace(/:hive-(emoji|sticker)-[a-f0-9-]{36}:/gi, '[Hive $1]')
    .replace(/\s+/g, ' ').trim().slice(0, limit);
}
