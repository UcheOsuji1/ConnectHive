import { changeChallengeParticipation } from '../controllers/goalsController.js';
import { chatResource } from '../controllers/chatResourcesController.js';
import { getRoomAppearance, changeRoomAppearance } from '../controllers/hiveRoomAppearanceController.js';
import { listChatAssets, getChatAsset, uploadChatAsset, changeChatAsset } from '../controllers/hiveChatAssetsController.js';
import { changeMessageAction, createMessageAction, getRoomMessagePrefs, threadMessagePrefs, listMessageActions, saveRoomMessagePrefs } from '../controllers/hiveMessageActions.js';
import { getPrivateImage, requirePrivateImageUpload, uploadPrivateImage } from '../controllers/hivePrivateImagesController.js';
import { Router, raw } from 'express';
import rateLimit from 'express-rate-limit';
import { query } from '../db/index.js';
import { isUuid } from '../lib/isUuid.js';
import { checkDedicatedLiveAccess, createHiveLiveDevToken, getHostedGroup, manageHostedGroup, listDedicatedLiveActivity, moderateLiveParticipant, releaseDedicatedLiveJoin } from '../controllers/hiveLiveDevController.js';
import {
  getChatWallpaper, removeChatWallpaper, requireWallpaperEditor, saveChatWallpaper,
} from '../controllers/hiveChatWallpaperController.js';
import { getInviteLink, updateInviteLink, resetInviteLink } from '../controllers/hiveInvitesController.js';
import {
  getHive,
  getHiveMembers,
  createHive,
  matchHives,
  quickFindHives,
  getCategoryCounts,
  getFilterFacets,
  getSuggestions,
  joinWaitlist,
  updateHive,
  getHiveOverview,
  getHiveAnalytics,
  requestToJoin,
  getHiveRequests,
  reviewRequest,
  getMyRequests,
  getMyHive,
  markHiveSeen,
  markWelcomeSeen,

  followHive,
  unfollowHive,
  getFollowedHives,
  updateMemberRole,
  removeMember,
  notifyMember,
  getUploadSignature,
  updateHiveMedia,
  leaveHive,
  deleteHive,
  restoreHive,
  getMyDeletedHives,
  getHiveCollab,
  updateHiveCollab,
  updateMemberCollabRole,
} from '../controllers/hivesController.js';
import {
  listMessages,
  searchMessages, getMessageLinkPreview,
  updateMessageBookmark,
  createMessage,
  updateMessage,
  deleteMessage,
  toggleReaction,
  getUnreadCount,
  getChatUploadSignature,
  getMentionOptions,
} from '../controllers/messagesController.js';
import {
  listChannels,
  createChannel,
  updateChannel,
  archiveChannel,
  restoreChannel,
  reorderChannels,
  getSuggestedRooms,
  addSuggestedRooms,
  listMyChats,
} from '../controllers/channelsController.js';
import {
  getRoomReadState, getRoomUnreadCounts, advanceRoomRead,
  markChannelRead, markChannelUnread, markMessageUnread, getFirstUnreadMessage,
} from '../controllers/unreadController.js';
import {
  getOnboarding,
  updateOnboarding,
  createStep,
  updateStep,
  deleteStep,
  reorderSteps,
  getMyProgress,
  completeStep,
  uncompleteStep,
} from '../controllers/onboardingController.js';
import { requireAuth, requireVerifiedEmail } from '../middleware/auth.js';
import { getHivePosts } from '../controllers/postsController.js';
import { getHivePlans, createPlan } from '../controllers/eventsController.js';
import {
  getPlanRules, updatePlanRules,
  createSuggestion, listSuggestions, voteSuggestion,
  approveSuggestion, declineSuggestion, withdrawSuggestion,
} from '../controllers/planSuggestionsController.js';
import { getHiveHome } from '../controllers/hiveHomeController.js';
import { getHiveReports, resolveHiveReport } from '../controllers/reportsController.js';
import { LIMITS } from '../lib/limits.js';
import { getChannelRail } from '../controllers/chatRailController.js';
import { pinMessage, unpinMessage, listPins } from '../controllers/pinsController.js';
import { createPoll, votePoll, clearVote, listVoters } from '../controllers/pollsController.js';
import { getAiFit, getAiMatch } from '../controllers/aiController.js';
import {
  getMediaSummary, getHiveMedia,
  getMediaUploadSignature, recordUpload, deleteUpload,
  addLink, deleteLink,
} from '../controllers/mediaController.js';
import { getSequence, saveScreen, saveIntro } from '../controllers/onboardingSequenceController.js';
import { getHiveNotificationPrefs, updateHiveNotificationPrefs } from '../controllers/notificationsController.js';
import { getHiveTools, updateHiveTool } from '../controllers/toolsController.js';
import {
  listTimePolls, createTimePoll, getTimePoll, answerTimePollSlot,
  closeTimePoll, deleteTimePoll, scheduleTimePoll,
} from '../controllers/findTimeController.js';
import {
  getPlanDetail, editPlan, cancelPlan, rsvpSeries,
} from '../controllers/eventsController.js';
import { selfCheckIn, hostCheckIn, getPlanCheckins } from '../controllers/checkinsController.js';
import {
  listCostGroups, createCostGroup, getCostGroup, createExpense, editExpense, deleteExpense,
  getExpenseEvents, createSettlement, deleteSettlement,
} from '../controllers/costsController.js';
import {
  listDocs, createDoc, getDoc, updateDoc, setDocPinned, deleteDoc, listRevisions, restoreRevision,
} from '../controllers/docsController.js';
import {
  listGoals, createGoal, updateGoal, updateManualProgress, archiveGoal,
} from '../controllers/goalsController.js';
import {
  listSignupLists, createSignupList, getSignupList, addSignupItem, editSignupItem, deleteSignupItem,
  claimSignupItem, unclaimSignupItem, removeClaim,
} from '../controllers/signupsController.js';
import {
  getCoffeeSettings, updateCoffeeSettings, getCoffeeStatus, optIn, optOut, skipNextRound, recordMet,
} from '../controllers/coffeeChatController.js';
import {
  getMyProfile, upsertMyProfile, deleteMyProfile, listMentors, createRequest, listRequests, listMine,
  acceptRequest, declineRequest, withdrawRequest, endMentorship,
} from '../controllers/mentorshipController.js';
import {
  listOpportunities, listSaved, listMine as listMyOpportunities, createOpportunity, updateOpportunity,
  closeOpportunity, deleteOpportunity, setSaved, expressInterest, withdrawInterest, listInterested,
  reportOpportunity, listReports,
} from '../controllers/opportunitiesController.js';
import {
  listMilestones, createMilestone, updateMilestone, deleteMilestone,
  listTasks, getTask, createTask, updateTask, moveTask, deleteTask,
  addLink as addTaskLink, removeLink as removeTaskLink, addComment, deleteComment,
} from '../controllers/tasksController.js';
import {
  listTrips, createTrip, getTrip, updateTrip, archiveTrip,
  createItem, updateItem, deleteItem, moveItem,
} from '../controllers/tripsController.js';
import {
  getRidesOverview, getRideBoard, createOffer, cancelOffer,
  createRequest as createRideRequest, cancelRequest as cancelRideRequest,
  requestSeat, confirmSeat, declineSeat,
} from '../controllers/ridesController.js';
import {
  listIdeas, createIdea, updateIdea, archiveIdea, voteIdea, unvoteIdea,
} from '../controllers/ideasController.js';
import { requireTool } from '../lib/hiveTools.js';

