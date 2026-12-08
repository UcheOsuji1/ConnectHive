import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allowsMobileCommunityRoute as allowed } from '../lib/mobileCommunityScope.js';

test('mobile community scopes are explicitly method and path limited', () => {
  const id = '12345678-abcd-4321-aaaa-123456789abc';
  for (const [method, path] of [
    ['GET', '/api/hives/mine'], ['GET', '/api/hives/suggestions'], ['GET', '/api/posts/feed?limit=20'],
    ['GET', '/api/events/upcoming'], ['GET', '/api/notifications'], ['POST', '/api/posts'],
    ['POST', '/api/hives'], ['POST', '/api/posts/' + id + '/react'],
    ['POST', '/api/posts/' + id + '/comments'], ['GET', '/api/posts/' + id + '/comments'],
    ['GET', '/api/hives/' + id + '/messages?channel_id=' + id],
  ]) assert.equal(allowed(method, path), true, method + ' ' + path);
  for (const [method, path] of [
    ['DELETE', '/api/hives/' + id], ['POST', '/api/hives/mine'], ['POST', '/api/notifications/read-all'],
    ['GET', '/api/hives/not-a-uuid/channels'], ['POST', '/api/hives/' + id + '/channels'],
    ['GET', '/api/hives/' + id + '/channels/extra'], ['GET', '/api/dm/conversations'],
  ]) assert.equal(allowed(method, path), false, method + ' ' + path);
});
