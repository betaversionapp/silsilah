// Shared pure helpers for gender metadata, signup validation, and genealogy graph layout.
// Imported by browser (index.html), server (server.js), and unit tests (tests/family-graph.test.mjs).

export const USERNAME_AUTH_DOMAIN = 'keluargakita.local';

export function normalizeUsername(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9._-]/g, '');
}

export function toUsernameAuthEmail(username) {
  const clean = normalizeUsername(username);
  return clean && clean.length >= 3 ? `${clean}@${USERNAME_AUTH_DOMAIN}` : '';
}

export function isSyntheticUsernameEmail(email) {
  return /^[a-z0-9._-]{3,64}@keluargakita\.local$/i.test(String(email || '').trim());
}

export function normalizeEmail(raw) {
  const s = String(raw || '').trim().toLowerCase();
  return s && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : '';
}

export function normalizePhone(raw) {
  const digits = String(raw || '').replace(/[^0-9+]/g, '');
  if (!digits) return '';
  if (digits.startsWith('+')) return digits;
  if (digits.startsWith('08')) return '+62' + digits.slice(1);
  if (digits.startsWith('62')) return '+' + digits;
  return '+' + digits;
}

export function normalizeGender(raw, fallbackHint = '') {
  const val = String(raw || '').trim().toLowerCase();
  if (['l', 'laki-laki', 'laki', 'male', 'pria', 'm'].includes(val)) {
    return 'Laki-laki';
  }
  if (['p', 'perempuan', 'female', 'wanita', 'f', 'w'].includes(val)) {
    return 'Perempuan';
  }

  const hint = String(fallbackHint || '').trim().toLowerCase();
  if (hint) {
    if (
      hint.includes('almarhumah') ||
      /\b(perempuan|ibu|bu|hj|putri|siti|rina|alya|nadia|astri|yuyun|sawa|ima|sari|dewi|wati|yanti|fitri|indah|nurul|ratna|lina|dina|maya|nina|tari|hani|rika|tante|bude|bulik|istri|nenek|eyang putri|mbak|kakak perempuan|adik perempuan)\b/.test(hint)
    ) {
      return 'Perempuan';
    }
    if (
      hint.includes('almarhum') ||
      /\b(laki-laki|kakung|budi|raka|suami|kakek|eyang kakung|ayah|bapak|paman|om|pakde|mas)\b/.test(hint)
    ) {
      return 'Laki-laki';
    }
  }
  return 'Laki-laki';
}

export function getGenderMeta(gender, fallbackHint = '') {
  const normalized = normalizeGender(gender, fallbackHint);
  if (normalized === 'Perempuan') {
    return {
      value: 'Perempuan',
      label: 'Perempuan',
      shortLabel: 'P',
      symbol: '♀',
      iconClass: 'fa-venus',
      badgeClass: 'bg-rose-50 text-rose-700 border-rose-200/80',
      nodeBorderClass: 'border-rose-300',
      nodeBgClass: 'from-rose-50/70 to-white',
      accentHex: '#f43f5e',
      defaultDeceasedTitle: 'Almarhumah',
    };
  }
  return {
    value: 'Laki-laki',
    label: 'Laki-laki',
    shortLabel: 'L',
    symbol: '♂',
    iconClass: 'fa-mars',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200/80',
    nodeBorderClass: 'border-sky-300',
    nodeBgClass: 'from-sky-50/70 to-white',
    accentHex: '#0ea5e9',
    defaultDeceasedTitle: 'Almarhum',
  };
}

const DISPOSABLE_EMAIL_DOMAINS = new Set([
  'mailinator.com',
  'tempmail.com',
  'temp-mail.org',
  'guerrillamail.com',
  'yopmail.com',
  'trashmail.com',
  'throwawaymail.com',
  'getnada.com',
  'dispostable.com',
  'fakeinbox.com',
  'maildrop.cc',
  'sharklasers.com',
  'mohmal.com',
  'mintemail.com',
  '10minutemail.com',
]);

const JUNK_IDENTIFIER_RE = /^(?:(?:test|testing|fake|dummy|spam|sampah|bot)(?:[._-]?(?:user|akun|account))?|asdf|asdfg|qwerty|zxcv|admin123|user123|anon|anonymous|null|undefined|coba|cobain|xxx+)\d*$/i;

export function isLikelyFakeAccount({ name = '', username = '', email = '', phone = '' } = {}) {
  const cleanName = String(name || '').trim();
  const cleanUser = normalizeUsername(username);
  const cleanEmail = normalizeEmail(email);
  const rawPhoneDigits = String(phone || '').replace(/[^0-9]/g, '');

  if (cleanEmail) {
    const [localPart, domain] = cleanEmail.split('@');
    if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) {
      return {
        fake: true,
        reason: 'Email sementara/disposable tidak diizinkan. Gunakan email asli yang terverifikasi.',
      };
    }
    if (JUNK_IDENTIFIER_RE.test(localPart) || /(.)\1{4,}/.test(localPart)) {
      return {
        fake: true,
        reason: 'Alamat email terindikasi akun percobaan/spam. Gunakan email asli Anda.',
      };
    }
  }

  if (cleanUser) {
    if (JUNK_IDENTIFIER_RE.test(cleanUser) || /(.)\1{4,}/.test(cleanUser)) {
      return {
        fake: true,
        reason: 'Username terindikasi spam/fake (hindari test, fake, asdf, atau huruf berulang).',
      };
    }
  }

  if (cleanName) {
    const tokens = cleanName.toLowerCase().split(/\s+/).filter(Boolean);
    if (
      tokens.some((t) => /^(fake|spam|sampah|dummy|asdf|qwerty|bot|testing)$/i.test(t)) ||
      JUNK_IDENTIFIER_RE.test(cleanName) ||
      /(.)\1{4,}/.test(cleanName.replace(/\s+/g, ''))
    ) {
      return {
        fake: true,
        reason: 'Nama terindikasi data palsu/spam. Gunakan nama panggilan atau nama asli keluarga.',
      };
    }
  }

  if (rawPhoneDigits) {
    const localDigits = rawPhoneDigits.startsWith('62') ? rawPhoneDigits.slice(2) : rawPhoneDigits;
    if (
      /(.)\1{5,}/.test(rawPhoneDigits) ||
      /^(0123456789|123456789|1234567890|81234567890)$/.test(localDigits)
    ) {
      return {
        fake: true,
        reason: 'Nomor HP terindikasi nomor acak/palsu. Masukkan nomor HP aktif Anda.',
      };
    }
  }

  return { fake: false, reason: '' };
}

