import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeGender,
  getGenderMeta,
  toUsernameAuthEmail,
  isSyntheticUsernameEmail,
  isLikelyFakeAccount,
  validateSignupInput,
  computeFamilyGenerations,
  buildUserSidebarSilsilah,
  extractLineageBranches,
  buildFamilyGraphLayout,
} from '../family-graph.js';

test('normalizeGender handles explicit values and fallback hints', () => {
  assert.equal(normalizeGender('Laki-laki'), 'Laki-laki');
  assert.equal(normalizeGender('Perempuan'), 'Perempuan');
  assert.equal(normalizeGender('P'), 'Perempuan');
  assert.equal(normalizeGender('L'), 'Laki-laki');
  assert.equal(normalizeGender('', 'Almarhumah Eyang Putri'), 'Perempuan');
  assert.equal(normalizeGender('', 'Eyang Kakung Wijaya'), 'Laki-laki');
  assert.equal(getGenderMeta('Perempuan').defaultDeceasedTitle, 'Almarhumah');
  assert.equal(getGenderMeta('Laki-laki').defaultDeceasedTitle, 'Almarhum');
});

test('validateSignupInput supports username, email, or phone and catches duplicates', () => {
  const existing = [
    { id: 'm3', name: 'Budi Wijaya', username: 'budi', email: 'budi@keluarga.id', phone: '+628123456789' },
  ];

  // Valid regular username signup
  const okUser = validateSignupInput(
    { name: 'Dimas Pratama', gender: 'Laki-laki', username: 'dimas', password: 'secret123', city: 'Bandung' },
    existing
  );
  assert.equal(okUser.ok, true);
  assert.equal(okUser.data.username, 'dimas');
  assert.equal(okUser.data.gender, 'Laki-laki');

  // Valid email-only signup auto-derives unique username
  const okEmail = validateSignupInput(
    { name: 'Sari Wulandari', gender: 'Perempuan', email: 'sari@example.com', password: 'secret123' },
    existing
  );
  assert.equal(okEmail.ok, true);
  assert.equal(okEmail.data.username, 'sari');
  assert.equal(okEmail.data.email, 'sari@example.com');

  // Valid phone-only signup normalizes 08... -> +628...
  const okPhone = validateSignupInput(
    { name: 'Rendra Saputra', gender: 'Laki-laki', phone: '08199887766', password: 'secret123' },
    existing
  );
  assert.equal(okPhone.ok, true);
  assert.equal(okPhone.data.phone, '+628199887766');

  // Duplicate username rejected
  const dupUser = validateSignupInput(
    { name: 'Budi Lain', gender: 'Laki-laki', username: 'budi', password: 'secret123' },
    existing
  );
  assert.equal(dupUser.ok, false);
  assert.equal(dupUser.status, 409);

  // Duplicate email rejected
  const dupEmail = validateSignupInput(
    { name: 'Budi Email', gender: 'Laki-laki', email: 'BUDI@keluarga.id', password: 'secret123' },
    existing
  );
  assert.equal(dupEmail.ok, false);
  assert.equal(dupEmail.status, 409);

  // Duplicate normalized phone rejected
  const dupPhone = validateSignupInput(
    { name: 'Budi HP', gender: 'Laki-laki', phone: '08123456789', password: 'secret123' },
    existing
  );
  assert.equal(dupPhone.ok, false);
  assert.equal(dupPhone.status, 409);

  // Missing all identifiers rejected
  const noId = validateSignupInput({ name: 'Anonim', gender: 'Perempuan', password: 'secret123' }, existing);
  assert.equal(noId.ok, false);
  assert.equal(noId.status, 400);
});