const router = Router();

// ── Rate limiters ─────────────────────────────────────────────────────────────
// Quick find covers both name search and exact hive-code lookup in one box —
// a short code space plus an unthrottled endpoint is a guessing game, so both
// paths share this limiter rather than just the code branch.
const quickFindLimiter = rateLimit({
  windowMs: 60 * 1000,   // 1 minute
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many searches — slow down and try again shortly.' },
});

const messageSearchLimiter = rateLimit({
  windowMs: 60_000,
  max: 30,
  keyGenerator: req => req.userId,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many message searches. Try again in a minute.' },
});

const hiveLiveDevLimiter = rateLimit({
  windowMs: 60_000,
  max: 20,
  keyGenerator: req => req.userId,
  standardHeaders: true,
  legacyHeaders: false,
});

const wallpaperEditLimiter = rateLimit({
  windowMs: 60_000,
  max: 10,
  keyGenerator: req => req.userId,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many wallpaper changes. Try again in a minute.' },
});
const wallpaperBody = raw({ type: 'image/*', limit: '2mb', inflate: false });

// Keyed on the authenticated user, not IP — requireAuth runs first on both
// routes these guard, so req.userId is always set by the time they run.
const hiveCreationLimiter = rateLimit({
  ...LIMITS.hiveCreation,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.userId,
  message: { error: 'Too many Hives created — try again tomorrow.' },
});
const hiveJoinLimiter = rateLimit({
  ...LIMITS.hiveJoins,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.userId,
  message: { error: 'Too many join attempts — slow down and try again later.' },
});
const hiveCollabWriteLimiter = rateLimit({
  ...LIMITS.hiveCollabWrite,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.userId,
  message: { error: 'Too many collab updates — slow down and try again later.' },
});

// ── Static paths (must come before /:id) ─────────────────────────────────────
router.post('/match',         requireAuth, matchHives);
router.get('/quickfind',      requireAuth, quickFindLimiter, quickFindHives);
router.get('/category-counts',requireAuth, getCategoryCounts);
router.get('/filter-facets',  requireAuth, getFilterFacets);
router.get('/suggestions',    requireAuth, getSuggestions);
router.post('/waitlist',      requireAuth, joinWaitlist);
router.get('/mine',           requireAuth, getMyHive);
router.get('/my',             requireAuth, getMyHive);   // alias kept for compat
router.get('/following',      requireAuth, getFollowedHives);
router.get('/requests/mine',  requireAuth, getMyRequests);
router.get('/mine/deleted',   requireAuth, getMyDeletedHives);

// ── Collection ────────────────────────────────────────────────────────────────
router.post('/',   requireAuth, requireVerifiedEmail, hiveCreationLimiter, createHive);