function formatReadableNameFromSeed(seed) {
  const cleaned = String(seed || '')
    .replace(/^@+/, '')
    .replace(/[._-]+/g, ' ')
    .trim();
  if (!cleaned) return 'Anggota Baru';
  return cleaned
    .split(/\s+/)
    .slice(0, 4)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
    .slice(0, 100);
}

export function validateSignupInput(payload = {}, existingDirectory = []) {
  let explicitUsername = String(payload.username || '').trim();
  let rawEmail = String(payload.email || '').trim();
  let rawPhone = String(payload.phone || '').trim();

  const unifiedIdentifier = String(payload.identifier || '').trim();
  if (unifiedIdentifier && !explicitUsername && !rawEmail && !rawPhone) {
    if (unifiedIdentifier.includes('@')) {
      rawEmail = unifiedIdentifier;
    } else if (/^[+\d\s().-]{7,20}$/.test(unifiedIdentifier) && unifiedIdentifier.replace(/[^0-9]/g, '').length >= 8) {
      rawPhone = unifiedIdentifier;
    } else {
      explicitUsername = unifiedIdentifier;
    }
  }

  if (!explicitUsername && !rawEmail && !rawPhone) {
    return {
      ok: false,
      status: 400,
      error: 'MISSING_IDENTIFIER',
      message: 'Isi minimal salah satu: Username, Email, atau Nomor HP untuk daftar.',
    };
  }

  let email = '';
  if (rawEmail) {
    email = normalizeEmail(rawEmail);
    if (!email) {
      return { ok: false, status: 400, error: 'INVALID_EMAIL', message: 'Format email tidak valid.' };
    }
    if (isSyntheticUsernameEmail(email)) {
      return {
        ok: false,
        status: 400,
        error: 'RESERVED_EMAIL_DOMAIN',
        message: 'Domain @keluargakita.local khusus akun username. Masukkan username saja tanpa "@".',
      };
    }
  }

  let phone = '';
  if (rawPhone) {
    phone = normalizePhone(rawPhone);
    const digitsOnly = phone.replace(/[^0-9]/g, '');
    if (!phone || digitsOnly.length < 9 || digitsOnly.length > 16) {
      return { ok: false, status: 400, error: 'INVALID_PHONE', message: 'Nomor HP tidak valid (minimal 9 digit).' };
    }
  }

  let username = normalizeUsername(explicitUsername);
  if (explicitUsername && username.length < 3) {
    return { ok: false, status: 400, error: 'INVALID_USERNAME', message: 'Username minimal 3 karakter (huruf, angka, titik, atau underscore).' };
  }

  const rawName = String(payload.name || '').trim().slice(0, 100);
  if (rawName && rawName.length < 2) {
    return { ok: false, status: 400, error: 'INVALID_NAME', message: 'Nama tampilan minimal 2 karakter jika diisi.' };
  }

  const fakeCheck = isLikelyFakeAccount({
    name: rawName,
    username: username || explicitUsername,
    email,
    phone,
  });
  if (fakeCheck.fake) {
    return {
      ok: false,
      status: 400,
      error: 'SUSPECTED_FAKE_ACCOUNT',
      message: fakeCheck.reason,
    };
  }

  const name = rawName || (
    username
      ? formatReadableNameFromSeed(username)
      : email
        ? formatReadableNameFromSeed(email.split('@')[0])
        : `Anggota ${phone.replace(/[^0-9]/g, '').slice(-4)}`
  );

  const genderRaw = String(payload.gender || '').trim();
  if (genderRaw && !['Laki-laki', 'Perempuan', 'L', 'P', 'male', 'female'].includes(genderRaw) && !['laki-laki', 'perempuan'].includes(genderRaw.toLowerCase())) {
    return { ok: false, status: 400, error: 'INVALID_GENDER', message: 'Pilih jenis kelamin Laki-laki atau Perempuan.' };
  }
  const gender = normalizeGender(genderRaw, name);

  const password = String(payload.password || '');
  if (password.length < 6 || password.length > 128) {
    return { ok: false, status: 400, error: 'WEAK_PASSWORD', message: 'Password wajib diisi minimal 6 karakter.' };
  }
  if (payload.confirmPassword !== undefined && String(payload.confirmPassword) !== '' && password !== String(payload.confirmPassword)) {
    return { ok: false, status: 400, error: 'PASSWORD_MISMATCH', message: 'Konfirmasi password tidak cocok.' };
  }

  const dirList = Array.isArray(existingDirectory) ? existingDirectory : [];
  if (email && dirList.some((m) => m.email && m.email.toLowerCase() === email)) {
    return { ok: false, status: 409, error: 'EMAIL_TAKEN', message: 'Email ini sudah terdaftar. Silakan masuk (Login) dengan akun Anda.' };
  }
  if (phone && dirList.some((m) => m.phone && m.phone === phone)) {
    return { ok: false, status: 409, error: 'PHONE_TAKEN', message: 'Nomor HP ini sudah terdaftar. Silakan masuk (Login) dengan akun Anda.' };
  }

  if (username) {
    if (dirList.some((m) => m.username && m.username.toLowerCase() === username)) {
      return { ok: false, status: 409, error: 'USERNAME_TAKEN', message: `Username "@${username}" sudah dipakai. Silakan pilih username lain.` };
    }
  } else {
    const seed = email ? email.split('@')[0] : name;
    let base = normalizeUsername(seed) || 'anggota';
    if (base.length < 3) base = `${base}user`;
    let candidate = base.slice(0, 48);
    let suffix = 2;
    while (dirList.some((m) => m.username && m.username.toLowerCase() === candidate)) {
      candidate = `${base.slice(0, 44)}${suffix}`;
      suffix += 1;
    }
    username = candidate;
  }

  const city = String(payload.city || '').trim().slice(0, 100) || 'Indonesia';
  const birthDate = String(payload.birthDate || '').trim().slice(0, 20);
  const role = String(payload.role || '').trim().slice(0, 100) || 'Anggota Keluarga';
  const allowedRelations = ['root', 'spouse', 'child', 'older_sibling', 'younger_sibling', 'parent'];
  const relationType = allowedRelations.includes(payload.relationType) ? payload.relationType : 'child';
  const relatedId = relationType === 'root' ? null : (String(payload.relatedId || '').trim().slice(0, 128) || null);
  const branchName = String(payload.branchName || '').trim().slice(0, 80);

  return {
    ok: true,
    data: {
      name,
      gender,
      username,
      email,
      phone,
      password,
      city,
      birthDate,
      role,
      relationType,
      relatedId,
      branchName,
    },
  };
}

