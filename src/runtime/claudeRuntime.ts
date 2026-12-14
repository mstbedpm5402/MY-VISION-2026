import {
  auth,
  db,
  onAuthStateChanged,
  signInWithGoogle,
  signOutGoogle,
  isCloudOwnerUser,
  doc,
  collection,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  limit,
  OperationType,
  handleFirestoreError,
  type User,
} from '../firebase';

export type RoleId = 'learner' | 'applicant' | 'instructor';

interface RoleProfile {
  id: string;
  name: string;
  email: string;
  canEdit: boolean;
  isOwner: boolean;
  label: string;
}

const ROLE_PROFILES: Record<RoleId, RoleProfile> = {
  learner: {
    id: 'learner-1',
    name: 'Dawit Bekele',
    email: 'dawit@llva.edu',
    canEdit: false,
    isOwner: false,
    label: 'Learner (Approved)',
  },
  applicant: {
    id: 'applicant-1',
    name: 'Hana Girma',
    email: 'hana@llva.edu',
    canEdit: false,
    isOwner: false,
    label: 'New Applicant (Register Learner / Instructor)',
  },
  instructor: {
    id: 'instructor-1',
    name: 'Dr. Selamawit Tadesse',
    email: 'selam@llva.edu',
    canEdit: false,
    isOwner: false,
    label: 'Instructor (Approved Registration)',
  },
};

export interface AdminStatus {
  authenticated: boolean;
  needsSetup: boolean;
  envManaged: boolean;
  autoLockMin: number;
  email?: string;
  expiresAt?: number;
  cloudOwner?: boolean;
}

// Held strictly in JS memory (never localStorage / sessionStorage)
let adminToken: string | null = null;
let cloudUser: User | null = null;
let cloudIdToken: string | null = null;
let authReady = false;

let adminStatusState: AdminStatus = {
  authenticated: false,
  needsSetup: false,
  envManaged: false,
  autoLockMin: 30,
};
const adminSessionListeners = new Set<(status: AdminStatus) => void>();

function isCloudOwner(): boolean {
  return isCloudOwnerUser(cloudUser);
}

function isAdminAuthenticated(): boolean {
  return Boolean((adminToken && adminStatusState.authenticated) || isCloudOwner());
}

function notifyAdminListeners(): void {
  renderWhoControls();
  for (const cb of adminSessionListeners) {
    try {
      cb({
        ...adminStatusState,
        authenticated: isAdminAuthenticated(),
        cloudOwner: isCloudOwner(),
        email: cloudUser?.email || adminStatusState.email,
      });
    } catch {
      // ignore listener errors
    }
  }
}

onAuthStateChanged(auth, async (user) => {
  cloudUser = user;
  authReady = true;
  if (user) {
    try {
      cloudIdToken = await user.getIdToken();
    } catch {
      cloudIdToken = null;
    }
  } else {
    cloudIdToken = null;
  }

  adminStatusState = {
    ...adminStatusState,
    authenticated: Boolean(adminToken || isCloudOwner()),
    cloudOwner: isCloudOwner(),
    email: user?.email || adminStatusState.email,
  };
  notifyAdminListeners();
  window.dispatchEvent(new CustomEvent('llva-auth-changed', { detail: { uid: user?.uid || null, isOwner: isCloudOwner() } }));
});

export function getActiveRole(): RoleId {
  try {
    const saved = localStorage.getItem('llva-role');
    if (saved === 'learner' || saved === 'applicant' || saved === 'instructor') {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return 'learner';
}

export function setActiveRole(role: RoleId): void {
  try {
    localStorage.setItem('llva-role', role);
  } catch {
    // ignore storage errors
  }
}

function actorHeaders(extra: Record<string, string> = {}): Record<string, string> {
  if (adminToken) {
    return {
      Authorization: `Bearer ${adminToken}`,
      ...extra,
    };
  }
  if (cloudIdToken) {
    return {
      Authorization: `Bearer fb:${cloudIdToken}`,
      ...extra,
    };
  }
  return {
    'X-LLVA-Actor': ROLE_PROFILES[getActiveRole()].id,
    ...extra,
  };
}

type SnapshotListener = {
  kind: 'doc' | 'collection';
  path: string;
  refresh: () => Promise<void>;
};

const listeners = new Set<SnapshotListener>();
let sseStarted = false;

function matchesPath(listener: SnapshotListener, changedPath: string): boolean {
  if (listener.kind === 'doc') {
    return listener.path === changedPath;
  }
  const prefix = listener.path + '/';
  if (!changedPath.startsWith(prefix)) return false;
  const rest = changedPath.slice(prefix.length);
  return rest.length > 0 && !rest.includes('/');
}

function notifyListeners(changedPath: string): void {
  for (const listener of listeners) {
    if (matchesPath(listener, changedPath)) {
      void listener.refresh();
    }
  }
}

function ensureDbEventStream(): void {
  if (sseStarted || typeof EventSource === 'undefined') return;
  sseStarted = true;
  try {
    const es = new EventSource('/api/db/events');
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data) as { type?: string; path?: string };
        if (msg.type === 'change' && msg.path) {
          notifyListeners(msg.path);
        }
      } catch {
        // ignore malformed SSE frames
      }
    };
    es.onerror = () => {
      // Browser EventSource reconnects automatically
    };
  } catch {
    // fallback silently
  }
}

