import { chatResource } from '../controllers/chatResourcesController.js';
import { listMessageActions, createMessageAction, changeMessageAction } from '../controllers/hiveMessageActions.js';
import { Router, raw } from 'express';
import rateLimit from 'express-rate-limit';
import {
  listConversations,
  openConversation,
  getConversation,
  getMessages, getDmLinkPreview, getDmMessageResults, changeDmMessageMark,
  sendToUser,
  sendToConversation,
  editMessage,
  deleteMessage,
  markRead,
  ignoreRequest,
  hideConversation,
  muteConversation,
  getUnreadCount,
  getRecipients, sendDmRecording, getDmRecording,
  getUploadSignature,
} from '../controllers/dmController.js';
import { requireAuth } from '../middleware/auth.js';
import { LIMITS } from '../lib/limits.js';
import { isUuid } from '../lib/isUuid.js';
import { listDirectCalls, startDirectCall, changeDirectCall, directCallToken, releaseDirectCallJoin } from '../controllers/directCallsController.js';

const router = Router();

router.param('id', (req, res, next, value) => {
  if (!isUuid(value)) return res.status(404).json({ error: 'Conversation not found.' });
  next();
});
router.param('messageId', (req, res, next, value) => {
  if (!isUuid(value)) return res.status(404).json({ error: 'Message not found.' });
  next();
});

// Keyed on the authenticated user, not IP — requireAuth runs first. The
// 10-requests-per-day cap is enforced in the controller from the database.
const sendLimiter = rateLimit({
  ...LIMITS.dmMessages,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.userId,
  message: { error: "You're sending messages too fast. Wait a moment and try again." },
});

router.use(requireAuth);

const callLimiter = rateLimit({
  windowMs: 60_000, limit: 8, keyGenerator: req => req.userId, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many call invitations. Try again in a minute.' },
});
router.get('/calls', listDirectCalls);
router.post('/conversations/:id/calls', callLimiter, startDirectCall);
router.patch('/calls/:id', changeDirectCall);
router.post('/calls/:id/token', directCallToken);
router.post('/calls/:id/release', releaseDirectCallJoin);
router.get('/unread-count',                 getUnreadCount);
router.get('/recipients',                   getRecipients);
router.get('/upload-signature',             getUploadSignature);
router.get('/conversations',                listConversations);
router.post('/conversations',               openConversation);
router.get('/conversations/:id',            getConversation);
router.get('/conversations/:id/messages/:messageId/resource', chatResource(true));
router.post('/conversations/:id/messages/:messageId/resource', chatResource(true));
router.get('/conversations/:id/messages/:messageId/link-preview', rateLimit({
  windowMs: 60_000, limit: 12, keyGenerator: req => req.userId, standardHeaders: true, legacyHeaders: false,
}), getDmLinkPreview);
router.post('/conversations/:id/recordings', sendLimiter, raw({ type: 'audio/wav', limit: '1440044b', inflate: false }), sendDmRecording);
router.get('/conversations/:id/recordings/:recordingId', getDmRecording);
router.get('/conversations/:id/message-actions', listMessageActions);
router.post('/conversations/:id/message-actions', sendLimiter, createMessageAction);
router.patch('/conversations/:id/message-actions/:actionId', changeMessageAction);
router.delete('/conversations/:id/message-actions/:actionId', changeMessageAction);
router.get('/conversations/:id/message-results', getDmMessageResults);
router.put('/conversations/:id/messages/:messageId/marks/:mark', changeDmMessageMark);
router.delete('/conversations/:id/messages/:messageId/marks/:mark', changeDmMessageMark);
router.get('/conversations/:id/messages',   getMessages);
router.post('/conversations/:id/messages',  sendLimiter, sendToConversation);
router.post('/conversations/:id/read',      markRead);
router.post('/conversations/:id/ignore',    ignoreRequest);
router.post('/conversations/:id/hide',      hideConversation);
router.post('/conversations/:id/mute',      muteConversation);
router.post('/messages',                    sendLimiter, sendToUser);
router.patch('/messages/:messageId',        editMessage);
router.delete('/messages/:messageId',       deleteMessage);

export default router;
