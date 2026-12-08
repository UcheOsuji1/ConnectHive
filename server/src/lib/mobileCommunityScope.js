import { isUuid } from './isUuid.js';

const exact = new Set([
  'GET /api/hives/mine',
  'GET /api/hives/suggestions',
  'POST /api/hives',
  'GET /api/posts/feed',
  'POST /api/posts',
  'GET /api/notifications',
  'GET /api/events/upcoming',
]);

// Keep dynamic paths anchored to a single UUID and a named action.
export function allowsMobileCommunityRoute(method, url) {
  const path = url.split('?')[0];
  if (exact.has(method + ' ' + path)) return true;
  const [, api, resource, id, action, ...rest] = path.split('/');
  if (api !== 'api' || !isUuid(id) || rest.length) return false;
  if (resource === 'posts') return action === 'comments' && ['GET', 'POST'].includes(method) ||
    action === 'react' && method === 'POST';
  return resource === 'hives' && method === 'GET' && ['channels', 'messages'].includes(action);
}