const VALID_ID_RX = /^[a-zA-Z0-9_-]+$/;

function isValidFsPath(cleanPath: string): boolean {
  const segs = cleanPath.split('/').filter(Boolean);
  return segs.length > 0 && segs.every((s) => VALID_ID_RX.test(s));
}

function canUseFirestoreForDoc(cleanPath: string, writeMode: boolean): boolean {
  if (!authReady || !cloudUser || !isValidFsPath(cleanPath)) return false;
  const segs = cleanPath.split('/');
  if (segs.length % 2 !== 0) return false;
  if (isCloudOwner()) return true;

  // For signed-in non-owner Google users: enforce client-side alignment with firestore.rules
  const [col, id] = segs;
  const uid = cloudUser.uid;
  if (!writeMode) {
    if (col === 'config' && id !== 'roles' && id !== 'ai' && id !== 'snapshots') return true;
    if (col === 'courses' || col === 'assets' || col === 'slinks' || col === 'comps' || col === 'resources') return true;
    if (col === 'data' && segs[1] === 'users' && segs[2] === uid) return true;
    if (['regs', 'payclaims', 'grants', 'notifications', 'claims', 'support', 'feedback', 'clicks', 'stats', 'peers', 'pm', 'pmfb', 'cbe', 'mastery', 'xfb', 'talk'].includes(col) && id === uid) {
      return true;
    }
    return false;
  }

  // Write paths allowed for verified non-owner learners in firestore.rules
  if (!cloudUser.emailVerified) return false;
  if (col === 'data' && segs[1] === 'users' && segs[2] === uid) return true;
  if (['regs', 'payclaims', 'claims', 'support', 'feedback', 'clicks', 'stats', 'peers', 'pm', 'cbe', 'xfb', 'talk'].includes(col) && id === uid) {
    return true;
  }
  return false;
}

function canUseFirestoreForCol(cleanPath: string): boolean {
  if (!authReady || !cloudUser) return false;
  const segs = cleanPath.split('/').filter(Boolean);
  if (segs.length % 2 !== 1) return false;
  if (isCloudOwner()) return true;
  if (['courses', 'assets', 'slinks', 'comps', 'resources', 'talk', 'offers', 'programs'].includes(cleanPath)) {
    return true;
  }
  if (cleanPath === `data/users/${cloudUser.uid}`) return true;
  if ((cleanPath === 'regs' || cleanPath === 'payclaims')) return true;
  return false;
}

function buildFirestoreCollectionQuery(cleanPath: string) {
  const segs = cleanPath.split('/').filter(Boolean);
  const colRef = collection(db, segs[0], ...segs.slice(1));
  if (isCloudOwner()) {
    return query(colRef, limit(200));
  }
  if (cleanPath === 'courses' || cleanPath === 'assets') {
    return query(colRef, where('status', '==', 'published'), limit(200));
  }
  if (cleanPath === 'regs' || cleanPath === 'payclaims') {
    return query(colRef, where('uid', '==', cloudUser?.uid || ''), limit(20));
  }
  return query(colRef, limit(200));
}

