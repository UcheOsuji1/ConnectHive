import { query } from '../db/index.js';
import { requireMembership } from '../lib/hiveMembership.js';
import { isToolOn } from '../lib/hiveTools.js';
import { isUuid } from '../lib/isUuid.js';
import { getPlanDetail, toggleRsvp } from './eventsController.js';
import { answerTimePollSlot, getTimePoll } from './findTimeController.js';
import { claimSignupItem, getSignupList, unclaimSignupItem } from './signupsController.js';
import { listIdeas, voteIdea, unvoteIdea } from './ideasController.js';
import { listGoals, updateManualProgress, changeChallengeParticipation } from './goalsController.js';
import { getDoc } from './docsController.js';
import { getCostGroup, listCostGroups } from './costsController.js';

const types = {
  events: { param: 'postId', read: getPlanDetail, write: { rsvp: toggleRsvp }, summarize: ({ plan }) => plan && ({
    title: plan.headline, description: plan.body?.slice(0, 240), date: plan.event_at, end: plan.event_end_at,
    location: plan.event_location, image: plan.media_url, closed: Boolean(plan.cancelled_at), count: plan.going_count, mine: plan.viewer_rsvp,
  }) },
  find_time: { param: 'pollId', read: getTimePoll, write: { answer: answerTimePollSlot }, summarize: ({ poll }) => poll && ({
    title: poll.title, deadline: poll.closes_at, closed: poll.status !== 'open',
    slots: poll.slots.map(slot => ({ id: slot.slot_id, date: slot.starts_at, count: slot.works, tentative: slot.if_needed, mine: slot.viewer_answer })),
  }) },
  signups: { param: 'listId', read: getSignupList, write: { claim: claimSignupItem, release: unclaimSignupItem }, summarize: ({ list, items }) => list && ({
    title: list.title, deadline: list.closes_at,
    slots: (items ?? list.items ?? []).map(slot => ({ id: slot.item_id, title: slot.label, capacity: slot.slots, count: slot.claimed_slots, mine: slot.my_claim?.quantity ?? 0 })),
  }) },
  ideas: { read: listIdeas, write: { vote: voteIdea, unvote: unvoteIdea }, summarize: (data, id) => {
    const idea = [...data.ideas, ...data.done].find(item => item.idea_id === id);
    return idea && { title: idea.title, description: idea.note, count: idea.vote_count, mine: idea.my_vote, closed: Boolean(idea.done_at) };
  } },
  goals: { read: listGoals, write: { progress: updateManualProgress, join: changeChallengeParticipation, leave: changeChallengeParticipation, personal: changeChallengeParticipation }, summarize: (data, id) => {
    const goal = data.goals.find(item => item.goal_id === id && !item.archived_at);
    return goal && { title: goal.title, description: goal.description, progress: goal.progress_pct,
      challenge: goal.is_challenge, joined: goal.joined, personal: goal.personal_progress, participants: goal.participants, value: goal.manual_value, target: goal.target, manual: goal.metric === 'manual', deadline: goal.period_end, closed: Boolean(goal.completed_at) };
  } },
  docs: { param: 'docId', read: getDoc, summarize: ({ doc }) => doc && !doc.archived_at && ({
    title: doc.title, updated: doc.updated_at,
  }) },
  split_costs: { read: listCostGroups, summarize: (data, id) => {
    const group = data.groups.find(item => item.group_id === id);
    return group && { title: group.title, currency: group.currency, personalBalance: group.your_balance_cents };
  } },
};

function reference(value) {
  try {
    const url = new URL(value, 'https://resource.invalid');
    const origins = [process.env.CLIENT_URL ?? 'http://localhost:5173', ...(process.env.EXTRA_CLIENT_ORIGINS ?? '').split(',')]
      .filter(Boolean).map(origin => origin.trim().replace(/\/$/, ''));
    if (url.origin !== 'https://resource.invalid' && !origins.includes(url.origin)) return null;
    const { pathname, hash } = url;
    const parts = pathname.split('/').filter(Boolean);
    const kind = parts[2] === 'tools' ? parts[3] : parts[2];
    const expense = kind === 'split_costs' && isUuid(hash.slice(1)) ? hash.slice(1).toLowerCase() : null;
    const id = parts[2] === 'tools' ? parts[4] ?? hash.slice(1) : parts[3];
    if (!url.username && !url.password && parts[0] === 'hive' && isUuid(parts[1]) && isUuid(id) && Object.hasOwn(types, kind)) {
      return { hiveId: parts[1].toLowerCase(), id: id.toLowerCase(), kind, expense };
    }
  } catch { /* A malformed link has no resource. */ }
  return null;
}