test('computeFamilyGenerations resolves bidirectional chains accurately without inflating Gen 1', () => {
  const members = [
    { id: 'm1', name: 'Al Mansyur', relationType: 'root', relatedId: null, gen: 1 },
    { id: 'm2', name: 'Hj Sawa', relationType: 'child', relatedId: 'm1', gen: 1 },
    { id: 'm4', name: 'Muchlis', relationType: 'child', relatedId: 'm2', gen: 1 },
    { id: 'm5', name: 'Yuyun', relationType: 'spouse', relatedId: 'm4', gen: 1 },
    { id: 'm3', name: 'Taufik', relationType: 'child', relatedId: 'm4', gen: 1 },
    { id: 'm8', name: 'Astri', relationType: 'spouse', relatedId: 'm3', gen: 1 },
    { id: 'm9', name: 'Rizki', relationType: 'older_sibling', relatedId: 'm3', gen: 1 },
    { id: 'm10', name: 'Ima', relationType: 'younger_sibling', relatedId: 'm9', gen: 1 },
    { id: 'm6', name: 'Fachri', relationType: 'child', relatedId: 'm3', gen: 1 },
    { id: 'm7', name: 'Farrell', relationType: 'younger_sibling', relatedId: 'm6', gen: 1 },
    // Orphan non-root member (broken relatedId) must NOT drop into Gen 1
    { id: 'm11', name: 'Tamu', relationType: 'child', relatedId: 'missing_id', gen: 3 },
  ];

  const gens = computeFamilyGenerations(members);
  assert.equal(gens.get('m1'), 1);
  assert.equal(gens.get('m2'), 2);
  assert.equal(gens.get('m4'), 3);
  assert.equal(gens.get('m5'), 3);
  assert.equal(gens.get('m3'), 4);
  assert.equal(gens.get('m8'), 4);
  assert.equal(gens.get('m9'), 4);
  assert.equal(gens.get('m10'), 4);
  assert.equal(gens.get('m6'), 5);
  assert.equal(gens.get('m7'), 5);
  assert.equal(gens.get('m11'), 3);

  const gen1Count = Array.from(gens.values()).filter((g) => g === 1).length;
  assert.equal(gen1Count, 1);

  // Reverse parent relation shifts root cleanly
  const withOlderParent = [
    ...members,
    { id: 'm0', name: 'Buyut', relationType: 'parent', relatedId: 'm1', gen: 1 },
  ];
  const shifted = computeFamilyGenerations(withOlderParent);
  assert.equal(shifted.get('m0'), 1);
  assert.equal(shifted.get('m1'), 2);
  assert.equal(shifted.get('m6'), 6);
});

test('buildUserSidebarSilsilah anchors active user as Gen 1 with siblings sideways and descendants downward', () => {
  const members = [
    { id: 'm1', name: 'Al Mansyur', gender: 'Laki-laki', relationType: 'root', relatedId: null },
    { id: 'm4', name: 'Muchlis', gender: 'Laki-laki', relationType: 'child', relatedId: 'm1' },
    { id: 'm3', name: 'Taufik', gender: 'Laki-laki', relationType: 'child', relatedId: 'm4' },
    { id: 'm8', name: 'Astri', gender: 'Perempuan', relationType: 'spouse', relatedId: 'm3' },
    { id: 'm9', name: 'Rizki', gender: 'Laki-laki', relationType: 'child', relatedId: 'm4' },
    { id: 'm10', name: 'Ima', gender: 'Perempuan', relationType: 'younger_sibling', relatedId: 'm9' },
    { id: 'm6', name: 'Fachri', gender: 'Laki-laki', relationType: 'child', relatedId: 'm3' },
    { id: 'm7', name: 'Farrell', gender: 'Laki-laki', relationType: 'younger_sibling', relatedId: 'm6' },
    { id: 'm12', name: 'Cucu Kecil', gender: 'Perempuan', relationType: 'child', relatedId: 'm6' },
  ];

  const persp = buildUserSidebarSilsilah(members, 'm3');
  assert.equal(persp.anchor.id, 'm3');
  assert.deepEqual(
    persp.gen1.map((m) => m.id).sort(),
    ['m3', 'm8']
  );
  assert.deepEqual(
    persp.siblings.map((m) => m.id).sort(),
    ['m10', 'm9']
  );
  assert.equal(persp.descendantGens.length, 2);
  assert.equal(persp.descendantGens[0].gen, 2);
  assert.deepEqual(
    persp.descendantGens[0].members.map((m) => m.id).sort(),
    ['m6', 'm7']
  );
  assert.equal(persp.descendantGens[1].gen, 3);
  assert.deepEqual(
    persp.descendantGens[1].members.map((m) => m.id),
    ['m12']
  );
  // 4 males (m3, m9, m6, m7) and 3 females (m8, m10, m12) in personal perspective
  assert.equal(persp.genderCounts.male, 4);
  assert.equal(persp.genderCounts.female, 3);

  // Downward-only perspective (Gen 1 + Anak + Cucu, excluding siblings m9 & m10)
  assert.deepEqual(
    persp.downwardBranchMembers.map((m) => m.id).sort(),
    ['m12', 'm3', 'm6', 'm7', 'm8']
  );
  assert.equal(persp.downwardGenderCounts.male, 3); // m3, m6, m7
  assert.equal(persp.downwardGenderCounts.female, 2); // m8, m12
});