function makeDocRef(docPath: string) {
  const cleanPath = docPath.replace(/^\/+|\/+$/g, '');
  const id = cleanPath.split('/').pop() || cleanPath;
  const segs = cleanPath.split('/').filter(Boolean);

  const fetchDoc = async () => {
    if (canUseFirestoreForDoc(cleanPath, false) && segs.length >= 2) {
      try {
        const ref = doc(db, segs[0], ...segs.slice(1));
        const fsSnap = await getDoc(ref);
        if (fsSnap.exists()) {
          return {
            exists: true,
            id: fsSnap.id,
            data: () => fsSnap.data(),
          };
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, cleanPath);
      }
    }

    const resp = await fetch(`/api/db/doc?path=${encodeURIComponent(cleanPath)}`, {
      headers: actorHeaders(),
    });
    if (!resp.ok) {
      throw Object.assign(new Error('Database read failed'), { code: 'unavailable' });
    }
    const payload = (await resp.json()) as { exists: boolean; id: string; data: unknown };
    return {
      exists: payload.exists,
      id: payload.id || id,
      data: () => (payload.exists ? payload.data : undefined),
    };
  };

  return {
    id,
    path: cleanPath,
    get: fetchDoc,
    async set(data: unknown) {
      const resp = await fetch('/api/db/doc', {
        method: 'POST',
        headers: actorHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ path: cleanPath, data }),
      });
      if (!resp.ok) {
        const body = (await resp.json().catch(() => ({}))) as { error?: string };
        const code = resp.status === 400 ? 'invalid_argument' : resp.status === 401 || resp.status === 403 ? 'permission_denied' : 'unavailable';
        throw Object.assign(new Error(body.error || 'Database write failed'), { code });
      }
      if (canUseFirestoreForDoc(cleanPath, true) && segs.length >= 2) {
        try {
          const ref = doc(db, segs[0], ...segs.slice(1));
          const rawObj = (data && typeof data === 'object' ? data : { value: data }) as Record<string, unknown>;
          const obj = segs[0] === 'courses' && !rawObj.id ? { ...rawObj, id } : rawObj;
          await setDoc(ref, obj);
        } catch (error) {
          handleFirestoreError(error, OperationType.WRITE, cleanPath);
        }
      }
      notifyListeners(cleanPath);
    },
    async update(patch: Record<string, unknown>) {
      const resp = await fetch('/api/db/doc', {
        method: 'PATCH',
        headers: actorHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ path: cleanPath, patch }),
      });
      if (!resp.ok) {
        const body = (await resp.json().catch(() => ({}))) as { error?: string };
        const code = resp.status === 400 ? 'invalid_argument' : resp.status === 401 || resp.status === 403 ? 'permission_denied' : 'unavailable';
        throw Object.assign(new Error(body.error || 'Database update failed'), { code });
      }
      if (canUseFirestoreForDoc(cleanPath, true) && segs.length >= 2) {
        try {
          const ref = doc(db, segs[0], ...segs.slice(1));
          await setDoc(ref, patch, { merge: true }).catch(async () => updateDoc(ref, patch));
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, cleanPath);
        }
      }
      notifyListeners(cleanPath);
    },
    async delete() {
      const resp = await fetch(`/api/db/doc?path=${encodeURIComponent(cleanPath)}`, {
        method: 'DELETE',
        headers: actorHeaders(),
      });
      if (!resp.ok) {
        const body = (await resp.json().catch(() => ({}))) as { error?: string };
        const code = resp.status === 400 ? 'invalid_argument' : resp.status === 401 || resp.status === 403 ? 'permission_denied' : 'unavailable';
        throw Object.assign(new Error(body.error || 'Database delete failed'), { code });
      }
      if (canUseFirestoreForDoc(cleanPath, true) && segs.length >= 2) {
        try {
          const ref = doc(db, segs[0], ...segs.slice(1));
          await deleteDoc(ref);
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, cleanPath);
        }
      }
      notifyListeners(cleanPath);
    },
    onSnapshot(
      onNext: (snap: { exists: boolean; id: string; data: () => unknown }) => void,
      onError?: (err: unknown) => void
    ) {
      ensureDbEventStream();
      let active = true;
      let fsUnsub: (() => void) | null = null;

      const refresh = async () => {
        if (!active) return;
        try {
          const snap = await fetchDoc();
          if (active) onNext(snap);
        } catch (err) {
          if (active && onError) onError(err);
        }
      };

      const listener: SnapshotListener = { kind: 'doc', path: cleanPath, refresh };
      listeners.add(listener);
      void refresh();

      if (canUseFirestoreForDoc(cleanPath, false) && segs.length >= 2) {
        const ref = doc(db, segs[0], ...segs.slice(1));
        fsUnsub = onSnapshot(
          ref,
          (snap) => {
            if (!active) return;
            if (snap.exists()) {
              onNext({
                exists: true,
                id: snap.id,
                data: () => snap.data(),
              });
            }
          },
          (error) => {
            if (onError) onError(error);
            handleFirestoreError(error, OperationType.GET, cleanPath);
          }
        );
      }

      return () => {
        active = false;
        listeners.delete(listener);
        if (fsUnsub) fsUnsub();
      };
    },
  };
}

