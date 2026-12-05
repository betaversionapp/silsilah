import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import {
  normalizeUsername,
  normalizeEmail,
  normalizePhone,
  normalizeGender,
  isLikelyFakeAccount,
  validateSignupInput,
  isSyntheticUsernameEmail,
} from './family-graph.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const ADMIN_EMAIL = 'opixspy@gmail.com';
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

app.use(express.json({ limit: '1mb' }));

// Load Firebase client config safely on server startup
let firebaseConfig = {};
try {
  const rawCfg = fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf8');
  firebaseConfig = JSON.parse(rawCfg);
} catch (err) {
  console.warn('Warning: firebase-applet-config.json could not be loaded:', err.message);
}

const DATA_DIR = path.join(__dirname, 'data');
const AUTH_STORE_FILE = path.join(DATA_DIR, 'auth-store.json');
const FAMILY_STATE_FILE = path.join(DATA_DIR, 'family-state.json');

try {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
} catch (err) {
  console.warn('Warning: could not create data dir:', err.message);
}

// Block direct HTTP access to server, lock, rules, data, and config files
const BLOCKED_FILES = new Set([
  '/server.js',
  '/package.json',
  '/package-lock.json',
  '/bun.lock',
  '/firebase-applet-config.json',
  '/firebase-blueprint.json',
  '/firestore.rules',
  '/DRAFT_firestore.rules',
  '/security_spec.md',
  '/firestore.rules.test.ts',
  '/eslint.config.mjs',
  '/.env',
  '/.env.example',
]);

app.use((req, res, next) => {
  const reqPath = (req.path || '').toLowerCase();
  if (
    BLOCKED_FILES.has(req.path) ||
    BLOCKED_FILES.has(reqPath) ||
    reqPath.startsWith('/node_modules') ||
    reqPath.startsWith('/data') ||
    reqPath.startsWith('/tests') ||
    reqPath.startsWith('/.git') ||
    reqPath.startsWith('/.aistudio') ||
    reqPath.endsWith('.rules')
  ) {
    return res.status(404).json({ error: 'NOT_FOUND' });
  }
  next();
});

// --- Persistent Authentication Store (scrypt + timingSafeEqual, no plaintext passwords) ---
const DEFAULT_MEMBER_ROWS = [
  ['m1', { id: 'm1', name: 'Eyang Kakung Wijaya', username: 'eyangkakung', gender: 'Laki-laki', email: '', phone: '' }],
  ['m2', { id: 'm2', name: 'Eyang Putri Kartini', username: 'eyangputri', gender: 'Perempuan', email: '', phone: '' }],
  ['m3', { id: 'm3', name: 'Budi Wijaya', username: 'budi', gender: 'Laki-laki', email: '', phone: '' }],
  ['m4', { id: 'm4', name: 'Rina Marlina', username: 'rina', gender: 'Perempuan', email: '', phone: '' }],
  ['m5', { id: 'm5', name: 'Tante Siti Wijaya', username: 'siti', gender: 'Perempuan', email: '', phone: '' }],
  ['m6', { id: 'm6', name: 'Alya Putri', username: 'alya', gender: 'Perempuan', email: '', phone: '' }],
  ['m7', { id: 'm7', name: 'Raka Pratama', username: 'raka', gender: 'Laki-laki', email: '', phone: '' }],
  ['m8', { id: 'm8', name: 'Nadia Zahra', username: 'nadia', gender: 'Perempuan', email: '', phone: '' }],
];

const memberDirectory = new Map(DEFAULT_MEMBER_ROWS);
// Map<memberId, { salt: string, hash: string, updatedAt: number }>
const memberCredentials = new Map();
// Map<token, { token: string, memberId: string, authMethod: string, firebaseUid: string|null, email: string|null, phone: string|null, isAdmin: boolean, expiresAt: number }>
const activeSessions = new Map();
// Map<firebaseUid, memberId>
const firebaseUidLinks = new Map();

