// Server mirror of client/src/data/interestTaxonomy.js — the onboarding
// essentials endpoint validates interests against it. Keep the two identical
// (prompt111-onboarding.mjs asserts they match).

export const INTEREST_CATS = [
  { key: 'fitness', emoji: '🏋️', name: 'Fitness & Health',  desc: 'What kind of fitness are you into?',
    chips: ['🏃 Running','🏋️ Weightlifting','🧘 Yoga','🥊 Boxing','🚴 Cycling','🏊 Swimming','💃 Dance Fitness','🥋 Martial Arts','⛹️ Calisthenics','🧗 Rock Climbing','🏃 HIIT','🏌️ Golf'] },

  { key: 'gaming',  emoji: '🎮', name: 'Gaming',             desc: 'What types of games do you play?',
    chips: ['🎯 FPS / Shooters','⚔️ RPGs','🏆 Competitive / Esports','🎲 Board Games','🃏 Card Games','🌍 Open World','👾 Indie Games','📱 Mobile Gaming','🕹️ Retro / Classic','🎮 Console Gaming','💻 PC Gaming','🌐 MMORPGs'] },

  { key: 'food',    emoji: '🍜', name: 'Food & Drink',       desc: "What's your relationship with food?",
    chips: ['🍱 Trying new cuisines','🍳 Home cooking','🥗 Healthy eating','🍕 Restaurant hopping','☕ Coffee culture','🍷 Wine & cocktails','🥘 Meal prepping','🌱 Plant-based','🍣 Sushi & Asian food','🧁 Baking & desserts','🌮 Street food','🫗 Mixology','🔥 Grilling & BBQ','🫙 Fermentation & preservation','🍵 Tea culture','👨‍👩‍👧 Family recipes','📸 Food photography','🌾 Farmers markets'] },

  { key: 'music',   emoji: '🎵', name: 'Music',              desc: 'What music moves you?',
    chips: ['🎤 Hip-Hop / Rap','🎸 Rock / Alternative','🎹 R&B / Soul','🎧 Electronic / EDM','🎻 Classical','🎷 Jazz','🌍 Afrobeats','💃 Latin / Reggaeton','🎵 Pop','🎸 Indie','🎤 Live concerts','🎼 Music production'] },

  { key: 'film',    emoji: '🎬', name: 'Film & TV',          desc: 'What do you love watching or making?',
    chips: ['🎬 Indie films','🦸 Action / Marvel','😂 Comedy','😱 Horror / Thriller','📺 Documentaries','🌸 Anime','🌍 International cinema','📽️ Filmmaking','✍️ Screenwriting','🎭 Drama / Theater','📱 Short-form content','🎥 Streaming culture'] },

  { key: 'tech',    emoji: '💻', name: 'Tech & Innovation',  desc: 'What areas of tech excite you?',
    chips: ['🤖 AI / Machine Learning','📱 Mobile Apps','🌐 Web Development','🔐 Cybersecurity','📊 Data Science','🚀 Startups','🕹️ Game Dev','⛓️ Blockchain / Web3','🤖 Robotics','☁️ Cloud / DevOps','🥽 AR / VR','🔬 Biotech'] },

  { key: 'sports',  emoji: '⚽', name: 'Sports',             desc: 'Do you play, watch, or both?',
    chips: ['🏀 Basketball','⚽ Soccer / Football','🏈 American Football','⚾ Baseball','🎾 Tennis','🏐 Volleyball','🏊 Swimming','🎽 Track & Field','🏒 Hockey','🏉 Rugby','🎱 Pool / Billiards','🏏 Cricket'] },

  { key: 'fashion', emoji: '👗', name: 'Fashion & Style',    desc: "What's your style scene?",
    chips: ['👟 Streetwear','👔 Business / Formal','🧥 Vintage / Thrift','👗 High Fashion','🌱 Sustainable fashion','💄 Beauty & Makeup','💅 Nail art','✂️ Styling / Wardrobe','📸 Fashion photography','🧵 DIY / Sewing'] },

  { key: 'art',     emoji: '🎨', name: 'Art & Creativity',   desc: 'How do you express yourself creatively?',
    chips: ['✏️ Drawing / Illustration','🖌️ Painting','🎭 Acting / Theater','💃 Dance','🖋️ Poetry / Writing','🎤 Spoken word','📸 Photography','🎬 Videography','🏺 Sculpture / Ceramics','🎨 Digital art','🖼️ Museum & gallery hopping','🎪 Improv / Comedy'] },

  { key: 'travel',  emoji: '✈️', name: 'Travel & Adventure', desc: 'What kind of explorer are you?',
    chips: ['🌍 International travel','🏙️ City exploration','🏕️ Camping','🥾 Hiking','🏖️ Beach trips','🍽️ Food tourism','🎒 Backpacking','🚗 Road trips','🧗 Adventure sports','📸 Travel photography'] },
];