function makeCollectionRef(colPath: string) {
  const cleanPath = colPath.replace(/^\/+|\/+$/g, '');

  const fetchCollection = async () => {
    const resp = await fetch(`/api/db/collection?path=${encodeURIComponent(cleanPath)}`, {
      headers: actorHeaders(),
    });
    if (!resp.ok) {
      throw Object.assign(new Error('Database collection read failed'), { code: 'unavailable' });
    }
    const payload = (await resp.json()) as { docs: Array<{ id: string; data: unknown }> };
    const map = new Map<string, unknown>((payload.docs || []).map((d) => [d.id, d.data]));

    if (canUseFirestoreForCol(cleanPath)) {
      try {
        const q = buildFirestoreCollectionQuery(cleanPath);
        const fsSnap = await getDocs(q);
        for (const d of fsSnap.docs) {
          map.set(d.id, d.data());
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, cleanPath);
      }
    }

    return {
      docs: Array.from(map.entries()).map(([docId, data]) => ({
        id: docId,
        data: () => data,
      })),
      metadata: { fromCache: false },
    };
  };

  return {
    path: cleanPath,
    doc(id: string) {
      return makeDocRef(`${cleanPath}/${id}`);
    },
    onSnapshot(
      onNext: (snap: {
        docs: Array<{ id: string; data: () => unknown }>;
        metadata: { fromCache: boolean };
      }) => void,
      onError?: (err: unknown) => void
    ) {
      ensureDbEventStream();
      let active = true;
      let fsUnsub: (() => void) | null = null;
      let latestServerDocs = new Map<string, unknown>();
      let latestCloudDocs = new Map<string, unknown>();

      const emitMerged = (fromCache = false) => {
        if (!active) return;
        const merged = new Map<string, unknown>(latestServerDocs);
        for (const [k, v] of latestCloudDocs.entries()) {
          merged.set(k, v);
        }
        onNext({
          docs: Array.from(merged.entries()).map(([id, data]) => ({ id, data: () => data })),
          metadata: { fromCache },
        });
      };

      const refresh = async () => {
        if (!active) return;
        try {
          const resp = await fetch(`/api/db/collection?path=${encodeURIComponent(cleanPath)}`, {
            headers: actorHeaders(),
          });
          if (!resp.ok) {
            throw Object.assign(new Error('Database collection read failed'), { code: 'unavailable' });
          }
          const payload = (await resp.json()) as { docs: Array<{ id: string; data: unknown }> };
          latestServerDocs = new Map((payload.docs || []).map((d) => [d.id, d.data]));
          emitMerged(false);
        } catch (err) {
          if (active && onError) onError(err);
        }
      };

      const listener: SnapshotListener = { kind: 'collection', path: cleanPath, refresh };
      listeners.add(listener);
      void refresh();

      if (canUseFirestoreForCol(cleanPath)) {
        const q = buildFirestoreCollectionQuery(cleanPath);
        fsUnsub = onSnapshot(
          q,
          (snap) => {
            if (!active) return;
            latestCloudDocs = new Map(snap.docs.map((d) => [d.id, d.data()]));
            emitMerged(snap.metadata.fromCache);
          },
          (error) => {
            if (onError) onError(error);
            handleFirestoreError(error, OperationType.LIST, cleanPath);
          }
        );
      }

      return () => {
        active = false;
        listeners.delete(listener);
        if (fsUnsub) fsUnsub();
      };
    },
    get: fetchCollection,
  };
}

const dbCap = {
  doc: makeDocRef,
  collection: makeCollectionRef,
};

const userCap = {
  async id() {
    if (cloudUser) return cloudUser.uid;
    return isAdminAuthenticated() ? 'owner-1' : ROLE_PROFILES[getActiveRole()].id;
  },
  async canEdit() {
    return isAdminAuthenticated();
  },
  async isOwner() {
    return isAdminAuthenticated();
  },
  async me() {
    if (cloudUser) {
      return {
        id: cloudUser.uid,
        name: cloudUser.displayName || (isCloudOwner() ? 'Mohammed Tura (Owner)' : 'Academy Member'),
        email: cloudUser.email || '',
        emailVerified: !!cloudUser.emailVerified,
        role: isCloudOwner() ? 'owner' : 'learner',
      };
    }
    if (isAdminAuthenticated()) {
      return {
        id: 'owner-1',
        name: 'Academy Admin',
        email: adminStatusState.email || 'mohammedscho2023@gmail.com',
        role: 'owner',
      };
    }
    const p = ROLE_PROFILES[getActiveRole()];
    return { id: p.id, name: p.name, email: p.email, role: getActiveRole() };
  },
  async profiles(ids: string[]) {
    try {
      const resp = await fetch(`/api/users?ids=${encodeURIComponent((ids || []).join(','))}`, {
        headers: actorHeaders(),
      });
      if (!resp.ok) return {};
      const payload = (await resp.json()) as { profiles?: Record<string, { name: string }> };
      return payload.profiles || {};
    } catch {
      return {};
    }
  },
};

