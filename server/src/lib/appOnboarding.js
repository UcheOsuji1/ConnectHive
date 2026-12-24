/**
 * App onboarding v2 registry (Prompts 110–111). The server is the source of
 * truth for every screen id, purpose id and question/option id; the client
 * never invents one, so a stale client build can't write ids the server
 * doesn't recognize.
 *
 * Purpose ids map onto the existing PURPOSE_CARDS keys ProfileSetupPage.jsx
 * already sends as `connection_purposes` (confirmed against that file —
 * social/professional/travel/project/events/specialized). 'explore' has no
 * connection_purposes equivalent: it's exclusive, cleared automatically by
 * putState below rather than ever reaching a profile.
 */

export const PURPOSES = [
  { id: 'friends',  label: 'Meaningful friendships',        category: 'Social Groups',             purposeKey: 'social' },
  { id: 'career',   label: 'Career opportunities',          category: 'Professional Networking',   purposeKey: 'professional' },
  { id: 'travel',   label: 'New adventures',                category: 'Travel Buddies',            purposeKey: 'travel' },
  { id: 'projects', label: 'People to build with',          category: 'Project Collaboration',     purposeKey: 'project' },
  { id: 'events',   label: 'Exciting experiences',          category: 'Event Buddies',              purposeKey: 'events' },
  { id: 'passions', label: 'People who share my passions',  category: 'Specialized Groups',         purposeKey: 'specialized' },
  { id: 'explore',  label: "I'm just exploring",            category: null,                         purposeKey: null },
];
export const PURPOSE_IDS = new Set(PURPOSES.map(p => p.id));
const MAX_PURPOSES = 6;
export const CANONICAL_PURPOSE_ORDER = ['friends', 'career', 'travel', 'projects', 'events', 'passions'];