// ── Deleted-Hive choke point ──────────────────────────────────────────────────
// Every route below keyed by :id loses sight of a deleted Hive — it 404s like
// the Hive never existed — except the two routes that need to see it anyway:
// DELETE itself (so deleting twice answers "already deleted", not a bare 404)
// and restore. List/search endpoints above (quickfind, suggestions, mine,
// following, requests/mine) have their own hive_status filters since they
// never pass through a :id param at all.
router.param('id', async (req, res, next, id) => {
  // A malformed id is never a Hive — 404 before the id ever reaches a
  // query, instead of letting Postgres's cast error through (see Prompt
  // 80b: router.param runs before per-route requireAuth, so this must
  // hold even for an unauthenticated request).
  if (!isUuid(id)) return res.status(404).json({ error: 'Hive not found.' });
  try {
    const { rows: [hive] } = await query('SELECT hive_id, hive_status FROM hives WHERE hive_id = $1', [id]);
    if (!hive) return res.status(404).json({ error: 'Hive not found.' });

    const isRestore = req.method === 'POST'   && /^\/[^/]+\/restore\/?$/.test(req.path);
    const isDelete  = req.method === 'DELETE' && /^\/[^/]+\/?$/.test(req.path);

    if (hive.hive_status === 'deleted' && !isRestore && !isDelete) {
      return res.status(404).json({ error: 'Hive not found.' });
    }

    req.hive = hive;
    next();
  } catch (err) {
    next(err);
  }
});

// Every other uuid-shaped path segment this router uses, across every
// nested tool/sub-resource route — none of these had their own validator,
// so a malformed value reached its controller's query and surfaced
// Postgres's cast error. `key` (tool catalog key, e.g. 'find_time') and
// `targetType` (a 'post'|'message' enum) are deliberately excluded — they
// are never uuids.
for (const param of [
  'userId', 'requestId', 'messageId', 'pollId', 'channelId', 'groupId',
  'expenseId', 'settlementId', 'listId', 'itemId', 'docId', 'revisionId',
  'goalId', 'pairId', 'oppId', 'milestoneId', 'taskId', 'linkId',
  'commentId', 'tripId', 'offerId', 'riderId', 'ideaId', 'stepId',
  'uploadId', 'targetId', 'postId', 'sid',
]) {
  router.param(param, (req, res, next, value) => {
    if (!isUuid(value)) return res.status(404).json({ error: 'Not found.' });
    next();
  });
}

// ── Single hive by id ─────────────────────────────────────────────────────────
router.get('/:id',             requireAuth, getHive);
router.put('/:id',             requireAuth, updateHive);
router.patch('/:id',           requireAuth, updateHive);
const chatAssetBody = raw({ type: () => true, limit: '512kb', inflate: false });
router.get('/:id/channels/:channelId/appearance', requireAuth, getRoomAppearance);
router.patch('/:id/channels/:channelId/appearance', requireAuth, wallpaperEditLimiter, changeRoomAppearance);
router.put('/:id/channels/:channelId/appearance', requireAuth, requireWallpaperEditor, wallpaperEditLimiter, wallpaperBody, changeRoomAppearance);
router.delete('/:id/channels/:channelId/appearance', requireAuth, wallpaperEditLimiter, changeRoomAppearance);
router.get('/:id/chat-assets', requireAuth, listChatAssets);
router.get('/:id/chat-assets/:assetId', requireAuth, getChatAsset);
router.post('/:id/chat-assets', requireAuth, requireWallpaperEditor, wallpaperEditLimiter, chatAssetBody, uploadChatAsset);
router.put('/:id/chat-assets/:assetId', requireAuth, requireWallpaperEditor, wallpaperEditLimiter, chatAssetBody, uploadChatAsset);
router.patch('/:id/chat-assets/:assetId', requireAuth, wallpaperEditLimiter, changeChatAsset);
router.delete('/:id/chat-assets/:assetId', requireAuth, wallpaperEditLimiter, changeChatAsset);
router.get('/:id/chat-wallpaper', requireAuth, getChatWallpaper);
router.put('/:id/chat-wallpaper', requireAuth, requireWallpaperEditor, wallpaperEditLimiter,
  (req, res, next) => wallpaperBody(req, res, error => {
    if (error?.status === 413) return res.status(413).json({ error: 'Chat wallpapers must be 2 MiB or smaller.' });
    return next(error);
  }), saveChatWallpaper);
router.delete('/:id/chat-wallpaper', requireAuth, requireWallpaperEditor, wallpaperEditLimiter, removeChatWallpaper);
router.delete('/:id',          requireAuth, deleteHive);
router.post('/:id/restore',    requireAuth, restoreHive);