const adminCap = {
  getAuthHeaders(extra: Record<string, string> = {}): Record<string, string> {
    return actorHeaders(extra);
  },
  getState(): AdminStatus {
    return {
      ...adminStatusState,
      authenticated: isAdminAuthenticated(),
      cloudOwner: isCloudOwner(),
      email: cloudUser?.email || adminStatusState.email,
    };
  },
  onChange(cb: (status: AdminStatus) => void): () => void {
    adminSessionListeners.add(cb);
    return () => adminSessionListeners.delete(cb);
  },
  async syncToCloud(): Promise<{ ok: boolean; synced: number; error?: string }> {
    if (!cloudUser || !isCloudOwner()) {
      return { ok: false, synced: 0, error: 'Sign in with Google as Owner (mohammedscho2023@gmail.com) first to sync to Cloud Firestore.' };
    }
    try {
      let synced = 0;
      const colResp = await fetch('/api/db/collection?path=courses', { headers: actorHeaders() });
      if (colResp.ok) {
        const { docs } = (await colResp.json()) as { docs: Array<{ id: string; data: Record<string, unknown> }> };
        for (const item of (docs || []).slice(0, 20)) {
          if (VALID_ID_RX.test(item.id)) {
            await setDoc(doc(db, 'courses', item.id), { ...item.data, id: item.id, status: item.data.status || 'published' });
            synced++;
          }
        }
      }
      for (const cfgId of ['academy', 'founder', 'cert', 'learning', 'pay', 'reg', 'social', 'departments', 'langs', 'features']) {
        const cfgResp = await fetch(`/api/db/doc?path=${encodeURIComponent('config/' + cfgId)}`, { headers: actorHeaders() });
        if (cfgResp.ok) {
          const { exists, data } = (await cfgResp.json()) as { exists: boolean; data: Record<string, unknown> };
          if (exists && data) {
            await setDoc(doc(db, 'config', cfgId), data);
            synced++;
          }
        }
      }
      return { ok: true, synced };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'courses+config');
    }
  },
  async status(): Promise<AdminStatus> {
    try {
      const resp = await fetch('/api/admin/status', {
        headers: actorHeaders(),
      });
      if (!resp.ok) {
        adminToken = null;
        adminStatusState = { ...adminStatusState, authenticated: isCloudOwner(), cloudOwner: isCloudOwner() };
        notifyAdminListeners();
        return this.getState();
      }
      const data = (await resp.json()) as AdminStatus;
      if (!data.authenticated && !isCloudOwner()) {
        adminToken = null;
      }
      adminStatusState = {
        authenticated: Boolean((data.authenticated && adminToken) || isCloudOwner()),
        needsSetup: Boolean(data.needsSetup),
        envManaged: Boolean(data.envManaged),
        autoLockMin: Number(data.autoLockMin) || 30,
        email: cloudUser?.email || data.email,
        expiresAt: data.expiresAt,
        cloudOwner: isCloudOwner(),
      };
      notifyAdminListeners();
      return this.getState();
    } catch {
      return this.getState();
    }
  },
  async claim(password: string): Promise<{ ok: boolean; error?: string; status?: AdminStatus }> {
    const resp = await fetch('/api/admin/claim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      token?: string;
      email?: string;
      autoLockMin?: number;
      envManaged?: boolean;
      expiresAt?: number;
    };
    if (!resp.ok || !data.token) {
      return { ok: false, error: data.error || 'Could not configure admin login.' };
    }
    adminToken = data.token;
    adminStatusState = {
      authenticated: true,
      needsSetup: false,
      envManaged: Boolean(data.envManaged),
      autoLockMin: Number(data.autoLockMin) || 30,
      email: data.email,
      expiresAt: data.expiresAt,
      cloudOwner: isCloudOwner(),
    };
    notifyAdminListeners();
    return { ok: true, status: this.getState() };
  },
  async login(password: string): Promise<{ ok: boolean; error?: string; statusCode?: number; status?: AdminStatus }> {
    const resp = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      token?: string;
      email?: string;
      autoLockMin?: number;
      envManaged?: boolean;
      expiresAt?: number;
      needsSetup?: boolean;
    };
    if (!resp.ok || !data.token) {
      if (data.needsSetup) {
        adminStatusState = { ...adminStatusState, needsSetup: true, authenticated: isCloudOwner() };
        notifyAdminListeners();
      }
      return { ok: false, error: data.error || 'Admin login failed.', statusCode: resp.status };
    }
    adminToken = data.token;
    adminStatusState = {
      authenticated: true,
      needsSetup: false,
      envManaged: Boolean(data.envManaged),
      autoLockMin: Number(data.autoLockMin) || 30,
      email: data.email,
      expiresAt: data.expiresAt,
      cloudOwner: isCloudOwner(),
    };
    notifyAdminListeners();
    return { ok: true, status: this.getState() };
  },
  async logout(): Promise<void> {
    const tok = adminToken;
    adminToken = null;
    if (cloudUser) {
      await signOutGoogle().catch(() => {});
    }
    adminStatusState = {
      ...adminStatusState,
      authenticated: false,
      cloudOwner: false,
      email: undefined,
      expiresAt: undefined,
    };
    notifyAdminListeners();
    if (tok) {
      await fetch('/api/admin/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${tok}` },
      }).catch(() => {});
    }
  },
  async changePassword(currentPassword: string, newPassword: string): Promise<{ ok: boolean; error?: string }> {
    if (!adminToken && !isCloudOwner()) return { ok: false, error: 'Admin login required.' };
    const resp = await fetch('/api/admin/change-password', {
      method: 'POST',
      headers: actorHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string; token?: string };
    if (!resp.ok) {
      return { ok: false, error: data.error || 'Could not update admin password.' };
    }
    if (data.token) {
      adminToken = data.token;
    }
    return { ok: true };
  },
  async updateSettings(autoLockMin: number): Promise<{ ok: boolean; error?: string; autoLockMin?: number }> {
    if (!adminToken && !isCloudOwner()) return { ok: false, error: 'Admin login required.' };
    const resp = await fetch('/api/admin/settings', {
      method: 'POST',
      headers: actorHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ autoLockMin }),
    });
    const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string; autoLockMin?: number };
    if (!resp.ok) {
      return { ok: false, error: data.error || 'Could not save settings.' };
    }
    adminStatusState = {
      ...adminStatusState,
      autoLockMin: Number(data.autoLockMin) || adminStatusState.autoLockMin,
    };
    notifyAdminListeners();
    return { ok: true, autoLockMin: adminStatusState.autoLockMin };
  },
};

