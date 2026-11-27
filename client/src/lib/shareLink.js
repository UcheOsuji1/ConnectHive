// Shared copy/share-link mechanics for WaitlistPage and InviteFriendsPage —
// same "copy to clipboard" and "native share sheet, falling back to copy"
// behavior either page can wrap with its own state (a "Copied" label,
// timeout) and its own PostHog event name/props.

export function copyLinkToClipboard(link) {
  return navigator.clipboard?.writeText(link).catch(() => {});
}

// Returns true if the native share sheet opened (caller does nothing more),
// false if it fell back to the clipboard (caller should show its own
// "copied" feedback).
export function shareOrCopyLink(link, text) {
  if (navigator.share) {
    navigator.share({ title: 'TrueHive', text }).catch(() => {});
    return true;
  }
  copyLinkToClipboard(link);
  return false;
}
