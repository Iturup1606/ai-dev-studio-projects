const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  cleanChatText,
  censor,
  ensureSocial,
  sendFriendRequest,
  acceptFriendRequest,
  declineFriendRequest,
  removeFriend,
  appendDm,
  markDmRead,
  dmUnreadTotal,
  publicSocialSummary,
  publicDmThreads,
  publicDmMessages,
} = require('../social');

const mkUser = (id) => ({ id });

describe('social: text sanitation', () => {
  it('strips control chars and collapses whitespace', () => {
    assert.equal(cleanChatText('  hi\n\tthere   world  '), 'hi there world');
  });
  it('caps length', () => {
    assert.equal(cleanChatText('a'.repeat(500)).length, 280);
  });
  it('censors profanity but keeps clean text', () => {
    assert.equal(censor('you fuck'), 'you ****');
    assert.equal(censor('hello world'), 'hello world');
  });
  it('empty/blank becomes empty string', () => {
    assert.equal(cleanChatText('   '), '');
    assert.equal(cleanChatText(null), '');
  });
});

describe('social: friend requests', () => {
  it('request then accept makes both friends', () => {
    const a = mkUser('a'); const b = mkUser('b');
    const r1 = sendFriendRequest(a, b);
    assert.equal(r1.status, 'requested');
    assert.deepEqual(ensureSocial(a).reqOut, ['b']);
    assert.deepEqual(ensureSocial(b).reqIn, ['a']);

    const r2 = acceptFriendRequest(b, 'a', a);
    assert.ok(r2.ok);
    assert.deepEqual(ensureSocial(a).friends, ['b']);
    assert.deepEqual(ensureSocial(b).friends, ['a']);
    assert.deepEqual(ensureSocial(a).reqOut, []);
    assert.deepEqual(ensureSocial(b).reqIn, []);
  });

  it('mutual request auto-accepts', () => {
    const a = mkUser('a'); const b = mkUser('b');
    sendFriendRequest(a, b);
    const r = sendFriendRequest(b, a); // b requests a back
    assert.equal(r.status, 'accepted');
    assert.deepEqual(ensureSocial(a).friends, ['b']);
    assert.deepEqual(ensureSocial(b).friends, ['a']);
  });

  it('cannot friend self, cannot double-request, cannot re-friend', () => {
    const a = mkUser('a'); const b = mkUser('b');
    assert.equal(sendFriendRequest(a, a).ok, false);
    sendFriendRequest(a, b);
    assert.equal(sendFriendRequest(a, b).ok, false); // already requested
    acceptFriendRequest(b, 'a', a);
    assert.equal(sendFriendRequest(a, b).ok, false); // already friends
  });

  it('decline clears the request on both sides', () => {
    const a = mkUser('a'); const b = mkUser('b');
    sendFriendRequest(a, b);
    declineFriendRequest(b, 'a', a);
    assert.deepEqual(ensureSocial(b).reqIn, []);
    assert.deepEqual(ensureSocial(a).reqOut, []);
  });

  it('remove unfriends both sides', () => {
    const a = mkUser('a'); const b = mkUser('b');
    sendFriendRequest(a, b);
    acceptFriendRequest(b, 'a', a);
    removeFriend(a, 'b', b);
    assert.deepEqual(ensureSocial(a).friends, []);
    assert.deepEqual(ensureSocial(b).friends, []);
  });
});

describe('social: direct messages', () => {
  it('append writes to both mailboxes and tracks unread', () => {
    const a = mkUser('a'); const b = mkUser('b');
    const r = appendDm(a, b, 'hello');
    assert.ok(r.ok);
    // sender read their own message
    assert.equal(dmUnreadTotal(a), 0);
    // recipient has 1 unread from a
    assert.equal(dmUnreadTotal(b), 1);
    assert.equal(publicDmMessages(b, 'a').length, 1);
    assert.equal(publicDmMessages(b, 'a')[0].text, 'hello');
  });

  it('markDmRead clears unread', () => {
    const a = mkUser('a'); const b = mkUser('b');
    appendDm(a, b, 'yo');
    assert.equal(dmUnreadTotal(b), 1);
    markDmRead(b, 'a');
    assert.equal(dmUnreadTotal(b), 0);
  });

  it('threads list carries last text and sender flag', () => {
    const a = mkUser('a');
    appendDm(a, mkUser('b'), 'to b');
    appendDm(a, mkUser('c'), 'to c');
    const threads = publicDmThreads(a);
    assert.equal(threads.length, 2);
    const c = threads.find((t) => t.otherId === 'c');
    assert.equal(c.lastText, 'to c');
    assert.equal(c.lastFromSelf, true);
  });

  it('cannot DM self and empty text rejected', () => {
    const a = mkUser('a');
    assert.equal(appendDm(a, a, 'x').ok, false);
    assert.equal(appendDm(a, mkUser('b'), '   ').ok, false);
  });
});

describe('social: summary', () => {
  it('summary counts requests and unread', () => {
    const a = mkUser('a');
    sendFriendRequest(mkUser('x'), a); // a gets an incoming request
    appendDm(mkUser('y'), a, 'hi');
    const sum = publicSocialSummary(a);
    assert.equal(sum.requests, 1);
    assert.equal(sum.unreadDm, 1);
    assert.equal(sum.friends, 0);
  });
});