const aiCache = new Map<string, unknown>();

async function fileToBase64(file: Blob): Promise<{ mimeType: string; data: string }> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let bin = '';
  const chunk = 8192;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return {
    mimeType: file.type || 'image/jpeg',
    data: btoa(bin),
  };
}

interface SampleOptions {
  modelTier?: 'quick' | 'default';
  cache?: boolean | { gcTime?: number };
  signal?: AbortSignal;
  onText?: (info: { text: string; delta: string }) => void;
  images?: Blob[];
}

async function callAi(input: unknown, opts: SampleOptions = {}, expectJson = false) {
  const useCache = opts.cache !== false && !opts.onText && !(opts.images && opts.images.length);
  const cacheKey = useCache ? `${expectJson ? 'J' : 'T'}:${opts.modelTier || 'default'}:${JSON.stringify(input)}` : '';
  if (cacheKey && aiCache.has(cacheKey)) {
    return aiCache.get(cacheKey);
  }

  const images = opts.images?.length
    ? await Promise.all(opts.images.map((f) => fileToBase64(f)))
    : [];

  const stream = !expectJson && typeof opts.onText === 'function';
  const resp = await fetch('/api/ai/generate', {
    method: 'POST',
    headers: actorHeaders({ 'Content-Type': 'application/json' }),
    signal: opts.signal,
    body: JSON.stringify({
      input,
      json: expectJson,
      modelTier: opts.modelTier || 'default',
      stream,
      images,
    }),
  }).catch((err: unknown) => {
    if ((err as { name?: string })?.name === 'AbortError') {
      throw Object.assign(new Error('Cancelled.'), { code: 'cancelled' });
    }
    throw Object.assign(new Error('Network error calling AI.'), { code: 'sampling_disabled' });
  });

  if (!resp.ok) {
    let errData: { error?: string; code?: string } = {};
    try {
      errData = (await resp.json()) as { error?: string; code?: string };
    } catch {
      // ignore
    }
    throw Object.assign(new Error(errData.error || 'AI request failed'), {
      code: errData.code || (resp.status === 429 ? 'rate_limited' : 'sampling_disabled'),
    });
  }

  if (stream && resp.body) {
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finalText = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split('\n\n');
      buffer = frames.pop() || '';
      for (const frame of frames) {
        for (const line of frame.split('\n')) {
          if (!line.startsWith('data: ')) continue;
          const payload = JSON.parse(line.slice(6)) as {
            delta?: string;
            text?: string;
            done?: boolean;
            error?: string;
            code?: string;
          };
          if (payload.error) {
            throw Object.assign(new Error(payload.error), { code: payload.code || 'ai_error' });
          }
          if (typeof payload.text === 'string') {
            finalText = payload.text;
            opts.onText?.({ text: finalText, delta: payload.delta || '' });
          }
        }
      }
    }
    return { text: finalText, truncated: false };
  }

  const data = (await resp.json()) as { text?: string; json?: unknown };
  const result = expectJson ? data.json : { text: data.text || '', truncated: false };
  if (cacheKey) {
    if (aiCache.size > 40) {
      const firstKey = aiCache.keys().next().value;
      if (firstKey) aiCache.delete(firstKey);
    }
    aiCache.set(cacheKey, result);
  }
  return result;
}

