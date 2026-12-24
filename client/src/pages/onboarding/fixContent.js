// Prompt 120: what screen 'fix' says for each B1 answer. Display only. The
// first pick decides the demo and the headline; a second pick gets one line.
// "Nothing really" and a skip get the general version. Every demo is
// labelled "Example" on screen: the people and places in it are made up.

export const FIX = {
  starting: {
    demo: 'chat',
    headline: ['No awkward first message.', 'Start with “I’m in.”'],
    body: 'Jump into a plan instead of a blank chat. Tapping “I’m in” is the easiest hello there is.',
    also: 'Plans give you something to say yes to.',
  },
  time: {
    demo: 'poll',
    headline: ['Busy is fine.', 'Your Hive finds the time.'],
    body: 'Everyone taps the times that work, and the time most people can make wins.',
    also: 'A quick vote picks the time.',
  },
  flake: {
    demo: 'timeline',
    headline: ['“We should hang out”', 'becomes a plan that happens.'],
    body: 'Every plan has a time, a place and an “I’m in.” Everyone going gets a reminder before it starts, so people actually show up.',
    also: 'Reminders go out before every plan.',
  },
  where: {
    demo: 'plans',
    headline: ['Never wonder where to go.', 'Every plan comes with a place.'],
    body: 'Plans in a Hive come with a time and a place, so all you decide is whether you’re in.',
    also: 'Every plan comes with a place.',
  },
  nearby: {
    demo: 'map',
    headline: ['Your people are closer', 'than you think.'],
    body: 'We show the Hives around you first, with how far away they meet. Nothing close yet? Turn on an alert and we’ll tell you when one opens.',
    also: 'The closest Hives come first.',
  },
  like: {
    demo: 'match',
    headline: ['Matched on what you love,', 'not who you happen to know.'],
    body: 'We rank Hives by the interests you share, and your picks show you which ones.',
    also: 'Hives are ranked by what you share.',
  },
  industry: {
    demo: 'career',
    headline: ['Your industry,', 'already in the room.'],
    body: 'Professional Hives built around your field come first, and you see what you share before you ask to join.',
    also: 'Professional Hives in your field come first.',
  },
};

export const FIX_GENERAL = {
  demo: 'chat',
  headline: ['Here’s what a Hive', 'feels like from day one.'],
  body: 'A plan on the table, people saying “I’m in,” and a reason to show up. That’s the whole idea.',
};

// Pew Research Center, short read of Oct 12, 2023 (survey of 5,057 U.S.
// adults, July 17 to 23, 2023). Wording kept to Pew's own.
export const FRIENDS_STAT = {
  figure: 61,
  caption: 'of U.S. adults say having close friends is extremely or very important for people to live a fulfilling life.',
  source: 'Pew Research Center, 2023',
  url: 'https://www.pewresearch.org/short-reads/2023/10/12/what-does-friendship-look-like-in-america/',
};

export function fixFor(b1Response) {
  const picks = b1Response && !b1Response.skipped && Array.isArray(b1Response.answer)
    ? b1Response.answer.filter(id => FIX[id]) : [];
  return {
    first: picks[0] ?? null,
    second: picks[1] ?? null,
    content: picks[0] ? FIX[picks[0]] : FIX_GENERAL,
  };
}