export function computeFamilyGenerations(members = []) {
  if (!Array.isArray(members) || members.length === 0) return new Map();

  const memberMap = new Map(members.map((m) => [m.id, m]));
  const adj = new Map();
  members.forEach((m) => adj.set(m.id, []));

  // Build bidirectional relative generation-delta graph
  members.forEach((m) => {
    if (!m.relatedId || m.relatedId === m.id || !memberMap.has(m.relatedId)) return;
    const type = m.relationType || 'root';
    let delta = 0; // m.level - related.level
    if (type === 'child') delta = 1;
    else if (type === 'parent') delta = -1;
    else if (type === 'spouse' || type === 'older_sibling' || type === 'younger_sibling') delta = 0;
    else return; // 'root' does not anchor onto relatedId

    adj.get(m.relatedId).push({ to: m.id, delta });
    adj.get(m.id).push({ to: m.relatedId, delta: -delta });
  });

  // Find connected components
  const visited = new Set();
  const components = [];
  members.forEach((m) => {
    if (visited.has(m.id)) return;
    const comp = [];
    const queue = [m.id];
    visited.add(m.id);
    while (queue.length > 0) {
      const curr = queue.shift();
      comp.push(curr);
      (adj.get(curr) || []).forEach((edge) => {
        if (!visited.has(edge.to)) {
          visited.add(edge.to);
          queue.push(edge.to);
        }
      });
    }
    components.push(comp);
  });

  const hasAnyRoot = members.some((m) => (m.relationType || 'root') === 'root');
  const finalGens = new Map();

  components.forEach((compIds) => {
    // Check if component is a single disconnected non-root node (broken/empty relatedId)
    if (compIds.length === 1) {
      const solo = memberMap.get(compIds[0]);
      if (solo.relationType && solo.relationType !== 'root') {
        finalGens.set(solo.id, Math.max(hasAnyRoot ? 2 : 1, Number(solo.gen) || 2));
        return;
      }
      finalGens.set(solo.id, 1);
      return;
    }

    // Start BFS from an explicit root if present, else first member in component
    const compHasRoot = compIds.some((id) => (memberMap.get(id)?.relationType || 'root') === 'root');
    const rootCandidate =
      compIds.find((id) => (memberMap.get(id)?.relationType || 'root') === 'root') || compIds[0];

    const relLevels = new Map([[rootCandidate, 0]]);
    const queue = [rootCandidate];
    while (queue.length > 0) {
      const curr = queue.shift();
      const currLvl = relLevels.get(curr);
      (adj.get(curr) || []).forEach((edge) => {
        if (!relLevels.has(edge.to)) {
          relLevels.set(edge.to, currLvl + edge.delta);
          queue.push(edge.to);
        }
      });
    }

    const minLvl = Math.min(...Array.from(relLevels.values()));
    const baseGen = !compHasRoot && hasAnyRoot
      ? Math.max(2, Number(memberMap.get(rootCandidate)?.gen) || 2)
      : 1;
    compIds.forEach((id) => {
      const lvl = relLevels.get(id) ?? 0;
      finalGens.set(id, lvl - minLvl + baseGen);
    });
  });

  return finalGens;
}

