// Security Rules Verification Specification for KeluargaKita
// Verifies the Dirty Dozen payloads against firestore.rules expectations.

export const dirtyDozenPayloads = [
  { name: 'Unauthenticated read /users/u1', path: '/users/u1', auth: null, expected: 'PERMISSION_DENIED' },
  { name: 'Cross-user PII read /users/u2', path: '/users/u2', auth: { uid: 'u1', email_verified: true }, expected: 'PERMISSION_DENIED' },
  { name: 'List /users collection', path: '/users', auth: { uid: 'u1', email_verified: true }, expected: 'PERMISSION_DENIED' },
  { name: 'Spoofed ownerUid on /family_posts', path: '/family_posts/p99', data: { ownerUid: 'other' }, expected: 'PERMISSION_DENIED' },
  { name: 'Ghost field injection on /family_members', path: '/family_members/m99', data: { isAdmin: true }, expected: 'PERMISSION_DENIED' },
  { name: 'Unverified email write to /family_posts', path: '/family_posts/p99', auth: { uid: 'u1', email_verified: false }, expected: 'PERMISSION_DENIED' },
  { name: 'Mutating immutable ownerUid on update', path: '/family_posts/p1', data: { ownerUid: 'u2' }, expected: 'PERMISSION_DENIED' },
  { name: 'Forged createdAt timestamp', path: '/family_chats/c99', data: { createdAt: '2020-01-01T00:00:00Z' }, expected: 'PERMISSION_DENIED' },
  { name: 'Oversized chat message (>2000 chars)', path: '/family_chats/c99', data: { text: 'a'.repeat(2005) }, expected: 'PERMISSION_DENIED' },
  { name: 'Unbounded group/wallet arrays', path: '/family_donations/d99', data: { wallets: Array(20).fill({}) }, expected: 'PERMISSION_DENIED' },
  { name: 'Invalid deceasedTitle enum on /family_members', path: '/family_members/m1', data: { deceasedTitle: 'Invalid' }, expected: 'PERMISSION_DENIED' },
  { name: 'Invalid gender enum on /family_members', path: '/family_members/m1', data: { gender: 'Unknown' }, expected: 'PERMISSION_DENIED' },
  { name: 'Non-admin editing or deleting other /family_members', path: '/family_members/m2', auth: { uid: 'u1', email_verified: true }, data: { name: 'Hacked' }, expected: 'PERMISSION_DENIED' },
  { name: 'Non-admin modifying /family_meta menu settings', path: '/family_meta/settings', auth: { uid: 'u1', email_verified: true }, data: { showUserMenu: false }, expected: 'PERMISSION_DENIED' },
  { name: 'Orphaned donation entry or non-owner delete', path: '/family_donation_entries/de99', data: { donationId: 'missing_id' }, expected: 'PERMISSION_DENIED' },
  { name: 'Tampering text alongside readBy update on /family_chats', path: '/family_chats/c1', auth: { uid: 'u1', email_verified: true }, data: { readBy: ['m2'], text: 'edited' }, expected: 'PERMISSION_DENIED' },
  { name: 'Oversized readBy array (>200 items) on /family_chats', path: '/family_chats/c1', data: { readBy: Array(210).fill('m1') }, expected: 'PERMISSION_DENIED' },
  { name: 'Invalid element type in readBy array on /family_chats', path: '/family_chats/c1', data: { readBy: [123] }, expected: 'PERMISSION_DENIED' },
  { name: 'Username account attempting admin settings mutation on /family_meta/settings', path: '/family_meta/settings', auth: { uid: 'u2', email: 'taufik@keluargakita.local', email_verified: false }, data: { showUserMenu: false }, expected: 'PERMISSION_DENIED' },
];
