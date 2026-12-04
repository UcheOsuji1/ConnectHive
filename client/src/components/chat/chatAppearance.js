export const CHAT_APPEARANCE_DEFAULTS = {
  accent: '#c9a24a', opacity: 65, blur: 0, position: 'center',
  scale: 125, banner: '', pattern: 'none',
};

export function chatAppearanceAttributes(settings = {}, preset = 'classic', wallpaper = null) {
  const style = { ...CHAT_APPEARANCE_DEFAULTS, ...settings };
  return {
    'data-chat-background': preset,
    'data-chat-pattern': style.pattern,
    'data-chat-wallpaper': wallpaper ? 'visible' : undefined,
    style: {
      '--hc-accent': style.accent,
      '--hc-background-opacity': style.opacity / 100,
      '--hc-background-blur': style.blur + 'px',
      '--hc-background-position': style.position,
      '--hc-background-scale': style.scale + '%',
      '--hc-wallpaper': wallpaper ? `url("${wallpaper}")` : undefined,
    },
  };
}