const sampleCap = Object.assign(
  (input: unknown, opts?: SampleOptions) => callAi(input, opts, false),
  {
    json: (input: unknown, opts?: SampleOptions) => callAi(input, opts, true),
    limits: async () => ({ images: true, maxPromptChars: 120000 }),
  }
);

function createTtsCap() {
  let isSpeaking = false;
  let stopReject: ((reason?: unknown) => void) | null = null;
  let speakToken = 0;
  const stateListeners = new Set<(info: { state: 'idle' | 'speaking' }) => void>();
  const lineListeners = new Set<(info: { id?: string }) => void>();

  const emitState = (state: 'idle' | 'speaking') => {
    for (const cb of stateListeners) {
      try { cb({ state }); } catch {}
    }
  };

  const emitLine = (id?: string) => {
    for (const cb of lineListeners) {
      try { cb({ id }); } catch {}
    }
  };

  const stop = async () => {
    speakToken++;
    isSpeaking = false;
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // ignore
    }
    if (stopReject) {
      const rej = stopReject;
      stopReject = null;
      rej(Object.assign(new Error('Stopped'), { code: 'stopped' }));
    }
    emitState('idle');
  };

  const speak = async (
    input: string | { text: string; id?: string } | Array<{ text: string; id?: string } | string>,
    opts: { rate?: number; lang?: string } = {}
  ) => {
    await stop().catch(() => {});
    const items = (Array.isArray(input) ? input : [input])
      .map((item) => (typeof item === 'string' ? { text: item } : item))
      .filter((item) => item && String(item.text || '').trim().length > 0);

    if (!items.length) return;

    const hasSpeech = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
    const token = ++speakToken;
    isSpeaking = true;
    emitState('speaking');

    const htmlLang = typeof document !== 'undefined' ? document.documentElement.lang : 'en';
    const langMap: Record<string, string> = {
      en: 'en-US',
      am: 'am-ET',
      om: 'om-ET',
      ti: 'ti-ET',
      so: 'so-SO',
      ar: 'ar-SA',
      fr: 'fr-FR',
    };
    const speechLang = opts.lang || langMap[htmlLang] || htmlLang || 'en-US';

    return new Promise<void>((resolve, reject) => {
      stopReject = reject;

      const finish = () => {
        if (token !== speakToken) return;
        isSpeaking = false;
        stopReject = null;
        emitState('idle');
        resolve();
      };

      const runIndex = (idx: number) => {
        if (token !== speakToken) return;
        if (idx >= items.length) {
          finish();
          return;
        }
        const item = items[idx];
        if (item.id) emitLine(item.id);

        if (!hasSpeech) {
          const words = String(item.text).trim().split(/\s+/).length;
          const ms = Math.max(1200, Math.round((words / Math.max(0.6, opts.rate || 1)) * 340));
          setTimeout(() => runIndex(idx + 1), ms);
          return;
        }

        try {
          const u = new SpeechSynthesisUtterance(String(item.text));
          u.lang = speechLang;
          u.rate = Math.min(2, Math.max(0.5, Number(opts.rate) || 1));
          let settled = false;
          const next = () => {
            if (settled || token !== speakToken) return;
            settled = true;
            runIndex(idx + 1);
          };
          u.onend = next;
          u.onerror = next;
          window.speechSynthesis.speak(u);
        } catch {
          const words = String(item.text).trim().split(/\s+/).length;
          setTimeout(() => runIndex(idx + 1), Math.max(1200, words * 340));
        }
      };

      runIndex(0);
    });
  };

  return {
    active: () => isSpeaking,
    speak,
    stop,
    onState: (cb: (info: { state: 'idle' | 'speaking' }) => void) => {
      stateListeners.add(cb);
    },
    onLine: (cb: (info: { id?: string }) => void) => {
      lineListeners.add(cb);
    },
  };
}

const ttsCap = createTtsCap();