// ── Member & follower actions ──────────────────────────────────────────────────
router.post('/:id/seen',                 requireAuth, markHiveSeen);
router.post('/:id/welcome-seen',         requireAuth, markWelcomeSeen);
router.get('/:id/overview',              requireAuth, getHiveOverview);
router.get('/:id/analytics',             requireAuth, getHiveAnalytics);
router.get('/:id/collab',                  requireAuth, getHiveCollab);
router.put('/:id/collab',                  requireAuth, hiveCollabWriteLimiter, updateHiveCollab);
router.get('/:id/members',                requireAuth, getHiveMembers);
router.patch('/:id/members/:userId/role',   requireAuth, updateMemberRole);
router.patch('/:id/members/:userId/collab-role', requireAuth, updateMemberCollabRole);
router.post('/:id/members/:userId/notify', requireAuth, notifyMember);
router.delete('/:id/members/:userId',      requireAuth, removeMember);
router.post('/:id/leave',                requireAuth, leaveHive);
router.post('/:id/request',              requireAuth, requireVerifiedEmail, hiveJoinLimiter, requestToJoin);
router.get('/:id/requests',              requireAuth, getHiveRequests);
router.post('/:id/requests/:requestId',  requireAuth, reviewRequest);
router.get('/:id/invite-link',           requireAuth, getInviteLink);
router.put('/:id/invite-link',           requireAuth, updateInviteLink);
router.post('/:id/invite-link/reset',    requireAuth, resetInviteLink);
router.get('/:id/messages/unread-count',             requireAuth, getUnreadCount);
router.get('/:id/channels/:channelId/private-images/:imageId', requireAuth, getPrivateImage);
const privateAttachmentLimiter = rateLimit({
  windowMs: 60_000, max: 12, keyGenerator: req => req.userId,
  standardHeaders: true, legacyHeaders: false,
});
const privateFileBody = raw({ type: () => true, limit: '2mb', inflate: false });
router.put('/:id/channels/:channelId/private-images', requireAuth, requirePrivateImageUpload, privateAttachmentLimiter,
  (req, res, next) => privateFileBody(req, res, error => {
    if (error?.status === 413) return res.status(413).json({ error: 'Private attachments must be 2 MB or smaller.' });
    return next(error);
  }), uploadPrivateImage);
router.post('/:id/messages/upload-signature',        requireAuth, getChatUploadSignature);
const liveActivityLimiter = rateLimit({
  windowMs: 60_000,
  max: 120,
  keyGenerator: req => req.userId,
  standardHeaders: true,
  legacyHeaders: false,
});
router.get('/:id/live-room-activity', requireAuth, liveActivityLimiter, listDedicatedLiveActivity);
router.get('/:id/channels/:channelId/live-access', requireAuth, liveActivityLimiter, checkDedicatedLiveAccess);
router.get('/:id/channels/:channelId/live-groups/:sessionId', requireAuth, liveActivityLimiter, getHostedGroup);
router.patch('/:id/channels/:channelId/live-groups/:sessionId', requireAuth, hiveLiveDevLimiter, manageHostedGroup);
router.post('/:id/channels/:channelId/live-release', requireAuth, liveActivityLimiter, releaseDedicatedLiveJoin);
router.post('/:id/channels/:channelId/live-moderation', requireAuth, rateLimit({
  windowMs: 60_000,
  max: 20,
  keyGenerator: req => req.userId,
  standardHeaders: true,
  legacyHeaders: false,
}), moderateLiveParticipant);
router.post('/:id/channels/:channelId/live-dev-token', requireAuth, hiveLiveDevLimiter, createHiveLiveDevToken);
router.get('/:id/messages',                          requireAuth, listMessages);
router.get('/:id/messages/search',                   requireAuth, messageSearchLimiter, searchMessages);
router.get('/:id/channels/:channelId/message-preferences', requireAuth, getRoomMessagePrefs);
router.get('/:id/channels/:channelId/mention-options', requireAuth, getMentionOptions);
router.put('/:id/channels/:channelId/message-preferences', requireAuth, saveRoomMessagePrefs);
router.get('/:id/channels/:channelId/messages/:messageId/thread-preferences', requireAuth, threadMessagePrefs);
router.put('/:id/channels/:channelId/messages/:messageId/thread-preferences', requireAuth, threadMessagePrefs);
router.get('/:id/channels/:channelId/message-actions', requireAuth, listMessageActions);
router.post('/:id/channels/:channelId/message-actions', requireAuth, createMessageAction);
router.patch('/:id/channels/:channelId/message-actions/:actionId', requireAuth, changeMessageAction);
router.delete('/:id/channels/:channelId/message-actions/:actionId', requireAuth, changeMessageAction);
router.get('/:id/messages/:messageId/resource', requireAuth, chatResource());
router.post('/:id/messages/:messageId/resource', requireAuth, chatResource());
router.get('/:id/messages/:messageId/link-preview', requireAuth, rateLimit({
  windowMs: 60_000, max: 12, keyGenerator: req => req.userId,
  standardHeaders: true, legacyHeaders: false,
}), getMessageLinkPreview);
router.put('/:id/messages/:messageId/bookmark',       requireAuth, updateMessageBookmark);
router.delete('/:id/messages/:messageId/bookmark',    requireAuth, updateMessageBookmark);
router.post('/:id/messages',                         requireAuth, createMessage);
router.patch('/:id/messages/:messageId',             requireAuth, updateMessage);
router.delete('/:id/messages/:messageId',            requireAuth, deleteMessage);
router.post('/:id/messages/:messageId/reactions',    requireAuth, toggleReaction);
router.post('/:id/messages/:messageId/pin',          requireAuth, pinMessage);
router.delete('/:id/messages/:messageId/pin',        requireAuth, unpinMessage);
router.post('/:id/polls',                            requireAuth, createPoll);
router.post('/:id/polls/:pollId/vote',               requireAuth, votePoll);
router.delete('/:id/polls/:pollId/vote',             requireAuth, clearVote);
router.get('/:id/polls/:pollId/voters',              requireAuth, listVoters);
router.post('/:id/follow',               requireAuth, followHive);
router.delete('/:id/follow',             requireAuth, unfollowHive);
router.get('/:id/posts',                 requireAuth, getHivePosts);

