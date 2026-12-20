// Screen 06 example content (Prompt 111 Appendix C). Every item is made up
// and always rendered under the "Example" badge: no photos, initials only.

export const DEMO_CAPTIONS = {
  match: 'We suggest real Hives that fit what you want, and say why. No made-up match scores.',
  chat: 'Every Hive has its own group chat, so plans don’t get lost in your texts.',
  plan: 'Members suggest plans and decide together. You just show up.',
};

export const DEMO_CONTENT = {
  friends: {
    name: 'Sunday Sunrise Hikers', category: 'Social Groups', area: 'Los Angeles', members: 8,
    tags: ['Hiking', 'Coffee', 'Photography'],
    why: [
      'You want more meaningful friendships',
      'Meets around Los Angeles on weekends',
      'Small group, so it’s easy to get to know people',
    ],
    chat: [
      { name: 'Ana', text: 'Anyone up for Griffith Park this Sunday?' },
      { name: 'Marcus', text: 'I’m in. 7:30 at the Fern Dell entrance?' },
      { name: 'Jordan', text: 'Works for me. I’ll bring coffee for everyone.' },
    ],
    plan: { title: 'Griffith Park sunrise hike', when: 'Sunday · 7:30 AM', where: 'Fern Dell entrance', going: 3, maybe: 2 },
  },
  career: {
    name: 'LA Product People', category: 'Professional Networking', area: 'Santa Monica', members: 14,
    tags: ['Product', 'Startups', 'Mentorship'],
    why: [
      'You want career opportunities',
      'Meets monthly in Santa Monica',
      'A mix of new and experienced people',
    ],
    chat: [
      { name: 'Priya', text: 'Anyone going to the design meetup Thursday?' },
      { name: 'Marcus', text: 'Yes. Happy to intro you to the speaker.' },
      { name: 'Lena', text: 'Posting my notes from last month here.' },
    ],
    plan: { title: 'Coffee chats & portfolio reviews', when: 'Thursday · 6:30 PM', where: 'A coffee shop on Main St', going: 6, maybe: 3 },
  },
  travel: {
    name: 'Weekend Road Trippers', category: 'Travel Buddies', area: 'Los Angeles', members: 11,
    tags: ['Road trips', 'Camping', 'Photography'],
    why: [
      'You want new adventures',
      'Trips most weekends, split costs',
      'People at your travel pace',
    ],
    chat: [
      { name: 'Dani', text: 'Joshua Tree overnight next month?' },
      { name: 'Chris', text: 'I can drive, 4 seats.' },
      { name: 'Maya', text: 'I’ll handle the campsite.' },
    ],
    plan: { title: 'Joshua Tree overnight', when: 'Saturday · 8:00 AM', where: 'Meet at Union Station', going: 4, maybe: 1 },
  },
  projects: {
    name: 'Indie App Builders', category: 'Project Collaboration', area: 'Online + Los Angeles', members: 6,
    tags: ['Startups', 'Mobile apps', 'Design'],
    why: [
      'You want people to build with',
      'Looking for: Designer',
      'Weekly build nights',
    ],
    chat: [
      { name: 'Sam', text: 'MVP demo is live on TestFlight.' },
      { name: 'Rina', text: 'Nice. I’ll redo the onboarding screens.' },
      { name: 'Ade', text: 'Pushing the payments fix tonight.' },
    ],
    plan: { title: 'Weekly build night', when: 'Wednesday · 7:00 PM', where: 'Online', going: 5, maybe: 1 },
  },
  events: {
    name: 'Live Music Crew LA', category: 'Event Buddies', area: 'Los Angeles', members: 23,
    tags: ['Concerts', 'Festivals', 'Afrobeats'],
    why: [
      'You want exciting experiences',
      'People who love the same shows',
      'Tickets planned together',
    ],
    chat: [
      { name: 'Jordan', text: 'Who’s going to the Friday show at the Bowl?' },
      { name: 'Lee', text: 'Me! Section F.' },
      { name: 'Kemi', text: 'Let’s grab food before.' },
    ],
    plan: { title: 'Friday night at the Hollywood Bowl', when: 'Friday · 7:30 PM', where: 'Hollywood Bowl', going: 7, maybe: 3 },
  },
  passions: {
    name: 'LA Film Photography Club', category: 'Specialized Groups', area: 'Los Angeles', members: 17,
    tags: ['Photography', 'Film cameras', 'Darkroom'],
    why: [
      'You want people who share your passions',
      'Monthly photo walks',
      'All levels welcome',
    ],
    chat: [
      { name: 'Noor', text: 'Shot a full roll in Little Tokyo today.' },
      { name: 'Theo', text: 'Share the scans!' },
      { name: 'Ana', text: 'Darkroom session Saturday?' },
    ],
    plan: { title: 'Photo walk in Little Tokyo', when: 'Sunday · 10:00 AM', where: 'Japanese Village Plaza', going: 6, maybe: 2 },
  },
};

export function demoFor(primaryPurpose) {
  return DEMO_CONTENT[primaryPurpose] ?? DEMO_CONTENT.friends;
}
