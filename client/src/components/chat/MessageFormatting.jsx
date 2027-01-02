import { compactResourceHtml } from './MessageLinkPreview.jsx';
import { useFormattedChatAssets } from './ChatAssets.jsx';
﻿import { useNavigate } from 'react-router-dom';
import { renderMarkdown } from '../../lib/safeMarkdown.js';
import { decorateMentionsHtml, useChatRooms } from './ChatMentionText.jsx';

// Mentions and room links are added after sanitising (see ChatMentionText).
export function FormattedMessage({ text, compactResources = false, mentions, groups, meId }) {
  const context = useChatRooms();
  const navigate = useNavigate();
  const rendered = renderMarkdown(text, { chat: true });
  const withAssets = useFormattedChatAssets(compactResources ? compactResourceHtml(rendered) : rendered);
  const html = decorateMentionsHtml(withAssets, { mentions, groups, meId, context });
  function openInApp(event) {
    const link = event.target.closest?.('a[data-hc-route]');
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    navigate(link.getAttribute('data-hc-route'));
  }
  return <div className="hc-formatted-message" onClick={openInApp} dangerouslySetInnerHTML={{ __html: html }} />;
}

const formats = [
  ['Bold', '**', '**'], ['Italic', '_', '_'], ['Underline', '<u>', '</u>'], ['Strikethrough', '~~', '~~'],
  ['Bulleted list', '- ', ''], ['Numbered list', '1. ', ''], ['Quote', '> ', ''],
  ['Inline code', '`', '`'], ['Code block', '```\n', '\n```'], ['Link', '[', '](https://)'],
];

export function MessageFormatTools({ field, value, onChange, onFormat }) {
  function apply(before, after) {
    const input = field.current;
    if (!input) return;
    const { selectionStart: start, selectionEnd: end } = input;
    onFormat();
    onChange(value.slice(0, start) + before + value.slice(start, end) + after + value.slice(end));
    requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(start + before.length, end + before.length);
    });
  }
  return <div className="hc-format-controls" role="group" aria-label="Message formatting">
    {formats.map(([label, before, after]) =>
      <button type="button" key={label} onClick={() => apply(before, after)}>{label}</button>)}
  </div>;
}