// ── AI endpoints ─────────────────────────────────────────────────────────────
router.get('/:id/ai-fit/:userId', requireAuth, getAiFit);
router.get('/:id/ai-match',       requireAuth, getAiMatch);

// ── Plans ─────────────────────────────────────────────────────────────────────
router.get('/:id/home',   requireAuth, getHiveHome);
router.get('/:id/plans',  requireAuth, getHivePlans);
router.post('/:id/plans', requireAuth, createPlan);

// ── Plan detail page (Prompt 61 Part 2) ─────────────────────────────────────
router.get('/:id/plans/:postId',             requireAuth, getPlanDetail);
router.patch('/:id/plans/:postId',           requireAuth, editPlan);
router.post('/:id/plans/:postId/cancel',     requireAuth, cancelPlan);
router.post('/:id/plans/:postId/rsvp-series', requireAuth, rsvpSeries);

// ── Plan rules + suggestions (Prompt 60) ────────────────────────────────────
router.get('/:id/plan-rules',  requireAuth, getPlanRules);
router.put('/:id/plan-rules',  requireAuth, updatePlanRules);
router.get('/:id/plan-suggestions',               requireAuth, listSuggestions);
router.post('/:id/plan-suggestions',              requireAuth, createSuggestion);
router.post('/:id/plan-suggestions/:sid/vote',     requireAuth, voteSuggestion);
router.post('/:id/plan-suggestions/:sid/approve',  requireAuth, approveSuggestion);
router.post('/:id/plan-suggestions/:sid/decline',  requireAuth, declineSuggestion);
router.post('/:id/plan-suggestions/:sid/withdraw', requireAuth, withdrawSuggestion);

// ── Media (banner / logo) ─────────────────────────────────────────────────────
router.post('/:id/upload-signature', requireAuth, getUploadSignature);
router.patch('/:id/media',           requireAuth, updateHiveMedia);

// ── Media & Files page (Prompt 56) ───────────────────────────────────────────
router.get('/:id/media',                   requireAuth, getHiveMedia);
router.get('/:id/media/summary',           requireAuth, getMediaSummary);
router.post('/:id/uploads/signature',      requireAuth, getMediaUploadSignature);
router.post('/:id/uploads',                requireAuth, recordUpload);
router.delete('/:id/uploads/:uploadId',    requireAuth, deleteUpload);
router.post('/:id/links',                  requireAuth, addLink);
router.delete('/:id/links/:linkId',        requireAuth, deleteLink);

// ── Channels (rooms) ──────────────────────────────────────────────────────────
router.get('/:id/channels/:channelId/rail',      requireAuth, getChannelRail);
router.get('/:id/channels/:channelId/pins',      requireAuth, listPins);
router.get('/:id/channels',                      requireAuth, listChannels);
router.get('/:id/chats',                          requireAuth, listMyChats);
router.post('/:id/channels',                     requireAuth, createChannel);
router.post('/:id/channels/reorder',             requireAuth, reorderChannels);
router.get('/:id/channels/suggested',            requireAuth, getSuggestedRooms);
router.post('/:id/channels/suggested',           requireAuth, addSuggestedRooms);
router.patch('/:id/channels/:channelId',         requireAuth, updateChannel);
router.delete('/:id/channels/:channelId',        requireAuth, archiveChannel);
router.post('/:id/channels/:channelId/restore',  requireAuth, restoreChannel);

// ── Update 4A.2 — per-room read state ─────────────────────────────────────────
router.get('/:id/channels/unread-counts',                      requireAuth, getRoomUnreadCounts);
router.get('/:id/channels/:channelId/read-state',              requireAuth, getRoomReadState);
router.post('/:id/channels/:channelId/read',                   requireAuth, advanceRoomRead);
router.post('/:id/channels/:channelId/mark-read',               requireAuth, markChannelRead);
router.post('/:id/channels/:channelId/mark-unread',             requireAuth, markChannelUnread);
router.post('/:id/channels/:channelId/messages/:messageId/mark-unread', requireAuth, markMessageUnread);
router.get('/:id/channels/:channelId/first-unread',             requireAuth, getFirstUnreadMessage);

// ── Onboarding ────────────────────────────────────────────────────────────────
router.get('/:id/onboarding',                                requireAuth, getOnboarding);
router.put('/:id/onboarding',                                requireAuth, updateOnboarding);
router.get('/:id/onboarding/me',                             requireAuth, getMyProgress);
router.post('/:id/onboarding/steps/reorder',                 requireAuth, reorderSteps);
router.post('/:id/onboarding/steps',                         requireAuth, createStep);
router.put('/:id/onboarding/steps/:stepId',                  requireAuth, updateStep);
router.delete('/:id/onboarding/steps/:stepId/complete',      requireAuth, uncompleteStep);
router.post('/:id/onboarding/steps/:stepId/complete',        requireAuth, completeStep);
router.delete('/:id/onboarding/steps/:stepId',               requireAuth, deleteStep);

