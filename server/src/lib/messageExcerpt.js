// Plain-text excerpt of a message for places the server builds text itself:
// alerts, previews, snippets, reports. Custom tokens never leak: Hive emoji and
// stickers become "[Hive emoji]"/"[Hive sticker]", and a #room link becomes
// "#room" — never the room's id or name, because this text can reach people
// who can't see that room (Prompt 125).
export const CHAT_TOKEN_PATTERN = /:hive-(emoji|sticker)-[a-f0-9-]{36}:/gi;
export const ROOM_LINK_PATTERN = /:hive-room-[a-f0-9-]{36}:/gi;

export function replaceChatTokens(value) {
  return String(value ?? '').replace(CHAT_TOKEN_PATTERN, '[Hive $1]').replace(ROOM_LINK_PATTERN, '#room');
}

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
  return replaceChatTokens(text).replace(/\s+/g, ' ').trim().slice(0, limit);
}

// The same replacement inside SQL, for snippets built by a query. Use as
// `${sqlChatText('m.message_text')}`.
export function sqlChatText(column) {
  return `regexp_replace(regexp_replace(${column}, ':hive-(emoji|sticker)-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}:', '[Hive \\1]', 'gi'), ':hive-room-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}:', '#room', 'gi')`;
}
