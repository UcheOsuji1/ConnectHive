import { compactResourceHtml } from './MessageLinkPreview.jsx';
import { useFormattedChatAssets } from './ChatAssets.jsx';
﻿import { renderMarkdown } from '../../lib/safeMarkdown.js';

export function FormattedMessage({ text, compactResources = false }) {
  const rendered = renderMarkdown(text, { chat: true });
  const html = useFormattedChatAssets(compactResources ? compactResourceHtml(rendered) : rendered);
  return <div className="hc-formatted-message" dangerouslySetInnerHTML={{ __html: html }} />;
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