// Appendix A. `category` = the purpose id a question belongs to (null for
// the two universal questions U2/L1). `firstChoice` marks each category's
// first-choice question, the one buildRoute() always asks first for that
// category. `private` marks a pain-point answer: never shown on a profile,
// only ever reported in aggregate (see appOnboardingController's analytics
// surface and the admin dashboard, Phase 10). Prompt 120: the route drives
// B1 (everyone), S1, S2, N1, N2, T1, T2, P1, P2, E1, E2, X1, X2 and U2. S3,
// N3, T3, P3, E3 and X3 stay registered (so validateAnswer, the admin
// Question Manager and answers left from older routes keep working) but
// aren't in any buildRoute() path: B1 replaced the per-purpose pain points.
export const QUESTIONS = {
  U2: {
    category: null, multi: false, optional: true, dynamicOptions: 'purposes',
    prompt: 'Which of these matters most to you right now?',
  },
  L1: {
    category: null, multi: true, optional: true,
    prompt: 'What chapter of life are you in right now?',
    options: [
      { id: 'studying',  label: 'Currently studying' },
      { id: 'graduated', label: 'Recently graduated' },
      { id: 'career',    label: 'Building my career' },
      { id: 'moved',     label: 'Recently moved somewhere new' },
      { id: 'business',  label: 'Starting a business or project' },
      { id: 'chapter',   label: 'Going through a new chapter in life' },
      { id: 'more',      label: 'Looking to experience more of life' },
      { id: 'else',      label: 'Something else' },
    ],
  },

  // Prompt 120: the one pain-point question, asked in every route right
  // after the first story. Up to two picks. `onlyWith` hides an option
  // unless that purpose was picked (validateAnswer rejects it too). The
  // answer drives screen 'fix', the onboarding paragraph, screen 09's
  // ranking and reasons and the homepage tip. Never on a card or profile.
  B1: {
    category: null, multi: true, optional: true, private: true, maxSelections: 2,
    prompt: 'What usually gets in the way?',
    options: [
      { id: 'like',     label: 'Finding people who get me' },
      { id: 'starting', label: 'Starting the conversation' },
      { id: 'time',     label: 'Finding time' },
      { id: 'flake',    label: 'Plans fall through' },
      { id: 'where',    label: 'Knowing where to go' },
      { id: 'nearby',   label: 'No one nearby' },
      { id: 'industry', label: 'Meeting people in my industry', onlyWith: 'career' },
      { id: 'none',     label: 'Nothing really. I just want more.', exclusive: true },
    ],
  },

  // Social Groups (friends)
  S1: {
    category: 'friends', multi: false, optional: true, firstChoice: true,
    prompt: 'Do your current friends share all of your interests?',
    options: [
      { id: 'most', label: 'Yes, most of them' },
      { id: 'some', label: 'Some interests, but not everything' },
      { id: 'few',  label: 'Very few of my interests' },
      { id: 'new',  label: "I'm looking to build a new circle" },
    ],
  },
  S2: {
    category: 'friends', multi: false, optional: true,
    prompt: 'Do your current friendships reflect who you are becoming?',
    options: [
      { id: 'yes',    label: 'Yes, definitely' },
      { id: 'some',   label: 'Some of them do' },
      { id: 'apart',  label: "We've grown in different directions" },
      { id: 'new',    label: "I'm looking for new connections" },
      { id: 'unsure', label: "I'm not sure" },
    ],
  },
  S3: {
    category: 'friends', multi: false, optional: true, private: true,
    prompt: "What's your biggest challenge when making new friends?",
    options: [
      { id: 'like_minded', label: 'Finding like-minded people' },
      { id: 'time',        label: 'Finding time' },
      { id: 'where',       label: 'Knowing where to meet people' },
      { id: 'starting',    label: 'Starting conversations' },
      { id: 'nearby',      label: 'Finding people nearby' },
      { id: 'none',        label: "I don't have difficulty" },
    ],
  },

  // Professional Networking (career)
  N1: {
    category: 'career', multi: false, optional: true,
    prompt: 'How satisfied are you with your current professional network?',
    options: [
      { id: 'very',     label: 'Very satisfied' },
      { id: 'somewhat', label: 'Somewhat satisfied' },
      { id: 'expand',   label: "I'd like to expand it" },
      { id: 'starting', label: "I'm just getting started" },
    ],
  },
  N2: {
    category: 'career', multi: true, optional: true, firstChoice: true,
    prompt: 'What would you like your professional network to help you achieve?',
    options: [
      { id: 'opportunities', label: 'Discover career opportunities' },
      { id: 'industry',      label: 'Meet people in my industry' },
      { id: 'mentors',       label: 'Find mentors' },
      { id: 'business',      label: 'Build business relationships' },
      { id: 'ambitious',     label: 'Meet ambitious people' },
      { id: 'skills',        label: 'Learn and develop new skills' },
    ],
  },
  N3: {
    category: 'career', multi: false, optional: true, private: true,
    prompt: "What's your biggest challenge when expanding your professional network?",
    options: [
      { id: 'industry',     label: 'Meeting people in my industry' },
      { id: 'where',        label: 'Knowing where to network' },
      { id: 'opportunities', label: 'Finding networking opportunities' },
      { id: 'meaningful',   label: 'Building meaningful relationships' },
      { id: 'time',         label: 'Finding time' },
      { id: 'none',         label: "I don't have difficulty" },
    ],
  },

  // Travel Buddies
  T1: {
    category: 'travel', multi: false, optional: true, firstChoice: true,
    prompt: 'Have you ever postponed a trip because you had nobody to go with?',
    options: [
      { id: 'many',  label: 'Many times' },
      { id: 'few',   label: 'Once or twice' },
      { id: 'never', label: 'Never' },
      { id: 'solo',  label: 'I usually enjoy traveling alone' },
    ],
  },
  T2: {
    category: 'travel', multi: true, optional: true,
    prompt: 'What kinds of adventures would you love to experience more often?',
    options: [
      { id: 'international', label: 'International travel' },
      { id: 'road_trips',     label: 'Road trips' },
      { id: 'beach',          label: 'Beach vacations' },
      { id: 'outdoor',        label: 'Outdoor adventures' },
      { id: 'cities',         label: 'Exploring new cities' },
      { id: 'luxury',         label: 'Luxury travel' },
      { id: 'weekend',        label: 'Local weekend adventures' },
    ],
  },
  T3: {
    category: 'travel', multi: false, optional: true, private: true,
    prompt: "What's your biggest challenge when planning trips with others?",
    options: [
      { id: 'companions', label: 'Finding travel companions' },
      { id: 'schedules',  label: 'Conflicting schedules' },
      { id: 'budgets',    label: 'Different budgets' },
      { id: 'interests',  label: 'Different travel interests' },
      { id: 'styles',     label: 'Different travel styles' },
      { id: 'none',       label: "I don't have difficulty" },
    ],
  },

  // Project Collaboration
  P1: {
    category: 'projects', multi: false, optional: true, firstChoice: true,
    prompt: 'Have you ever had an idea but struggled to find people to build it with?',
    options: [
      { id: 'many',    label: 'Many times' },
      { id: 'few',     label: 'Once or twice' },
      { id: 'now',     label: "I'm experiencing this right now" },
      { id: 'not_yet', label: 'Not yet' },
    ],
  },
  P2: {
    category: 'projects', multi: true, optional: true,
    prompt: 'What would you love to build with the right people?',
    options: [
      { id: 'startup',       label: 'A startup or business' },
      { id: 'software',      label: 'Software or an application' },
      { id: 'film',          label: 'A film or creative project' },
      { id: 'music',         label: 'Music' },
      { id: 'content',       label: 'Content or a personal brand' },
      { id: 'school',        label: 'A school or research project' },
      { id: 'undiscovered',  label: "Something I haven't discovered yet" },
    ],
  },
  P3: {
    category: 'projects', multi: true, optional: true,
    prompt: 'What is missing from your ideal team?',
    options: [
      { id: 'complementary', label: 'People with complementary skills' },
      { id: 'vision',        label: 'People who share my vision' },
      { id: 'reliable',      label: 'Committed and reliable teammates' },
      { id: 'creative',      label: 'Creative partners' },
      { id: 'cofounders',    label: 'Business partners or co-founders' },
      { id: 'exploring',     label: "I'm exploring new projects" },
    ],
  },

  // Event Buddies
  E1: {
    category: 'events', multi: false, optional: true, firstChoice: true,
    prompt: 'Have you ever missed an event because nobody could go with you?',
    options: [
      { id: 'many',        label: 'Many times' },
      { id: 'occasionally', label: 'Occasionally' },
      { id: 'rarely',      label: 'Rarely' },
      { id: 'never',       label: 'Never' },
    ],
  },
  E2: {
    category: 'events', multi: true, optional: true,
    prompt: 'What experiences would you love to say yes to more often?',
    options: [
      { id: 'concerts',   label: 'Concerts and music festivals' },
      { id: 'sports',     label: 'Sports events' },
      { id: 'nightlife',  label: 'Nightlife and social events' },
      { id: 'networking', label: 'Networking events' },
      { id: 'conventions', label: 'Conventions' },
      { id: 'cultural',   label: 'Cultural events' },
      { id: 'local',      label: 'Local activities' },
    ],
  },
  E3: {
    category: 'events', multi: true, optional: true, private: true,
    prompt: "What's usually stopping you from attending more events?",
    options: [
      { id: 'busy',     label: "My friends aren't available" },
      { id: 'tastes',   label: 'My friends have different interests' },
      { id: 'no_one',   label: 'I struggle to find people to go with' },
      { id: 'unaware',  label: "I don't know what's happening nearby" },
      { id: 'limits',   label: 'Time or budget limitations' },
      { id: 'none',     label: 'Nothing, I attend regularly', exclusive: true },
    ],
  },

  // Specialized Groups (passions)
  X1: {
    category: 'passions', multi: false, optional: true, firstChoice: true,
    prompt: 'Is there a passion or interest you wish you had more people to share with?',
    options: [
      { id: 'definitely',  label: 'Yes, definitely' },
      { id: 'several',     label: 'I have several' },
      { id: 'discovering', label: "I'm discovering new interests" },
      { id: 'happy',       label: "I'm happy with my current community" },
    ],
  },
  X2: {
    category: 'passions', multi: true, optional: true,
    prompt: 'What kind of community would you love to be part of?',
    options: [
      { id: 'fitness',         label: 'Fitness and wellness' },
      { id: 'music_arts',      label: 'Music and performing arts' },
      { id: 'gaming',          label: 'Gaming' },
      { id: 'creative',        label: 'Creative arts' },
      { id: 'study',           label: 'Study and learning' },
      { id: 'entrepreneurship', label: 'Entrepreneurship' },
      { id: 'growth',          label: 'Personal development' },
      { id: 'else',            label: 'Something else' },
    ],
  },
  X3: {
    category: 'passions', multi: true, optional: true,
    prompt: 'What would your ideal community help you achieve?',
    options: [
      { id: 'accountable', label: 'Stay accountable' },
      { id: 'skills',      label: 'Improve my skills' },
      { id: 'friendships', label: 'Build meaningful friendships' },
      { id: 'create',      label: 'Create something together' },
      { id: 'share',       label: 'Share experiences' },
      { id: 'grow',        label: 'Grow personally' },
    ],
  },
};