function loadAuthStore() {
  try {
    if (!fs.existsSync(AUTH_STORE_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(AUTH_STORE_FILE, 'utf8'));
    if (Array.isArray(raw?.members)) {
      raw.members.forEach((m) => {
        if (m && m.id) {
          memberDirectory.set(String(m.id), {
            ...m,
            gender: normalizeGender(m.gender, m.name),
            verified: m.verified !== undefined ? Boolean(m.verified) : true,
            verificationMethod: m.verificationMethod || 'seed',
          });
        }
      });
    }
    if (raw?.credentials && typeof raw.credentials === 'object') {
      Object.entries(raw.credentials).forEach(([k, v]) => {
        if (v && v.salt && v.hash && memberDirectory.has(k)) {
          memberCredentials.set(k, v);
        }
      });
    }
    if (raw?.firebaseUidLinks && typeof raw.firebaseUidLinks === 'object') {
      Object.entries(raw.firebaseUidLinks).forEach(([k, v]) => {
        if (v && memberDirectory.has(String(v))) {
          firebaseUidLinks.set(k, String(v));
        }
      });
    }
  } catch (err) {
    console.warn('Warning: failed to load auth-store.json:', err.message);
  }
}

function saveAuthStore() {
  try {
    const payload = {
      members: Array.from(memberDirectory.values()),
      credentials: Object.fromEntries(memberCredentials.entries()),
      firebaseUidLinks: Object.fromEntries(firebaseUidLinks.entries()),
    };
    fs.writeFileSync(AUTH_STORE_FILE, JSON.stringify(payload, null, 2), 'utf8');
  } catch (err) {
    console.warn('Warning: failed to save auth-store.json:', err.message);
  }
}

loadAuthStore();

// --- Multi-Device Family State Relay (for cross-device sync across all auth modes) ---
const FAMILY_COLLECTIONS = [
  'members',
  'posts',
  'chats',
  'events',
  'statuses',
  'customGroups',
  'donations',
  'donationEntries',
];

let familyStateRelay = {
  initialized: false,
  version: 0,
  updatedAt: 0,
  deletedIds: {},
  members: [],
  posts: [],
  chats: [],
  events: [],
  statuses: [],
  customGroups: [],
  donations: [],
  donationEntries: [],
  settings: null,
  settingsUpdatedAtMs: 0,
};

function loadFamilyStateRelay() {
  try {
    if (!fs.existsSync(FAMILY_STATE_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(FAMILY_STATE_FILE, 'utf8'));
    if (raw && typeof raw === 'object') {
      familyStateRelay = {
        ...familyStateRelay,
        ...raw,
      };
    }
  } catch (err) {
    console.warn('Warning: failed to load family-state.json:', err.message);
  }
}

function saveFamilyStateRelay() {
  try {
    fs.writeFileSync(FAMILY_STATE_FILE, JSON.stringify(familyStateRelay), 'utf8');
  } catch (err) {
    console.warn('Warning: failed to save family-state.json:', err.message);
  }
}

loadFamilyStateRelay();

// Align gender and verification defaults between relay and auth directory on boot
(function reconcileRelayAndDirectory() {
  let authChanged = false;
  let relayChanged = false;
  if (Array.isArray(familyStateRelay.members)) {
    familyStateRelay.members.forEach((rm) => {
      if (!rm || !rm.id) return;
      const dir = memberDirectory.get(rm.id);
      const inferredGender = normalizeGender(rm.gender, rm.name);
      if (rm.gender !== inferredGender) {
        rm.gender = inferredGender;
        relayChanged = true;
      }
      if (dir && dir.gender !== inferredGender) {
        dir.gender = inferredGender;
        authChanged = true;
      }
      if (dir && rm.verified === undefined) {
        rm.verified = Boolean(dir.verified);
        rm.verificationMethod = dir.verificationMethod || (rm.verified ? 'seed' : 'pending');
        relayChanged = true;
      }
    });
  }
  if (authChanged) saveAuthStore();
  if (relayChanged) saveFamilyStateRelay();
})();

// --- Real-Time SSE Client Registry & Broadcast ---
const sseClients = new Set();

function broadcastFamilyStateEvent(eventName = 'state_update', extra = {}) {
  const payload = JSON.stringify({
    version: familyStateRelay.version || 0,
    updatedAt: familyStateRelay.updatedAt || Date.now(),
    initialized: Boolean(familyStateRelay.initialized),
    ...extra,
  });
  const frame = `event: ${eventName}\ndata: ${payload}\n\n`;
  for (const clientRes of sseClients) {
    try {
      clientRes.write(frame);
    } catch (err) {
      sseClients.delete(clientRes);
    }
  }
}

function updateMemberRelayPresence(memberId, online) {
  if (!memberId || !familyStateRelay.initialized || !Array.isArray(familyStateRelay.members)) return;
  const idx = familyStateRelay.members.findIndex((m) => m && m.id === memberId);
  if (idx === -1) return;
  const target = familyStateRelay.members[idx];
  if (target.isDeceased) return;
  const nextOnline = Boolean(online);
  if (Boolean(target.online) === nextOnline) return;
  const nowMs = Date.now();
  familyStateRelay.members[idx] = {
    ...target,
    online: nextOnline,
    updatedAtMs: nowMs,
  };
  familyStateRelay.version = (familyStateRelay.version || 0) + 1;
  familyStateRelay.updatedAt = nowMs;
  saveFamilyStateRelay();
  broadcastFamilyStateEvent('state_update', { reason: 'presence', memberId });
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, cred) {
  if (!cred || !cred.salt || !cred.hash) return false;
  const derived = crypto.scryptSync(String(password), cred.salt, 64);
  const stored = Buffer.from(cred.hash, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

function createServerSession({ memberId, authMethod, firebaseUid = null, email = null, phone = null, isAdmin = false }) {
  const token = crypto.randomBytes(32).toString('hex');
  const session = {
    token,
    memberId,
    authMethod,
    firebaseUid,
    email,
    phone,
    isAdmin,
    expiresAt: Date.now() + SESSION_TTL_MS,
  };
  activeSessions.set(token, session);
  return session;
}

async function verifyFirebaseIdToken(idToken) {
  if (!idToken || !firebaseConfig.apiKey) return null;
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) return null;
    const data = await resp.json();
    const user = Array.isArray(data?.users) ? data.users[0] : null;
    if (!user || !user.localId) return null;
    const providers = Array.isArray(user.providerUserInfo) ? user.providerUserInfo : [];
    const hasPhone = Boolean(user.phoneNumber) || providers.some((p) => p.providerId === 'phone');
    const hasGoogle = providers.some((p) => p.providerId === 'google.com');
    const cleanEmail = normalizeEmail(user.email);
    const isSynthetic = isSyntheticUsernameEmail(cleanEmail);
    return {
      uid: user.localId,
      email: cleanEmail,
      emailVerified: Boolean(user.emailVerified),
      isSyntheticUsername: isSynthetic,
      phone: normalizePhone(user.phoneNumber),
      displayName: String(user.displayName || '').trim(),
      authMethod: hasPhone ? 'phone' : hasGoogle ? 'google' : (isSynthetic ? 'password' : 'firebase'),
    };
  } catch (err) {
    console.error('Firebase token verification error:', err.message);
    return null;
  }
}

function resolveMemberForFirebaseUser(fbUser, preferredMemberId = '') {
  if (!fbUser) return null;

  const uidMapped = firebaseUidLinks.get(fbUser.uid);
  if (uidMapped && memberDirectory.has(uidMapped)) {
    const existing = memberDirectory.get(uidMapped);
    if (fbUser.email && fbUser.emailVerified && !existing.email) existing.email = fbUser.email;
    if (fbUser.phone && !existing.phone) existing.phone = fbUser.phone;
    return existing;
  }

  if (fbUser.email && fbUser.emailVerified) {
    for (const m of memberDirectory.values()) {
      if (m.email && m.email === fbUser.email) {
        firebaseUidLinks.set(fbUser.uid, m.id);
        return m;
      }
    }
  }

  if (fbUser.phone) {
    for (const m of memberDirectory.values()) {
      if (m.phone && m.phone === fbUser.phone) {
        firebaseUidLinks.set(fbUser.uid, m.id);
        return m;
      }
    }
  }

  if (preferredMemberId && memberDirectory.has(preferredMemberId)) {
    const target = memberDirectory.get(preferredMemberId);
    const emailConflict = fbUser.email && target.email && target.email !== fbUser.email;
    const phoneConflict = fbUser.phone && target.phone && target.phone !== fbUser.phone;
    if (!emailConflict && !phoneConflict) {
      if (fbUser.email && fbUser.emailVerified) target.email = fbUser.email;
      if (fbUser.phone) target.phone = fbUser.phone;
      firebaseUidLinks.set(fbUser.uid, target.id);
      return target;
    }
  }

  // Admin email defaults to first unlinked leader/member or m3 if no conflict
  if (fbUser.email && fbUser.emailVerified && fbUser.email === ADMIN_EMAIL) {
    const defaultAdminTarget = memberDirectory.get('m3') || Array.from(memberDirectory.values())[0];
    if (defaultAdminTarget && !defaultAdminTarget.email) {
      defaultAdminTarget.email = fbUser.email;
      firebaseUidLinks.set(fbUser.uid, defaultAdminTarget.id);
      return defaultAdminTarget;
    }
  }

  // Create a dedicated new member for brand-new Google/Phone OTP users (never overwrite Eyang m1)
  const newId = 'm_' + fbUser.uid.slice(0, 12).replace(/[^a-zA-Z0-9_-]/g, '');
  const displayName = fbUser.displayName || (fbUser.email ? fbUser.email.split('@')[0] : fbUser.phone) || 'Anggota Baru';
  const baseUsername = normalizeUsername(displayName) || 'user_' + fbUser.uid.slice(0, 6);
  const gender = normalizeGender('', displayName);
  const newMember = {
    id: newId,
    name: displayName.slice(0, 100),
    username: baseUsername.slice(0, 64),
    gender,
    email: fbUser.emailVerified ? fbUser.email : '',
    phone: fbUser.phone || '',
    verified: Boolean(fbUser.emailVerified || fbUser.phone),
    verificationMethod: fbUser.authMethod || 'firebase',
  };
  memberDirectory.set(newId, newMember);
  firebaseUidLinks.set(fbUser.uid, newId);
  saveAuthStore();

  // Also ensure the new member exists in the multi-device family state relay
  if (familyStateRelay.initialized && !familyStateRelay.members.some((x) => x.id === newId)) {
    const bg = gender === 'Perempuan' ? 'ffd5dc' : 'b6e3f4';
    familyStateRelay.members.push({
      id: newId,
      name: newMember.name,
      username: newMember.username,
      gender,
      gen: 2,
      role: 'Anggota Keluarga',
      city: 'Indonesia',
      birthDate: '',
      isDeceased: false,
      deceasedTitle: '',
      deathDate: '',
      relationType: 'child',
      relatedId: familyStateRelay.members[0]?.id || 'm1',
      verified: newMember.verified,
      verificationMethod: newMember.verificationMethod,
      avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(newMember.name)}&backgroundColor=${bg}`,
      online: true,
      updatedAtMs: Date.now(),
    });
    familyStateRelay.version = (familyStateRelay.version || 0) + 1;
    familyStateRelay.updatedAt = Date.now();
    saveFamilyStateRelay();
    broadcastFamilyStateEvent('state_update', { reason: 'firebase_new_member', memberId: newId });
  }
  return newMember;
}

async function authenticateRequest(req) {
  const authHeader = String(req.headers.authorization || '');
  let token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token && req.path === '/api/family-state/stream' && req.query && req.query.token) {
    token = String(req.query.token).trim();
  }
  if (!token) return null;

  const existingSession = activeSessions.get(token);
  if (existingSession) {
    if (existingSession.expiresAt < Date.now()) {
      activeSessions.delete(token);
      return null;
    }
    return existingSession;
  }

  // Try Firebase ID token fallback
  const fbUser = await verifyFirebaseIdToken(token);
  if (!fbUser) return null;
  const canUseSynthetic = Boolean(fbUser.isSyntheticUsername && firebaseUidLinks.has(fbUser.uid));
  if (!fbUser.emailVerified && !fbUser.phone && !canUseSynthetic) return null;
  const linked = resolveMemberForFirebaseUser(fbUser);
  const isAdmin = Boolean(fbUser.emailVerified && fbUser.email === ADMIN_EMAIL);
  return {
    token: null,
    memberId: linked ? linked.id : null,
    authMethod: fbUser.authMethod,
    firebaseUid: fbUser.uid,
    email: fbUser.email,
    phone: fbUser.phone,
    isAdmin,
  };
}

function findMemberByIdentifier(identifier) {
  const raw = String(identifier || '').trim();
  if (!raw) return null;
  if (memberDirectory.has(raw)) return memberDirectory.get(raw);

  const lower = raw.toLowerCase();
  const uname = normalizeUsername(raw);
  const email = normalizeEmail(raw);
  const phone = normalizePhone(raw);

  for (const m of memberDirectory.values()) {
    if (m.username && m.username.toLowerCase() === uname) return m;
    if (m.name && m.name.toLowerCase() === lower) return m;
    if (email && m.email && m.email === email) return m;
    if (phone && m.phone && m.phone === phone) return m;
  }
  return null;
}

// --- Public Firebase Web Config ---
app.get('/api/firebase-config', (req, res) => {
  res.json({
    projectId: firebaseConfig.projectId || '',
    appId: firebaseConfig.appId || '',
    apiKey: firebaseConfig.apiKey || '',
    authDomain: firebaseConfig.authDomain || '',
    firestoreDatabaseId: firebaseConfig.firestoreDatabaseId || '',
    storageBucket: firebaseConfig.storageBucket || '',
    messagingSenderId: firebaseConfig.messagingSenderId || '',
    oAuthClientId: firebaseConfig.oAuthClientId || '',
  });
});

// --- Safe Non-PII Auth Directory (never exposes email/phone strings or password hashes) ---
app.get('/api/auth/directory', (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const members = Array.from(memberDirectory.values()).map((m) => ({
    id: m.id,
    name: m.name,
    username: m.username,
    gender: normalizeGender(m.gender, m.name),
    hasPassword: memberCredentials.has(m.id),
    hasEmail: Boolean(m.email),
    hasPhone: Boolean(m.phone),
    verified: m.verified !== undefined ? Boolean(m.verified) : true,
    verificationMethod: m.verificationMethod || 'seed',
  }));
  res.json({ members });
});

// --- Current Authenticated Session Status ---
app.get('/api/auth/me', async (req, res) => {
  const session = await authenticateRequest(req);
  if (!session) {
    return res.status(401).json({ authenticated: false });
  }
  const member = session.memberId ? memberDirectory.get(session.memberId) : null;
  res.json({
    authenticated: true,
    memberId: session.memberId,
    name: member?.name || '',
    username: member?.username || '',
    gender: member ? normalizeGender(member.gender, member.name) : 'Laki-laki',
    hasPassword: session.memberId ? memberCredentials.has(session.memberId) : false,
    authMethod: session.authMethod,
    isAdmin: Boolean(session.isAdmin),
    verified: member ? (member.verified !== undefined ? Boolean(member.verified) : true) : true,
    verificationMethod: member?.verificationMethod || session.authMethod || 'seed',
    email: session.email || (member?.email || ''),
    phone: session.phone || (member?.phone || ''),
  });
});

// --- New User Signup (Regular Username, Email, or Phone + Password + Gender) ---
app.post('/api/auth/signup', (req, res) => {
  const validation = validateSignupInput(req.body || {}, Array.from(memberDirectory.values()));
  if (!validation.ok) {
    return res.status(validation.status || 400).json({
      error: validation.error,
      message: validation.message,
    });
  }

  const data = validation.data;
  const newId = 'm_' + crypto.randomBytes(5).toString('hex');
  const nowMs = Date.now();
  const bg = data.gender === 'Perempuan' ? 'ffd5dc' : 'b6e3f4';
  const avatar = `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(data.name)}&backgroundColor=${bg}`;

  // Compute approximate generation from relation
  let computedGen = 2;
  const relatedInRelay = data.relatedId ? (familyStateRelay.members || []).find((x) => x.id === data.relatedId) : null;
  if (data.relationType === 'root') {
    computedGen = 1;
  } else if (relatedInRelay) {
    if (data.relationType === 'child') computedGen = (Number(relatedInRelay.gen) || 1) + 1;
    else if (data.relationType === 'parent') computedGen = Math.max(1, (Number(relatedInRelay.gen) || 2) - 1);
    else computedGen = Number(relatedInRelay.gen) || 2;
  }

  const isSelfAdmin = Boolean(data.email && data.email === ADMIN_EMAIL);
  const dirEntry = {
    id: newId,
    name: data.name,
    username: data.username,
    gender: data.gender,
    email: data.email,
    phone: data.phone,
    verified: isSelfAdmin,
    verificationMethod: isSelfAdmin ? 'admin' : 'pending_verification',
  };
  memberDirectory.set(newId, dirEntry);

  const { salt, hash } = hashPassword(data.password);
  memberCredentials.set(newId, { salt, hash, updatedAt: nowMs });
  saveAuthStore();

  const fullMember = {
    id: newId,
    name: data.name,
    username: data.username,
    gender: data.gender,
    gen: computedGen,
    role: data.role,
    city: data.city,
    birthDate: data.birthDate,
    isDeceased: false,
    deceasedTitle: '',
    deathDate: '',
    relationType: data.relationType,
    relatedId: data.relatedId,
    branchName: data.branchName || '',
    verified: dirEntry.verified,
    verificationMethod: dirEntry.verificationMethod,
    avatar,
    online: true,
    updatedAtMs: nowMs,
  };

  if (!Array.isArray(familyStateRelay.members)) familyStateRelay.members = [];
  familyStateRelay.members.push(fullMember);
  familyStateRelay.version = (familyStateRelay.version || 0) + 1;
  familyStateRelay.updatedAt = nowMs;
  saveFamilyStateRelay();
  broadcastFamilyStateEvent('state_update', { reason: 'signup', memberId: newId });

  const session = createServerSession({
    memberId: newId,
    authMethod: 'password',
    email: data.email || null,
    phone: data.phone || null,
    isAdmin: isSelfAdmin,
  });

  res.status(201).json({
    token: session.token,
    memberId: newId,
    name: dirEntry.name,
    username: dirEntry.username,
    gender: dirEntry.gender,
    email: dirEntry.email,
    phone: dirEntry.phone,
    authMethod: 'password',
    isAdmin: isSelfAdmin,
    verified: dirEntry.verified,
    verificationMethod: dirEntry.verificationMethod,
    hasPassword: true,
    member: fullMember,
  });
});

// --- Username / Email / Phone + Password Login ---
app.post('/api/auth/login', (req, res) => {
  const { identifier, password } = req.body || {};
  const member = findMemberByIdentifier(identifier);
  if (!member) {
    return res.status(401).json({
      error: 'INVALID_CREDENTIALS',
      message: 'Username, email, nomor HP, atau password salah.',
    });
  }

  const cred = memberCredentials.get(member.id);
  if (!cred) {
    return res.status(403).json({
      error: 'PASSWORD_NOT_SET',
      needsSetup: true,
      memberId: member.id,
      name: member.name,
      username: member.username,
      message: `Akun ${member.name} (@${member.username}) belum memiliki password. Silakan buat password baru terlebih dahulu.`,
    });
  }

  if (!password || !verifyPassword(password, cred)) {
    return res.status(401).json({
      error: 'INVALID_CREDENTIALS',
      message: 'Username, email, nomor HP, atau password salah.',
    });
  }

  const isAdmin = Boolean(member.email && member.email === ADMIN_EMAIL);
  const session = createServerSession({
    memberId: member.id,
    authMethod: 'password',
    email: member.email || null,
    phone: member.phone || null,
    isAdmin,
  });
  updateMemberRelayPresence(member.id, true);

  res.json({
    token: session.token,
    memberId: member.id,
    name: member.name,
    username: member.username,
    gender: normalizeGender(member.gender, member.name),
    email: member.email || '',
    phone: member.phone || '',
    authMethod: 'password',
    isAdmin,
    hasPassword: true,
  });
});

// --- First-time Initial Password Setup (only allowed if member has no password yet) ---
app.post('/api/auth/set-initial-password', (req, res) => {
  const { memberId, identifier, newPassword } = req.body || {};
  const member = memberId ? memberDirectory.get(String(memberId)) : findMemberByIdentifier(identifier);
  if (!member) {
    return res.status(404).json({ error: 'MEMBER_NOT_FOUND', message: 'Anggota tidak ditemukan.' });
  }

  if (memberCredentials.has(member.id)) {
    return res.status(409).json({
      error: 'PASSWORD_ALREADY_SET',
      message: 'Akun ini sudah memiliki password. Silakan masuk menggunakan password Anda.',
    });
  }

  const pwd = String(newPassword || '');
  if (pwd.length < 6 || pwd.length > 128) {
    return res.status(400).json({
      error: 'WEAK_PASSWORD',
      message: 'Password harus terdiri dari 6 sampai 128 karakter.',
    });
  }

  const { salt, hash } = hashPassword(pwd);
  memberCredentials.set(member.id, { salt, hash, updatedAt: Date.now() });
  saveAuthStore();

  const isAdmin = Boolean(member.email && member.email === ADMIN_EMAIL);
  const session = createServerSession({
    memberId: member.id,
    authMethod: 'password',
    isAdmin,
  });
  updateMemberRelayPresence(member.id, true);

  res.json({
    token: session.token,
    memberId: member.id,
    name: member.name,
    username: member.username,
    gender: normalizeGender(member.gender, member.name),
    email: member.email || '',
    phone: member.phone || '',
    authMethod: 'password',
    isAdmin,
    hasPassword: true,
  });
});

// --- Per-User Password Change / Reset (Authenticated) ---
app.post('/api/auth/change-password', async (req, res) => {
  const session = await authenticateRequest(req);
  if (!session) {
    return res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'Silakan login terlebih dahulu sebelum mengganti password.',
    });
  }

  const { targetMemberId, currentPassword, newPassword } = req.body || {};
  const targetId = String(targetMemberId || session.memberId || '').trim();
  const targetMember = memberDirectory.get(targetId);
  if (!targetMember) {
    return res.status(404).json({ error: 'MEMBER_NOT_FOUND', message: 'User target tidak ditemukan.' });
  }

  const pwd = String(newPassword || '');
  if (pwd.length < 6 || pwd.length > 128) {
    return res.status(400).json({
      error: 'WEAK_PASSWORD',
      message: 'Password baru harus minimal 6 karakter.',
    });
  }

  const isSelf = session.memberId === targetId;
  const existingCred = memberCredentials.get(targetId);

  if (!isSelf && !session.isAdmin) {
    return res.status(403).json({
      error: 'FORBIDDEN',
      message: 'Hanya Super Admin yang dapat mengubah password anggota lain.',
    });
  } else if (isSelf && existingCred) {
    // Self change: require currentPassword unless verified Google/Phone owner explicitly resets without password
    const verifiedProviderReset = (session.authMethod === 'google' || session.authMethod === 'phone') && !currentPassword;
    if (!verifiedProviderReset) {
      if (!currentPassword || !verifyPassword(currentPassword, existingCred)) {
        return res.status(403).json({
          error: 'INVALID_CURRENT_PASSWORD',
          message: 'Password saat ini tidak cocok.',
        });
      }
    }
  }

  const { salt, hash } = hashPassword(pwd);
  memberCredentials.set(targetId, { salt, hash, updatedAt: Date.now() });
  saveAuthStore();

  res.json({
    ok: true,
    memberId: targetId,
    name: targetMember.name,
    hasPassword: true,
    message: `Password untuk ${targetMember.name} berhasil diperbarui.`,
  });
});

// --- Firebase Google / Phone OTP / Linked Cloud Session Exchange ---
app.post('/api/auth/firebase-session', async (req, res) => {
  const { idToken, preferredMemberId } = req.body || {};
  const fbUser = await verifyFirebaseIdToken(idToken);
  if (!fbUser) {
    return res.status(401).json({
      error: 'INVALID_FIREBASE_TOKEN',
      message: 'Token Firebase tidak valid atau kedaluwarsa.',
    });
  }

  const authHeader = String(req.headers.authorization || '');
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const bearerSess = bearerToken ? activeSessions.get(bearerToken) : null;
  const hasValidBearer = Boolean(bearerSess && bearerSess.expiresAt > Date.now());
  const isAlreadyLinkedSynthetic = Boolean(fbUser.isSyntheticUsername && firebaseUidLinks.has(fbUser.uid));

  if (!fbUser.emailVerified && !fbUser.phone && !isAlreadyLinkedSynthetic && !(fbUser.isSyntheticUsername && hasValidBearer)) {
    return res.status(403).json({
      error: 'UNVERIFIED_ACCOUNT',
      message: 'Akun Google harus terverifikasi atau gunakan OTP nomor HP.',
    });
  }

  let linkedMember = null;
  if (fbUser.isSyntheticUsername && hasValidBearer && memberDirectory.has(bearerSess.memberId)) {
    const target = memberDirectory.get(bearerSess.memberId);
    if (target && target.email !== ADMIN_EMAIL) {
      firebaseUidLinks.set(fbUser.uid, target.id);
      linkedMember = target;
    }
  }
  if (!linkedMember) {
    linkedMember = resolveMemberForFirebaseUser(fbUser, String(preferredMemberId || '').trim());
  }
  saveAuthStore();
  const isAdmin = Boolean(fbUser.emailVerified && fbUser.email === ADMIN_EMAIL);

  const session = createServerSession({
    memberId: linkedMember.id,
    authMethod: fbUser.authMethod,
    firebaseUid: fbUser.uid,
    email: (fbUser.isSyntheticUsername ? '' : fbUser.email) || linkedMember.email || null,
    phone: fbUser.phone || linkedMember.phone || null,
    isAdmin,
  });
  updateMemberRelayPresence(linkedMember.id, true);

  res.json({
    token: session.token,
    memberId: linkedMember.id,
    name: linkedMember.name,
    username: linkedMember.username,
    gender: normalizeGender(linkedMember.gender, linkedMember.name),
    authMethod: fbUser.authMethod,
    isAdmin,
    email: session.email || '',
    phone: session.phone || '',
    hasPassword: memberCredentials.has(linkedMember.id),
  });
});

// --- Sync Member Directory Metadata (Name, Username, Private Email/Phone Links) ---
app.post('/api/auth/sync-member', async (req, res) => {
  const session = await authenticateRequest(req);
  if (!session) {
    return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Sesi login diperlukan.' });
  }

  const { id, name, username, gender, email, phone, isNew, verified } = req.body || {};
  const memberId = String(id || '').trim();
  if (!memberId || !/^[a-zA-Z0-9_-]{1,128}$/.test(memberId)) {
    return res.status(400).json({ error: 'INVALID_ID', message: 'ID anggota tidak valid.' });
  }

  const existing = memberDirectory.get(memberId);
  if (!session.isAdmin && (isNew || !existing || session.memberId !== memberId)) {
    return res.status(403).json({
      error: 'FORBIDDEN',
      message: 'Hanya Super Admin yang dapat menambah atau mengubah data anggota lain.',
    });
  }

  const cleanName = String(name || '').trim().slice(0, 100);
  if (!cleanName) {
    return res.status(400).json({ error: 'INVALID_NAME', message: 'Nama lengkap wajib diisi.' });
  }

  const cleanUsername = normalizeUsername(username || cleanName) || memberId.toLowerCase();
  const cleanGender = gender !== undefined ? normalizeGender(gender, cleanName) : undefined;
  const cleanEmail = email !== undefined ? normalizeEmail(email) : undefined;
  const cleanPhone = phone !== undefined ? normalizePhone(phone) : undefined;

  const fakeCheck = isLikelyFakeAccount({
    name: cleanName,
    username: cleanUsername,
    email: cleanEmail || '',
    phone: cleanPhone || '',
  });
  if (fakeCheck.fake) {
    return res.status(400).json({ error: 'SUSPECTED_FAKE_ACCOUNT', message: fakeCheck.reason });
  }

  if (existing && !isNew) {
    existing.name = cleanName;
    if (cleanUsername) existing.username = cleanUsername;
    if (cleanGender) existing.gender = cleanGender;
    if (cleanEmail !== undefined) existing.email = cleanEmail;
    if (cleanPhone !== undefined) existing.phone = cleanPhone;
    if (session.isAdmin && typeof verified === 'boolean') {
      existing.verified = verified;
      existing.verificationMethod = verified ? 'admin' : 'pending_verification';
    }
  } else {
    memberDirectory.set(memberId, {
      id: memberId,
      name: cleanName,
      username: cleanUsername,
      gender: cleanGender || normalizeGender('', cleanName),
      email: cleanEmail || '',
      phone: cleanPhone || '',
      verified: session.isAdmin ? (verified !== undefined ? Boolean(verified) : true) : false,
      verificationMethod: session.isAdmin ? 'admin' : 'pending_verification',
    });
  }

  const saved = memberDirectory.get(memberId);
  saveAuthStore();

  // Keep familyStateRelay.members synced immediately on profile/member metadata changes
  if (familyStateRelay.initialized && Array.isArray(familyStateRelay.members)) {
    const relayIdx = familyStateRelay.members.findIndex((m) => m && m.id === memberId);
    if (relayIdx !== -1) {
      const prev = familyStateRelay.members[relayIdx];
      const nextGender = normalizeGender(saved.gender, saved.name);
      if (
        prev.name !== saved.name ||
        prev.username !== saved.username ||
        prev.gender !== nextGender ||
        Boolean(prev.verified) !== Boolean(saved.verified)
      ) {
        const nowMs = Date.now();
        familyStateRelay.members[relayIdx] = {
          ...prev,
          name: saved.name,
          username: saved.username,
          gender: nextGender,
          verified: Boolean(saved.verified),
          verificationMethod: saved.verificationMethod || 'admin',
          updatedAtMs: nowMs,
        };
        familyStateRelay.version = (familyStateRelay.version || 0) + 1;
        familyStateRelay.updatedAt = nowMs;
        saveFamilyStateRelay();
        broadcastFamilyStateEvent('state_update', { reason: 'member_meta_sync', memberId });
      }
    }
  }

  res.json({
    ok: true,
    member: {
      id: saved.id,
      name: saved.name,
      username: saved.username,
      gender: normalizeGender(saved.gender, saved.name),
      hasPassword: memberCredentials.has(saved.id),
      hasEmail: Boolean(saved.email),
      hasPhone: Boolean(saved.phone),
      verified: Boolean(saved.verified),
      verificationMethod: saved.verificationMethod || 'admin',
    },
  });
});

// --- Super Admin: Verify or Unverify a Member ---
app.post('/api/auth/verify-member', async (req, res) => {
  const session = await authenticateRequest(req);
  if (!session) return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Sesi login diperlukan.' });
  if (!session.isAdmin) {
    return res.status(403).json({ error: 'FORBIDDEN', message: 'Hanya Super Admin yang dapat memverifikasi akun.' });
  }
  const memberId = String(req.body?.memberId || '').trim();
  const nextVerified = req.body?.verified !== undefined ? Boolean(req.body.verified) : true;
  const dir = memberDirectory.get(memberId);
  if (!dir) {
    return res.status(404).json({ error: 'MEMBER_NOT_FOUND', message: 'Anggota tidak ditemukan.' });
  }
  if (!nextVerified && dir.email === ADMIN_EMAIL) {
    return res.status(400).json({ error: 'CANNOT_UNVERIFY_ADMIN', message: 'Super Admin tidak dapat dinonaktifkan.' });
  }
  dir.verified = nextVerified;
  dir.verificationMethod = nextVerified ? 'admin' : 'pending_verification';
  saveAuthStore();

  const nowMs = Date.now();
  if (Array.isArray(familyStateRelay.members)) {
    const idx = familyStateRelay.members.findIndex((m) => m && m.id === memberId);
    if (idx !== -1) {
      familyStateRelay.members[idx] = {
        ...familyStateRelay.members[idx],
        verified: nextVerified,
        verificationMethod: dir.verificationMethod,
        updatedAtMs: nowMs,
      };
      familyStateRelay.version = (familyStateRelay.version || 0) + 1;
      familyStateRelay.updatedAt = nowMs;
      saveFamilyStateRelay();
      broadcastFamilyStateEvent('state_update', { reason: 'verify_member', memberId });
    }
  }
  res.json({ ok: true, memberId, verified: nextVerified });
});

// --- Super Admin: Delete a Member Across Auth & Relay ---
app.post('/api/auth/delete-member', async (req, res) => {
  const session = await authenticateRequest(req);
  if (!session) return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Sesi login diperlukan.' });
  if (!session.isAdmin) {
    return res.status(403).json({ error: 'FORBIDDEN', message: 'Hanya Super Admin yang dapat menghapus anggota.' });
  }
  const memberId = String(req.body?.memberId || '').trim();
  if (!memberId) return res.status(400).json({ error: 'INVALID_ID', message: 'ID anggota tidak valid.' });
  if (memberId === session.memberId) {
    return res.status(400).json({ error: 'CANNOT_DELETE_SELF', message: 'Super Admin tidak dapat menghapus akun sendiri.' });
  }
  memberDirectory.delete(memberId);
  memberCredentials.delete(memberId);
  for (const [uid, linkedId] of firebaseUidLinks.entries()) {
    if (linkedId === memberId) firebaseUidLinks.delete(uid);
  }
  saveAuthStore();

  const nowMs = Date.now();
  if (!familyStateRelay.deletedIds.members) familyStateRelay.deletedIds.members = {};
  familyStateRelay.deletedIds.members[memberId] = nowMs;
  familyStateRelay.members = (familyStateRelay.members || []).filter((m) => m && m.id !== memberId);
  familyStateRelay.version = (familyStateRelay.version || 0) + 1;
  familyStateRelay.updatedAt = nowMs;
  saveFamilyStateRelay();
  broadcastFamilyStateEvent('state_update', { reason: 'delete_member', memberId });
  res.json({ ok: true, memberId });
});

// --- Super Admin: Remove Unverified / Suspected Fake Accounts ---
app.post('/api/auth/prune-unverified', async (req, res) => {
  const session = await authenticateRequest(req);
  if (!session) return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Sesi login diperlukan.' });
  if (!session.isAdmin) {
    return res.status(403).json({ error: 'FORBIDDEN', message: 'Hanya Super Admin yang dapat membersihkan akun belum terverifikasi.' });
  }
  const removedIds = [];
  const nowMs = Date.now();
  for (const [id, m] of Array.from(memberDirectory.entries())) {
    if (id === session.memberId || m.email === ADMIN_EMAIL) continue;
    const isFake = isLikelyFakeAccount(m).fake;
    if (!m.verified || isFake) {
      removedIds.push(id);
      memberDirectory.delete(id);
      memberCredentials.delete(id);
      for (const [uid, linkedId] of firebaseUidLinks.entries()) {
        if (linkedId === id) firebaseUidLinks.delete(uid);
      }
      if (!familyStateRelay.deletedIds.members) familyStateRelay.deletedIds.members = {};
      familyStateRelay.deletedIds.members[id] = nowMs;
    }
  }
  if (removedIds.length > 0) {
    const removeSet = new Set(removedIds);
    familyStateRelay.members = (familyStateRelay.members || []).filter((m) => m && !removeSet.has(m.id));
    familyStateRelay.version = (familyStateRelay.version || 0) + 1;
    familyStateRelay.updatedAt = nowMs;
    saveAuthStore();
    saveFamilyStateRelay();
    broadcastFamilyStateEvent('state_update', { reason: 'prune_unverified', removedIds });
  }
  res.json({ ok: true, removedCount: removedIds.length, removedIds });
});

// --- Bulk Sync Member Directory Names/Usernames/Gender from Cloud (Super Admin Only) ---
app.post('/api/auth/bulk-sync-members', async (req, res) => {
  const session = await authenticateRequest(req);
  if (!session) {
    return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Sesi login diperlukan.' });
  }
  if (!session.isAdmin) {
    return res.status(403).json({ error: 'FORBIDDEN', message: 'Hanya Super Admin yang dapat melakukan sinkronisasi massal anggota.' });
  }
  const list = Array.isArray(req.body?.members) ? req.body.members : [];
  let changed = false;
  list.forEach((item) => {
    const id = String(item?.id || '').trim();
    const name = String(item?.name || '').trim().slice(0, 100);
    if (!id || !name || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return;
    if (isLikelyFakeAccount({ name, username: item?.username || '' }).fake) return;
    const uname = normalizeUsername(item?.username || name) || id.toLowerCase();
    const genderVal = item?.gender ? normalizeGender(item.gender, name) : '';
    const existing = memberDirectory.get(id);
    if (!existing) {
      memberDirectory.set(id, {
        id,
        name,
        username: uname,
        gender: genderVal || normalizeGender('', name),
        email: '',
        phone: '',
        verified: Boolean(item?.verified),
        verificationMethod: item?.verificationMethod || 'admin',
      });
      changed = true;
    } else if (existing.name !== name || (!existing.username && uname) || (genderVal && existing.gender !== genderVal)) {
      existing.name = name;
      if (uname) existing.username = uname;
      if (genderVal) existing.gender = genderVal;
      changed = true;
    }
  });
  if (changed) saveAuthStore();
  res.json({ ok: true });
});

// --- Multi-Device Family State Sync Endpoints ---
function extractItemTimestampMs(item) {
  if (!item || typeof item !== 'object') return 0;
  if (typeof item.updatedAtMs === 'number') return item.updatedAtMs;
  if (typeof item.createdAtMs === 'number') return item.createdAtMs;
  if (typeof item.createdAt === 'number') return item.createdAt;
  return 0;
}

function normalizeReadByList(arr, fallbackSenderId) {
  const out = [];
  const seen = new Set();
  if (fallbackSenderId) {
    const s = String(fallbackSenderId).trim().slice(0, 128);
    if (s && !seen.has(s)) {
      seen.add(s);
      out.push(s);
    }
  }
  (Array.isArray(arr) ? arr : []).forEach((v) => {
    if (typeof v !== 'string') return;
    const s = v.trim().slice(0, 128);
    if (s && !seen.has(s) && out.length < 200) {
      seen.add(s);
      out.push(s);
    }
  });
  return out;
}

function mergeCollectionItems(existingList, incomingList, deletedMap, colName = '') {
  const map = new Map();
  (existingList || []).forEach((item) => {
    if (item && item.id && !deletedMap[item.id]) {
      map.set(String(item.id), item);
    }
  });
  let changed = false;
  (incomingList || []).forEach((item) => {
    if (!item || !item.id) return;
    const id = String(item.id);
    const delAt = deletedMap[id] || 0;
    const inTs = extractItemTimestampMs(item);
    if (delAt && inTs <= delAt) return;
    const prev = map.get(id);
    if (!prev) {
      if (colName === 'chats') {
        const nextChat = {
          ...item,
          readBy: normalizeReadByList(item.readBy, item.senderId),
        };
        map.set(id, nextChat);
      } else {
        map.set(id, item);
      }
      changed = true;
    } else {
      const prevTs = extractItemTimestampMs(prev);
      if (colName === 'chats') {
        const prevReadBy = normalizeReadByList(prev.readBy, prev.senderId);
        const inReadBy = normalizeReadByList(item.readBy, item.senderId);
        const unionReadBy = normalizeReadByList([...prevReadBy, ...inReadBy], prev.senderId || item.senderId);
        const readByExpanded = unionReadBy.length !== prevReadBy.length || unionReadBy.some((idVal, idx) => prevReadBy[idx] !== idVal);
        const base = inTs >= prevTs ? { ...prev, ...item } : { ...prev };
        base.readBy = unionReadBy;
        if (readByExpanded && !(typeof base.updatedAtMs === 'number' && base.updatedAtMs > prevTs)) {
          base.updatedAtMs = Math.max(prevTs, inTs, Date.now());
        }
        if (readByExpanded || (inTs >= prevTs && JSON.stringify(prev) !== JSON.stringify(base))) {
          map.set(id, base);
          changed = true;
        }
      } else if (inTs >= prevTs && JSON.stringify(prev) !== JSON.stringify(item)) {
        map.set(id, item);
        changed = true;
      }
    }
  });
  return { merged: Array.from(map.values()), changed };
}

app.get('/api/family-state/stream', async (req, res) => {
  const session = await authenticateRequest(req);
  if (!session) {
    return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Sesi login diperlukan.' });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  sseClients.add(res);
  res.write(
    `event: connected\ndata: ${JSON.stringify({
      version: familyStateRelay.version || 0,
      updatedAt: familyStateRelay.updatedAt || 0,
      initialized: Boolean(familyStateRelay.initialized),
      memberId: session.memberId || null,
    })}\n\n`
  );

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch (err) {
      clearInterval(heartbeat);
      sseClients.delete(res);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    sseClients.delete(res);
  });
});

app.get('/api/family-state', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const session = await authenticateRequest(req);
  if (!session) {
    return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Sesi login diperlukan.' });
  }
  const sinceVersion = Number(req.query.sinceVersion || 0);
  if (sinceVersion > 0 && sinceVersion === familyStateRelay.version) {
    return res.json({ unchanged: true, version: familyStateRelay.version, initialized: familyStateRelay.initialized });
  }
  res.json({
    unchanged: false,
    initialized: familyStateRelay.initialized,
    version: familyStateRelay.version,
    updatedAt: familyStateRelay.updatedAt,
    deletedIds: familyStateRelay.deletedIds || {},
    members: familyStateRelay.members || [],
    posts: familyStateRelay.posts || [],
    chats: familyStateRelay.chats || [],
    events: familyStateRelay.events || [],
    statuses: familyStateRelay.statuses || [],
    customGroups: familyStateRelay.customGroups || [],
    donations: familyStateRelay.donations || [],
    donationEntries: familyStateRelay.donationEntries || [],
    settings: familyStateRelay.settings || null,
    settingsUpdatedAtMs: familyStateRelay.settingsUpdatedAtMs || 0,
  });
});

app.post('/api/family-state', async (req, res) => {
  const session = await authenticateRequest(req);
  if (!session) {
    return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Sesi login diperlukan.' });
  }

  const body = req.body || {};

  // Strict Super Admin RBAC checks before mutating any state
  if (!session.isAdmin) {
    if (Array.isArray(body.deletions) && body.deletions.some((d) => String(d?.collection || '') === 'members')) {
      return res.status(403).json({
        error: 'FORBIDDEN',
        message: 'Hanya Super Admin yang dapat menghapus anggota keluarga.',
      });
    }
    if (body.settings && typeof body.settings === 'object') {
      return res.status(403).json({
        error: 'FORBIDDEN',
        message: 'Hanya Super Admin yang dapat mengubah pengaturan menu aplikasi.',
      });
    }
    if (Array.isArray(body.members) && body.members.some((m) => m && m.id !== session.memberId)) {
      return res.status(403).json({
        error: 'FORBIDDEN',
        message: 'Hanya Super Admin yang dapat menambah atau mengubah data anggota lain.',
      });
    }
  }

  let changed = !familyStateRelay.initialized;
  familyStateRelay.initialized = true;

  if (Array.isArray(body.deletions)) {
    body.deletions.forEach((del) => {
      const col = String(del?.collection || '');
      const id = String(del?.id || '');
      const ts = Number(del?.deletedAtMs || Date.now());
      if (!FAMILY_COLLECTIONS.includes(col) || !id) return;
      if (!familyStateRelay.deletedIds[col]) familyStateRelay.deletedIds[col] = {};
      familyStateRelay.deletedIds[col][id] = Math.max(familyStateRelay.deletedIds[col][id] || 0, ts);
      const beforeLen = (familyStateRelay[col] || []).length;
      familyStateRelay[col] = (familyStateRelay[col] || []).filter((x) => x.id !== id);
      if (familyStateRelay[col].length !== beforeLen) changed = true;
      if (col === 'members') {
        memberDirectory.delete(id);
        memberCredentials.delete(id);
        saveAuthStore();
      }
      changed = true;
    });
  }

  FAMILY_COLLECTIONS.forEach((col) => {
    if (!Array.isArray(body[col])) return;
    let incomingCol = body[col];
    if (col === 'members' && !session.isAdmin) {
      // Prevent privilege/verification/tree-relation tampering on own profile sync
      incomingCol = incomingCol.map((m) => {
        const dir = memberDirectory.get(m.id);
        const existingRelay = (familyStateRelay.members || []).find((x) => x && x.id === m.id);
        return {
          ...m,
          relationType: existingRelay ? existingRelay.relationType : (m.relationType || 'child'),
          relatedId: existingRelay ? existingRelay.relatedId : (m.relatedId || null),
          branchName: existingRelay ? (existingRelay.branchName || '') : (m.branchName || ''),
          gen: existingRelay ? (existingRelay.gen || m.gen || 2) : (m.gen || 2),
          verified: dir ? Boolean(dir.verified) : false,
          verificationMethod: dir ? (dir.verificationMethod || 'pending_verification') : 'pending_verification',
        };
      });
    }
    const delMap = (familyStateRelay.deletedIds && familyStateRelay.deletedIds[col]) || {};
    const { merged, changed: colChanged } = mergeCollectionItems(familyStateRelay[col], incomingCol, delMap, col);
    if (colChanged) {
      familyStateRelay[col] = merged;
      changed = true;
    }
    if (col === 'members') {
      let authChanged = false;
      merged.forEach((m) => {
        if (!m || !m.id || !m.name) return;
        const explicitUname = m.username ? normalizeUsername(m.username) : '';
        const uname = explicitUname || normalizeUsername(m.name) || String(m.id).toLowerCase();
        const genderVal = m.gender ? normalizeGender(m.gender, m.name) : '';
        const dir = memberDirectory.get(m.id);
        if (!dir) {
          memberDirectory.set(m.id, {
            id: m.id,
            name: m.name,
            username: uname,
            gender: genderVal || normalizeGender('', m.name),
            email: '',
            phone: '',
            verified: Boolean(m.verified),
            verificationMethod: m.verificationMethod || 'admin',
          });
          authChanged = true;
        } else {
          const verifiedChanged = session.isAdmin && typeof m.verified === 'boolean' && Boolean(dir.verified) !== Boolean(m.verified);
          if (dir.name !== m.name || (explicitUname && dir.username !== explicitUname) || (genderVal && dir.gender !== genderVal) || verifiedChanged) {
            dir.name = m.name;
            if (explicitUname) dir.username = explicitUname;
            if (genderVal) dir.gender = genderVal;
            if (verifiedChanged) {
              dir.verified = Boolean(m.verified);
              dir.verificationMethod = m.verificationMethod || (dir.verified ? 'admin' : 'pending_verification');
            }
            authChanged = true;
          }
        }
      });
      if (authChanged) saveAuthStore();
    }
  });

  if (body.settings && typeof body.settings === 'object') {
    const inSettingsTs = Number(body.settingsUpdatedAtMs || Date.now());
    if (inSettingsTs >= (familyStateRelay.settingsUpdatedAtMs || 0)) {
      if (JSON.stringify(familyStateRelay.settings) !== JSON.stringify(body.settings)) {
        familyStateRelay.settings = body.settings;
        familyStateRelay.settingsUpdatedAtMs = inSettingsTs;
        changed = true;
      }
    }
  }

  if (changed) {
    familyStateRelay.version = (familyStateRelay.version || 0) + 1;
    familyStateRelay.updatedAt = Date.now();
    saveFamilyStateRelay();
    broadcastFamilyStateEvent('state_update', { reason: 'state_mutation' });
  }

  res.json({
    ok: true,
    version: familyStateRelay.version,
    initialized: familyStateRelay.initialized,
  });
});

// --- Logout ---
app.post('/api/auth/logout', (req, res) => {
  const authHeader = String(req.headers.authorization || '');
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const sess = activeSessions.get(token);
    activeSessions.delete(token);
    if (sess?.memberId) {
      const stillActive = Array.from(activeSessions.values()).some(
        (s) => s.memberId === sess.memberId && s.expiresAt > Date.now()
      );
      if (!stillActive) {
        updateMemberRelayPresence(sess.memberId, false);
      }
    }
  }
  res.json({ ok: true });
});

app.use(express.static(__dirname));

app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on http://0.0.0.0:${PORT}`);
});
