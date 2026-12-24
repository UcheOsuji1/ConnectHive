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
  { id: 'explore',  label: "I’m just exploring",            category: null },
];
export const CANONICAL_PURPOSE_ORDER = ['friends', 'career', 'travel', 'projects', 'events', 'passions'];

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

// Appendix A, mirrored. `dynamicOptions: 'purposes'` (U2 only) means the
// option list is whatever purposes the person picked on screen 02, not a
// fixed list — QuestionScreen builds U2's options from the live `purposes`
// prop instead of reading `options` here.
export const QUESTIONS = {
  U2: { category: null, multi: false, prompt: 'Which of these matters most to you right now?', dynamicOptions: 'purposes' },

  // Prompt 120: asked in every route; BlockerScreen renders it.
  B1: { category: null, multi: true, private: true, maxSelections: 2, prompt: 'What usually gets in the way?', options: [
    { id: 'like', label: 'Finding people who get me' }, { id: 'starting', label: 'Starting the conversation' },
    { id: 'time', label: 'Finding time' }, { id: 'flake', label: 'Plans fall through' },
    { id: 'where', label: 'Knowing where to go' }, { id: 'nearby', label: 'No one nearby' },
    { id: 'industry', label: 'Meeting people in my industry', onlyWith: 'career' },
    { id: 'none', label: 'Nothing really. I just want more.', exclusive: true },
  ] },

  S1: { category: 'friends', multi: false, firstChoice: true, prompt: 'Do your current friends share all of your interests?', options: [
    { id: 'most', label: 'Yes, most of them' }, { id: 'some', label: 'Some interests, but not everything' },
    { id: 'few', label: 'Very few of my interests' }, { id: 'new', label: "I’m looking to build a new circle" },
  ] },
  S2: { category: 'friends', multi: false, prompt: 'Do your current friendships reflect who you are becoming?', options: [
    { id: 'yes', label: 'Yes, definitely' }, { id: 'some', label: 'Some of them do' },
    { id: 'apart', label: 'We’ve grown in different directions' }, { id: 'new', label: 'I’m looking for new connections' },
    { id: 'unsure', label: 'I’m not sure' },
  ] },
  S3: { category: 'friends', multi: false, private: true, prompt: "What’s your biggest challenge when making new friends?", options: [
    { id: 'like_minded', label: 'Finding like-minded people' }, { id: 'time', label: 'Finding time' },
    { id: 'where', label: 'Knowing where to meet people' }, { id: 'starting', label: 'Starting conversations' },
    { id: 'nearby', label: 'Finding people nearby' }, { id: 'none', label: "I don’t have difficulty" },
  ] },

  N1: { category: 'career', multi: false, prompt: 'How satisfied are you with your current professional network?', options: [
    { id: 'very', label: 'Very satisfied' }, { id: 'somewhat', label: 'Somewhat satisfied' },
    { id: 'expand', label: 'I’d like to expand it' }, { id: 'starting', label: 'I’m just getting started' },
  ] },
  N2: { category: 'career', multi: true, firstChoice: true, prompt: 'What would you like your professional network to help you achieve?', options: [
    { id: 'opportunities', label: 'Discover career opportunities' }, { id: 'industry', label: 'Meet people in my industry' },
    { id: 'mentors', label: 'Find mentors' }, { id: 'business', label: 'Build business relationships' },
    { id: 'ambitious', label: 'Meet ambitious people' }, { id: 'skills', label: 'Learn and develop new skills' },
  ] },
  N3: { category: 'career', multi: false, private: true, prompt: "What’s your biggest challenge when expanding your professional network?", options: [
    { id: 'industry', label: 'Meeting people in my industry' }, { id: 'where', label: 'Knowing where to network' },
    { id: 'opportunities', label: 'Finding networking opportunities' }, { id: 'meaningful', label: 'Building meaningful relationships' },
    { id: 'time', label: 'Finding time' }, { id: 'none', label: "I don’t have difficulty" },
  ] },

  T1: { category: 'travel', multi: false, firstChoice: true, prompt: 'Have you ever postponed a trip because you had nobody to go with?', options: [
    { id: 'many', label: 'Many times' }, { id: 'few', label: 'Once or twice' },
    { id: 'never', label: 'Never' }, { id: 'solo', label: 'I usually enjoy traveling alone' },
  ] },
  T2: { category: 'travel', multi: true, prompt: 'What kinds of adventures would you love to experience more often?', options: [
    { id: 'international', label: 'International travel' }, { id: 'road_trips', label: 'Road trips' },
    { id: 'beach', label: 'Beach vacations' }, { id: 'outdoor', label: 'Outdoor adventures' },
    { id: 'cities', label: 'Exploring new cities' }, { id: 'luxury', label: 'Luxury travel' },
    { id: 'weekend', label: 'Local weekend adventures' },
  ] },

  P1: { category: 'projects', multi: false, firstChoice: true, prompt: 'Have you ever had an idea but struggled to find people to build it with?', options: [
    { id: 'many', label: 'Many times' }, { id: 'few', label: 'Once or twice' },
    { id: 'now', label: "I’m experiencing this right now" }, { id: 'not_yet', label: 'Not yet' },
  ] },
  P2: { category: 'projects', multi: true, prompt: 'What would you love to build with the right people?', options: [
    { id: 'startup', label: 'A startup or business' }, { id: 'software', label: 'Software or an application' },
    { id: 'film', label: 'A film or creative project' }, { id: 'music', label: 'Music' },
    { id: 'content', label: 'Content or a personal brand' }, { id: 'school', label: 'A school or research project' },
    { id: 'undiscovered', label: "Something I haven’t discovered yet" },
  ] },

  E1: { category: 'events', multi: false, firstChoice: true, prompt: 'Have you ever missed an event because nobody could go with you?', options: [
    { id: 'many', label: 'Many times' }, { id: 'occasionally', label: 'Occasionally' },
    { id: 'rarely', label: 'Rarely' }, { id: 'never', label: 'Never' },
  ] },
  E2: { category: 'events', multi: true, prompt: 'What experiences would you love to say yes to more often?', options: [
    { id: 'concerts', label: 'Concerts and music festivals' }, { id: 'sports', label: 'Sports events' },
    { id: 'nightlife', label: 'Nightlife and social events' }, { id: 'networking', label: 'Networking events' },
    { id: 'conventions', label: 'Conventions' }, { id: 'cultural', label: 'Cultural events' },
    { id: 'local', label: 'Local activities' },
  ] },

  X1: { category: 'passions', multi: false, firstChoice: true, prompt: 'Is there a passion or interest you wish you had more people to share with?', options: [
    { id: 'definitely', label: 'Yes, definitely' }, { id: 'several', label: 'I have several' },
    { id: 'discovering', label: "I’m discovering new interests" }, { id: 'happy', label: "I’m happy with my current community" },
  ] },
  X2: { category: 'passions', multi: true, prompt: 'What kind of community would you love to be part of?', options: [
    { id: 'fitness', label: 'Fitness and wellness' }, { id: 'music_arts', label: 'Music and performing arts' },
    { id: 'gaming', label: 'Gaming' }, { id: 'creative', label: 'Creative arts' },
    { id: 'study', label: 'Study and learning' }, { id: 'entrepreneurship', label: 'Entrepreneurship' },
    { id: 'growth', label: 'Personal development' }, { id: 'else', label: 'Something else' },
  ] },
};

export const FIRST_CHOICE_BY_CATEGORY = Object.fromEntries(
  Object.entries(QUESTIONS).filter(([, q]) => q.firstChoice).map(([id, q]) => [q.category, id]),
);
export const SECOND_QUESTION_BY_CATEGORY = {
  friends: 'S2', career: 'N1', travel: 'T2', projects: 'P2', events: 'E2', passions: 'X2',
};