// Questions actually driven by buildRoute() today — see appOnboardingRoute.js.
// S3, N3, T3, P3, E3, X3 stay in QUESTIONS (registered, validated, available
// to the admin Question Manager later) without being routed.
export const ROUTED_QUESTION_IDS = new Set(['U2', 'B1', 'S1', 'S2', 'N1', 'N2', 'T1', 'T2', 'P1', 'P2', 'E1', 'E2', 'X1', 'X2']);

export const FIRST_CHOICE_BY_CATEGORY = Object.fromEntries(
  Object.entries(QUESTIONS).filter(([, q]) => q.firstChoice).map(([id, q]) => [q.category, id]),
);
// Prompt 120: friends and career asked their pain point here (S3, N3). B1
// now asks everyone, so their second question is S2 and N1 instead.
export const SECOND_QUESTION_BY_CATEGORY = {
  friends: 'S2', career: 'N1', travel: 'T2', projects: 'P2', events: 'E2', passions: 'X2',
};

// The full v1 screen set (Prompt 111 §0.3). 'handoff' (110's hand-off into
// /profile-setup) is gone now that v2 users never leave the journey after
// life_chapter — ProfileSetupPage's own ?from=onboarding prefill still works
// for anyone who opens it from the homepage instead.
// 'fix' (Prompt 120) answers B1 with how TrueHive handles that problem.
export const SCREENS = [
  'welcome', 'purpose', 'life_chapter', 'question', 'story', 'fix', 'demo',
  'essentials', 'universe', 'discover', 'membership', 'share', 'welcome_final',
];
const SCREEN_IDS = new Set(SCREENS);