export function buildUserSidebarSilsilah(members = [], anchorMemberId = null) {
  if (!Array.isArray(members) || members.length === 0) {
    return {
      anchor: null,
      gen1: [],
      siblings: [],
      descendantGens: [],
      allBranchMembers: [],
      downwardBranchMembers: [],
      genderCounts: { male: 0, female: 0, maleIds: [], femaleIds: [] },
      downwardGenderCounts: { male: 0, female: 0, maleIds: [], femaleIds: [] },
    };
  }

  const byId = new Map(members.map((m) => [m.id, m]));
  const anchor = (anchorMemberId && byId.get(anchorMemberId)) || members[0];

  function getDirectSpouses(memberId) {
    const res = [];
    const seen = new Set([memberId]);
    const self = byId.get(memberId);
    if (self?.relationType === 'spouse' && self.relatedId && byId.has(self.relatedId)) {
      seen.add(self.relatedId);
      res.push(byId.get(self.relatedId));
    }
    members.forEach((m) => {
      if (!seen.has(m.id) && m.relationType === 'spouse' && m.relatedId === memberId) {
        seen.add(m.id);
        res.push(m);
      }
    });
    return res;
  }

  function resolveParentsOf(memberId) {
    const parents = new Set();
    const visited = new Set();
    function walkSiblingOrSelf(id) {
      if (!id || visited.has(id)) return;
      visited.add(id);
      const m = byId.get(id);
      if (!m) return;
      if (m.relationType === 'child' && m.relatedId && byId.has(m.relatedId)) {
        parents.add(m.relatedId);
      } else if ((m.relationType === 'older_sibling' || m.relationType === 'younger_sibling') && m.relatedId) {
        walkSiblingOrSelf(m.relatedId);
      }
      members.forEach((other) => {
        if (other.relationType === 'parent' && other.relatedId === id) {
          parents.add(other.id);
        }
        if ((other.relationType === 'older_sibling' || other.relationType === 'younger_sibling') && other.relatedId === id) {
          walkSiblingOrSelf(other.id);
        }
      });
    }
    walkSiblingOrSelf(memberId);
    // Include spouses of parents
    const allParents = new Set(parents);
    parents.forEach((pid) => {
      getDirectSpouses(pid).forEach((sp) => allParents.add(sp.id));
    });
    return allParents;
  }

  // 1. Gen 1 (Orang Tua / Posisi User + Pasangan)
  const gen1Ids = new Set([anchor.id]);
  getDirectSpouses(anchor.id).forEach((sp) => gen1Ids.add(sp.id));
  const gen1 = Array.from(gen1Ids).map((id) => byId.get(id)).filter(Boolean);

  // 2. Saudara (Ke Samping): siblings via sibling chain OR sharing same parent(s), excluding Gen 1
  const siblingIds = new Set();
  const sibQueue = [anchor.id];
  const sibVisited = new Set([anchor.id]);

  // Same-parent siblings
  const anchorParents = resolveParentsOf(anchor.id);
  if (anchorParents.size > 0) {
    members.forEach((m) => {
      if (gen1Ids.has(m.id)) return;
      const mParents = resolveParentsOf(m.id);
      for (const pId of anchorParents) {
        if (mParents.has(pId)) {
          if (!sibVisited.has(m.id)) {
            sibVisited.add(m.id);
            siblingIds.add(m.id);
            sibQueue.push(m.id);
          }
          break;
        }
      }
    });
  }

  // Direct older_sibling / younger_sibling links
  while (sibQueue.length > 0) {
    const curr = sibQueue.shift();
    const currObj = byId.get(curr);
    if (
      currObj &&
      (currObj.relationType === 'older_sibling' || currObj.relationType === 'younger_sibling') &&
      currObj.relatedId &&
      byId.has(currObj.relatedId) &&
      !sibVisited.has(currObj.relatedId)
    ) {
      sibVisited.add(currObj.relatedId);
      if (!gen1Ids.has(currObj.relatedId)) {
        siblingIds.add(currObj.relatedId);
      }
      sibQueue.push(currObj.relatedId);
    }
    members.forEach((m) => {
      if (
        (m.relationType === 'older_sibling' || m.relationType === 'younger_sibling') &&
        m.relatedId === curr &&
        !sibVisited.has(m.id)
      ) {
        sibVisited.add(m.id);
        if (!gen1Ids.has(m.id)) {
          siblingIds.add(m.id);
        }
        sibQueue.push(m.id);
      }
    });
  }

  const siblings = Array.from(siblingIds).map((id) => byId.get(id)).filter(Boolean);

  // 3. Turunan Ke Bawah (Gen 2 = Anak, Gen 3 = Cucu, dst.)
  const usedInTree = new Set([...gen1Ids, ...siblingIds]);
  const descendantGens = [];
  let parentLayerIds = new Set(gen1Ids);
  let relGen = 2;

  while (parentLayerIds.size > 0 && relGen <= 20) {
    const layerIds = new Set();

    // Direct children of parentLayerIds (or parent relation pointing into parentLayerIds)
    members.forEach((m) => {
      if (usedInTree.has(m.id)) return;
      if (m.relationType === 'child' && m.relatedId && parentLayerIds.has(m.relatedId)) {
        layerIds.add(m.id);
      }
    });
    parentLayerIds.forEach((pId) => {
      const pObj = byId.get(pId);
      if (pObj?.relationType === 'parent' && pObj.relatedId && byId.has(pObj.relatedId) && !usedInTree.has(pObj.relatedId)) {
        layerIds.add(pObj.relatedId);
      }
    });

    // Expand siblings of those children
    let expanded = true;
    while (expanded) {
      expanded = false;
      members.forEach((m) => {
        if (usedInTree.has(m.id) || layerIds.has(m.id)) return;
        if (m.relationType === 'older_sibling' || m.relationType === 'younger_sibling') {
          if (m.relatedId && layerIds.has(m.relatedId)) {
            layerIds.add(m.id);
            expanded = true;
          }
        }
      });
      layerIds.forEach((cId) => {
        const cObj = byId.get(cId);
        if (
          cObj &&
          (cObj.relationType === 'older_sibling' || cObj.relationType === 'younger_sibling') &&
          cObj.relatedId &&
          byId.has(cObj.relatedId) &&
          !usedInTree.has(cObj.relatedId) &&
          !layerIds.has(cObj.relatedId)
        ) {
          layerIds.add(cObj.relatedId);
          expanded = true;
        }
      });
    }

    // Include spouses of children in this layer so grandchildren under either partner are found
    const withSpouses = new Set(layerIds);
    layerIds.forEach((cId) => {
      getDirectSpouses(cId).forEach((sp) => {
        if (!usedInTree.has(sp.id)) withSpouses.add(sp.id);
      });
    });

    if (withSpouses.size === 0) break;

    withSpouses.forEach((id) => usedInTree.add(id));
    const genMembers = Array.from(withSpouses).map((id) => byId.get(id)).filter(Boolean);
    descendantGens.push({
      gen: relGen,
      members: genMembers,
    });
    parentLayerIds = withSpouses;
    relGen += 1;
  }

  const allBranchMembers = [...gen1, ...siblings, ...descendantGens.flatMap((g) => g.members)];
  const downwardBranchMembers = [...gen1, ...descendantGens.flatMap((g) => g.members)];

  const countGenderIds = (list) => {
    const maleIds = [];
    const femaleIds = [];
    list.forEach((m) => {
      const g = normalizeGender(m.gender, `${m.deceasedTitle || ''} ${m.role || ''} ${m.name || ''}`);
      if (g === 'Perempuan') femaleIds.push(m.id);
      else maleIds.push(m.id);
    });
    return {
      male: maleIds.length,
      female: femaleIds.length,
      maleIds,
      femaleIds,
    };
  };

  return {
    anchor,
    gen1,
    siblings,
    descendantGens,
    allBranchMembers,
    downwardBranchMembers,
    genderCounts: countGenderIds(allBranchMembers),
    downwardGenderCounts: countGenderIds(downwardBranchMembers),
  };
}