const downloadsCap = {
  async save({ filename, data }: { filename: string; data: Blob | Uint8Array | ArrayBuffer | string }) {
    let blob: Blob;
    if (data instanceof Blob) {
      blob = data;
    } else if (data instanceof Uint8Array) {
      blob = new Blob([data as BlobPart]);
    } else if (data instanceof ArrayBuffer) {
      blob = new Blob([new Uint8Array(data)]);
    } else {
      blob = new Blob([String(data ?? '')], { type: 'text/plain;charset=utf-8' });
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || 'download';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};

const assetsCap = {
  async upload(blob: Blob) {
    const resp = await fetch('/api/assets/upload', {
      method: 'POST',
      headers: actorHeaders({
        'Content-Type': blob.type || 'application/octet-stream',
      }),
      body: blob,
    });
    if (!resp.ok) {
      throw new Error('Asset upload failed');
    }
    return (await resp.json()) as { id: string; sizeBytes: number; contentType: string };
  },
  async delete(id: string) {
    await fetch(`/api/assets/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: actorHeaders(),
    });
  },
};

declare global {
  interface Window {
    claude?: {
      use: (name: string) => Promise<unknown>;
    };
  }
}

export function installClaudeRuntime(): void {
  const caps: Record<string, unknown> = {
    db: dbCap,
    user: userCap,
    admin: adminCap,
    sample: sampleCap,
    tts: ttsCap,
    downloads: downloadsCap,
    assets: assetsCap,
  };

  window.claude = {
    async use(name: string) {
      if (Object.prototype.hasOwnProperty.call(caps, name)) {
        return caps[name];
      }
      throw new Error(`Unknown capability: ${name}`);
    },
  };
}

function renderWhoControls(): void {
  const whoBox = document.querySelector('.who');
  if (!whoBox) return;
  let wrap = document.getElementById('role-switcher-wrap');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.id = 'role-switcher-wrap';
    wrap.className = 'role-switch-wrap';
    whoBox.prepend(wrap);
  }
  wrap.innerHTML = '';

  const row = document.createElement('div');
  row.style.display = 'flex';
  row.style.flexWrap = 'wrap';
  row.style.gap = '6px';
  row.style.alignItems = 'center';
  row.style.justifyContent = 'flex-end';

  if (cloudUser) {
    const gBadge = document.createElement('span');
    gBadge.className = 'note';
    gBadge.style.margin = '0';
    gBadge.style.color = isCloudOwner() ? '#f2d79c' : '#a7f3d0';
    gBadge.style.fontWeight = '600';
    gBadge.textContent = isCloudOwner()
      ? `Cloud Owner (${cloudUser.email})`
      : `${cloudUser.displayName || cloudUser.email || 'Google Account'}`;
    row.appendChild(gBadge);
  }

  if (isAdminAuthenticated()) {
    if (!cloudUser) {
      const badge = document.createElement('span');
      badge.className = 'note';
      badge.style.margin = '0';
      badge.style.color = '#e2bf7e';
      badge.style.fontWeight = '600';
      badge.textContent = 'Admin session active';
      row.appendChild(badge);
    }

    const logoutBtn = document.createElement('button');
    logoutBtn.type = 'button';
    logoutBtn.className = 'btn ghost sm';
    logoutBtn.textContent = cloudUser ? 'Sign out' : 'Log out';
    logoutBtn.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent('llva-admin-logout'));
    });
    row.appendChild(logoutBtn);
    wrap.appendChild(row);
    return;
  }

  if (!cloudUser) {
    const label = document.createElement('label');
    label.htmlFor = 'role-switch';
    label.className = 'sr';
    label.textContent = 'Switch learner or applicant preview account';

    const select = document.createElement('select');
    select.id = 'role-switch';
    select.className = 'role-switch';
    select.setAttribute('aria-label', 'Switch learner or applicant preview account');

    const current = getActiveRole();
    (Object.keys(ROLE_PROFILES) as RoleId[]).forEach((roleId) => {
      const opt = document.createElement('option');
      opt.value = roleId;
      opt.textContent = ROLE_PROFILES[roleId].label;
      opt.selected = roleId === current;
      select.appendChild(opt);
    });

    select.addEventListener('change', () => {
      const val = select.value as RoleId;
      setActiveRole(val);
      window.dispatchEvent(new CustomEvent('llva-role-switched', { detail: { role: val } }));
    });

    row.appendChild(label);
    row.appendChild(select);

    const gBtn = document.createElement('button');
    gBtn.type = 'button';
    gBtn.className = 'btn alt sm';
    gBtn.textContent = 'Sign in with Google';
    gBtn.addEventListener('click', async () => {
      gBtn.disabled = true;
      try {
        await signInWithGoogle();
      } catch {
        gBtn.disabled = false;
      }
    });
    row.appendChild(gBtn);
  } else {
    const signOutBtn = document.createElement('button');
    signOutBtn.type = 'button';
    signOutBtn.className = 'btn ghost sm';
    signOutBtn.textContent = 'Sign out Google';
    signOutBtn.addEventListener('click', () => {
      void signOutGoogle();
    });
    row.appendChild(signOutBtn);
  }

  const adminLoginBtn = document.createElement('button');
  adminLoginBtn.type = 'button';
  adminLoginBtn.className = 'btn ghost sm';
  adminLoginBtn.textContent = 'Admin Login';
  adminLoginBtn.addEventListener('click', () => {
    window.dispatchEvent(new CustomEvent('llva-open-admin-login'));
  });
  row.appendChild(adminLoginBtn);

  wrap.appendChild(row);
}

export function mountRoleSwitcher(): void {
  renderWhoControls();
}
