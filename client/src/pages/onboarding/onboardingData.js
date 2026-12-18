// Client-side mirror of server/src/lib/appOnboarding.js's PURPOSES/QUESTIONS.
// The server is still the source of truth for validation — this is just the
// copy/ids the UI renders. Keep in sync by hand (small, stable list).

export const PURPOSES = [
  { id: 'friends',  label: 'Meaningful friendships',       category: 'Social Groups' },
  { id: 'career',   label: 'Career opportunities',         category: 'Professional Networking' },
  { id: 'travel',   label: 'New adventures',                category: 'Travel Buddies' },
  { id: 'projects', label: 'People to build with',          category: 'Project Collaboration' },
  { id: 'events',   label: 'Exciting experiences',          category: 'Event Buddies' },
  { id: 'passions', label: 'People who share my passions',  category: 'Specialized Groups' },
  { id: 'explore',  label: "I'm just exploring",            category: null },
];

export const LIFE_CHAPTER_OPTIONS = [
  { id: 'studying',  label: 'Currently studying' },
  { id: 'graduated', label: 'Recently graduated' },
  { id: 'career',    label: 'Building my career' },
  { id: 'moved',     label: 'Recently moved somewhere new' },
  { id: 'business',  label: 'Starting a business or project' },
  { id: 'chapter',   label: 'Going through a new chapter in life' },
  { id: 'more',      label: 'Looking to experience more of life' },
  { id: 'else',      label: 'Something else' },
];