export function extractLineageBranches(members = []) {
  if (!Array.isArray(members) || members.length === 0) return [];
  const indexMap = new Map();
  const byId = new Map();
  members.forEach((m, idx) => {
    if (!m || !m.id) return;
    indexMap.set(m.id, idx);
    byId.set(m.id, m);
  });

  const adj = new Map();
  byId.forEach((_, id) => adj.set(id, []));
  byId.forEach((m) => {
    const relType = m.relationType || 'root';
    if (relType === 'root') return;
    if (m.relatedId && m.relatedId !== m.id && byId.has(m.relatedId)) {
      adj.get(m.id).push(m.relatedId);
      adj.get(m.relatedId).push(m.id);
    }
  });

  const computedGens = computeFamilyGenerations(members);
  const visited = new Set();
  const rawBranches = [];

  members.forEach((m) => {
    if (!m || !m.id || visited.has(m.id)) return;
    const compIds = [];
    const queue = [m.id];
    visited.add(m.id);
    while (queue.length > 0) {
      const curr = queue.shift();
      compIds.push(curr);
      (adj.get(curr) || []).forEach((nxt) => {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          queue.push(nxt);
        }
      });
    }

    compIds.sort((a, b) => (indexMap.get(a) ?? 0) - (indexMap.get(b) ?? 0));
    const compMembers = compIds.map((id) => byId.get(id)).filter(Boolean);
    const rootMember =
      compMembers.find((x) => (x.relationType || 'root') === 'root') ||
      [...compMembers].sort((a, b) => (computedGens.get(a.id) || 1) - (computedGens.get(b.id) || 1))[0] ||
      compMembers[0];

    const genSet = new Set(compMembers.map((x) => computedGens.get(x.id) || Number(x.gen) || 1));
    rawBranches.push({
      branchId: rootMember.id,
      branchName: String(rootMember.branchName || '').trim(),
      rootMember,
      memberIds: compIds,
      memberCount: compMembers.length,
      genCount: genSet.size,
      firstIdx: indexMap.get(rootMember.id) ?? 0,
      hasM1: compIds.includes('m1'),
    });
  });

  if (rawBranches.length === 0) return [];

  let mainBranchId = rawBranches[0].branchId;
  const m1Branch = rawBranches.find((b) => b.hasM1);
  if (m1Branch) {
    mainBranchId = m1Branch.branchId;
  } else {
    const sortedBySize = [...rawBranches].sort((a, b) => b.memberCount - a.memberCount || a.firstIdx - b.firstIdx);
    mainBranchId = sortedBySize[0].branchId;
  }

  return rawBranches
    .map((b) => {
      const isMain = b.branchId === mainBranchId;
      const customLabel = b.branchName;
      const label = customLabel || (isMain ? `Keluarga Utama (${b.rootMember.name})` : `Cabang ${b.rootMember.name}`);
      return {
        branchId: b.branchId,
        label,
        branchName: customLabel,
        rootMember: b.rootMember,
        memberIds: b.memberIds,
        memberCount: b.memberCount,
        genCount: b.genCount,
        isMain,
        firstIdx: b.firstIdx,
      };
    })
    .sort((a, b) => Number(b.isMain) - Number(a.isMain) || a.firstIdx - b.firstIdx);
}

