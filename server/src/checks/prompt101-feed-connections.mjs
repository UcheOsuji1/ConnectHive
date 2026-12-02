// node --import ./src/checks/prompt71b-isolated.mjs src/checks/prompt101-feed-connections.mjs
//
// Prompt 101 Part 1 #4: a connection's personal post shows in For You and
// Trending without following them; it doesn't show in Following unless
// followed; a blocked connection's post never shows; removing the
// connection removes their posts from For You, unless also followed.
import assert from 'node:assert/strict';
import { pool } from '../db/index.js';
import { getFeed, createPost } from '../controllers/postsController.js';
import { removeConnection } from '../lib/connections.js';

assert.equal(process.env.P71B_ISOLATED, '1', 'Run using the isolated preload; production writes are forbidden.');
const log = console.log;
console.log = (...args) => { if (!String(args[0]).startsWith('[db]')) log(...args); };
let checks = 0;
function check(ok, name) { assert.ok(ok, name); checks++; log(`PASS ${name}`); }

async function call(handler, userId, body = {}, params = {}, query = {}) {
  let status = 200, data;
  const res = { status(n) { status = n; return this; }, json(value) { data = value; return this; } };
  await handler({ userId, body, params, query }, res);
  return { status, data };
}
async function seedUser(name) {
  const { rows: [u] } = await pool.query('INSERT INTO users (email, password_hash) VALUES ($1, NULL) RETURNING user_id', [`${name}@p101.invalid`]);
  await pool.query('INSERT INTO profiles (user_id, full_name, age) VALUES ($1, $2, 25)', [u.user_id, name]);
  return u.user_id;
}
async function connect(a, b) {
  await pool.query(
    `INSERT INTO user_connections (user_a, user_b) VALUES (LEAST($1::uuid,$2::uuid), GREATEST($1::uuid,$2::uuid))
     ON CONFLICT DO NOTHING`,
    [a, b],
  );
}
async function post(authorId, headline) {
  const r = await call(createPost, authorId, { headline, body: headline, postType: 'update', visibility: 'public' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r.data.post.post_id;
}
function hasPost(feedData, postId) {
  return feedData.posts.some(p => p.post_id === postId);
}

const viewer = await seedUser('viewer');
const connectionOnly = await seedUser('connectionOnly');
const followedOnly = await seedUser('followedOnly');
const blockedConnection = await seedUser('blockedConnection');

await connect(viewer, connectionOnly);
await connect(viewer, blockedConnection);
await pool.query('INSERT INTO user_follows (follower_id, followed_id) VALUES ($1, $2)', [viewer, followedOnly]);
await pool.query('INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)', [viewer, blockedConnection]);

const connPostId = await post(connectionOnly, 'connection post');
const blockedPostId = await post(blockedConnection, 'blocked connection post');

{
  const forYou = await call(getFeed, viewer, {}, {}, { tab: 'For You' });
  check(forYou.status === 200, 'For You feed loads');
  check(hasPost(forYou.data, connPostId), "a connection's personal post shows in For You without following them");
  check(!hasPost(forYou.data, blockedPostId), "a blocked connection's post never shows in For You");
}
{
  const trending = await call(getFeed, viewer, {}, {}, { tab: 'Trending' });
  check(hasPost(trending.data, connPostId), "a connection's personal post shows in Trending without following them");
  check(!hasPost(trending.data, blockedPostId), "a blocked connection's post never shows in Trending");
}
{
  const following = await call(getFeed, viewer, {}, {}, { tab: 'Following' });
  check(!hasPost(following.data, connPostId), "a connection's post doesn't show in Following unless followed");
}

// Now also follow the connection: Following should show their post too.
await pool.query('INSERT INTO user_follows (follower_id, followed_id) VALUES ($1, $2)', [viewer, connectionOnly]);
{
  const following = await call(getFeed, viewer, {}, {}, { tab: 'Following' });
  check(hasPost(following.data, connPostId), 'once also followed, their post shows in Following');
}

// Remove the connection but keep the follow: should still show in For You (via follow).
await removeConnection(viewer, connectionOnly);
{
  const forYou = await call(getFeed, viewer, {}, {}, { tab: 'For You' });
  check(hasPost(forYou.data, connPostId), 'removing the connection keeps their post in For You while still followed');
}

// Unfollow too: now neither connection nor follow remain, post should disappear from For You.
await pool.query('DELETE FROM user_follows WHERE follower_id = $1 AND followed_id = $2', [viewer, connectionOnly]);
{
  const forYou = await call(getFeed, viewer, {}, {}, { tab: 'For You' });
  check(!hasPost(forYou.data, connPostId), 'removing the connection removes their post from For You once also unfollowed');
}

console.log(`\n${checks} checks passed.`);
