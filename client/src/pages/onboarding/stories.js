// Story library (Appendix B) and selection (Prompt 111 Phase 2). Display-
// only, like route.js — the server never needs this data, it only needs to
// know which story id the client marked `shown` (stories_shown, via PUT
// /state) so a resumed journey doesn't repeat one.
import { QUESTIONS, LIFE_CHAPTER_OPTIONS, CANONICAL_PURPOSE_ORDER } from './onboardingData.js';

function optionLabel(questionId, optionId) {
  if (questionId === 'L1') return LIFE_CHAPTER_OPTIONS.find(o => o.id === optionId)?.label ?? optionId;
  return QUESTIONS[questionId]?.options?.find(o => o.id === optionId)?.label ?? optionId;
}

const NUMBER_WORDS = { 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six' };

// Each entry is the raw Appendix B definition. `isDefault` marks the one
// story per category selectStory falls back to when the triggering answer
// was skipped or doesn't match a more specific story. `because.multiFirst`
// means the chip quotes the first element of a multi-select answer, not the
// whole array.
export const STORIES = {
  'social.circles': {
    format: 'honeycomb', category: 'friends',
    trigger: { questionId: 'S1', optionIds: ['some', 'few'] },
    because: { lead: 'Because you said:', questionId: 'S1' },
    headline: ['Different interests.', 'Different circles.'],
    body: "Your friends don’t have to share every part of you. On TrueHive each interest can have its own Hive, and your current friends stay your friends.",
    honeycomb: { labels: ['Film nights', 'Startup talk', 'Weekend hikes'] },
  },
  'social.hangout': {
    format: 'chat', category: 'friends',
    trigger: { questionId: 'S1', optionIds: ['most'] },
    because: { lead: 'Because you said:', questionId: 'S1' },
    headline: ['Everyone says “let’s hang out.”', 'Nobody makes the plan.'],
    body: 'In a Hive, someone suggests a plan, everyone votes, and it actually happens.',
    chat: {
      name: 'College friends',
      messages: [
        { name: 'Sam', text: 'We need to hang out soon!!' },
        { name: 'Priya', text: "YES. Let’s plan something" },
        { name: 'Leo', text: "I’m free whenever" },
        { divider: '3 months later' },
        { name: 'Sam', text: 'We need to hang out soon!!' },
      ],
    },
  },
  'social.begin': {
    format: 'aspirational', category: 'friends', isDefault: true,
    trigger: { questionId: 'S1', optionIds: ['new'] },
    because: { lead: 'Because you said:', questionId: 'S1' },
    headline: ['Every friendship', 'starts somewhere.'],
    body: "The people you’ll call close friends a year from now might be strangers today. Let’s go meet them.",
  },
  // Prompt 120: checked against Pew's short read of Oct 12, 2023 (5,057 U.S.
  // adults, July 17 to 23, 2023), caption kept to Pew's wording. Real
  // members see it on screen 'fix' (Friends pickers); selectStory still
  // only offers statistics in preview.
  'social.stat': {
    format: 'statistic', category: 'friends', verified: true,
    figure: 61, caption: 'of U.S. adults say having close friends is extremely or very important for people to live a fulfilling life.',
    sourceName: 'Pew Research Center', sourceYear: 2023,
    sourceUrl: 'https://www.pewresearch.org/short-reads/2023/10/12/what-does-friendship-look-like-in-america/',
    headline: ["Friendship isn’t a side quest."],
    body: "Close friends matter, and adult life rarely makes room to meet them. That’s what Hives are for.",
  },

  'career.conversation': {
    format: 'aspirational', category: 'career', isDefault: true,
    trigger: { questionId: 'N2', optionIds: ['opportunities', 'industry', 'mentors', 'business', 'ambitious', 'skills'], multi: true },
    because: { lead: 'Because you want to:', questionId: 'N2', multiFirst: true },
    headline: ['Your next opportunity could', 'begin with a conversation.'],
    bodyByFirstOption: {
      mentors: 'Find people a few steps ahead of you who are glad to help.',
      industry: 'Meet people in your industry who are building the same kind of career.',
      opportunities: 'Opportunities move through people. Hives help you meet the right ones.',
      business: 'Build relationships with people who could become partners, clients or collaborators.',
      ambitious: 'Surround yourself with people who are going somewhere.',
      skills: 'Learn from people who already do what you want to do.',
    },
  },
  'career.stat': {
    format: 'statistic', category: 'career', verified: false,
    figure: null, caption: 'A study of 20 million LinkedIn users found that looser connections can matter when people change jobs.',
    sourceName: 'Science (Rajkumar et al.)', sourceYear: 2022, sourceUrl: null,
    headline: ['Weak ties, strong outcomes.'],
    body: 'The people you barely know yet can open doors your close circle can’t.',
  },

  'travel.bucket': {
    format: 'chat', category: 'travel',
    trigger: { questionId: 'T1', optionIds: ['many', 'few'] },
    because: { lead: 'Because you said:', questionId: 'T1' },
    headline: ['Your bucket list deserves', 'more than a screenshot.'],
    body: 'Find people who actually want to go, on dates and budgets that work.',
    chat: {
      name: 'Trip planning',
      messages: [
        { name: 'Maya', text: 'Tulum this summer??' },
        { name: 'Chris', text: "I’m SO in" },
        { name: 'Dani', text: 'Let me check my dates' },
        { divider: '6 months later' },
        { name: 'Maya', text: 'Okay but Tulum NEXT summer??' },
      ],
    },
  },
  'travel.solo': {
    format: 'aspirational', category: 'travel', isDefault: true,
    trigger: { questionId: 'T1', optionIds: ['never', 'solo'] },
    headline: ['Travel your way.', 'Company optional.'],
    body: 'Plan solo trips, or find people for the parts that are better together.',
  },

  'projects.teammates': {
    format: 'aspirational', category: 'projects', isDefault: true,
    trigger: { questionId: 'P1', optionIds: ['many', 'few', 'now'] },
    because: { lead: 'Because you said:', questionId: 'P1' },
    headline: ['Great ideas deserve', 'great teammates.'],
    body: "That idea sitting in your Notes app needs people with skills you don’t have. Hives help you find them.",
  },
  'projects.who': {
    format: 'aspirational', category: 'projects',
    trigger: { questionId: 'P1', optionIds: ['not_yet'] },
    headline: ['Not sure what to build yet?', 'Start with who.'],
    body: 'Join a project that needs your skills. Your own idea can come later.',
  },

  'events.tour': {
    format: 'chat', category: 'events',
    trigger: { questionId: 'E1', optionIds: ['many', 'occasionally'] },
    because: { lead: 'Because you said:', questionId: 'E1' },
    headline: ['Say yes to', 'more of life.'],
    body: 'Find people who love the same shows, so you never miss one for lack of company.',
    chat: {
      name: 'The group chat',
      messages: [
        { name: 'Jordan', text: 'My favorite artist just announced a tour!!' },
        { name: 'Sam', text: 'Not really my thing' },
        { name: 'Lee', text: "I’m working that weekend" },
        { divider: 'Show night' },
        { name: 'Jordan', text: "Guess I’m staying home." },
      ],
    },
  },
  'events.together': {
    format: 'aspirational', category: 'events', isDefault: true,
    trigger: { questionId: 'E1', optionIds: ['rarely', 'never'] },
    headline: ['Good things are', 'better together.'],
    body: 'You already go out. Now bring people who love it as much as you do.',
  },

  'passions.community': {
    format: 'aspirational', category: 'passions', isDefault: true,
    trigger: { questionId: 'X1', optionIds: ['definitely', 'several', 'discovering'] },
    because: { lead: 'Because you said:', questionId: 'X1' },
    headline: ['Your passion deserves', 'a community.'],
    body: 'Whatever you’re into, a Hive can bring together the people who love it too.',
  },
  'passions.grow': {
    format: 'aspirational', category: 'passions',
    trigger: { questionId: 'X1', optionIds: ['happy'] },
    headline: ['Your community', 'can always grow.'],
    body: 'Keep the people you have, and add a few who share your newest interests.',
  },

  'insight.circles': { format: 'insight', category: null, slot: 'insight' },
  'explore.chapter': {
    format: 'aspirational', category: null, slot: 'explore',
    because: { lead: "Because you’re:", questionId: 'L1', multiFirst: true },
    headline: ['Your next chapter', 'starts with a connection.'],
    body: 'New routine, new goals. The people you meet now can shape the next few years. Let’s find them.',
  },
  'explore.many': {
    format: 'aspirational', category: null, slot: 'explore',
    headline: ['One life.', 'Many communities.'],
    body: 'Friends, career, travel, projects, events and passions. Each part of your life can have its own circle.',
  },
};

function categoryDefaultId(category) {
  return Object.keys(STORIES).find(id => STORIES[id].category === category && STORIES[id].isDefault);
}
function categoryStatId(category) {
  return Object.keys(STORIES).find(id => STORIES[id].category === category && STORIES[id].format === 'statistic');
}

function resolveBecause(story, responses, lifeChapter) {
  if (!story.because) return null;
  const { lead, questionId, multiFirst } = story.because;
  if (questionId === 'L1') {
    if (!Array.isArray(lifeChapter) || !lifeChapter.length) return null;
    return { lead, value: optionLabel('L1', lifeChapter[0]).toLowerCase() };
  }
  const r = responses?.[questionId];
  if (!r || r.skipped || r.answer == null) return null;
  const optId = multiFirst ? (Array.isArray(r.answer) ? r.answer[0] : r.answer) : r.answer;
  if (!optId) return null;
  return { lead, value: optionLabel(questionId, optId).toLowerCase() };
}

function resolveBody(story, responses) {
  if (!story.bodyByFirstOption) return story.body;
  const r = responses?.[story.trigger.questionId];
  const first = Array.isArray(r?.answer) ? r.answer[0] : null;
  return story.bodyByFirstOption[first] ?? Object.values(story.bodyByFirstOption)[0];
}

function finalize(id, { responses, lifeChapter } = {}) {
  const story = STORIES[id];
  if (!story) return null;
  return {
    id,
    format: story.format,
    headline: story.headline ?? null,
    body: resolveBody(story, responses),
    because: resolveBecause(story, responses, lifeChapter),
    verified: story.verified,
    figure: story.figure ?? null,
    caption: story.caption ?? null,
    sourceName: story.sourceName ?? null,
    sourceYear: story.sourceYear ?? null,
    sourceUrl: story.sourceUrl ?? null,
    chat: story.chat ?? null,
    honeycomb: story.honeycomb ?? null,
  };
}

function insightStory(purposes) {
  const selected = purposes.filter(p => p !== 'explore');
  const firstTwoCanonical = CANONICAL_PURPOSE_ORDER.filter(p => selected.includes(p)).slice(0, 2);
  const isFriendsCareer = firstTwoCanonical.length === 2 &&
    firstTwoCanonical.includes('friends') && firstTwoCanonical.includes('career');
  const body = isFriendsCareer
    ? 'You don’t have to choose. Keep a social Hive for weekends and a professional one for your career, side by side in one place.'
    : 'You don’t have to choose. Each part of your life can have its own Hive, side by side in one place.';
  const n = selected.length;
  const goldPhrase = `${NUMBER_WORDS[n] ?? n} circles`;
  return {
    id: 'insight.circles', format: 'insight',
    headlineText: `You’re building ${goldPhrase} at once.`, headlineGoldPhrase: goldPhrase,
    body, because: null, verified: undefined, figure: null, caption: null,
    sourceName: null, sourceYear: null, sourceUrl: null, chat: null, honeycomb: null,
  };
}

// storyById(id, { purposes, responses, lifeChapter }) — rebuilds a story the
// journey already chose for a step (Prompt 116's story_by_step), so Back,
// resume and a second pass show the same one. null for an unknown id.
export function storyById(id, { purposes = [], responses = {}, lifeChapter = [] } = {}) {
  if (id === 'insight.circles') return insightStory(purposes);
  return STORIES[id] ? finalize(id, { responses, lifeChapter }) : null;
}

// selectStory({ slot, purposes, primaryPurpose, responses, lifeChapter, shown, preview })
// Never returns a story already in `shown` (the stories chosen for the
// journey's *other* story steps, Prompt 116). Never returns a verified:false
// statistic outside preview. Never returns two statistics in one journey.
// In preview the category's statistic comes right after the story the
// answer picks (Prompt 116: it used to come first, which showed the stat
// instead of the answer's story), so it's reviewable whenever nothing
// matched. Outside preview an unverified stat never reaches a real user,
// exactly as decision 9 requires; see PROGRESS.md.
export function selectStory({ slot, purposes = [], primaryPurpose = null, responses = {}, lifeChapter = [], shown = [], preview = false }) {
  const shownSet = new Set(shown);
  const hasShownStat = shown.some(id => STORIES[id]?.format === 'statistic');

  if (slot === 'insight') return insightStory(purposes);

  if (slot === 'explore') {
    const id = Array.isArray(lifeChapter) && lifeChapter.length ? 'explore.chapter' : 'explore.many';
    return finalize(id, { responses, lifeChapter });
  }

  // slot === 'primary'
  const category = primaryPurpose;
  const defaultId = categoryDefaultId(category);
  const statId = categoryStatId(category);
  const triggerStory = Object.entries(STORIES).find(([, s]) => {
    if (s.category !== category || !s.trigger) return false;
    const r = responses?.[s.trigger.questionId];
    if (!r || r.skipped || r.answer == null) return false;
    const answerIds = Array.isArray(r.answer) ? r.answer : [r.answer];
    return answerIds.some(a => s.trigger.optionIds.includes(a));
  });
  const matchId = triggerStory?.[0] ?? null;

  const candidates = preview ? [matchId, statId, defaultId] : [matchId, defaultId];
  for (const id of candidates.filter(Boolean)) {
    if (shownSet.has(id)) continue;
    if (STORIES[id].format === 'statistic' && (!preview || hasShownStat)) continue;
    return finalize(id, { responses, lifeChapter });
  }
  return finalize(defaultId ?? matchId, { responses, lifeChapter });
}