// ── Guided member sequence (Prompt 57) ───────────────────────────────────────
router.get('/:id/onboarding/sequence',           requireAuth, getSequence);
router.post('/:id/onboarding/sequence/screen',   requireAuth, saveScreen);
router.post('/:id/onboarding/intro',             requireAuth, saveIntro);

// ── Per-Hive notification preferences (Prompt 58) ────────────────────────────
router.get('/:id/notification-prefs', requireAuth, getHiveNotificationPrefs);
router.put('/:id/notification-prefs', requireAuth, updateHiveNotificationPrefs);

// ── Tools framework (Prompt 61 Part 1) ───────────────────────────────────────
router.get('/:id/tools',       requireAuth, getHiveTools);
router.put('/:id/tools/:key',  requireAuth, updateHiveTool);

// ── Find a time (Prompt 61 Part 3) — every route gated by the tool itself ───
router.get('/:id/tools/find_time/polls',                requireAuth, requireTool('find_time'), listTimePolls);
router.post('/:id/tools/find_time/polls',                requireAuth, requireTool('find_time'), createTimePoll);
router.get('/:id/tools/find_time/polls/:pollId',          requireAuth, requireTool('find_time'), getTimePoll);
router.post('/:id/tools/find_time/polls/:pollId/answer',  requireAuth, requireTool('find_time'), answerTimePollSlot);
router.post('/:id/tools/find_time/polls/:pollId/close',   requireAuth, requireTool('find_time'), closeTimePoll);
router.delete('/:id/tools/find_time/polls/:pollId',       requireAuth, requireTool('find_time'), deleteTimePoll);
router.post('/:id/tools/find_time/polls/:pollId/schedule',requireAuth, requireTool('find_time'), scheduleTimePoll);

// ── Check-in (Prompt 61 Part 5) ──────────────────────────────────────────────
router.post('/:id/plans/:postId/checkin',            requireAuth, requireTool('checkins'), selfCheckIn);
router.post('/:id/plans/:postId/checkin/:userId',    requireAuth, requireTool('checkins'), hostCheckIn);
router.get('/:id/plans/:postId/checkins',            requireAuth, requireTool('checkins'), getPlanCheckins);

// ── Split costs (Prompt 62 Part 1) ───────────────────────────────────────────
router.get('/:id/tools/split_costs/groups',                   requireAuth, requireTool('split_costs'), listCostGroups);
router.post('/:id/tools/split_costs/groups',                  requireAuth, requireTool('split_costs'), createCostGroup);
router.get('/:id/tools/split_costs/groups/:groupId',          requireAuth, requireTool('split_costs'), getCostGroup);
router.post('/:id/tools/split_costs/groups/:groupId/expenses',    requireAuth, requireTool('split_costs'), createExpense);
router.patch('/:id/tools/split_costs/expenses/:expenseId',        requireAuth, requireTool('split_costs'), editExpense);
router.delete('/:id/tools/split_costs/expenses/:expenseId',       requireAuth, requireTool('split_costs'), deleteExpense);
router.get('/:id/tools/split_costs/expenses/:expenseId/events',   requireAuth, requireTool('split_costs'), getExpenseEvents);
router.post('/:id/tools/split_costs/groups/:groupId/settlements', requireAuth, requireTool('split_costs'), createSettlement);
router.delete('/:id/tools/split_costs/settlements/:settlementId', requireAuth, requireTool('split_costs'), deleteSettlement);

// ── Sign-up lists (Prompt 62 Part 2) ─────────────────────────────────────────
router.get('/:id/tools/signups/lists',              requireAuth, requireTool('signups'), listSignupLists);
router.post('/:id/tools/signups/lists',             requireAuth, requireTool('signups'), createSignupList);
router.get('/:id/tools/signups/lists/:listId',      requireAuth, requireTool('signups'), getSignupList);
router.post('/:id/tools/signups/lists/:listId/items',   requireAuth, requireTool('signups'), addSignupItem);
router.patch('/:id/tools/signups/items/:itemId',        requireAuth, requireTool('signups'), editSignupItem);
router.delete('/:id/tools/signups/items/:itemId',       requireAuth, requireTool('signups'), deleteSignupItem);
router.post('/:id/tools/signups/items/:itemId/claim',   requireAuth, requireTool('signups'), claimSignupItem);
router.delete('/:id/tools/signups/items/:itemId/claim', requireAuth, requireTool('signups'), unclaimSignupItem);
router.delete('/:id/tools/signups/items/:itemId/claims/:userId', requireAuth, requireTool('signups'), removeClaim);