test('buildFamilyGraphLayout positions 3 generations without horizontal overlap and links spouses + children', () => {
  const members = [
    { id: 'm1', name: 'Eyang Kakung', gender: 'Laki-laki', gen: 1, role: 'Sesepuh', city: 'Bandung', relationType: 'root', relatedId: null },
    { id: 'm2', name: 'Eyang Putri', gender: 'Perempuan', gen: 1, role: 'Ibu Suri', city: 'Bandung', relationType: 'spouse', relatedId: 'm1' },
    { id: 'm3', name: 'Budi', gender: 'Laki-laki', gen: 2, role: 'Anak 1', city: 'Jakarta', relationType: 'child', relatedId: 'm1' },
    { id: 'm4', name: 'Rina', gender: 'Perempuan', gen: 2, role: 'Menantu', city: 'Jakarta', relationType: 'spouse', relatedId: 'm3' },
    { id: 'm5', name: 'Siti', gender: 'Perempuan', gen: 2, role: 'Anak 2', city: 'Surabaya', relationType: 'younger_sibling', relatedId: 'm3' },
    { id: 'm6', name: 'Alya', gender: 'Perempuan', gen: 3, role: 'Cucu 1', city: 'Jakarta', relationType: 'child', relatedId: 'm3' },
    { id: 'm7', name: 'Raka', gender: 'Laki-laki', gen: 3, role: 'Cucu 2', city: 'Yogyakarta', relationType: 'younger_sibling', relatedId: 'm6' },
    { id: 'm8', name: 'Nadia', gender: 'Perempuan', gen: 3, role: 'Cucu 3', city: 'Surabaya', relationType: 'child', relatedId: 'm5' },
  ];

  const graph = buildFamilyGraphLayout(members);
  assert.equal(graph.nodes.length, 8);
  assert.equal(graph.generations.length, 3);

  const spouseEdges = graph.edges.filter((e) => e.type === 'spouse');
  const childEdges = graph.edges.filter((e) => e.type === 'child');
  assert.equal(spouseEdges.length, 2); // m1-m2 and m3-m4
  assert.equal(childEdges.length, 5); // m3, m5, m6, m7, m8 all have resolved parent units

  // Verify no horizontal overlaps in any generation row
  for (const genInfo of graph.generations) {
    const row = graph.nodes.filter((n) => n.gen === genInfo.gen).sort((a, b) => a.x - b.x);
    for (let i = 1; i < row.length; i++) {
      assert.ok(row[i].x >= row[i - 1].x + row[i - 1].width, `Overlap detected in Gen ${genInfo.gen}`);
    }
  }

  // Verify branch filtering narrows graph coherently
  const branch = buildFamilyGraphLayout(members, { branchFilter: 'm5' });
  const branchIds = new Set(branch.nodes.map((n) => n.member.id));
  assert.equal(branchIds.has('m5'), true);
  assert.equal(branchIds.has('m8'), true);
  assert.equal(branchIds.has('m1'), false);
});

