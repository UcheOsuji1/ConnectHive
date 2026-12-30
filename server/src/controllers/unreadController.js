// Update 4A.2 — HTTP surface for durable per-room read state. Every handler
// delegates access enforcement to hiveRoomReads.js (which itself calls
// requireChannelAccess before touching anything), so a disabled/restricted
// room 404s here exactly like every other room-scoped endpoint.
import { isUuid } from '../lib/isUuid.js';
import {
  getReadState, getUnreadCounts, advanceRead, markRoomRead,
  markRoomUnread, markUnreadFromMessage, getFirstUnread,
} from '../lib/hiveRoomReads.js';

export const getRoomReadState = async (req, res) => {
  try {
    const state = await getReadState(req.params.id, req.params.channelId, req.userId);
    res.json(state);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[unread/read-state]', err);
    res.status(500).json({ error: 'Failed to load read state.' });
  }
};

// Batched for the Rooms sidebar: one request covering every channel the
// caller currently has, rather than one request per room.
export const getRoomUnreadCounts = async (req, res) => {
  try {
    const raw = String(req.query.channelIds ?? '').split(',').map(s => s.trim()).filter(isUuid);
    if (!raw.length) return res.json({ counts: {} });
    const counts = await getUnreadCounts(req.params.id, raw, req.userId);
    res.json({ counts });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[unread/counts]', err);
    res.status(500).json({ error: 'Failed to load unread counts.' });
  }
};

export const advanceRoomRead = async (req, res) => {
  try {
    const { messageId, resume } = req.body ?? {};
    if (!isUuid(messageId)) return res.status(400).json({ error: 'messageId is required.' });
    const state = await advanceRead(req.params.id, req.params.channelId, req.userId, { messageId, resume: resume === true });
    res.json(state);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[unread/advance]', err);
    res.status(500).json({ error: 'Failed to update read state.' });
  }
};

export const markChannelRead = async (req, res) => {
  try {
    const state = await markRoomRead(req.params.id, req.params.channelId, req.userId);
    res.json(state);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[unread/mark-read]', err);
    res.status(500).json({ error: 'Failed to mark the room read.' });
  }
};

export const markChannelUnread = async (req, res) => {
  try {
    const state = await markRoomUnread(req.params.id, req.params.channelId, req.userId);
    res.json(state);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[unread/mark-unread]', err);
    res.status(500).json({ error: 'Failed to mark the room unread.' });
  }
};

export const markMessageUnread = async (req, res) => {
  try {
    const state = await markUnreadFromMessage(req.params.id, req.params.channelId, req.userId, req.params.messageId);
    res.json(state);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[unread/mark-unread-from]', err);
    res.status(500).json({ error: 'Failed to mark the message unread.' });
  }
};

export const getFirstUnreadMessage = async (req, res) => {
  try {
    const message = await getFirstUnread(req.params.id, req.params.channelId, req.userId);
    res.json({ message });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[unread/first-unread]', err);
    res.status(500).json({ error: 'Failed to locate the first unread message.' });
  }
};
