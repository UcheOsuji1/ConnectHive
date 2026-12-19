// "☕ Coffee culture" → "Coffee culture". The stored value keeps the emoji;
// onboarding UI never shows it. A free-text interest with no leading emoji
// (older profiles) is returned unchanged.
export function interestLabel(chip) {
  const s = String(chip ?? '');
  return /^[^\p{L}\p{N}\s]+\s+/u.test(s) ? s.replace(/^[^\p{L}\p{N}\s]+\s+/u, '') : s;
}
