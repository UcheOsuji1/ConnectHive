export const emailPreferences = [
  ['email-hive-activity', 'Joining Hives', 'When someone joins your Hive, requests to join, or you join one yourself.', 'emailJoins'],
  ['email-digest', 'Activity digest', 'A summary of what you missed while you were away.', 'emailDigest'],
  ['email-news', 'TrueHive news', 'New features and events near you.', 'emailNews'],
];

// Rows are also the source for settings search. Only shipped controls are indexed.
export const settingsCategories = {
  account: {
    title: 'Account & Profile', icon: 'person',
    description: 'Manage your personal information and account details.',
    groups: [
      ['Profile information', [
        ['personal-information', 'Personal information', 'Edit your name, location, and school or company.', '/profile/edit#ps-s1'],
        ['photo-bio', 'Profile photo & bio', 'Update your picture and bio.', '/profile/edit#ps-s1'],
        ['interests', 'Interests & skills', 'Edit the interests and skills on your profile.', '/profile/edit#ps-s3'],
        ['connection-purposes', 'Connection purposes', 'Update what you are looking for on TrueHive.', '/profile/edit#ps-s2'],
      ]],
      ['Account information', [
        ['member-id', 'Member ID', 'Your TrueHive member reference.'],
        ['member-since', 'Member since', 'When you joined TrueHive.'],
        ['account-type', 'Account type', 'Your current TrueHive plan.'],
        ['account-status', 'Account status', 'The current status of your TrueHive account.'],
        ['email-verification', 'Email verification', 'Check your status or resend your verification link.'],
      ]],
    ],
  },
  security: {
    title: 'Sign-In & Security', icon: 'lock',
    description: 'Manage how you access and protect your TrueHive account.',
    groups: [['Account access', [
      ['email-address', 'Email addresses', 'Change your primary address or verify a pending email.'],
      ['sign-in-methods', 'Connected sign-in methods', 'Review your Google and password sign-in methods.'],
      ['password', 'Change password', 'Update your password or reset a forgotten password.'],
      ['active-sessions', 'Where you’re signed in', 'Review active sessions and sign out of other devices.'],
      ['security-activity', 'Recent security activity', 'Review past sign-ins and account security changes.'],
      ['two-factor', 'Two-factor authentication & recovery codes', 'Set up or replace an authenticator app and manage recovery codes.'],
      ['security-alerts', 'Account security emails', 'Review the status of transactional security alerts.'],
    ]]],
  },
  privacy: {
    title: 'Privacy & Visibility', icon: 'eye',
    description: 'Review your profile and manage blocked members.',
    groups: [['Profile', [
      ['view-profile', 'View your profile', 'Review your profile information and location.', '/profile'],
    ]], [null, [['blocked-members', 'Blocked members', 'View and unblock people you have blocked.']]]],
  },
  discovery: {
    title: 'Hive & Discovery', icon: 'hive',
    description: 'Personalize how TrueHive helps you discover communities and compatible people.',
    groups: [['Discovery preferences', [
      ['discovery-radius', 'Discovery radius', 'Set the default distance from your saved location for nearby Hive discovery.'],
      ['discovery-location', 'Profile location', 'Update the location used by Hive discovery.', '/profile/edit#ps-s1'],
      ['browse-hives', 'Find your Hive', 'Browse Hive categories and use discovery filters.', '/find-your-hive'],
    ]]],
  },
  communication: {
    title: 'Messages & Communication', icon: 'message',
    description: 'Find your conversations, message requests and safety controls.',
    groups: [['Direct messages', [
      ['direct-messages', 'Messages and requests', 'Open your inbox to review conversations and incoming requests.', '/messages'],
      ['message-safety', 'Blocked members', 'Manage people you have blocked from contacting you.', '/settings/privacy#blocked-members'],
    ]]],
  },
  notifications: {
    title: 'Notifications', icon: 'bell',
    description: 'Choose which optional emails you receive from TrueHive.',
    groups: [[null, [['email-notifications', 'Email notifications', 'Manage Hive activity, the activity digest and TrueHive news.'],
      ['message-notifications', 'Message notifications'],
      ['hive-alerts', 'Hive alerts', 'New Hives you asked to hear about when they open near you.']]]],
    searchRows: emailPreferences,
  },
  billing: {
    title: 'Payments & Billing', icon: 'wallet',
    description: 'Manage your TrueHive subscription, payment preferences and billing information.',
    groups: [[null, [
      ['subscriptions', 'Subscriptions and billing history', 'Manage TrueHive Plus, paid Hive memberships, payments and invoices.'],
      ['payment-handles', 'Split Costs & payment handles', 'Manage your Venmo, Cash App and PayPal handles.'],
    ]]],
  },
  data: {
    title: 'Data & Permissions', icon: 'shield',
    description: 'Review how TrueHive handles your personal data and request account assistance.',
    groups: [['Personal data', [
      ['data-request', 'Contact TrueHive about your data', 'Find the account support contact for data requests.', '/contact'],
    ]], ['Privacy information', [
      ['privacy-policy', 'Privacy Policy', 'Read about data practices and your privacy choices.', '/privacy'],
      ['terms', 'Terms of Service', 'Review the terms for using TrueHive.', '/terms'],
    ]]],
  },
  appearance: {
    title: 'Appearance & Accessibility', icon: 'sun',
    description: 'Customize how TrueHive looks on this browser.',
    groups: [['Appearance', [
      ['theme', 'Color theme', 'Choose light mode, dark mode or follow your system preference.'],
    ]]],
  },
  'account-management': {
    title: 'Account Management', icon: 'gear',
    description: 'Manage your current session and the lifecycle of your TrueHive account.',
    groups: [['Account actions', [
      ['log-out', 'Log out', 'Sign out of TrueHive on this device.'],
      ['manage-other-sessions', 'Manage other sessions', 'Review devices and sign out of other sessions.', '/settings/security?view=sessions'],
    ]], ['Danger zone', [
      ['delete-account', 'Delete TrueHive account', 'Review ownership and billing requirements before scheduling deletion.'],
    ]]],
  },
  support: {
    title: 'Help & Support', icon: 'help',
    description: 'Get help, share feedback and read TrueHive’s policies.',
    groups: [['Support', [
      ['contact', 'Contact support', 'Get account help, report a problem or share feedback with the TrueHive team.', '/contact'],
      ['safety', 'Safety information', 'Learn how TrueHive handles member and community safety.', '/safety'],
    ]], ['Policies', [
      ['support-privacy', 'Privacy Policy', 'Read how TrueHive handles your data.', '/privacy'],
      ['support-terms', 'Terms of Service', 'Review the terms for using TrueHive.', '/terms'],
    ]]],
  },
};

export function searchSettings(query) {
  const words = query.trim().toLowerCase().split(/\s+/);
  if (!words[0]) return [];
  return Object.entries(settingsCategories).flatMap(([key, category]) =>
    [...category.groups, [null, category.searchRows ?? []]].flatMap(([group, rows]) => rows
      .filter(([, title, description]) => {
        const haystack = [category.title, group, title, description].join(' ').toLowerCase();
        return words.every(word => haystack.includes(word));
      })
      .map(([id, title, description]) => ({
        id, title, description, category: category.title, to: `/settings/${key}#${id}`,
      }))),
  );
}