router.get('/:id/tools/docs/docs',                           requireAuth, requireTool('docs'), listDocs);
router.post('/:id/tools/docs/docs',                          requireAuth, requireTool('docs'), createDoc);
router.get('/:id/tools/docs/docs/:docId',                    requireAuth, requireTool('docs'), getDoc);
router.patch('/:id/tools/docs/docs/:docId',                  requireAuth, requireTool('docs'), updateDoc);
router.delete('/:id/tools/docs/docs/:docId',                 requireAuth, requireTool('docs'), deleteDoc);
router.post('/:id/tools/docs/docs/:docId/pin',               requireAuth, requireTool('docs'), setDocPinned(true));
router.delete('/:id/tools/docs/docs/:docId/pin',             requireAuth, requireTool('docs'), setDocPinned(false));
router.get('/:id/tools/docs/docs/:docId/revisions',          requireAuth, requireTool('docs'), listRevisions);
router.post('/:id/tools/docs/docs/:docId/revisions/:revisionId/restore', requireAuth, requireTool('docs'), restoreRevision);

router.post('/:id/tools/goals/goals/:goalId/participation', requireAuth, requireTool('goals'), changeChallengeParticipation);
router.patch('/:id/tools/goals/goals/:goalId/participation', requireAuth, requireTool('goals'), changeChallengeParticipation);
router.delete('/:id/tools/goals/goals/:goalId/participation', requireAuth, requireTool('goals'), changeChallengeParticipation);
router.get('/:id/tools/goals/goals',                requireAuth, requireTool('goals'), listGoals);
router.post('/:id/tools/goals/goals',               requireAuth, requireTool('goals'), createGoal);
router.patch('/:id/tools/goals/goals/:goalId',      requireAuth, requireTool('goals'), updateGoal);
router.patch('/:id/tools/goals/goals/:goalId/progress', requireAuth, requireTool('goals'), updateManualProgress);
router.post('/:id/tools/goals/goals/:goalId/archive', requireAuth, requireTool('goals'), archiveGoal);

router.get('/:id/tools/coffee_chats/settings',       requireAuth, requireTool('coffee_chats'), getCoffeeSettings);
router.put('/:id/tools/coffee_chats/settings',       requireAuth, requireTool('coffee_chats'), updateCoffeeSettings);
router.get('/:id/tools/coffee_chats/status',         requireAuth, requireTool('coffee_chats'), getCoffeeStatus);
router.post('/:id/tools/coffee_chats/optin',         requireAuth, requireTool('coffee_chats'), optIn);
router.delete('/:id/tools/coffee_chats/optin',       requireAuth, requireTool('coffee_chats'), optOut);
router.post('/:id/tools/coffee_chats/skip-next',     requireAuth, requireTool('coffee_chats'), skipNextRound);
router.post('/:id/tools/coffee_chats/pairs/:pairId/met', requireAuth, requireTool('coffee_chats'), recordMet);

router.get('/:id/tools/mentorship/profile',           requireAuth, requireTool('mentorship'), getMyProfile);
router.put('/:id/tools/mentorship/profile',            requireAuth, requireTool('mentorship'), upsertMyProfile);
router.delete('/:id/tools/mentorship/profile',          requireAuth, requireTool('mentorship'), deleteMyProfile);
router.get('/:id/tools/mentorship/mentors',             requireAuth, requireTool('mentorship'), listMentors);
router.post('/:id/tools/mentorship/requests',           requireAuth, requireTool('mentorship'), createRequest);
router.get('/:id/tools/mentorship/requests',            requireAuth, requireTool('mentorship'), listRequests);
router.get('/:id/tools/mentorship/mine',                requireAuth, requireTool('mentorship'), listMine);
router.post('/:id/tools/mentorship/requests/:requestId/accept',   requireAuth, requireTool('mentorship'), acceptRequest);
router.post('/:id/tools/mentorship/requests/:requestId/decline',  requireAuth, requireTool('mentorship'), declineRequest);
router.post('/:id/tools/mentorship/requests/:requestId/withdraw', requireAuth, requireTool('mentorship'), withdrawRequest);
router.post('/:id/tools/mentorship/requests/:requestId/end',      requireAuth, requireTool('mentorship'), endMentorship);

router.get('/:id/tools/opportunities/opportunities',                requireAuth, requireTool('opportunities'), listOpportunities);
router.post('/:id/tools/opportunities/opportunities',               requireAuth, requireTool('opportunities'), createOpportunity);
router.get('/:id/tools/opportunities/saved',                        requireAuth, requireTool('opportunities'), listSaved);
router.get('/:id/tools/opportunities/mine',                         requireAuth, requireTool('opportunities'), listMyOpportunities);
router.get('/:id/tools/opportunities/reports',                      requireAuth, requireTool('opportunities'), listReports);
router.patch('/:id/tools/opportunities/opportunities/:oppId',       requireAuth, requireTool('opportunities'), updateOpportunity);
router.post('/:id/tools/opportunities/opportunities/:oppId/close',  requireAuth, requireTool('opportunities'), closeOpportunity);
router.delete('/:id/tools/opportunities/opportunities/:oppId',      requireAuth, requireTool('opportunities'), deleteOpportunity);
router.post('/:id/tools/opportunities/opportunities/:oppId/save',   requireAuth, requireTool('opportunities'), setSaved(true));
router.delete('/:id/tools/opportunities/opportunities/:oppId/save', requireAuth, requireTool('opportunities'), setSaved(false));
router.post('/:id/tools/opportunities/opportunities/:oppId/interest',   requireAuth, requireTool('opportunities'), expressInterest);
router.delete('/:id/tools/opportunities/opportunities/:oppId/interest', requireAuth, requireTool('opportunities'), withdrawInterest);
router.get('/:id/tools/opportunities/opportunities/:oppId/interested',  requireAuth, requireTool('opportunities'), listInterested);
router.post('/:id/tools/opportunities/opportunities/:oppId/report', requireAuth, requireTool('opportunities'), reportOpportunity);

