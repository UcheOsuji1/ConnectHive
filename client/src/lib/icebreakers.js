const prompts = {
  'Social Groups': ['What little thing made your week better?', 'What is a local spot you would recommend?'],
  'Professional Networking': ['What skill would you enjoy swapping with someone here?', 'What work habit has helped you recently?'],
  'Travel Buddies': ['Which place would you visit again, and why?', 'What do you always pack for a trip?'],
  'Project Collaboration': ['What is one small thing we could build together?', 'What strength would you bring to a new project?'],
  'Event Buddies': ['What event would you happily go to again?', 'What makes an event worth bringing a friend to?'],
  'Specialized Groups': ['What got you interested in this topic?', 'What resource would you share with someone new?'],
};

export function icebreakers(category, custom) {
  return [custom?.trim(), ...(prompts[category] ?? prompts['Social Groups'])].filter(Boolean);
}