test('validateSignupInput allows minimal 2-field signup and blocks fake/spam accounts', () => {
  const existing = [];

  // Minimal username + password only (no name, city, or relation)
  const minimalUser = validateSignupInput({ identifier: 'rahmat.putra', password: 'secret123' }, existing);
  assert.equal(minimalUser.ok, true);
  assert.equal(minimalUser.data.username, 'rahmat.putra');
  assert.equal(minimalUser.data.name, 'Rahmat Putra');

  // Minimal email + password only
  const minimalEmail = validateSignupInput({ identifier: 'dewi.sari@gmail.com', password: 'secret123' }, existing);
  assert.equal(minimalEmail.ok, true);
  assert.equal(minimalEmail.data.email, 'dewi.sari@gmail.com');
  assert.equal(minimalEmail.data.gender, 'Perempuan');

  // Minimal phone + password only
  const minimalPhone = validateSignupInput({ identifier: '081355667788', password: 'secret123' }, existing);
  assert.equal(minimalPhone.ok, true);
  assert.equal(minimalPhone.data.phone, '+6281355667788');

  // Anti-fake checks
  assert.equal(isLikelyFakeAccount({ email: 'spam@mailinator.com' }).fake, true);
  assert.equal(isLikelyFakeAccount({ username: 'asdf123' }).fake, true);
  assert.equal(isLikelyFakeAccount({ phone: '08000000000' }).fake, true);

  const rejectedFake = validateSignupInput({ identifier: 'bot99', password: 'secret123' }, existing);
  assert.equal(rejectedFake.ok, false);
  assert.equal(rejectedFake.error, 'SUSPECTED_FAKE_ACCOUNT');

  // Synthetic username-auth email mapping for static hosting Firebase Auth
  assert.equal(toUsernameAuthEmail('@Taufik'), 'taufik@keluargakita.local');
  assert.equal(toUsernameAuthEmail('ab'), '');
  assert.equal(isSyntheticUsernameEmail('taufik@keluargakita.local'), true);
  assert.equal(isSyntheticUsernameEmail('taufik@gmail.com'), false);

  const reservedEmail = validateSignupInput({ identifier: 'taufik@keluargakita.local', password: 'secret123' }, existing);
  assert.equal(reservedEmail.ok, false);
  assert.equal(reservedEmail.error, 'RESERVED_EMAIL_DOMAIN');
});

test('extractLineageBranches separates independent lineages and buildFamilyGraphLayout supports Group/Ungroup', () => {
  const members = [
    { id: 'm1', name: 'Al Mansyur', gender: 'Laki-laki', relationType: 'root', relatedId: null },
    { id: 'm2', name: 'Muchlis', gender: 'Laki-laki', relationType: 'child', relatedId: 'm1' },
    { id: 'm3', name: 'Taufik', gender: 'Laki-laki', relationType: 'child', relatedId: 'm2' },
    { id: 'm4', name: 'Astri', gender: 'Perempuan', relationType: 'spouse', relatedId: 'm3' },
    { id: 'm5', name: 'Fachri', gender: 'Laki-laki', relationType: 'child', relatedId: 'm3' },
    // Independent branch (tidak satu turunan)
    { id: 'b1', name: 'Hendra', gender: 'Laki-laki', relationType: 'root', relatedId: null, branchName: 'Keluarga Besan Bandung' },
    { id: 'b2', name: 'Novi', gender: 'Perempuan', relationType: 'child', relatedId: 'b1' },
  ];

  const lineages = extractLineageBranches(members);
  assert.equal(lineages.length, 2);
  assert.equal(lineages[0].branchId, 'm1');
  assert.equal(lineages[0].isMain, true);
  assert.equal(lineages[0].memberCount, 5);
  assert.equal(lineages[1].branchId, 'b1');
  assert.equal(lineages[1].isMain, false);
  assert.equal(lineages[1].label, 'Keluarga Besan Bandung');
  assert.equal(lineages[1].memberCount, 2);

  // Filter layout to independent branch b1 only
  const b1Graph = buildFamilyGraphLayout(members, { lineageRootId: 'b1' });
  assert.equal(b1Graph.nodes.length, 2);
  assert.deepEqual(b1Graph.nodes.map((n) => n.member.id).sort(), ['b1', 'b2']);

  // Group (collapse) u_m3 in main lineage -> hides Fachri (m5)
  const grouped = buildFamilyGraphLayout(members, { lineageRootId: 'm1', collapsedUnitIds: ['u_m3'] });
  assert.equal(grouped.nodes.length, 4);
  assert.equal(grouped.hiddenByGroupCount, 1);
  assert.equal(grouped.nodes.some((n) => n.member.id === 'm5'), false);
  const pillM3 = grouped.unitPillAnchors.find((p) => p.unitId === 'u_m3');
  assert.ok(pillM3);
  assert.equal(pillM3.isCollapsed, true);
  assert.equal(pillM3.descendantCount, 1);
});