export function isKnownScreen(id) {
  return SCREEN_IDS.has(id);
}

export function validatePurposes(purposes) {
  if (!Array.isArray(purposes)) return 'purposes must be an array';
  if (purposes.length > MAX_PURPOSES) return `purposes: at most ${MAX_PURPOSES} allowed`;
  for (const p of purposes) if (!PURPOSE_IDS.has(p)) return `purposes: unknown id "${p}"`;
  if (purposes.includes('explore') && purposes.length > 1) return "purposes: 'explore' cannot be combined with other purposes";
  return null;
}

// `context.purposes` is required only for U2, whose options are the
// caller's own current purpose selection rather than a fixed list.
export function validateAnswer(questionId, answer, context = {}) {
  const q = QUESTIONS[questionId];
  if (!q) return `unknown question "${questionId}"`;
  if (answer == null) return null; // a skip — validated separately by the caller

  if (q.dynamicOptions === 'purposes') {
    const allowed = new Set((context.purposes ?? []).filter(p => p !== 'explore'));
    if (q.multi) {
      if (!Array.isArray(answer)) return `${questionId}: answer must be an array`;
      for (const a of answer) if (!allowed.has(a)) return `${questionId}: "${a}" is not one of the selected purposes`;
    } else if (!allowed.has(answer)) {
      return `${questionId}: "${answer}" is not one of the selected purposes`;
    }
    return null;
  }

  if (q.multi) {
    if (!Array.isArray(answer)) return `${questionId}: answer must be an array`;
    const ids = new Set(q.options.map(o => o.id));
    for (const a of answer) if (!ids.has(a)) return `${questionId}: unknown option "${a}"`;
    if (new Set(answer).size !== answer.length) return `${questionId}: an option can only be picked once`;
    if (q.maxSelections && answer.length > q.maxSelections) return `${questionId}: pick at most ${q.maxSelections}`;
    for (const o of q.options) {
      if (o.onlyWith && answer.includes(o.id) && !(context.purposes ?? []).includes(o.onlyWith)) {
        return `${questionId}: "${o.id}" is only offered with the ${o.onlyWith} purpose`;
      }
    }
    const exclusiveIds = new Set(q.options.filter(o => o.exclusive).map(o => o.id));
    if (exclusiveIds.size && answer.length > 1 && answer.some(a => exclusiveIds.has(a))) {
      return `${questionId}: an exclusive option cannot be combined with others`;
    }
  } else {
    const ids = new Set(q.options.map(o => o.id));
    if (!ids.has(answer)) return `${questionId}: unknown option "${answer}"`;
  }
  return null;
}

// Which questions a given route is allowed to carry answers for — used both
// to prune stale responses when purposes change (putState) and to reject a
// PUT /answers/:id for a question outside the current route.
export function questionsForRoute(route) {
  const ids = new Set(['L1']); // universal, always kept regardless of route
  for (const step of route) if (step.screen === 'question') ids.add(step.questionId);
  return ids;
}
