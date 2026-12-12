export type RoleId = 'owner' | 'instructor' | 'learner' | 'applicant';

interface RoleProfile {
  id: string;
  name: string;
  email: string;
  canEdit: boolean;
  isOwner: boolean;
  label: string;
}

const ROLE_PROFILES: Record<RoleId, RoleProfile> = {
  owner: {
    id: 'owner-1',
    name: 'Academy Owner',
    email: 'owner@llva.edu',
    canEdit: true,
    isOwner: true,
    label: 'Admin / Owner (Full Control)',
  },
  instructor: {
    id: 'instructor-1',
    name: 'Dr. Selamawit Tadesse',
    email: 'selam@llva.edu',
    canEdit: true,
    isOwner: false,
    label: 'Instructor (Approved)',
  },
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
};

export function getActiveRole(): RoleId {
  try {
    const saved = localStorage.getItem('llva-role');
    if (saved === 'owner' || saved === 'instructor' || saved === 'learner' || saved === 'applicant') {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return 'owner';
}

export function setActiveRole(role: RoleId): void {
  try {
    localStorage.setItem('llva-role', role);
  } catch {
    // ignore storage errors
  }
}

function actorHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return { 'X-LLVA-Actor': ROLE_PROFILES[getActiveRole()].id, ...extra };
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

function makeDocRef(docPath: string) {
  const cleanPath = docPath.replace(/^\/+|\/+$/g, '');
  const id = cleanPath.split('/').pop() || cleanPath;

  const fetchDoc = async () => {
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
        throw Object.assign(new Error('Database write failed'), { code: 'unavailable' });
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
        throw Object.assign(new Error('Database update failed'), { code: 'unavailable' });
      }
      notifyListeners(cleanPath);
    },
    async delete() {
      const resp = await fetch(`/api/db/doc?path=${encodeURIComponent(cleanPath)}`, {
        method: 'DELETE',
        headers: actorHeaders(),
      });
      if (!resp.ok) {
        throw Object.assign(new Error('Database delete failed'), { code: 'unavailable' });
      }
      notifyListeners(cleanPath);
    },
    onSnapshot(
      onNext: (snap: { exists: boolean; id: string; data: () => unknown }) => void,
      onError?: (err: unknown) => void
    ) {
      ensureDbEventStream();
      let active = true;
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
      return () => {
        active = false;
        listeners.delete(listener);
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
    return {
      docs: (payload.docs || []).map((d) => ({
        id: d.id,
        data: () => d.data,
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
      const refresh = async () => {
        if (!active) return;
        try {
          const snap = await fetchCollection();
          if (active) onNext(snap);
        } catch (err) {
          if (active && onError) onError(err);
        }
      };
      const listener: SnapshotListener = { kind: 'collection', path: cleanPath, refresh };
      listeners.add(listener);
      void refresh();
      return () => {
        active = false;
        listeners.delete(listener);
      };
    },
  };
}

const dbCap = {
  doc: makeDocRef,
  collection: makeCollectionRef,
};

const userCap = {
  async id() {
    return ROLE_PROFILES[getActiveRole()].id;
  },
  async canEdit() {
    const role = getActiveRole();
    const prof = ROLE_PROFILES[role];
    if (prof.isOwner) return true;
    try {
      const resp = await fetch(`/api/db/doc?path=${encodeURIComponent('grants/' + prof.id)}`, {
        headers: actorHeaders(),
      });
      if (resp.ok) {
        const payload = (await resp.json()) as { exists?: boolean; data?: { instructor?: boolean } };
        if (payload.exists && payload.data && typeof payload.data.instructor === 'boolean') {
          return payload.data.instructor;
        }
      }
    } catch {
      // fall back to static profile
    }
    return prof.canEdit;
  },
  async isOwner() {
    return ROLE_PROFILES[getActiveRole()].isOwner;
  },
  async me() {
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

// Web Speech API wrapper matching claude.use('tts')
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
    opts: { rate?: number } = {}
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

export function mountRoleSwitcher(): void {
  const whoBox = document.querySelector('.who');
  if (!whoBox || document.getElementById('role-switcher-wrap')) return;

  const wrap = document.createElement('div');
  wrap.id = 'role-switcher-wrap';
  wrap.className = 'role-switch-wrap';

  const label = document.createElement('label');
  label.htmlFor = 'role-switch';
  label.className = 'sr';
  label.textContent = 'Switch active account role';

  const select = document.createElement('select');
  select.id = 'role-switch';
  select.className = 'role-switch';
  select.setAttribute('aria-label', 'Switch active account role');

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
    window.location.reload();
  });

  wrap.appendChild(label);
  wrap.appendChild(select);
  whoBox.prepend(wrap);
}