router.get('/:id/tools/tasks/milestones',              requireAuth, requireTool('tasks'), listMilestones);
router.post('/:id/tools/tasks/milestones',              requireAuth, requireTool('tasks'), createMilestone);
router.patch('/:id/tools/tasks/milestones/:milestoneId', requireAuth, requireTool('tasks'), updateMilestone);
router.delete('/:id/tools/tasks/milestones/:milestoneId', requireAuth, requireTool('tasks'), deleteMilestone);
router.get('/:id/tools/tasks/tasks',                     requireAuth, requireTool('tasks'), listTasks);
router.post('/:id/tools/tasks/tasks',                    requireAuth, requireTool('tasks'), createTask);
router.get('/:id/tools/tasks/tasks/:taskId',             requireAuth, requireTool('tasks'), getTask);
router.patch('/:id/tools/tasks/tasks/:taskId',           requireAuth, requireTool('tasks'), updateTask);
router.post('/:id/tools/tasks/tasks/:taskId/move',       requireAuth, requireTool('tasks'), moveTask);
router.delete('/:id/tools/tasks/tasks/:taskId',          requireAuth, requireTool('tasks'), deleteTask);
router.post('/:id/tools/tasks/tasks/:taskId/links',      requireAuth, requireTool('tasks'), addTaskLink);
router.delete('/:id/tools/tasks/tasks/:taskId/links/:linkId', requireAuth, requireTool('tasks'), removeTaskLink);
router.post('/:id/tools/tasks/tasks/:taskId/comments',   requireAuth, requireTool('tasks'), addComment);
router.delete('/:id/tools/tasks/tasks/:taskId/comments/:commentId', requireAuth, requireTool('tasks'), deleteComment);

router.get('/:id/tools/itinerary/trips',                requireAuth, requireTool('itinerary'), listTrips);
router.post('/:id/tools/itinerary/trips',                requireAuth, requireTool('itinerary'), createTrip);
router.get('/:id/tools/itinerary/trips/:tripId',         requireAuth, requireTool('itinerary'), getTrip);
router.patch('/:id/tools/itinerary/trips/:tripId',       requireAuth, requireTool('itinerary'), updateTrip);
router.delete('/:id/tools/itinerary/trips/:tripId',      requireAuth, requireTool('itinerary'), archiveTrip);
router.post('/:id/tools/itinerary/trips/:tripId/items',  requireAuth, requireTool('itinerary'), createItem);
router.patch('/:id/tools/itinerary/items/:itemId',       requireAuth, requireTool('itinerary'), updateItem);
router.delete('/:id/tools/itinerary/items/:itemId',      requireAuth, requireTool('itinerary'), deleteItem);
router.post('/:id/tools/itinerary/items/:itemId/move',   requireAuth, requireTool('itinerary'), moveItem);

router.get('/:id/tools/rides/overview',                  requireAuth, requireTool('rides'), getRidesOverview);
router.get('/:id/tools/rides/board',                     requireAuth, requireTool('rides'), getRideBoard);
router.post('/:id/tools/rides/offers',                   requireAuth, requireTool('rides'), createOffer);
router.delete('/:id/tools/rides/offers/:offerId',         requireAuth, requireTool('rides'), cancelOffer);
router.post('/:id/tools/rides/requests',                  requireAuth, requireTool('rides'), createRideRequest);
router.delete('/:id/tools/rides/requests/:requestId',     requireAuth, requireTool('rides'), cancelRideRequest);
router.post('/:id/tools/rides/offers/:offerId/request',   requireAuth, requireTool('rides'), requestSeat);
router.post('/:id/tools/rides/offers/:offerId/riders/:riderId/confirm', requireAuth, requireTool('rides'), confirmSeat);
router.post('/:id/tools/rides/offers/:offerId/riders/:riderId/decline', requireAuth, requireTool('rides'), declineSeat);

router.get('/:id/tools/ideas/ideas',                requireAuth, requireTool('ideas'), listIdeas);
router.post('/:id/tools/ideas/ideas',                requireAuth, requireTool('ideas'), createIdea);
router.patch('/:id/tools/ideas/ideas/:ideaId',       requireAuth, requireTool('ideas'), updateIdea);
router.delete('/:id/tools/ideas/ideas/:ideaId',      requireAuth, requireTool('ideas'), archiveIdea);
router.post('/:id/tools/ideas/ideas/:ideaId/vote',   requireAuth, requireTool('ideas'), voteIdea);
router.delete('/:id/tools/ideas/ideas/:ideaId/vote', requireAuth, requireTool('ideas'), unvoteIdea);

// ── Reports (Prompt 69 Part D — Hive owners review their Hive) ───────────────
router.get('/:id/reports',                              requireAuth, getHiveReports);
router.post('/:id/reports/:targetType/:targetId/resolve', requireAuth, resolveHiveReport);

export default router;
