// Free and Plus card copy, shared by SubscriptionsPage and onboarding
// screen 10 (Prompt 111 §7.1) so the two can never describe the plans
// differently. The numbers come from the server's PLAN_LIMITS, exposed on
// GET /api/billing/plan as planLimits; DEFAULT_PLAN_LIMITS mirrors them for
// signed-out visitors, who have no plan response.
//
// A perk is { strong?, text }: `strong` renders bold, then `text` follows.
export const DEFAULT_PLAN_LIMITS = Object.freeze({
  free: Object.freeze({ ownedHives: 1, freeHiveJoins: 5 }),
  plus: Object.freeze({ ownedHives: 3, freeHiveJoins: null }),
});

export function planLimitsFrom(plan) {
  return plan?.planLimits ?? DEFAULT_PLAN_LIMITS;
}

function hives(n) { return n === 1 ? 'Hive' : 'Hives'; }

function joinPerk(limit) {
  return limit == null
    ? { strong: 'Join unlimited', text: ' free Hives' }
    : { strong: `Join up to ${limit}`, text: ' free Hives' };
}

export function planCopy(limits = DEFAULT_PLAN_LIMITS) {
  const free = limits.free ?? DEFAULT_PLAN_LIMITS.free;
  const plus = limits.plus ?? DEFAULT_PLAN_LIMITS.plus;
  return {
    free: {
      label: 'Free',
      name: 'Member',
      tagline: 'Find your people and start your first Hive.',
      perks: [
        { strong: `Create ${free.ownedHives}`, text: ` active ${hives(free.ownedHives)}` },
        joinPerk(free.freeHiveJoins),
        { text: 'AI matching, chat, plans and every Hive tool' },
        { text: 'Join paid Hives (priced by each owner)' },
      ],
    },
    plus: {
      label: 'TrueHive Plus',
      name: 'Organizer',
      tagline: 'More Hives, unlimited joining, and paid memberships.',
      perks: [
        { text: 'Everything in Free' },
        { strong: `Create up to ${plus.ownedHives}`, text: ` active ${hives(plus.ownedHives)}` },
        joinPerk(plus.freeHiveJoins),
        { strong: 'Run paid Hives', text: ': keep 90% of every membership, minus card processing' },
        { text: 'Plus badge on your profile and Hives' },
      ],
    },
  };
}

export function money(cents) { return `$${(cents / 100).toFixed(2)}`; }

// "Annual · save N%" and the notes under the price. `floor` rounds the
// percentage down (onboarding's spec); Subscriptions keeps its own rounding.
export function annualSavings(prices, { floor = false } = {}) {
  if (!prices) return null;
  const monthlyOverYear = prices.month * 12;
  const savingsCents = monthlyOverYear - prices.year;
  const raw = (savingsCents / monthlyOverYear) * 100;
  return {
    percent: floor ? Math.floor(raw) : Math.round(raw),
    savingsLabel: money(savingsCents),
    perMonthLabel: money(Math.round(prices.year / 12)),
  };
}