async function readMessage(req, direct) {
  if (direct) {
    const { rows: [message] } = await query(
      `SELECT m.body AS message_text FROM dm_messages m
         JOIN dm_members member ON member.conversation_id = m.conversation_id AND member.user_id = $2
         JOIN dm_conversations c ON c.conversation_id = m.conversation_id
        WHERE m.conversation_id = $1 AND m.message_id = $3 AND m.deleted_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE
            (b.blocker_id = c.user_a AND b.blocked_id = c.user_b) OR (b.blocker_id = c.user_b AND b.blocked_id = c.user_a))`,
      [req.params.id, req.userId, req.params.messageId],
    );
    return message;
  }
  await requireMembership(req.params.id, req.userId);
  const { rows: [message] } = await query(
    `SELECT m.message_text FROM messages m JOIN hive_channels c USING (channel_id)
     WHERE m.hive_id = $1 AND m.message_id = $3 AND m.hidden_at IS NULL AND m.deleted_at IS NULL
       AND c.archived_at IS NULL AND hive_room_can_access(c.channel_id, $2)
       AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE
         (b.blocker_id = $2 AND b.blocked_id = m.sender_user_id) OR (b.blocked_id = $2 AND b.blocker_id = m.sender_user_id)
         OR (c.kind = 'pair' AND EXISTS (SELECT 1 FROM hive_channel_members peer WHERE peer.channel_id = c.channel_id
           AND ((b.blocker_id = $2 AND b.blocked_id = peer.user_id) OR (b.blocked_id = $2 AND b.blocker_id = peer.user_id)))))`,
    [req.params.id, req.userId, req.params.messageId],
  );
  return message;
}

function capture(handler, req) {
  let status = 200;
  let value;
  const response = {
    status(code) { status = code; return response; },
    json(data) { value = data; return response; },
  };
  return handler(req, response).then(() => ({ status, value }));
}

export function chatResource(direct = false) {
  return async (req, res, next) => {
    const unavailable = () => res.status(404).json({ error: 'Resource unavailable.' });
    res.set('Cache-Control', 'private, no-store');
    if (!isUuid(req.params.id) || !isUuid(req.params.messageId)) return unavailable();
    try {
      const message = await readMessage(req, direct);
      if (!message) return unavailable();
      const expected = typeof req.query.path === 'string' && reference(req.query.path);
      if (!expected) return unavailable();
      const links = (message.message_text ?? '').matchAll(/https?:\/\/[^\s<>"'\x60]{1,1000}|(?<![\w/])\/hive\/[^\s<>"'\x60]{1,220}/gi);
      const target = Array.from(links, ([value]) => reference(value.replace(/[.,;!?)*~_\]]+$/, '')))
        .find(link => link && link.hiveId === expected.hiveId && link.id === expected.id &&
          link.kind === expected.kind && link.expense === expected.expense);
      if (!target) return unavailable();
      const { hiveId, id, kind, expense } = target;
      const type = types[kind];
      const member = await requireMembership(hiveId, req.userId);
      if (kind !== 'events' && !await isToolOn(hiveId, kind)) return unavailable();
      const canonical = { userId: req.userId, query: {}, params: { id: hiveId,
        [type.param ?? 'resourceId']: id, ideaId: id, goalId: id } };
      if (expense) canonical.params.groupId = id;
      const original = await capture(expense ? getCostGroup : type.read, canonical);
      if (original.status !== 200) return unavailable();
      const selectedExpense = expense && original.value.expenses.find(item => item.expense_id === expense);
      const card = expense ? selectedExpense && !original.value.group.archived_at && {
        title: selectedExpense.description, currency: original.value.group.currency,
        amount: selectedExpense.amount_cents, personalShare: selectedExpense.viewer_share_cents,
        personalBalance: original.value.your_balance_cents,
      } : type.summarize(original.value, id);
      if (!card?.title) return unavailable();
      if ((await readMessage(req, direct))?.message_text !== message.message_text) return unavailable();
      if (req.method === 'GET') return res.json({ card: { ...card, manager: ['owner','admin'].includes(member.role) } });

      const { action, value, slotId } = req.body ?? {};
      if (!type.write || !Object.hasOwn(type.write, action)) return unavailable();
      if (action === 'rsvp' && !['going','maybe','not_going','clear'].includes(value)) {
        return res.status(400).json({ error: 'Choose a valid RSVP.' });
      }
      if ((card.closed && action !== 'leave') || (['find_time','signups'].includes(kind) && card.deadline && new Date(card.deadline) <= new Date() && action !== 'release')) {
        return res.status(409).json({ error: 'This resource is closed.' });
      }
      if (card.slots && !card.slots.some(slot => slot.id === slotId)) return unavailable();
      canonical.method = action === 'leave' ? 'DELETE' : action === 'personal' ? 'PATCH' : 'POST';
      canonical.params.itemId = slotId;
      canonical.body = { status: value, answer: value, slotId, value, quantity: 1 };
      const result = await capture(type.write[action], canonical);
      return res.status(result.status).json(result.status < 400 ? { saved: true } : result.value);
    } catch (error) {
      if (error.status) return unavailable();
      return next(error);
    }
  };
}