export function buildFamilyGraphLayout(members = [], options = {}) {
  const nodeWidth = Number(options.nodeWidth) || 200;
  const nodeHeight = Number(options.nodeHeight) || 114;
  const spouseGap = Number(options.spouseGap) || 34;
  const siblingGap = Number(options.siblingGap) || 32;
  const levelGap = Number(options.levelGap) || 74;
  const padding = Number(options.padding) || 32;
  const genFilter = options.genFilter !== undefined ? String(options.genFilter) : 'all';
  const branchFilter = options.branchFilter !== undefined ? String(options.branchFilter) : 'all';
  const lineageRootId = options.lineageRootId !== undefined ? String(options.lineageRootId) : 'all';
  const collapsedSet = new Set(
    Array.isArray(options.collapsedUnitIds)
      ? options.collapsedUnitIds
      : options.collapsedUnitIds instanceof Set
        ? Array.from(options.collapsedUnitIds)
        : []
  );

  if (!Array.isArray(members) || members.length === 0) {
    return {
      nodes: [],
      edges: [],
      generations: [],
      unitPillAnchors: [],
      collapsibleUnitIds: [],
      hiddenByGroupCount: 0,
      totalInLineage: 0,
      width: 400,
      height: 240,
    };
  }

  const computedGens = computeFamilyGenerations(members);
  const normalizedMembers = members.map((m) => ({
    ...m,
    gen: computedGens.get(m.id) || Number(m.gen) || 1,
  }));

  const allById = new Map(normalizedMembers.map((m) => [m.id, m]));

  // Filter active members by lineage branch first if selected
  let activeMembers = [...normalizedMembers];
  if (lineageRootId !== 'all') {
    const lineages = extractLineageBranches(normalizedMembers);
    const chosenLineage = lineages.find(
      (l) => l.branchId === lineageRootId || l.memberIds.includes(lineageRootId)
    );
    if (chosenLineage) {
      const keepLineage = new Set(chosenLineage.memberIds);
      activeMembers = activeMembers.filter((m) => keepLineage.has(m.id));
    }
  }

  const totalInLineage = activeMembers.length;

  if (branchFilter !== 'all' && allById.has(branchFilter)) {
    const keepIds = new Set([branchFilter]);
    let expanded = true;
    while (expanded) {
      expanded = false;
      normalizedMembers.forEach((m) => {
        if (keepIds.has(m.id)) return;
        if (m.relatedId && keepIds.has(m.relatedId)) {
          keepIds.add(m.id);
          expanded = true;
        }
      });
    }
    activeMembers = activeMembers.filter((m) => keepIds.has(m.id));
  }

  if (genFilter !== 'all') {
    activeMembers = activeMembers.filter((m) => String(m.gen) === genFilter);
  }

  if (activeMembers.length === 0) {
    return {
      nodes: [],
      edges: [],
      generations: [],
      unitPillAnchors: [],
      collapsibleUnitIds: [],
      hiddenByGroupCount: 0,
      totalInLineage,
      width: 400,
      height: 240,
    };
  }

  const activeById = new Map(activeMembers.map((m) => [m.id, m]));

  // Resolve effective parent for sibling chains (within full dataset so sibling links stay accurate)
  function resolveAnchorParentId(memberId, visited = new Set()) {
    if (!memberId || visited.has(memberId)) return null;
    visited.add(memberId);
    const m = allById.get(memberId);
    if (!m) return null;
    if (m.relationType === 'child' && m.relatedId && allById.has(m.relatedId)) {
      return m.relatedId;
    }
    if ((m.relationType === 'older_sibling' || m.relationType === 'younger_sibling') && m.relatedId) {
      return resolveAnchorParentId(m.relatedId, visited);
    }
    const explicitParent = normalizedMembers.find((p) => p.relationType === 'parent' && p.relatedId === memberId);
    if (explicitParent) return explicitParent.id;
    return null;
  }

  // Group spouses into Family Units (handling mutual spouse declarations cleanly)
  const memberToUnitId = new Map();
  const units = [];
  const unitsById = new Map();

  // First pass: create primary units for non-spouses (or one side of mutual spouses)
  activeMembers.forEach((m) => {
    const partner = m.relatedId ? activeById.get(m.relatedId) : null;
    const isPairedSpouse =
      m.relationType === 'spouse' &&
      partner &&
      (partner.relationType !== 'spouse' || String(m.id).localeCompare(String(partner.id)) > 0);
    if (!isPairedSpouse) {
      const unitId = `u_${m.id}`;
      const unit = {
        id: unitId,
        anchorId: m.id,
        members: [m],
        gen: Number(m.gen) || 1,
        parentUnitId: null,
        childrenUnitIds: [],
        visibleChildrenUnitIds: [],
        unitWidth: nodeWidth,
        subtreeWidth: nodeWidth,
        xCenter: 0,
        y: 0,
      };
      units.push(unit);
      unitsById.set(unitId, unit);
      memberToUnitId.set(m.id, unitId);
    }
  });

  // Second pass: attach spouses next to their partner
  activeMembers.forEach((m) => {
    if (memberToUnitId.has(m.id)) return;
    const partnerUnitId = m.relatedId ? memberToUnitId.get(m.relatedId) : null;
    if (partnerUnitId && unitsById.has(partnerUnitId)) {
      const unit = unitsById.get(partnerUnitId);
      unit.members.push(m);
      memberToUnitId.set(m.id, partnerUnitId);
    } else {
      const unitId = `u_${m.id}`;
      const unit = {
        id: unitId,
        anchorId: m.id,
        members: [m],
        gen: Number(m.gen) || 1,
        parentUnitId: null,
        childrenUnitIds: [],
        visibleChildrenUnitIds: [],
        unitWidth: nodeWidth,
        subtreeWidth: nodeWidth,
        xCenter: 0,
        y: 0,
      };
      units.push(unit);
      unitsById.set(unitId, unit);
      memberToUnitId.set(m.id, unitId);
    }
  });

  // Compute unit widths and parent-child unit edges
  units.forEach((unit) => {
    const count = unit.members.length;
    unit.unitWidth = count * nodeWidth + Math.max(0, count - 1) * spouseGap;
    const anchor = allById.get(unit.anchorId);
    const parentId = resolveAnchorParentId(anchor?.id);
    if (parentId && memberToUnitId.has(parentId)) {
      const pUnitId = memberToUnitId.get(parentId);
      if (pUnitId !== unit.id) {
        unit.parentUnitId = pUnitId;
        unitsById.get(pUnitId).childrenUnitIds.push(unit.id);
      }
    }
  });

  // Sort children deterministically (older siblings / lower id first)
  units.forEach((unit) => {
    unit.childrenUnitIds.sort((aId, bId) => {
      const a = allById.get(unitsById.get(aId).anchorId);
      const b = allById.get(unitsById.get(bId).anchorId);
      return String(a?.id || '').localeCompare(String(b?.id || ''));
    });
  });

  // Compute full descendant statistics per unit (for Group/Ungroup infographic badges)
  const descendantStatsMap = new Map();
  function computeDescendantStats(unitId, pathVisited = new Set()) {
    if (pathVisited.has(unitId)) return { unitIds: [], memberCount: 0 };
    pathVisited.add(unitId);
    const unit = unitsById.get(unitId);
    if (!unit) return { unitIds: [], memberCount: 0 };
    let unitIds = [];
    let memberCount = 0;
    unit.childrenUnitIds.forEach((cId) => {
      if (pathVisited.has(cId)) return;
      const cUnit = unitsById.get(cId);
      if (!cUnit) return;
      unitIds.push(cId);
      memberCount += cUnit.members.length;
      const sub = computeDescendantStats(cId, new Set(pathVisited));
      sub.unitIds.forEach((subId) => {
        if (!unitIds.includes(subId)) {
          unitIds.push(subId);
          memberCount += unitsById.get(subId)?.members.length || 0;
        }
      });
    });
    return { unitIds, memberCount };
  }

  const collapsibleUnitIds = [];
  units.forEach((u) => {
    const stats = computeDescendantStats(u.id);
    descendantStatsMap.set(u.id, stats);
    if (stats.memberCount > 0) collapsibleUnitIds.push(u.id);
  });

  // Hide descendants of collapsed parent units
  const hiddenUnitIds = new Set();
  collapsedSet.forEach((cUnitId) => {
    const stats = descendantStatsMap.get(cUnitId);
    if (stats) {
      stats.unitIds.forEach((dId) => hiddenUnitIds.add(dId));
    }
  });

  const visibleUnits = units.filter((u) => !hiddenUnitIds.has(u.id));
  const hiddenByGroupCount = units
    .filter((u) => hiddenUnitIds.has(u.id))
    .reduce((sum, u) => sum + u.members.length, 0);

  visibleUnits.forEach((u) => {
    u.visibleChildrenUnitIds = collapsedSet.has(u.id)
      ? []
      : u.childrenUnitIds.filter((cId) => !hiddenUnitIds.has(cId));
  });

  const rootUnits = visibleUnits
    .filter((u) => !u.parentUnitId || hiddenUnitIds.has(u.parentUnitId))
    .sort((a, b) => a.gen - b.gen || String(a.anchorId).localeCompare(String(b.anchorId)));

  // Guard against cycles when computing subtree widths & positions
  const widthVisited = new Set();
  function computeSubtreeWidth(unitId) {
    const unit = unitsById.get(unitId);
    if (!unit || hiddenUnitIds.has(unitId) || widthVisited.has(unitId)) return unit ? unit.unitWidth : nodeWidth;
    widthVisited.add(unitId);
    if (unit.visibleChildrenUnitIds.length === 0) {
      unit.subtreeWidth = unit.unitWidth;
      return unit.subtreeWidth;
    }
    let childrenSum = 0;
    unit.visibleChildrenUnitIds.forEach((cId, idx) => {
      childrenSum += computeSubtreeWidth(cId);
      if (idx > 0) childrenSum += siblingGap;
    });
    unit.subtreeWidth = Math.max(unit.unitWidth, childrenSum);
    return unit.subtreeWidth;
  }

  rootUnits.forEach((u) => computeSubtreeWidth(u.id));

  const posVisited = new Set();
  function positionSubtree(unitId, leftX) {
    const unit = unitsById.get(unitId);
    if (!unit || hiddenUnitIds.has(unitId) || posVisited.has(unitId)) return;
    posVisited.add(unitId);

    if (unit.visibleChildrenUnitIds.length === 0) {
      unit.xCenter = leftX + unit.subtreeWidth / 2;
      return;
    }

    const totalChildrenWidth = unit.visibleChildrenUnitIds.reduce(
      (sum, cId, idx) => sum + unitsById.get(cId).subtreeWidth + (idx > 0 ? siblingGap : 0),
      0
    );
    let cursor = leftX + Math.max(0, (unit.subtreeWidth - totalChildrenWidth) / 2);
    const childCenters = [];

    unit.visibleChildrenUnitIds.forEach((cId) => {
      const child = unitsById.get(cId);
      positionSubtree(cId, cursor);
      childCenters.push(child.xCenter);
      cursor += child.subtreeWidth + siblingGap;
    });

    unit.xCenter = (childCenters[0] + childCenters[childCenters.length - 1]) / 2;
  }

  let rootCursor = padding;
  rootUnits.forEach((u) => {
    positionSubtree(u.id, rootCursor);
    rootCursor += u.subtreeWidth + siblingGap * 1.4;
  });

  // Position any unvisited cycle nodes gracefully
  visibleUnits.forEach((u) => {
    if (!posVisited.has(u.id)) {
      u.xCenter = rootCursor + u.unitWidth / 2;
      rootCursor += u.unitWidth + siblingGap;
    }
  });

  const minGen = Math.min(...visibleUnits.map((u) => u.gen));
  const maxGen = Math.max(...visibleUnits.map((u) => u.gen));

  // Assign individual node coordinates
  const nodePositions = new Map();
  visibleUnits.forEach((unit) => {
    const y = padding + (unit.gen - minGen) * (nodeHeight + levelGap);
    unit.y = y;
    const stats = descendantStatsMap.get(unit.id) || { memberCount: 0 };
    const unitGroupInfo = {
      unitId: unit.id,
      canGroup: stats.memberCount > 0,
      isCollapsed: collapsedSet.has(unit.id),
      descendantCount: stats.memberCount,
    };
    let nx = unit.xCenter - unit.unitWidth / 2;
    unit.members.forEach((m) => {
      nodePositions.set(m.id, {
        member: m,
        unitId: unit.id,
        unitGroupInfo,
        x: Math.round(nx),
        y: Math.round(y),
        width: nodeWidth,
        height: nodeHeight,
        gen: unit.gen,
        genderMeta: getGenderMeta(m.gender, `${m.deceasedTitle || ''} ${m.role || ''} ${m.name || ''}`),
      });
      nx += nodeWidth + spouseGap;
    });
  });

  // Sweep each generation row left-to-right to guarantee zero horizontal node overlap
  const nodesByGen = new Map();
  nodePositions.forEach((pos) => {
    if (!nodesByGen.has(pos.gen)) nodesByGen.set(pos.gen, []);
    nodesByGen.get(pos.gen).push(pos);
  });

  nodesByGen.forEach((rowNodes) => {
    rowNodes.sort((a, b) => a.x - b.x);
    for (let i = 1; i < rowNodes.length; i++) {
      const prev = rowNodes[i - 1];
      const curr = rowNodes[i];
      const minAllowedX = prev.x + prev.width + 20;
      if (curr.x < minAllowedX) {
        const shift = minAllowedX - curr.x;
        for (let j = i; j < rowNodes.length; j++) {
          rowNodes[j].x += shift;
        }
      }
    }
  });

  // Build SVG edges from finalized coordinates
  const edges = [];
  const unitAnchorPoints = new Map();
  const unitPillAnchors = [];

  visibleUnits.forEach((unit) => {
    const unitNodes = unit.members.map((m) => nodePositions.get(m.id)).filter(Boolean);
    if (unitNodes.length === 0) return;

    let anchorX;
    let bottomY;
    if (unitNodes.length >= 2) {
      for (let i = 0; i < unitNodes.length - 1; i++) {
        const left = unitNodes[i];
        const right = unitNodes[i + 1];
        const x1 = left.x + left.width;
        const y1 = left.y + Math.round(left.height / 2);
        const x2 = right.x;
        const y2 = y1;
        edges.push({
          id: `spouse_${left.member.id}_${right.member.id}`,
          type: 'spouse',
          x1,
          y1,
          x2,
          y2,
          midX: Math.round((x1 + x2) / 2),
          midY: y1,
          path: `M ${x1} ${y1} L ${x2} ${y2}`,
        });
      }
      const first = unitNodes[0];
      const second = unitNodes[1];
      anchorX = Math.round((first.x + first.width + second.x) / 2);
      bottomY = first.y + first.height;
      unitAnchorPoints.set(unit.id, {
        sourceX: anchorX,
        sourceY: first.y + Math.round(first.height / 2),
        bottomY,
      });
    } else {
      const single = unitNodes[0];
      anchorX = single.x + Math.round(single.width / 2);
      bottomY = single.y + single.height;
      unitAnchorPoints.set(unit.id, {
        sourceX: anchorX,
        sourceY: bottomY,
        bottomY,
      });
    }

    const stats = descendantStatsMap.get(unit.id) || { memberCount: 0 };
    if (stats.memberCount > 0) {
      unitPillAnchors.push({
        unitId: unit.id,
        anchorName: unit.members[0]?.name || '',
        x: anchorX,
        y: bottomY + 14,
        canGroup: true,
        isCollapsed: collapsedSet.has(unit.id),
        descendantCount: stats.memberCount,
      });
    }
  });

  // Parent -> Child orthogonal connectors (only for visible units)
  visibleUnits.forEach((unit) => {
    if (!unit.parentUnitId || hiddenUnitIds.has(unit.parentUnitId)) return;
    const pAnchor = unitAnchorPoints.get(unit.parentUnitId);
    const childPos = nodePositions.get(unit.anchorId);
    if (!pAnchor || !childPos) return;

    const sx = pAnchor.sourceX;
    const sy = pAnchor.sourceY;
    const cx = childPos.x + Math.round(childPos.width / 2);
    const cy = childPos.y;
    const midY = Math.round(pAnchor.bottomY + (cy - pAnchor.bottomY) * 0.5);

    edges.push({
      id: `child_${unit.parentUnitId}_${unit.id}`,
      type: 'child',
      x1: sx,
      y1: sy,
      x2: cx,
      y2: cy,
      midY,
      path: `M ${sx} ${sy} L ${sx} ${midY} L ${cx} ${midY} L ${cx} ${cy}`,
    });
  });

  // Sibling connector if siblings exist in active view without a visible parent unit
  const visibleMemberIds = new Set(visibleUnits.flatMap((u) => u.members.map((m) => m.id)));
  activeMembers.forEach((m) => {
    if (!visibleMemberIds.has(m.id)) return;
    if ((m.relationType === 'older_sibling' || m.relationType === 'younger_sibling') && m.relatedId && visibleMemberIds.has(m.relatedId)) {
      const mUnit = unitsById.get(memberToUnitId.get(m.id));
      const relUnit = unitsById.get(memberToUnitId.get(m.relatedId));
      if (mUnit && relUnit && mUnit.id !== relUnit.id && !mUnit.parentUnitId && !relUnit.parentUnitId) {
        const aPos = nodePositions.get(m.id);
        const bPos = nodePositions.get(m.relatedId);
        if (aPos && bPos) {
          const left = aPos.x <= bPos.x ? aPos : bPos;
          const right = aPos.x <= bPos.x ? bPos : aPos;
          const sx = left.x + Math.round(left.width / 2);
          const tx = right.x + Math.round(right.width / 2);
          const topY = Math.min(left.y, right.y);
          const arcY = Math.max(8, topY - 18);
          edges.push({
            id: `sib_${left.member.id}_${right.member.id}`,
            type: 'sibling',
            x1: sx,
            y1: left.y,
            x2: tx,
            y2: right.y,
            path: `M ${sx} ${left.y} L ${sx} ${arcY} L ${tx} ${arcY} L ${tx} ${right.y}`,
          });
        }
      }
    }
  });

  const nodes = Array.from(nodePositions.values());
  const maxRight = nodes.length ? Math.max(...nodes.map((n) => n.x + n.width)) : 360;
  const maxBottom = nodes.length ? Math.max(...nodes.map((n) => n.y + n.height)) : 200;

  const generations = [];
  for (let g = minGen; g <= maxGen; g++) {
    const count = nodes.filter((n) => n.gen === g).length;
    if (count > 0) {
      generations.push({
        gen: g,
        y: padding + (g - minGen) * (nodeHeight + levelGap),
        count,
      });
    }
  }

  return {
    nodes,
    edges,
    generations,
    unitPillAnchors,
    collapsibleUnitIds,
    hiddenByGroupCount,
    totalInLineage,
    width: Math.max(480, Math.round(maxRight + padding)),
    height: Math.max(280, Math.round(maxBottom + padding + 26)),
  };
}
