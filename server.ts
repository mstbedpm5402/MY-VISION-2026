import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import nodemailer from 'nodemailer';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { initializeApp as initializeAdminApp, getApp as getAdminApp, getApps as getAdminApps } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';

const OWNER_GOOGLE_EMAIL = 'mohammedscho2023@gmail.com';
let firebaseProjectId = '';
try {
  const fbCfgRaw = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'firebase-applet-config.json'), 'utf8')) as { projectId?: string };
  if (fbCfgRaw?.projectId && fbCfgRaw.projectId !== 'remixed-project-id') {
    firebaseProjectId = fbCfgRaw.projectId;
  }
} catch {
  // firebase-applet-config.json optional
}

function getFirebaseAdminAuthInstance() {
  if (!firebaseProjectId) return null;
  const fbApp = getAdminApps().length ? getAdminApp() : initializeAdminApp({ projectId: firebaseProjectId });
  return getAdminAuth(fbApp);
}

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const ROOT_DIR = process.cwd();
const DATA_DIR = path.join(ROOT_DIR, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const BLOBS_DIR = path.join(DATA_DIR, 'blobs');

// Ensure data directories exist
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(BLOBS_DIR, { recursive: true });

// Initialize Gemini client (server-side only)
let aiInstance: GoogleGenAI | null = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

// speechMetadata and speechConfig require v1beta on SDK >= 3.0.0
let ttsAiInstance: GoogleGenAI | null = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw Object.assign(new Error('GEMINI_API_KEY is not configured in Secrets.'), {
      status: 503,
      code: 'sampling_disabled',
    });
  }
  if (!aiInstance) {
    aiInstance = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return aiInstance;
}

function getTtsClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw Object.assign(new Error('GEMINI_API_KEY is not configured in Secrets.'), {
      status: 503,
      code: 'sampling_disabled',
    });
  }
  if (!ttsAiInstance) {
    ttsAiInstance = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return ttsAiInstance;
}

function splitSpeechChunks(rawText: string, maxChars = 2200): string[] {
  const text = String(rawText || '').replace(/\r\n/g, '\n').trim();
  if (!text) return [];
  if (text.length <= maxChars) return [text];
  const chunks: string[] = [];
  const paragraphs = text.split(/\n{2,}/);
  let cur = '';
  for (const para of paragraphs) {
    const p = para.trim();
    if (!p) continue;
    if (cur && cur.length + p.length + 2 <= maxChars) {
      cur += '\n\n' + p;
      continue;
    }
    if (p.length <= maxChars) {
      if (cur) chunks.push(cur);
      cur = p;
      continue;
    }
    const sentences = p.match(/[^.!?።؟]+[.!?።؟]*\s*/g) || [p];
    for (const s of sentences) {
      const part = s.trim();
      if (!part) continue;
      if (cur && cur.length + part.length + 1 <= maxChars) {
        cur += ' ' + part;
      } else {
        if (cur) chunks.push(cur);
        if (part.length <= maxChars) {
          cur = part;
        } else {
          for (let i = 0; i < part.length; i += maxChars) {
            chunks.push(part.slice(i, i + maxChars));
          }
          cur = '';
        }
      }
    }
  }
  if (cur.trim()) chunks.push(cur.trim());
  return chunks;
}

function parseWavInfo(wav: Buffer): {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  pcm: Buffer;
} {
  if (wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') {
    return { sampleRate: 24000, channels: 1, bitsPerSample: 16, pcm: wav };
  }
  let sampleRate = 24000;
  let channels = 1;
  let bitsPerSample = 16;
  let pcmOffset = 44;
  let pcmSize = wav.length - 44;
  let off = 12;
  while (off + 8 <= wav.length) {
    const id = wav.toString('ascii', off, off + 4);
    const size = wav.readUInt32LE(off + 4);
    if (id === 'fmt ' && off + 24 <= wav.length) {
      channels = wav.readUInt16LE(off + 10) || 1;
      sampleRate = wav.readUInt32LE(off + 12) || 24000;
      bitsPerSample = wav.readUInt16LE(off + 22) || 16;
    } else if (id === 'data') {
      pcmOffset = off + 8;
      pcmSize = Math.min(size, wav.length - pcmOffset);
      break;
    }
    off += 8 + size + (size % 2);
  }
  return {
    sampleRate,
    channels,
    bitsPerSample,
    pcm: wav.subarray(pcmOffset, pcmOffset + pcmSize),
  };
}

function mergeWavBuffers(wavs: Buffer[]): { buffer: Buffer; durationSec: number } {
  if (!wavs.length) {
    return { buffer: Buffer.alloc(0), durationSec: 0 };
  }
  const first = parseWavInfo(wavs[0]);
  const pcmParts: Buffer[] = [first.pcm];
  for (let i = 1; i < wavs.length; i++) {
    pcmParts.push(parseWavInfo(wavs[i]).pcm);
  }
  const pcmTotal = Buffer.concat(pcmParts);
  const { sampleRate, channels, bitsPerSample } = first;
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmTotal.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmTotal.length, 40);
  const combined = Buffer.concat([header, pcmTotal]);
  const durationSec = byteRate > 0 ? +(pcmTotal.length / byteRate).toFixed(2) : 0;
  return { buffer: combined, durationSec };
}

// Persistent JSON document store
type DocStore = Record<string, unknown>;
let dbData: DocStore = {};
let saveChain: Promise<void> = Promise.resolve();

function sanitizePath(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^\/+|\/+$/g, '');
  if (!cleaned || cleaned.includes('..') || cleaned.includes('\\') || cleaned.length > 300) {
    return null;
  }
  if (!/^[a-zA-Z0-9_~./:-]+$/.test(cleaned)) return null;
  return cleaned;
}

function loadDb(): void {
  try {
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        dbData = parsed as DocStore;
      }
    }
  } catch (err) {
    console.error('Failed to read db.json, starting fresh:', err);
    dbData = {};
  }
}

function persistDb(): Promise<void> {
  const snapshot = JSON.stringify(dbData);
  saveChain = saveChain.then(async () => {
    const tmpFile = DB_FILE + '.tmp';
    await fsp.writeFile(tmpFile, snapshot, 'utf8');
    await fsp.rename(tmpFile, DB_FILE);
  }).catch((err) => {
    console.error('Failed to persist db.json:', err);
  });
  return saveChain;
}

function seedStarterData(): void {
  const hasCourses = Object.keys(dbData).some((k) => k.startsWith('courses/'));
  const now = Date.now();

  if (!dbData['config/airoute']) {
    dbData['config/airoute'] = {
      staff: 'builtin',
      learners: 'builtin',
      at: now,
      by: 'owner-1',
    };
  }

  if (!dbData['config/approval']) {
    dbData['config/approval'] = { levels: 1 };
  }

  if (!dbData['config/prefs']) {
    dbData['config/prefs'] = {
      tagline: 'Learning for life — with mentors, AI and you',
    };
  }

  if (!dbData['config/founder']) {
    dbData['config/founder'] = {
      name: 'Mohammed Tura',
      title: 'Founder, Long Life Vision Academy',
      role: 'Education programme leader, researcher and consultant · Addis Ababa',
      story: 'Long Life Vision Academy was built to unite rigorous global university standards, Ethiopian and regional languages, competency-based mastery, and ethical AI mentorship into a single accessible learning home.',
      mission: 'Equitable, multilingual, lifelong learning grounded in character, service, and evidence.',
      updatedAt: now,
    };
  }

  if (!dbData['config/cert']) {
    dbData['config/cert'] = {
      name: 'Mohammed Tura',
      title: 'Founder, Long Life Vision Academy',
      creds: 'MBA (Project Management) · MA (Educational Leadership)',
      sig: '',
    };
  }

  if (!dbData['config/learning']) {
    dbData['config/learning'] = {
      strict: true,
      needReflection: true,
      needMedia: true,
      needCourseMedia: false,
      present: true,
      minPres: 3,
      teacher: 'auto',
    };
  }

  if (!dbData['config/assistant']) {
    dbData['config/assistant'] = {
      name: 'Tana',
      look: { skin: 3, hair: 'curly', hairc: 0, cloth: 1, glasses: true },
      greet: 'Selam! I’m Tana, your course assistant. Ask me about this course, say “quiz me”, “summary” or “what does … mean”.',
      gemini: true,
      copilot: true,
      aiBoost: false,
    };
  }

  if (!dbData['config/departments']) {
    dbData['config/departments'] = {
      list: [
        { id: 'd-lead', name: 'Leadership & Personal Development', icon: '🧭', desc: 'Character, self-mastery, ethics, and community leadership.', head: 'Mohammed Tura' },
        { id: 'd-tech', name: 'Digital & AI Literacy', icon: '💻', desc: 'Practical artificial intelligence, verification, privacy, and computing.', head: 'Dr. Selamawit Tadesse' },
        { id: 'd-health', name: 'Health & Wellbeing', icon: '🩺', desc: 'Brain resilience, preventative health, nutrition, and sleep science.', head: 'Long Life Vision Health Initiative' },
        { id: 'd-lang', name: 'Languages & Communication', icon: '🗣', desc: 'Multilingual fluency across English, Amharic, Afaan Oromo, and Arabic.', head: 'Academy Language Circle' },
        { id: 'd-biz', name: 'Business & Entrepreneurship', icon: '💼', desc: 'Project design, sustainable livelihoods, and ethical enterprise.', head: 'Academy Enterprise Lab' },
      ],
      updatedAt: now,
      by: 'owner-1',
    };
  }

  if (!dbData['config/langs']) {
    dbData['config/langs'] = {
      courses: {},
      ui: {
        ar: { approved: true, overrides: {}, at: now },
        fr: { approved: true, overrides: {}, at: now },
      },
      extra: {},
    };
  }

  if (!dbData['config/glossary']) {
    dbData['config/glossary'] = {
      general: {
        'lifelong learning': { am: 'የዕድሜ ልክ ትምህርት', om: 'Barumsa bara jireenyaa', ar: 'التعلّم مدى الحياة', fr: 'apprentissage tout au long de la vie' },
        'reflection': { am: 'ጥልቅ ማሰላሰል', om: 'Xiinxala sammuu', ar: 'التأمل', fr: 'réflexion' },
        'stewardship': { am: 'ኃላፊነታዊ እንክብካቤ', om: 'Itti gaafatamummaa kunuunsaa', ar: 'الأمانة والرعاية', fr: 'intendance responsable' },
      },
      'technology & ai': {
        'hallucination': { am: 'የAI የተሳሳተ ግምት', om: 'Tilmaama dogoggoraa AI', ar: 'هلوسة الذكاء الاصطناعي', fr: 'hallucination de l’IA' },
        'verification': { am: 'ማረጋገጫ', om: 'Mirkaneessa', ar: 'التحقق من المصادر', fr: 'vérification' },
      },
      'health & neuroscience': {
        'memory consolidation': { am: 'የማስታወስ ችሎታ ማጠናከር', om: 'Cimina yaadannoo sammuu', ar: 'ترسيخ الذاكرة', fr: 'consolidation de la mémoire' },
      },
    };
  }

  if (!dbData['config/xling']) {
    dbData['config/xling'] = {
      eta: 0.15,
      falseFriends: [],
      S: {
        'en|om': 0.25,
        'am|en': 0.1,
        'ar|en': 0.1,
        'am|om': 0.45,
        'ar|om': 0.15,
        'am|ar': 0.35,
      },
      at: now,
    };
  }

  if (!dbData['config/social']) {
    dbData['config/social'] = {
      profiles: {
        linkedin: 'https://www.linkedin.com/in/mohammed-tura-044b0b96/',
      },
      at: now,
    };
  }

  if (!dbData['config/pay']) {
    dbData['config/pay'] = {
      methods: {
        telebirr: { enabled: true, account: '', holder: 'Mohammed Tura · Long life learning Academy', note: 'Send ETB via telebirr & enter your transaction reference code.' },
        cbebirr: { enabled: true, account: '', holder: 'Long life learning Academy', note: 'CBE Birr mobile wallet transfer.' },
        cbemobile: { enabled: true, account: '', holder: 'Long life learning Academy', note: 'CBE Mobile Banking ETB transfer.' },
        amole: { enabled: true, account: '', holder: 'Long life learning Academy', note: 'Amole mobile transfer.' },
        mpesa: { enabled: true, account: '', holder: 'Long life learning Academy', note: 'M-PESA Ethiopia ETB transfer.' },
        awash: { enabled: true, account: '', holder: 'Long life learning Academy', note: 'Awash Bank ETB transfer.' },
        dashen: { enabled: true, account: '', holder: 'Long life learning Academy', note: 'Dashen Bank ETB transfer.' },
        boa: { enabled: true, account: '', holder: 'Long life learning Academy', note: 'Bank of Abyssinia ETB transfer.' },
        chapa: { enabled: true, link: '', note: 'Cards, telebirr & local wallets (ETB / USD).' },
        flutterwave: { enabled: true, link: '', note: 'International cards & mobile money (USD / ETB).' },
        paypal: { enabled: true, link: '', note: 'International USD checkout.' },
      },
      at: now,
    };
  }

  if (!dbData['config/features']) {
    dbData['config/features'] = {
      coreShield: {
        aiCourseWriter: 'AI Course Writer (Gemini, DeepSeek & Free Web AIs)',
        videoAvatarPpt: 'Animated Video, Talking Avatar, PPT Slides, Icons & Flashcards',
        booksToMedia: 'Books to Neural Audiobook & Video Book Studio',
        all11Payments: 'All 11 ETB Birr & USD Payment Channels + Code/Link Proof',
        linkedinPrimaryShare: 'LinkedIn-First Social Media Auto-Sharing Links',
        onlineFounderSignature: 'Online Founder Signature Pad & Official Academy Seal',
        multilingual7: '7-Language UI (English, አማርኛ, Afaan Oromo, ትግርኛ, Soomaali, العربية, Français)',
        sequentialOrder: 'Strict Sequential Learning & Video Completion Lock',
        cloudSync: 'Google Sign-In & Cloud Firestore Live Sync',
      },
      flags: {
        zeroDowntimeAutoSnapshot: true,
        teamFeatureProposals: true,
        preserveTeachingAidsOnAiEdit: true,
        liveAnnouncementStrip: true,
      },
      modules: [
        {
          id: 'mod-weekly-goal-tracker',
          title: 'Weekly Study Commitment & Cohort Spotlight',
          description: 'Additive live feature module ready to switch on or customize without affecting any existing courses or learner data.',
          placement: 'learning-hub',
          kind: 'interactive-checklist',
          badge: 'New Feature Module',
          items: [
            'Complete at least 2 sequential lessons with Video & Reflection this week',
            'Review Flashcards & PPT slides before attempting the Knowledge Check',
            'Share a milestone certificate or course link with peers on LinkedIn',
          ],
          ctaLabel: 'Open LinkedIn Community',
          ctaUrl: 'https://www.linkedin.com/in/mohammed-tura-044b0b96/',
          status: 'preview',
          createdBy: 'Academy Architecture',
          createdAt: now,
          version: 1,
        },
      ],
      at: now,
    };
  }

  if (!hasCourses) {
    dbData['courses/c-lead-yourself'] = {
      id: 'c-lead-yourself',
      title: 'Lead Yourself First: Personal Mastery & Purpose',
      category: 'Leadership & Life Skills',
      level: 'Beginner',
      language: 'English',
      audience: 'all',
      byline: 'Long Life Vision Academy Faculty',
      description:
        'A practical, reflective foundation course on self-leadership, clarity of purpose, disciplined daily habits, and serving your community.',
      status: 'published',
      published: true,
      license: 'Own work',
      srcTitle: 'Lead Yourself First: Personal Mastery & Purpose',
      srcAuthor: 'Long Life Vision Academy Faculty',
      licSet: 1,
      authorId: 'owner-1',
      createdAt: now - 86400000 * 3,
      updatedAt: now - 86400000,
      outcomes: [
        'Articulate a clear personal vision anchored in service and lifelong growth.',
        'Build a sustainable weekly rhythm that protects deep focus and reflection.',
        'Apply honest feedback loops to turn setbacks into structured learning.',
      ],
      skills: [
        { framework: 'UNESCO Life Skills', code: 'LS-01', name: 'Self-awareness & agency', url: '' },
        { framework: 'UNESCO Life Skills', code: 'LS-04', name: 'Goal setting & reflection', url: '' },
      ],
      rubric: [
        { criterion: 'Clarity of personal mission', emerging: 'Vague aspirations', developing: 'Clear values, no action plan', proficient: 'Concrete mission + weekly habits', advanced: 'Measurable habits + community impact' },
        { criterion: 'Reflective practice', emerging: 'Rare check-ins', developing: 'Occasional journaling', proficient: 'Consistent weekly review', advanced: 'Deep self-audit with peer feedback' },
      ],
      lessons: [
        {
          id: 'l-lyf-1',
          icon: 'leadership',
          module: 'Module 1 · Inner Compass',
          title: 'Why Self-Leadership Comes Before Leading Others',
          minutes: 5,
          objective: 'Understand why character, clarity, and daily integrity form the bedrock of every public leadership role.',
          vUrl: 'https://www.youtube.com/watch?v=vlpKyLklDDY',
          vTitle: 'Great leadership starts with self-leadership | Lars Sudmann | TEDxUCLouvain',
          content: `# The First Person You Lead Is Yourself
Most people look for leadership in titles, microphones, or authority over others. Yet lasting influence starts quietly in how you direct your own attention, keep promises to yourself, and treat people when nobody is watching.

# Four Pillars of Personal Mastery
Clarity | Know what matters most and why you are learning.
Stewardship | Manage your time, energy, and health as entrusted gifts.
Integrity | Align private habits with public commitments.
Service | Measure growth by how well you uplift family and community.

Example: A community health volunteer in Bahir Dar keeps a 15-minute morning notebook before clinic hours. Within two months, missed follow-ups drop by half because priorities are set before the day turns noisy.

Activity: Write down three commitments you made to yourself this month. Circle the one you kept most consistently and note what environment made it easy.

Key terms: Personal Mastery — consistent alignment of values, attention, and daily action; Stewardship — responsible care for time, energy, and trust.

Tip: Start smaller than your pride wants. One honest 10-minute habit beats an ambitious 2-hour plan you abandon on day three.`,
          points: [
            'Self-leadership precedes positional authority.',
            'Daily stewardship of attention and promises builds quiet credibility.',
            'Small, consistent habits outlast bursts of motivation.',
          ],
          flashcards: [
            { front: 'What is Personal Mastery?', back: 'The consistent alignment of values, attention, and daily action when nobody is watching.', hint: 'Think beyond titles or microphones.' },
            { front: 'What does Stewardship mean in self-leadership?', back: 'Responsible, grateful care for your time, energy, health, and community trust.', hint: 'Pillar 2 of personal mastery.' },
            { front: 'Clarity vs. Integrity', back: 'Clarity defines what matters and why; Integrity aligns your private habits with public commitments.', hint: 'Pillars 1 and 3.' },
            { front: 'Why start with a 10-minute habit?', back: 'A modest, repeatable daily habit builds trust and momentum, whereas oversized plans quickly fail.', hint: 'Lesson Tip.' },
          ],
          slides: [
            { icon: 'leadership', title: 'Why Self-Leadership Comes First', bullets: ['Leadership begins with how you direct your own attention', 'Titles follow character, not the other way around', 'Quiet integrity builds long-term community trust'], note: 'Open by asking learners to recall someone they trust even without a formal title.' },
            { icon: 'study', title: 'The Four Pillars of Personal Mastery', bullets: ['Clarity — know what matters and why', 'Stewardship — care for time, energy, and health', 'Integrity — match private habits to public promises', 'Service — measure growth by how you uplift others'], note: 'Walk through each pillar with a real local example.' },
            { icon: 'book', title: 'Case Study & Small Habits', bullets: ['A 15-minute morning notebook cut missed follow-ups in half', 'Start smaller than your pride wants: 10 minutes daily beats 2-hour bursts'], note: 'Invite learners to draft their 3-sentence personal charter.' },
          ],
          practice: 'Write a 3-sentence personal charter answering: Who am I becoming, who benefits from my growth, and what single daily habit proves it?',
          quiz: [
            {
              id: 'q-lyf-1a',
              prompt: 'What is the primary foundation of self-leadership according to this lesson?',
              options: [
                'Holding a formal leadership title in an organization',
                'Directing your own attention, integrity, and daily habits consistently',
                'Waiting until external circumstances are completely calm',
                'Working more hours than everyone around you',
              ],
              answer: 1,
              explain: 'Self-leadership begins with managing your own attention, commitments, and character before guiding others.',
            },
            {
              id: 'q-lyf-1b',
              prompt: 'Why does the lesson recommend starting with a small daily habit?',
              options: [
                'Small habits require no commitment or measurement',
                'Ambitious plans are always unethical',
                'Consistent small habits build durable trust and momentum over time',
                'Large goals should never be written down',
              ],
              answer: 2,
              explain: 'A modest, repeatable habit succeeds where oversized, unsustainable plans often fail.',
            },
          ],
        },
        {
          id: 'l-lyf-2',
          icon: 'study',
          module: 'Module 1 · Inner Compass',
          title: 'Designing Your Weekly Rhythm & Focus Blocks',
          minutes: 6,
          objective: 'Structure a realistic weekly schedule that balances deep study, livelihood work, rest, and mentorship.',
          vUrl: 'https://www.youtube.com/watch?v=jozNEpY8iik',
          vTitle: 'How to Plan Your Week Effectively (The Art of Improvement)',
          content: `# Time Follows Structure, Not Wishes
Without an intentional rhythm, urgent messages and small errands consume your best hours. Designing a weekly template turns vague intentions into protected blocks of calm focus.

# A Practical Weekly Template
Block | Purpose | Duration
Morning Anchor | Quiet reading, prayer/reflection, and top-2 priorities | 20–30 min daily
Deep Study | Uninterrupted course work or skill practice | 45 min, 4x/week
Community & Mentorship | Teaching back what you learned or helping a peer | 60 min weekly
Weekly Review | Honest look at what worked and what slipped | 20 min Sunday

Example: A secondary-school teacher uses two 45-minute study blocks on Tuesday and Thursday evenings with her phone in another room. She finishes an entire certificate in six weeks without sacrificing family dinner.

Activity: Sketch your next seven days on paper and mark two 45-minute focus blocks when your energy is highest.

Tip: Protect your recovery as fiercely as your study. Exhaustion disguises itself as hard work while eroding judgment.`,
          points: [
            'Schedule deep study blocks before reacting to urgent requests.',
            'Pair learning with a weekly teach-back or mentorship conversation.',
            'Review your week briefly to adjust friction points early.',
          ],
          flashcards: [
            { front: 'Morning Anchor Block', back: '20–30 minutes daily for quiet reading, reflection, and picking your top 2 priorities.', hint: 'Sets direction before messages arrive.' },
            { front: 'Deep Study Block', back: '45 minutes of uninterrupted skill practice 4x/week with distractions removed.', hint: 'Put your phone in another room.' },
            { front: 'Why schedule a Weekly Review?', back: 'To inspect what worked, spot friction points, and refine next week’s rhythm without self-punishment.', hint: '20 minutes on Sunday.' },
          ],
          slides: [
            { icon: 'study', title: 'Time Follows Structure, Not Wishes', bullets: ['Urgent messages crowd out important study unless blocks are protected', 'A weekly rhythm turns vague intentions into calm habits'], note: 'Ask learners when their daily focus energy peaks.' },
            { icon: 'ppt', title: 'Four Weekly Rhythm Blocks', bullets: ['Morning Anchor (20–30 min daily)', 'Deep Study (45 min, 4x/week)', 'Community & Mentorship (60 min weekly)', 'Weekly Review (20 min Sunday)'], note: 'Emphasize protecting rest as fiercely as work.' },
          ],
          practice: 'Identify one recurring distraction in your study space and write the concrete rule you will use this week to remove it.',
          quiz: [
            {
              id: 'q-lyf-2a',
              prompt: 'What is the purpose of the Weekly Review block?',
              options: [
                'To punish yourself for missed targets',
                'To inspect what worked, spot friction, and adjust next week’s plan',
                'To replace all daily study blocks',
                'To compare your hours with other learners',
              ],
              answer: 1,
              explain: 'A brief weekly review surfaces friction early so you can refine your environment and rhythm.',
            },
          ],
        },
        {
          id: 'l-lyf-3',
          icon: 'flashcard',
          module: 'Module 2 · Learning Into Action',
          title: 'Turning Mistakes Into Structured Feedback Loops',
          minutes: 5,
          objective: 'Separate identity from error so setbacks become fast, reliable fuel for mastery.',
          vUrl: 'https://www.youtube.com/watch?v=eBz7iUJu9UM',
          vTitle: 'How to overcome your mistakes | TED-Ed',
          content: `# Feedback Without Shame
Every serious learner makes mistakes. The difference between stagnation and mastery is whether you treat an error as a verdict on your worth or as data about your method.

# The Three-Question After-Action Review
- What did I expect to happen?
- What actually happened, and at which step did it diverge?
- What single adjustment will I test next time?

Example: After failing a practice quiz on financial ratios, a learner checks which two formulas she confused, writes a side-by-side comparison card, and scores 100% on her next attempt.

Key terms: After-Action Review — a brief, non-judgmental check comparing expected vs. actual results to improve the next attempt.

Activity: Pick one task from the past two weeks that did not go as planned and write answers to the three After-Action Review questions.`,
          points: [
            'Treat errors as method feedback rather than personal failure.',
            'Use a three-question review to pinpoint the exact step to adjust.',
            'Share lessons learned openly so peers avoid the same trap.',
          ],
          flashcards: [
            { front: 'Identity vs. Method in Errors', back: 'Never treat a mistake as a verdict on your worth; treat it as diagnostic data about your method.', hint: 'Separates ego from improvement.' },
            { front: 'What is an After-Action Review?', back: 'A 3-question check: (1) What did I expect? (2) What happened and where did it diverge? (3) What single adjustment will I test next?', hint: 'Brief and non-judgmental.' },
            { front: 'Side-by-Side Comparison Card', back: 'Writing two confused concepts or formulas next to each other immediately clears up recurring quiz errors.', hint: 'Visual flashcard strategy.' },
          ],
          slides: [
            { icon: 'flashcard', title: 'Feedback Without Shame', bullets: ['Mistakes are data about your method, not verdicts on your worth', 'Fast learners close the loop between error and next test'], note: 'Reassure learners before quizzes.' },
            { icon: 'study', title: 'The 3-Question After-Action Review', bullets: ['1. What did I expect to happen?', '2. Where did reality diverge?', '3. What single adjustment will I test next time?'], note: 'Have learners write one real adjustment.' },
          ],
          practice: 'Write down one recent mistake and the exact one-step change you will test on your next attempt.',
          quiz: [
            {
              id: 'q-lyf-3a',
              prompt: 'How should a mastery-focused learner view a low score on a practice check?',
              options: [
                'As proof they lack talent in the subject',
                'As diagnostic data pointing to the specific step to revise',
                'As a reason to skip the remaining lessons',
                'As something to hide from mentors',
              ],
              answer: 1,
              explain: 'Viewing errors as method data turns every mistake into actionable feedback.',
            },
          ],
        },
      ],
    };

    dbData['courses/c-ai-literacy'] = {
      id: 'c-ai-literacy',
      title: 'AI & Digital Literacy for Lifelong Learners',
      category: 'Technology & AI',
      level: 'Beginner',
      language: 'English',
      audience: 'all',
      byline: 'Dr. Selamawit Tadesse',
      description:
        'Learn how modern AI works, how to ask sharp questions, how to verify claims and protect privacy, and how to use AI as a study partner without losing your own voice.',
      status: 'published',
      published: true,
      license: 'Own work',
      srcTitle: 'AI & Digital Literacy for Lifelong Learners',
      srcAuthor: 'Dr. Selamawit Tadesse',
      licSet: 1,
      authorId: 'instructor-1',
      createdAt: now - 86400000 * 2,
      updatedAt: now - 43200000,
      outcomes: [
        'Explain how language models predict text and why they sometimes hallucinate facts.',
        'Apply a three-step verification routine before trusting AI-generated answers.',
        'Protect personal, student, and community data when using online AI tools.',
      ],
      lessons: [
        {
          id: 'l-ai-1',
          icon: 'ai',
          module: 'Module 1 · Understanding AI',
          title: 'How Language Models Think — And Why They Make Mistakes',
          minutes: 6,
          objective: 'Understand pattern prediction in modern AI so you know when to trust it and when to double-check.',
          vUrl: 'https://www.youtube.com/watch?v=5sLYAQS9sWQ',
          vTitle: 'How Large Language Models Work | IBM Technology',
          content: `# Pattern Prediction, Not Human Understanding
Modern AI assistants generate helpful text by predicting likely words based on patterns in vast training data. They excel at summarizing, brainstorming, translating structure, and explaining concepts in plain language.

# Why Hallucinations Happen
Because the model optimizes for fluent, plausible continuation rather than verified truth, it can invent citations, dates, or statistics with complete confidence.

# What AI Does Well vs. Where Humans Lead
Strong AI Uses | Human Responsibility
Explaining tough concepts with analogies | Checking facts against primary sources
Drafting outlines and quiz practice | Evaluating fairness, context, and ethics
Translating structure between languages | Reviewing cultural nuance and accuracy

Example: When asked for a local agricultural extension phone number, an AI may fabricate a plausible-looking digit sequence. Always verify official contacts on the agency website.

Key terms: Hallucination — confident-sounding output from an AI that is factually false or invented; Verification — checking claims against an authoritative primary source.`,
          points: [
            'AI predicts plausible patterns rather than verifying truth.',
            'Confident tone does not guarantee factual accuracy.',
            'Keep humans responsible for source verification and final judgment.',
          ],
          flashcards: [
            { front: 'How does a Large Language Model generate text?', back: 'It predicts the next statistically plausible token/word based on patterns in training data—not live fact checking.', hint: 'Pattern prediction vs. understanding.' },
            { front: 'What is an AI Hallucination?', back: 'Confident, fluent-sounding text generated by AI that is factually false, outdated, or invented.', hint: 'Confidence ≠ accuracy.' },
            { front: 'Strong AI Uses vs. Human Responsibility', back: 'AI drafts outlines, analogies, and translations; humans verify primary sources, ethics, fairness, and local nuance.', hint: 'Humans stay in the driver’s seat.' },
          ],
          slides: [
            { icon: 'ai', title: 'Pattern Prediction, Not Truth Lookup', bullets: ['AI excels at summarizing, analogies, coding scaffolds, and structure', 'It predicts plausible words—it does not verify official databases automatically'], note: 'Show learners how fluency can mask wrong facts.' },
            { icon: 'study', title: 'Always Verify High-Stakes Facts', bullets: ['Double-check phone numbers, citations, medical/legal advice, and dates', 'Use AI as a study partner while checking primary sources'], note: 'Pair with the IBM Technology explainer video.' },
          ],
          practice: 'Ask the AI Tutor a question about this lesson, then point to one sentence in the lesson text that confirms its answer.',
          quiz: [
            {
              id: 'q-ai-1a',
              prompt: 'Why can an AI assistant sound confident while giving an incorrect citation?',
              options: [
                'It intentionally tries to deceive learners',
                'It predicts statistically plausible text rather than verifying truth against live databases',
                'It only makes mistakes on mathematical questions',
                'It has unlimited access to every private archive',
              ],
              answer: 1,
              explain: 'Language models predict fluent, plausible text patterns and can fabricate citations unless grounded in verified sources.',
            },
          ],
        },
        {
          id: 'l-ai-2',
          icon: 'ai',
          module: 'Module 2 · Safe & Ethical Practice',
          title: 'Privacy, Safeguarding & Keeping Your Own Voice',
          minutes: 5,
          objective: 'Protect sensitive personal data and use AI to sharpen your thinking instead of replacing it.',
          vUrl: 'https://www.youtube.com/watch?v=yjC2YAEE5nU',
          vTitle: 'How to Use AI Ethically in the Classroom: A Teacher’s Guide',
          content: `# Never Paste What Must Stay Private
Before sending any prompt to an external AI tool, strip out names, phone numbers, national IDs, health records, and private student grades. Treat public AI chat boxes as open notebooks unless local or institutional agreements say otherwise.

# Use AI as a Coach, Not a Ghostwriter
- Ask for feedback on your own draft rather than asking AI to write your essay from scratch.
- Ask for hints when stuck on code so you learn how to debug.
- Always disclose AI assistance honestly when submitting academic or community work.

Tip: In this Academy, your study tools let you simplify, translate, or quiz yourself on any lesson while keeping human instructors in charge of assessment and mentorship.`,
          points: [
            'Remove personally identifying information before prompting external AI.',
            'Use AI for feedback, hints, and practice rather than replacing your own thinking.',
            'Keep human educators in charge of grading and safeguarding.',
          ],
          flashcards: [
            { front: 'Privacy Rule Before Prompting External AI', back: 'Strip out full names, phone numbers, national IDs, grades, and health records before pasting into public AI chats.', hint: 'Treat public chats as open notebooks.' },
            { front: 'Coach vs. Ghostwriter', back: 'Ask AI for hints, critiques, and explanations on YOUR draft—never replace your own thinking or hide AI use.', hint: 'Keep your authentic voice.' },
          ],
          slides: [
            { icon: 'ai', title: 'Privacy & Safeguarding First', bullets: ['Never share student PII, health records, or IDs in external prompts', 'Anonymize examples before asking for feedback'], note: 'Critical safeguarding rule.' },
            { icon: 'leadership', title: 'AI as a Coach, Not a Ghostwriter', bullets: ['Request feedback & debug hints on your own work', 'Disclose AI help transparently; keep human educators leading assessment'], note: 'Summarize ethical study habits.' },
          ],
          practice: 'Take a short paragraph about a community project and rewrite it with any personal names or phone numbers removed so it is safe to review with AI.',
          quiz: [
            {
              id: 'q-ai-2a',
              prompt: 'Which item should NEVER be pasted into a public free AI chat tool?',
              options: [
                'A general math word problem about fractions',
                'A learner’s full name, phone number, and health record',
                'A paragraph from an openly licensed textbook',
                'A request for three practice quiz questions',
              ],
              answer: 1,
              explain: 'Personal identifying information and sensitive health or student records must never be sent to external AI services.',
            },
          ],
        },
      ],
    };

    dbData['courses/c-community-health'] = {
      id: 'c-community-health',
      title: 'Foundations of Community Health & Brain Resilience',
      category: 'Health & Neuroscience',
      level: 'Intermediate',
      language: 'English',
      audience: 'all',
      byline: 'Long Life Vision Health Initiative',
      description:
        'Explore practical nutrition, sleep hygiene, stress regulation, and neuroscience-backed habits that protect lifelong cognitive health across families and communities.',
      status: 'published',
      published: true,
      license: 'Own work',
      srcTitle: 'Foundations of Community Health & Brain Resilience',
      srcAuthor: 'Long Life Vision Health Initiative',
      licSet: 1,
      authorId: 'owner-1',
      createdAt: now - 86400000,
      updatedAt: now - 21600000,
      outcomes: [
        'Describe how sleep consolidation supports memory and emotional balance.',
        'Design affordable, nutrient-dense family meals using local staples.',
        'Apply brief breathing and movement resets to lower chronic stress.',
      ],
      lessons: [
        {
          id: 'l-ch-1',
          icon: 'health',
          module: 'Module 1 · Brain & Rest',
          title: 'Sleep, Memory Consolidation & Daily Energy',
          minutes: 6,
          objective: 'Understand how deep sleep strengthens neural connections and clears metabolic waste from the brain.',
          vUrl: 'https://www.youtube.com/watch?v=ObuaXhtKbVY',
          vTitle: 'The Connection Between Memory & Sleep | National Science Foundation News',
          content: `# Why Sleep Is Active Brain Maintenance
Sleep is not wasted time. During slow-wave and REM sleep, the brain replays newly learned skills, strengthens synaptic pathways, and clears metabolic byproducts accumulated during waking hours.

# Three High-Impact Sleep Habits
Habit | Why It Helps
Consistent wake time | Anchors your circadian clock even after a short night
Morning daylight | Signals alertness early and sets evening melatonin timing
Cool, dim wind-down | Reduces late-night cortisol and screen stimulation

Example: Students who review key terms for 15 minutes before a full 7–8 hour sleep retain significantly more than peers who cram past midnight.

Key terms: Memory Consolidation — the biological process during sleep that stabilizes recent learning into long-term memory.`,
          points: [
            'Sleep actively consolidates memories and maintains neural health.',
            'Consistent wake times and morning light anchor circadian rhythm.',
            'Reviewing key ideas before rest boosts retention better than late cramming.',
          ],
          flashcards: [
            { front: 'What is Memory Consolidation?', back: 'The biological process during slow-wave and REM sleep that replays and stabilizes new learning into long-term memory.', hint: 'Happens while you sleep.' },
            { front: 'Why seek morning daylight?', back: 'Morning light signals daytime alertness and calibrates evening melatonin release for deeper sleep.', hint: 'Circadian anchor.' },
            { front: 'Study Strategy Before Sleep', back: 'Review flashcards or key terms for 15 minutes before 7–8 hours of sleep rather than cramming past midnight.', hint: 'Sleep locks in review.' },
          ],
          slides: [
            { icon: 'health', title: 'Why Sleep Is Active Brain Maintenance', bullets: ['Slow-wave and REM sleep replay newly learned skills', 'Brain clears waking metabolic waste during deep rest'], note: 'Connect brain health directly to study retention.' },
            { icon: 'study', title: 'Three High-Impact Sleep Habits', bullets: ['Consistent wake time every day', 'Morning daylight within 30 minutes of waking', 'Cool, dim evening wind-down without bright screens'], note: 'Ask learners which habit they will test tonight.' },
          ],
          practice: 'Track your wake-up time and afternoon energy for three days and note one small change to your evening wind-down.',
          quiz: [
            {
              id: 'q-ch-1a',
              prompt: 'What happens to newly studied material during healthy sleep?',
              options: [
                'It is erased to make room for tomorrow',
                'Neural pathways are replayed and stabilized into long-term memory',
                'Only physical motor skills are stored',
                'Learning stops completely until noon the next day',
              ],
              answer: 1,
              explain: 'During sleep, the brain actively consolidates recent learning and stabilizes neural connections.',
            },
          ],
        },
      ],
    };
  }

  // Enrich starter courses if already stored in db.json without teaching aids (non-destructive)
  const starterAidPatch: Record<string, Record<string, { icon: string; vUrl: string; vTitle: string; flashcards: Array<Record<string, string>>; slides: Array<Record<string, unknown>> }>> = {
    'courses/c-lead-yourself': {
      'l-lyf-1': {
        icon: 'leadership',
        vUrl: 'https://www.youtube.com/watch?v=vlpKyLklDDY',
        vTitle: 'Great leadership starts with self-leadership | Lars Sudmann | TEDxUCLouvain',
        flashcards: [
          { front: 'What is Personal Mastery?', back: 'The consistent alignment of values, attention, and daily action when nobody is watching.', hint: 'Think beyond titles or microphones.' },
          { front: 'What does Stewardship mean in self-leadership?', back: 'Responsible, grateful care for your time, energy, health, and community trust.', hint: 'Pillar 2 of personal mastery.' },
          { front: 'Clarity vs. Integrity', back: 'Clarity defines what matters and why; Integrity aligns your private habits with public commitments.', hint: 'Pillars 1 and 3.' },
          { front: 'Why start with a 10-minute habit?', back: 'A modest, repeatable daily habit builds trust and momentum, whereas oversized plans quickly fail.', hint: 'Lesson Tip.' },
        ],
        slides: [
          { icon: 'leadership', title: 'Why Self-Leadership Comes First', bullets: ['Leadership begins with how you direct your own attention', 'Titles follow character, not the other way around', 'Quiet integrity builds long-term community trust'], note: 'Open by asking learners to recall someone they trust.' },
          { icon: 'study', title: 'The Four Pillars of Personal Mastery', bullets: ['Clarity — know what matters and why', 'Stewardship — care for time, energy, and health', 'Integrity — match private habits to public promises', 'Service — measure growth by how you uplift others'], note: 'Walk through each pillar.' },
        ],
      },
      'l-lyf-2': {
        icon: 'study',
        vUrl: 'https://www.youtube.com/watch?v=jozNEpY8iik',
        vTitle: 'How to Plan Your Week Effectively (The Art of Improvement)',
        flashcards: [
          { front: 'Morning Anchor Block', back: '20–30 minutes daily for quiet reading, reflection, and picking your top 2 priorities.', hint: 'Sets direction before messages arrive.' },
          { front: 'Deep Study Block', back: '45 minutes of uninterrupted skill practice 4x/week with distractions removed.', hint: 'Put your phone in another room.' },
          { front: 'Why schedule a Weekly Review?', back: 'To inspect what worked, spot friction points, and refine next week’s rhythm.', hint: '20 minutes on Sunday.' },
        ],
        slides: [
          { icon: 'study', title: 'Time Follows Structure, Not Wishes', bullets: ['Urgent messages crowd out important study unless blocks are protected', 'A weekly rhythm turns vague intentions into calm habits'], note: 'Focus blocks.' },
          { icon: 'ppt', title: 'Four Weekly Rhythm Blocks', bullets: ['Morning Anchor (20–30 min daily)', 'Deep Study (45 min, 4x/week)', 'Community & Mentorship (60 min weekly)', 'Weekly Review (20 min Sunday)'], note: 'Protect rest.' },
        ],
      },
      'l-lyf-3': {
        icon: 'flashcard',
        vUrl: 'https://www.youtube.com/watch?v=eBz7iUJu9UM',
        vTitle: 'How to overcome your mistakes | TED-Ed',
        flashcards: [
          { front: 'Identity vs. Method in Errors', back: 'Never treat a mistake as a verdict on your worth; treat it as diagnostic data about your method.', hint: 'Separates ego from improvement.' },
          { front: 'What is an After-Action Review?', back: 'A 3-question check: What did I expect? What happened? What single change will I test next?', hint: 'Brief and non-judgmental.' },
        ],
        slides: [
          { icon: 'flashcard', title: 'Feedback Without Shame', bullets: ['Mistakes are data about your method, not verdicts on your worth', 'Fast learners close the loop between error and next test'], note: 'Growth mindset.' },
          { icon: 'study', title: 'The 3-Question After-Action Review', bullets: ['What did I expect to happen?', 'Where did reality diverge?', 'What single adjustment will I test next time?'], note: 'Write one step.' },
        ],
      },
    },
    'courses/c-ai-literacy': {
      'l-ai-1': {
        icon: 'ai',
        vUrl: 'https://www.youtube.com/watch?v=5sLYAQS9sWQ',
        vTitle: 'How Large Language Models Work | IBM Technology',
        flashcards: [
          { front: 'How does a Large Language Model generate text?', back: 'It predicts the next statistically plausible token/word based on patterns—not live fact checking.', hint: 'Pattern prediction.' },
          { front: 'What is an AI Hallucination?', back: 'Confident, fluent-sounding text generated by AI that is factually false or invented.', hint: 'Confidence ≠ accuracy.' },
        ],
        slides: [
          { icon: 'ai', title: 'Pattern Prediction, Not Truth Lookup', bullets: ['AI excels at summarizing, analogies, coding scaffolds, and structure', 'It predicts plausible words rather than verifying databases'], note: 'Show verification examples.' },
        ],
      },
      'l-ai-2': {
        icon: 'ai',
        vUrl: 'https://www.youtube.com/watch?v=yjC2YAEE5nU',
        vTitle: 'How to Use AI Ethically in the Classroom: A Teacher’s Guide',
        flashcards: [
          { front: 'Privacy Rule Before Prompting External AI', back: 'Strip out full names, phone numbers, national IDs, grades, and health records.', hint: 'Treat public chats as open notebooks.' },
          { front: 'Coach vs. Ghostwriter', back: 'Ask AI for feedback and debug hints on YOUR draft—never replace your own thinking.', hint: 'Keep your authentic voice.' },
        ],
        slides: [
          { icon: 'ai', title: 'Privacy & Safeguarding First', bullets: ['Never share student PII, health records, or IDs in external prompts', 'Anonymize examples before asking for feedback'], note: 'Privacy first.' },
        ],
      },
    },
    'courses/c-community-health': {
      'l-ch-1': {
        icon: 'health',
        vUrl: 'https://www.youtube.com/watch?v=ObuaXhtKbVY',
        vTitle: 'The Connection Between Memory & Sleep | National Science Foundation News',
        flashcards: [
          { front: 'What is Memory Consolidation?', back: 'The biological process during slow-wave and REM sleep that stabilizes new learning into long-term memory.', hint: 'Happens while you sleep.' },
          { front: 'Why seek morning daylight?', back: 'Morning light signals alertness and calibrates evening melatonin release for deeper sleep.', hint: 'Circadian anchor.' },
        ],
        slides: [
          { icon: 'health', title: 'Why Sleep Is Active Brain Maintenance', bullets: ['Slow-wave and REM sleep replay newly learned skills', 'Brain clears waking metabolic waste during deep rest'], note: 'Sleep science.' },
        ],
      },
    },
  };
  for (const [ckey, lessonPatchMap] of Object.entries(starterAidPatch)) {
    const rec = dbData[ckey] as { lessons?: Array<Record<string, unknown>> } | undefined;
    if (rec && Array.isArray(rec.lessons)) {
      rec.lessons = rec.lessons.map((l) => {
        const patch = lessonPatchMap[String(l.id || '')];
        if (!patch) return l;
        return {
          ...l,
          icon: l.icon || patch.icon,
          vUrl: l.vUrl || patch.vUrl,
          vTitle: l.vTitle || patch.vTitle,
          flashcards: Array.isArray(l.flashcards) && l.flashcards.length ? l.flashcards : patch.flashcards,
          slides: Array.isArray(l.slides) && l.slides.length ? l.slides : patch.slides,
        };
      });
    }
  }

  // Non-destructive expansion courses ("YES MANAY" expanded catalog across Free & Paid ETB/USD)
  const extraCourses: Array<Record<string, unknown>> = [
    {
      id: 'c-python-foundations',
      title: 'Python Coding & Problem Solving for Beginners',
      category: 'Code & Computing',
      dept: 'd-tech',
      level: 'Beginner',
      language: 'English',
      audience: 'all',
      pricingType: 'free',
      price: 'Free',
      byline: 'Dr. Selamawit Tadesse',
      description: 'Write, test, and run Python programs directly inside the Academy browser notebook — variables, loops, functions, and real data tasks.',
      status: 'published',
      published: true,
      license: 'Own work',
      srcTitle: 'Python Coding & Problem Solving for Beginners',
      srcAuthor: 'Dr. Selamawit Tadesse',
      licSet: 1,
      authorId: 'instructor-1',
      createdAt: now - 86400000 * 4,
      updatedAt: now - 14400000,
      outcomes: [
        'Write clean Python variables, conditionals, and loops without installation.',
        'Break everyday calculations and study schedules into reusable Python functions.',
      ],
      lessons: [
        {
          id: 'l-py-1',
          icon: 'code',
          module: 'Module 1 · Thinking in Code',
          title: 'Variables, Input & First Runnable Python Programs',
          minutes: 7,
          objective: 'Turn plain problems into step-by-step Python variables and calculations.',
          vUrl: 'https://www.youtube.com/watch?v=kqtD5dpn9C8',
          vTitle: 'Python for Beginners - Learn Python in 1 Hour | Programming with Mosh',
          content: `# Every Program Stores & Transforms Values
Variables give clear names to data in memory—such as learner names, study minutes, or prices in ETB and USD.

# Clear Rules Make Reliable Code
- Choose descriptive names like study_minutes instead of x.
- Keep calculations explicit step by step.
- Test with small sample inputs before running larger data.`,
          points: [
            'Variables name and hold data clearly inside Python memory.',
            'Descriptive names reduce bugs when scripts grow.',
            'Test small calculations first and verify output formatting.',
          ],
          flashcards: [
            { front: 'Why avoid vague variable names like x or a?', back: 'Clear names such as tuition_etb make code readable and prevent logic bugs.', hint: 'Code readability.' },
            { front: 'What does print(f"Total: {total}") do?', back: 'Formats values dynamically inside a Python f-string so output is human-friendly.', hint: 'Formatted string output.' },
          ],
          slides: [
            { icon: 'code', title: 'Variables Store Meaning, Not Just Numbers', bullets: ['Use snake_case names like lesson_minutes = 15', 'Combine variables cleanly with f-strings'], note: 'Run the live example together.' },
            { icon: 'study', title: 'Test Small Inputs First', bullets: ['Verify one edge case at a time', 'Read traceback messages calmly from bottom to top'], note: 'Encourage debugging mindset.' },
          ],
          code: ['study_min = 25\ndays = 5\nprint(f"Weekly focus: {study_min * days} minutes")'],
          practice: 'Modify the Python code cell above to compute monthly study hours in both hours and minutes.',
          quiz: [
            {
              id: 'q-py-1a',
              prompt: 'Which variable name best follows Python clarity conventions?',
              options: ['x1', 'coursePriceEtbValue', 'course_price_etb', 'tmp'],
              answer: 2,
              explain: 'Lowercase snake_case descriptive names like course_price_etb make Python scripts easy to maintain.',
            },
          ],
        },
        {
          id: 'l-py-2',
          icon: 'code',
          module: 'Module 2 · Loops & Functions',
          title: 'Functions That Repeat Work Safely',
          minutes: 7,
          objective: 'Package repeatable logic into Python functions with return values.',
          vUrl: 'https://www.youtube.com/watch?v=9Os0o3wzS_I',
          vTitle: 'Python Tutorial for Beginners: Functions | Corey Schafer',
          content: `# Define Once, Reuse Everywhere
Functions turn repeated math or text cleanup into a named block you can test once and call anywhere.

# Return Instead of Only Printing
Returning values lets callers combine results, save files, or convert currencies accurately.`,
          points: [
            'Functions package repeatable steps under one clean name.',
            'Prefer returning computed values over side-effect prints.',
            'Add a short docstring explaining expected inputs and return type.',
          ],
          flashcards: [
            { front: 'Why return values from functions?', back: 'Returned values can be reused in further calculations, tests, or UI formatting.', hint: 'Composability.' },
            { front: 'What keyword defines a Python function?', back: 'def — followed by function_name(params):', hint: 'Function definition.' },
          ],
          slides: [
            { icon: 'code', title: 'From Scripts to Functions', bullets: ['def etb_to_usd(etb, rate): return round(etb / rate, 2)', 'Keep functions short and focused on one task'], note: 'Live currency example.' },
          ],
          code: ['def study_pct(done, total):\n    return round(done / total * 100) if total else 0\n\nprint(study_pct(7, 8), "% completed")'],
          practice: 'Write a function convert_birr_usd(etb, rate=125) and print the result for 850 ETB.',
          quiz: [
            {
              id: 'q-py-2a',
              prompt: 'What happens if a Python function prints a value without returning it?',
              options: [
                'Calling code receives None instead of the computed result',
                'Python automatically converts prints into return values',
                'The script raises a SyntaxError immediately',
                'Loops run twice as fast',
              ],
              answer: 0,
              explain: 'Functions without an explicit return statement implicitly return None.',
            },
          ],
        },
      ],
    },
    {
      id: 'c-grant-writing',
      title: 'Practical Grant & Community Proposal Writing',
      category: 'Business & Entrepreneurship',
      dept: 'd-biz',
      level: 'Intermediate',
      language: 'English',
      audience: 'all',
      pricingType: 'free',
      price: 'Free',
      byline: 'Mohammed Tura · Long life learning Academy',
      description: 'Draft clear problem statements, measurable outcomes, community budgets, and partner-ready grant proposals tailored for local NGOs, educators, and social ventures.',
      status: 'published',
      published: true,
      license: 'Own work',
      srcTitle: 'Practical Grant & Community Proposal Writing',
      srcAuthor: 'Mohammed Tura',
      licSet: 1,
      authorId: 'owner-1',
      createdAt: now - 86400000 * 5,
      updatedAt: now - 10800000,
      outcomes: [
        'Write an evidence-backed problem statement with local data and beneficiary voice.',
        'Align activities, indicators, and transparent line-item budgets.',
      ],
      lessons: [
        {
          id: 'l-gw-1',
          icon: 'business',
          module: 'Module 1 · Framing Need & Impact',
          title: 'Problem Statements That Funders Trust',
          minutes: 6,
          objective: 'Connect urgent community needs to verifiable evidence and clear beneficiaries.',
          vUrl: 'https://www.youtube.com/watch?v=9xJ-y9x5h3M',
          vTitle: 'Grant Writing 101: How to Write a Winning Problem Statement',
          content: `# Lead With Evidence and Human Context
Funders support proposals that combine grounded local facts with practical implementation capacity—never vague slogans.

# Three Questions Every Strong Need Statement Answers
1. Who is directly affected and in which geography?
2. What verifiable gap exists today?
3. Why is your team positioned to partner responsibly with that community?`,
          points: [
            'Anchor every need statement in specific beneficiaries and verified evidence.',
            'Avoid exaggerated claims; transparent constraints build funder confidence.',
            'Connect problem directly to the proposed solution and budget.',
          ],
          flashcards: [
            { front: 'Three Elements of a Problem Statement', back: 'Who is affected + verifiable evidence of the gap + why your team can partner effectively.', hint: 'Who, What Evidence, Why Now.' },
            { front: 'What destroys credibility in a grant draft?', back: 'Unverified statistics, inflated promises, or mismatched budget lines.', hint: 'Funders verify logic.' },
          ],
          slides: [
            { icon: 'business', title: 'Evidence Over Slogans', bullets: ['Cite concrete local metrics and beneficiary input', 'Show exact scope achievable within your budget'], note: 'Keep language crisp.' },
          ],
          practice: 'Draft a 4-sentence problem statement for a community literacy or health project in your region.',
          quiz: [
            {
              id: 'q-gw-1a',
              prompt: 'Which feature makes a grant problem statement strongest to reviewers?',
              options: [
                'Sweeping promises to solve everything globally',
                'Specific beneficiary data paired with a realistic scope',
                'Technical jargon hidden behind long paragraphs',
                'Omitting baseline constraints',
              ],
              answer: 1,
              explain: 'Clear beneficiary scope plus verifiable local data gives reviewers confidence in delivery.',
            },
          ],
        },
        {
          id: 'l-gw-2',
          icon: 'business',
          module: 'Module 2 · Budgets & Indicators',
          title: 'Transparent Budgets & SMART Outcomes',
          minutes: 6,
          objective: 'Match project activities with realistic line items and verifiable KPIs.',
          vUrl: 'https://www.youtube.com/watch?v=3v3zV-0C6rY',
          vTitle: 'How to Build a Simple Grant Budget',
          content: `# Every Budget Line Tells a Story
Each expense—facilitator stipends, printed booklets, mobile internet bundles, or monitoring visits—must trace back to an activity in the workplan.`,
          points: [
            'Tie every budget line directly to a named activity.',
            'Specify currency clearly (ETB / USD) and unit basis.',
            'Keep at least 2 realistic indicators per outcome.',
          ],
          flashcards: [
            { front: 'Golden Rule of Grant Budgeting', back: 'Zero mystery expenses: every cost line must visibly support a named activity in your narrative.', hint: 'Narrative + numbers match.' },
          ],
          slides: [
            { icon: 'ppt', title: 'Narrative Meets Budget', bullets: ['Unit cost x quantity x months = transparent total', 'List both ETB local costs and any USD software/fees clearly'], note: 'Verify math.' },
          ],
          practice: 'Outline 4 transparent budget lines for a 12-week youth workshop in ETB or USD.',
          quiz: [
            {
              id: 'q-gw-2a',
              prompt: 'What is essential when a budget lists workshop facilitators?',
              options: [
                'A single round lump sum without days or rates',
                'Clear unit rates, number of days, and connection to scheduled workshops',
                'Leaving currency unspecified',
                'Guessing totals after submission',
              ],
              answer: 1,
              explain: 'Clear unit calculations justify costs and accelerate funder approval.',
            },
          ],
        },
      ],
    },
    {
      id: 'c-multilingual-study',
      title: 'Multilingual Study & Academic Communication (EN / አማርኛ / Afaan Oromo)',
      category: 'Languages & Communication',
      dept: 'd-lang',
      level: 'Beginner',
      language: 'Multilingual',
      audience: 'all',
      pricingType: 'free',
      price: 'Free',
      byline: 'Academy Language Circle',
      description: 'Build bilingual note-taking, academic vocabulary mapping, and clear technical writing across English, Amharic, and Afaan Oromo.',
      status: 'published',
      published: true,
      license: 'Own work',
      srcTitle: 'Multilingual Study & Academic Communication',
      srcAuthor: 'Academy Language Circle',
      licSet: 1,
      authorId: 'owner-1',
      createdAt: now - 86400000 * 6,
      updatedAt: now - 9000000,
      outcomes: [
        'Use dual-column concept notes to bridge English terminology with mother-tongue understanding.',
        'Verify translated academic terms without losing technical precision.',
      ],
      lessons: [
        {
          id: 'l-ml-1',
          icon: 'book',
          module: 'Module 1 · Concept Bridging',
          title: 'Bilingual Glossaries for Deep Comprehension',
          minutes: 5,
          objective: 'Connect mother-tongue intuition with global academic vocabulary.',
          vUrl: 'https://www.youtube.com/watch?v=MMmOLN5zBLY',
          vTitle: 'The benefits of a bilingual brain | Mia Nacamulli | TED-Ed',
          content: `# Think in Your Strongest Language, Communicate Globally
Understanding grows fastest when you anchor complex terms in your home language first, then map exact technical equivalents in English, Arabic, or French.`,
          points: [
            'Create a personal 3-column glossary: Term | Home Language Meaning | Real Example.',
            'Check false friends before using machine translation in formal writing.',
          ],
          flashcards: [
            { front: '3-Column Study Glossary', back: 'Target term + Mother-tongue explanation + Concrete real-world sentence.', hint: 'Bridges comprehension.' },
            { front: 'Lifelong Learning (Amharic / Afaan Oromo)', back: 'የዕድሜ ልክ ትምህርት / Barumsa bara jireenyaa', hint: 'Academy glossary.' },
          ],
          slides: [
            { icon: 'book', title: 'Think Deeply Across Languages', bullets: ['Comprehension deepens when concepts connect to lived speech', 'Always double-check specialized science & legal terms'], note: 'Encourage multilingual flashcards.' },
          ],
          practice: 'Add three technical words from your field with definitions in two languages you use.',
          quiz: [
            {
              id: 'q-ml-1a',
              prompt: 'Why should learners maintain a personal bilingual glossary alongside course notes?',
              options: [
                'To memorize spelling without meaning',
                'To anchor complex academic terms in deep mother-tongue comprehension',
                'To skip reading source texts',
                'To avoid classroom discussion',
              ],
              answer: 1,
              explain: 'Mapping concepts to your strongest language deepens long-term recall and accurate usage.',
            },
          ],
        },
      ],
    },
    {
      id: 'c-pro-project-mgmt',
      title: 'Applied Project Management, Monitoring & Evaluation (M&E)',
      category: 'Business & Entrepreneurship',
      dept: 'd-biz',
      level: 'Advanced',
      language: 'English',
      audience: 'all',
      pricingType: 'paid',
      priceEtb: 850,
      priceUsd: 15,
      price: '850 ETB / $15 USD',
      premium: true,
      byline: 'Mohammed Tura, MBA · Long life learning Academy',
      description: 'Master project charters, milestone planning, risk registers, logical frameworks (LogFrames), and participatory Monitoring & Evaluation for Ethiopia & global NGOs.',
      status: 'published',
      published: true,
      license: 'Own work',
      srcTitle: 'Applied Project Management, Monitoring & Evaluation (M&E)',
      srcAuthor: 'Mohammed Tura',
      licSet: 1,
      authorId: 'owner-1',
      createdAt: now - 86400000 * 7,
      updatedAt: now - 7200000,
      outcomes: [
        'Build a 1-page project charter defining scope, stakeholders, and clear sign-off criteria.',
        'Construct a measurable LogFrame linking inputs, outputs, outcomes, and means of verification.',
      ],
      lessons: [
        {
          id: 'l-pm-1',
          icon: 'business',
          module: 'Module 1 · Project Charter & Scope (Free Preview)',
          title: 'Scope, Stakeholders & Preventing Scope Creep',
          minutes: 7,
          objective: 'Define clear project boundaries before spending time or budget.',
          vUrl: 'https://www.youtube.com/watch?v=BOU1YP5NZVA',
          vTitle: 'Project Management Basics for Beginners | Adriana Girdler',
          content: `# Why Projects Drift
Most delays come not from bad intentions, but from unclear scope boundaries and silent stakeholder assumptions.

# The 1-Page Charter Checklist
- Goal & Out-of-Scope items written side by side
- Named Decision Owner (Sponsor)
- Core Deliverables, Milestones, and Quality Criteria`,
          points: [
            'Write both In-Scope AND Out-of-Scope explicitly in every project charter.',
            'Assign one accountable decision owner per milestone.',
            'Review risk triggers early rather than waiting for emergencies.',
          ],
          flashcards: [
            { front: 'What is Scope Creep?', back: 'Uncontrolled expansion of deliverables without matching time, staff, or budget adjustments.', hint: 'Controlled via charters.' },
            { front: 'Why list Out-of-Scope items?', back: 'Explicitly naming what you will NOT do prevents silent stakeholder misunderstandings.', hint: 'Protects team capacity.' },
          ],
          slides: [
            { icon: 'business', title: 'Clarity Beats Heroics', bullets: ['1-page Charter aligns sponsors and field teams early', 'Pair every deliverable with objective acceptance criteria'], note: 'Free preview lesson for all learners.' },
          ],
          practice: 'Write 3 In-Scope deliverables and 2 Out-of-Scope boundaries for a training launch.',
          quiz: [
            {
              id: 'q-pm-1a',
              prompt: 'How does an explicit Out-of-Scope list protect a project schedule?',
              options: [
                'It eliminates all reporting duties',
                'It aligns stakeholders early on what will not be built without formal change approval',
                'It doubles the project budget automatically',
                'It removes the need for quality assurance',
              ],
              answer: 1,
              explain: 'Documenting what is excluded stops unbudgeted extra requests from silently derailing milestones.',
            },
          ],
        },
        {
          id: 'l-pm-2',
          icon: 'ppt',
          module: 'Module 2 · LogFrames & Indicators',
          title: 'Designing Verifiable M&E Frameworks',
          minutes: 8,
          objective: 'Separate outputs from real human outcomes and plan clean data collection.',
          vUrl: 'https://www.youtube.com/watch?v=tS2k5F4rT5E',
          vTitle: 'Logical Framework Approach (LogFrame) Explained Clearly',
          content: `# Outputs vs. Outcomes
Training 120 youth is an Output. Demonstrating that 75% pass competency assessments and apply skills 90 days later is an Outcome.`,
          points: [
            'Outputs count deliverables completed; outcomes measure sustained capability change.',
            'Define source data, frequency, and responsibility for every indicator.',
          ],
          flashcards: [
            { front: 'Output vs. Outcome Example', back: 'Output: 40 workshops held. Outcome: 80% of learners achieve mastery and retain knowledge.', hint: 'Count vs. change.' },
          ],
          slides: [
            { icon: 'ppt', title: 'Indicators Need Means of Verification', bullets: ['Name the exact register, survey, or LMS log verifying each KPI', 'Collect only data you genuinely review for decisions'], note: 'Paid certificate track.' },
          ],
          practice: 'Draft one Output indicator and one Outcome indicator with its Means of Verification.',
          quiz: [
            {
              id: 'q-pm-2a',
              prompt: 'Which metric represents an Outcome rather than an Output?',
              options: [
                'Printing 500 course handbooks',
                'Percent of graduates demonstrating target skills 3 months after completion',
                'Booking 4 seminar rooms',
                'Sending 200 invitation messages',
              ],
              answer: 1,
              explain: 'Outcomes capture real change in capability or behavior among participants.',
            },
          ],
        },
      ],
    },
    {
      id: 'c-ai-course-design',
      title: 'Designing High-Impact Digital Courses with Free AI Tools',
      category: 'Technology & AI',
      dept: 'd-tech',
      level: 'Intermediate',
      language: 'English',
      audience: 'all',
      pricingType: 'paid',
      priceEtb: 650,
      priceUsd: 12,
      price: '650 ETB / $12 USD',
      premium: true,
      byline: 'Dr. Selamawit Tadesse & Long life learning Academy',
      description: 'Learn backward course design, interactive HTML/React adoption into Academy paths, narrated slide animations, flashcards, quizzes, and ethical social sharing.',
      status: 'published',
      published: true,
      license: 'Own work',
      srcTitle: 'Designing High-Impact Digital Courses with Free AI Tools',
      srcAuthor: 'Dr. Selamawit Tadesse',
      licSet: 1,
      authorId: 'owner-1',
      createdAt: now - 86400000 * 8,
      updatedAt: now - 3600000,
      outcomes: [
        'Structure multimedia lessons containing slides, flashcards, audio narration, quizzes, and curated videos.',
        'Convert existing slide decks, notes, or coded interactives into sequential Academy lessons.',
      ],
      lessons: [
        {
          id: 'l-acd-1',
          icon: 'video',
          module: 'Module 1 · Multimodal Lesson Architecture (Free Preview)',
          title: 'Combining Video, Audio, PPT, Icons & Flashcards',
          minutes: 6,
          objective: 'Design accessible lessons that work smoothly on Android, iPhone, Tablet, and Desktop.',
          vUrl: 'https://www.youtube.com/watch?v=d4yCjjGotxs',
          vTitle: 'How to Structure an Engaging Online Course',
          content: `# Teach Through Multiple Modalities
Learners on mobile phones need short, clear modules with synchronized audio narration, visual slide cards, active recall flashcards, and low-bandwidth text fallbacks.`,
          points: [
            'Pair concise text with spoken narration, slide bullets, and flashcards.',
            'Use relevant curated external videos to demonstrate real-world examples.',
            'Design every touch control for one-hand mobile accessibility.',
          ],
          flashcards: [
            { front: 'Why bundle flashcards with video lessons?', back: 'Videos explain concepts quickly; flashcards build active recall and long-term retention.', hint: 'Multimodal design.' },
          ],
          slides: [
            { icon: 'video', title: 'Mobile-First Course Craft', bullets: ['Short 5–8 minute focused lessons', 'Every lesson carries Video + Audio + PPT + Icons + Flashcards'], note: 'Academy golden standard.' },
          ],
          practice: 'List one topic you teach and write 2 flashcard Q&As plus 1 practice task.',
          quiz: [
            {
              id: 'q-acd-1a',
              prompt: 'Why should mobile-ready courses offer both multimedia slides and clean readable text?',
              options: [
                'To increase file bloat intentionally',
                'So learners in both high-speed and low-bandwidth settings can finish every lesson',
                'To prevent audio playback',
                'Only desktop users need captions',
              ],
              answer: 1,
              explain: 'Multimodal delivery ensures equitable access across devices and network speeds.',
            },
          ],
        },
        {
          id: 'l-acd-2',
          icon: 'ai',
          module: 'Module 2 · Ethical AI Co-Authoring',
          title: 'Drafting With Gemini & DeepSeek — With Human Review',
          minutes: 6,
          objective: 'Use free AI models responsibly while preserving local context and licensure attribution.',
          vUrl: 'https://www.youtube.com/watch?v=jC4v5AS4RIM',
          vTitle: 'Prompt Engineering Tutorial for Educators',
          content: `# AI Drafts, Educators Refine
Free AI tools save hours generating quiz distractors, slide outlines, and flashcards—yet educators must review every technical claim, cultural example, and attribution line before publishing.`,
          points: [
            'Supply source outlines and clear learning outcomes in your prompt.',
            'Audit every quiz question answer key and license attribution before launch.',
          ],
          flashcards: [
            { front: 'Human Gate in AI Course Building', back: 'Educators review technical facts, cultural examples, and open-license attributions before publishing.', hint: 'Quality first.' },
          ],
          slides: [
            { icon: 'ai', title: 'Fast Drafting, Rigorous Review', bullets: ['Provide outcomes -> request modules, flashcards & 3-option MCQs', 'Verify citations & external video links before learners enroll'], note: 'Academy standard.' },
          ],
          practice: 'Write a structured prompt specifying audience, level, and 3 outcomes for your next course.',
          quiz: [
            {
              id: 'q-acd-2a',
              prompt: 'What must happen after AI drafts course lessons and quizzes?',
              options: [
                'Publish instantaneously without reading them',
                'Human review of factual accuracy, quiz keys, cultural fit, and attributions',
                'Delete all practice tasks',
                'Remove lesson objectives',
              ],
              answer: 1,
              explain: 'Human review protects instructional rigor and factual integrity.',
            },
          ],
        },
      ],
    },
  ];

  for (const ec of extraCourses) {
    const k = 'courses/' + String(ec.id);
    if (!dbData[k]) {
      dbData[k] = ec;
    }
  }

  // Assign starter departments onto starter courses if not yet set
  const deptMap: Record<string, string> = {
    'courses/c-lead-yourself': 'd-lead',
    'courses/c-ai-literacy': 'd-tech',
    'courses/c-community-health': 'd-health',
    'courses/c-python-foundations': 'd-tech',
    'courses/c-grant-writing': 'd-biz',
    'courses/c-multilingual-study': 'd-lang',
    'courses/c-pro-project-mgmt': 'd-biz',
    'courses/c-ai-course-design': 'd-tech',
  };
  for (const [key, deptId] of Object.entries(deptMap)) {
    const rec = dbData[key] as Record<string, unknown> | undefined;
    if (rec) {
      if (!rec.dept) rec.dept = deptId;
      if (/^CC\s+/i.test(String(rec.license || '')) && !rec.srcTitle && !rec.srcAuthor) {
        rec.license = 'Own work';
      }
    }
  }

  // Seed starter competencies if none exist
  const hasComps = Object.keys(dbData).some((k) => k.startsWith('comps/'));
  if (!hasComps) {
    dbData['comps/comp-1'] = {
      id: 'comp-1',
      title: 'Personal Mastery & Reflective Action',
      domain: 'Leadership & Life Skills',
      statement: 'Demonstrate consistent self-leadership through structured weekly focus blocks, honest after-action reviews, and a service-centered personal charter.',
      bands: ['secondary', 'tertiary', 'adult'],
      fourC: 'character',
      prereq: [],
      courses: ['c-lead-yourself'],
      fv: '1.0.0',
      status: 'active',
      align: [{ framework: 'UNESCO Life Skills', code: 'LS-01', match: 'exact' }],
      standards: [
        {
          id: 'st-1',
          text: 'Direct personal attention, daily habits, and community service intentionally.',
          objectives: [
            {
              id: 'ob-1',
              text: 'Build and audit a sustainable weekly learning rhythm and personal charter.',
              criteria: [
                {
                  id: 'cr-1',
                  text: 'Produces a concrete personal charter and documents at least one week of structured reflection and habit adjustment.',
                  types: ['reflection', 'project'],
                  levels: {
                    Emerging: 'Lists general wishes without specific habits or reflections.',
                    Developing: 'Drafts a charter and names habits, with brief notes on setbacks.',
                    Proficient: 'Connects daily habits to a clear charter and evaluates setbacks using an after-action review.',
                    Advanced: 'Demonstrates measurable consistency, peer accountability, and community benefit over multiple weeks.',
                  },
                },
              ],
            },
          ],
        },
      ],
      snap: {},
      history: [],
      updatedAt: now,
      by: 'owner-1',
    };

    dbData['comps/comp-2'] = {
      id: 'comp-2',
      title: 'Responsible AI Use & Source Verification',
      domain: 'Technology & AI',
      statement: 'Use generative AI critically as a learning partner while protecting personal privacy and verifying claims against primary sources.',
      bands: ['secondary', 'tertiary', 'adult'],
      fourC: 'critical',
      prereq: [],
      courses: ['c-ai-literacy'],
      fv: '1.0.0',
      status: 'active',
      align: [{ framework: 'UNESCO AI Competency', code: 'AI-ETH-02', match: 'aligned' }],
      standards: [
        {
          id: 'st-2',
          text: 'Apply human judgment, safeguarding, and citation verification to AI-assisted work.',
          objectives: [
            {
              id: 'ob-2',
              text: 'Redact sensitive personal data and corroborate AI claims against authoritative sources.',
              criteria: [
                {
                  id: 'cr-2',
                  text: 'Identifies hallucination risks, anonymizes prompt inputs, and documents source checks.',
                  types: ['quiz', 'project', 'reflection'],
                  levels: {
                    Emerging: 'Accepts AI responses at face value without verification.',
                    Developing: 'Notes that AI can be wrong and avoids obvious personal identifiers.',
                    Proficient: 'Consistently strips identifying details and cites authoritative verification for key facts.',
                    Advanced: 'Critiques subtle AI bias or fabrication and models transparent AI disclosure for peers.',
                  },
                },
              ],
            },
          ],
        },
      ],
      snap: {},
      history: [],
      updatedAt: now,
      by: 'owner-1',
    };

    dbData['comps/comp-3'] = {
      id: 'comp-3',
      title: 'Evidence-Based Brain & Community Health Habits',
      domain: 'Health & Wellbeing',
      statement: 'Design and apply practical sleep, stress-regulation, and nutrition routines grounded in cognitive neuroscience.',
      bands: ['tertiary', 'adult'],
      fourC: 'communication',
      prereq: [],
      courses: ['c-community-health'],
      fv: '1.0.0',
      status: 'active',
      align: [{ framework: 'WHO Health Literacy', code: 'HL-03', match: 'related' }],
      standards: [
        {
          id: 'st-3',
          text: 'Translate neuroscience principles of sleep and stress into accessible household habits.',
          objectives: [
            {
              id: 'ob-3',
              text: 'Design a feasible family or community sleep and recovery routine.',
              criteria: [
                {
                  id: 'cr-3',
                  text: 'Explains memory consolidation accurately and tracks a realistic habit experiment.',
                  types: ['reflection', 'project'],
                  levels: {
                    Emerging: 'Recalls basic sleep advice without explaining brain mechanisms.',
                    Developing: 'Links sleep to memory and attempts a partial routine change.',
                    Proficient: 'Clearly connects circadian cues and memory consolidation to a tracked habit plan.',
                    Advanced: 'Adapts evidence-based routines for family or community constraints and teaches others clearly.',
                  },
                },
              ],
            },
          ],
        },
      ],
      snap: {},
      history: [],
      updatedAt: now,
      by: 'owner-1',
    };
  }

  // Seed starter Cross-lingual Language Exchange deck & resources if missing
  const hasXlResources = Object.values(dbData).some((v) => Boolean(v && typeof v === 'object' && (v as Record<string, unknown>).xl));
  if (!hasXlResources) {
    dbData['resources/xr-deck-1'] = {
      id: 'xr-deck-1',
      xl: true,
      cid: '',
      type: 'deck',
      lang: 'om',
      instr: 'en',
      title: 'Everyday Academy Phrases (English · Afaan Oromo · Amharic · Arabic)',
      skills: ['greetings', 'study-habits', 'community'],
      q: 0.9,
      d: 2.2,
      year: String(new Date().getFullYear()),
      at: now,
      by: 'owner-1',
      items: [
        { id: 'xw1', s: ['greetings'], t: { en: 'Peace be with you — how are you?', om: 'Nagaan siif haa ta’u — akkam jirta?', am: 'ሰላም ለአንተ ይሁን — እንዴት ነህ?', ar: 'السلام عليكم — كيف حالك؟' } },
        { id: 'xw2', s: ['greetings'], t: { en: 'I am well, thank you very much.', om: 'Nagaan jira, galatoomi guddaa.', am: 'ደህና ነኝ፣ በጣም አመሰግናለሁ።', ar: 'أنا بخير، شكراً جزيلاً.' } },
        { id: 'xw3', s: ['study-habits'], t: { en: 'Let us learn and teach each other.', om: 'Kottaa waliin baranna, walis barsiisna.', am: 'አብረን እንማርና እንተማመር።', ar: 'لنتعلّم معاً ويعلّم بعضنا بعضاً.' } },
        { id: 'xw4', s: ['study-habits'], t: { en: 'Please explain this idea slowly.', om: 'Maaloo yaada kana suuta ibsi.', am: 'እባክህ ይህን ሐሳብ በዝግታ አስረዳኝ።', ar: 'من فضلك اشرح هذه الفكرة ببطء.' } },
        { id: 'xw5', s: ['study-habits'], t: { en: 'Knowledge grows when you share it.', om: 'Beekumsi yeroo qoodamu guddata.', am: 'ዕውቀት ሲካፈሉት ያድጋል።', ar: 'يزداد العلم عندما تشاركه مع الآخرين.' } },
        { id: 'xw6', s: ['community'], t: { en: 'What did you practice today?', om: 'Har’a maal shaakalte?', am: 'ዛሬ ምን ተለማመድክ?', ar: 'ماذا تدرّبت اليوم؟' } },
      ],
    };

    dbData['resources/xr-res-en-1'] = {
      id: 'xr-res-en-1',
      xl: true,
      cid: '',
      type: 'reading',
      lang: 'en',
      instr: 'en',
      title: 'Reflective Study: Asking Better Questions',
      skills: ['study-habits', 'reflection'],
      text: 'Strong learners pause after each paragraph to ask what problem an idea solves, what assumption it rests on, and where they can test it in daily life.',
      source: 'Long Life Vision Academy',
      year: String(new Date().getFullYear()),
      q: 0.85,
      d: 3.8,
      at: now,
      by: 'owner-1',
    };

    dbData['resources/xr-res-om-1'] = {
      id: 'xr-res-om-1',
      xl: true,
      cid: '',
      type: 'reading',
      lang: 'om',
      instr: 'en',
      title: 'Barumsa Qulqulluu fi Gaaffii Gaafachuu',
      skills: ['study-habits', 'reflection'],
      text: 'Barattoonni ciccimoon erga dubbisanii booda dhaabbatanii yaanni kun rakkoo akkamii akka furuufi jireenya guyyaa keessatti akkamitti akka hojiirra oolu of gaafatu.',
      source: 'Long Life Vision Academy',
      year: String(new Date().getFullYear()),
      q: 0.84,
      d: 3.6,
      at: now,
      by: 'owner-1',
    };

    dbData['resources/xr-res-am-1'] = {
      id: 'xr-res-am-1',
      xl: true,
      cid: '',
      type: 'reading',
      lang: 'am',
      instr: 'en',
      title: 'ጥልቅ ጥናትና የተሻሉ ጥያቄዎችን መጠየቅ',
      skills: ['study-habits', 'reflection'],
      text: 'ጠንካራ ተማሪዎች ከእያንዳንዱ አንቀጽ በኋላ ቆም ብለው ሐሳቡ ምን ችግር እንደሚፈታ እና በዕለት ተዕለት ሕይወት እንዴት እንደሚተገበር ይጠይቃሉ።',
      source: 'Long Life Vision Academy',
      year: String(new Date().getFullYear()),
      q: 0.84,
      d: 3.9,
      at: now,
      by: 'owner-1',
    };

    dbData['resources/xr-res-ar-1'] = {
      id: 'xr-res-ar-1',
      xl: true,
      cid: '',
      type: 'reading',
      lang: 'ar',
      instr: 'en',
      title: 'الدراسة التأملية وطرح أسئلة أفضل',
      skills: ['study-habits', 'reflection'],
      text: 'يتوقف المتعلم الجاد بعد كل فقرة ليسأل عن المشكلة التي تعالجها الفكرة وكيف يمكن تطبيقها في الحياة اليومية.',
      source: 'Long Life Vision Academy',
      year: String(new Date().getFullYear()),
      q: 0.85,
      d: 4.0,
      at: now,
      by: 'owner-1',
    };
  }

  // Seed 50-year future-skills scenarios if missing
  const hasScenarios = Object.keys(dbData).some((k) => k.startsWith('scenarios/'));
  if (!hasScenarios) {
    const y0 = new Date().getFullYear();
    const horizon = `${y0}–${y0 + 50}`;
    dbData['scenarios/sc-1'] = {
      id: 'sc-1',
      at: now,
      by: 'owner-1',
      source: 'Academy Strategic Horizon Seed',
      name: 'Climate-Resilient Agro-Tech & Distributed Clean Grid',
      summary: 'Solar microgrids, soil sensors, and water-harvesting engineering expand across East African rural towns, creating demand for hybrid field technicians who combine agronomy, renewable maintenance, and mobile telemetry.',
      drivers: ['Distributed solar & storage cost drops', 'Rainfall variability & precision irrigation', 'Rural youth digital connectivity'],
      skills: ['Solar microgrid maintenance', 'Agro-ecology & soil sensing', 'Data literacy', 'Community cooperative management', 'Preventative equipment diagnostics'],
      confidence: 'medium',
      horizon,
      evidence: [],
      ratings: {},
      reviewBy: now + 90 * 86400000,
    };
    dbData['scenarios/sc-2'] = {
      id: 'sc-2',
      at: now,
      by: 'owner-1',
      source: 'Academy Strategic Horizon Seed',
      name: 'Multilingual Human-in-the-Loop Knowledge & Civic Services',
      summary: 'AI handles first-pass translation and drafting, while human specialists audit accuracy, cultural fit, and ethics across Amharic, Afaan Oromo, Arabic, and English in education, law, and public services.',
      drivers: ['Low-resource language AI expansion', 'Demand for verified local-language documentation', 'Strict privacy and human accountability standards'],
      skills: ['Cross-lingual auditing', 'AI output verification', 'Terminology stewardship', 'Teaching & mentorship', 'Ethical data governance'],
      confidence: 'medium',
      horizon,
      evidence: [],
      ratings: {},
      reviewBy: now + 90 * 86400000,
    };
    dbData['scenarios/sc-3'] = {
      id: 'sc-3',
      at: now,
      by: 'owner-1',
      source: 'Academy Strategic Horizon Seed',
      name: 'Rapid Urbanization & Preventative Community Health Networks',
      summary: 'Growing cities pair neighborhood health workers with diagnostic triage tools, prioritizing mental resilience, maternal nutrition, sleep science, and clean-environment design.',
      drivers: ['Urban demographic growth', 'Rising chronic stress and lifestyle conditions', 'Decentralized primary-care teams'],
      skills: ['Community health communication', 'Neuroscience of stress & sleep', 'Basic epidemiology literacy', 'Empathetic coaching', 'Local nutrition planning'],
      confidence: 'low',
      horizon,
      evidence: [],
      ratings: {},
      reviewBy: now + 90 * 86400000,
    };
  }

  if (!dbData['config/reg']) {
    dbData['config/reg'] = {
      required: true,
      instructorRequired: true,
      enrol: 'paid',
      telebirr: '',
      payName: '',
      payNote: 'Every learner and instructor registration is reviewed by the Academy administrator.',
    };
  }

  if (!dbData['regs/instructor-1']) {
    dbData['regs/instructor-1'] = {
      id: 'instructor-1',
      name: 'Dr. Selamawit Tadesse',
      email: 'selam@llva.edu',
      phone: '+251 911 100200',
      region: 'Addis Ababa',
      role: 'instructor',
      expertise: 'AI & Digital Literacy',
      bio: 'University lecturer and curriculum designer focused on responsible AI education.',
      interests: 'Teaching AI & Digital Literacy',
      age: 'adult',
      consent: true,
      status: 'approved',
      instructorId: 'INST-2026-00001',
      at: now - 86400000 * 3,
      decidedBy: 'owner-1',
      decidedAt: now - 86400000 * 3,
    };
  }
  if (!dbData['grants/instructor-1']) {
    dbData['grants/instructor-1'] = {
      registered: true,
      instructor: true,
      role: 'instructor',
      instructorId: 'INST-2026-00001',
      at: now - 86400000 * 3,
      by: 'owner-1',
    };
  }

  if (!dbData['regs/learner-1']) {
    dbData['regs/learner-1'] = {
      id: 'learner-1',
      name: 'Dawit Bekele',
      email: 'dawit@llva.edu',
      phone: '+251 911 300400',
      region: 'Addis Ababa',
      role: 'learner',
      interests: 'Leadership and AI Literacy',
      pay: 'free',
      age: 'adult',
      consent: true,
      status: 'approved',
      studentId: 'LLVA-2026-00001',
      at: now - 86400000 * 2,
      decidedBy: 'owner-1',
      decidedAt: now - 86400000 * 2,
    };
  }
  if (!dbData['grants/learner-1']) {
    dbData['grants/learner-1'] = {
      registered: true,
      instructor: false,
      role: 'learner',
      studentId: 'LLVA-2026-00001',
      at: now - 86400000 * 2,
      by: 'owner-1',
    };
  }

  if (!dbData['regs/applicant-1']) {
    dbData['regs/applicant-1'] = {
      id: 'applicant-1',
      name: 'Hana Girma',
      email: 'hana@llva.edu',
      phone: '+251 911 223344',
      region: 'Hawassa, Sidama',
      role: 'instructor',
      expertise: 'Community Health & Biology',
      bio: 'Community health trainer and secondary science mentor.',
      interests: 'Teaching Community Health',
      age: 'adult',
      consent: true,
      status: 'pending',
      at: now - 3600000,
    };
  }
}

loadDb();
seedStarterData();
await persistDb();

// SSE clients for real-time onSnapshot notifications
const sseClients = new Set<express.Response>();

const PUBLIC_SSE_PREFIXES = [
  'courses/', 'assets/', 'comps/', 'resources/', 'talk/', 'slinks/', 'xlv/',
  'config/prefs', 'config/founder', 'config/departments', 'config/langs',
  'config/glossary', 'config/xling', 'config/learning', 'config/assistant',
  'config/approval', 'config/monet', 'config/reg', 'config/issuer',
  'config/cert', 'config/social', 'config/toolreg', 'config/airoute',
];

function broadcastDbChange(pathStr: string): void {
  if (!PUBLIC_SSE_PREFIXES.some((pfx) => pathStr.startsWith(pfx) || pathStr === pfx)) {
    return;
  }
  const payload = `data: ${JSON.stringify({ type: 'change', path: pathStr, at: Date.now() })}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

const DEMO_USERS: Record<string, { id: string; name: string; role: 'owner' | 'instructor' | 'learner'; email: string }> = {
  'owner-1': { id: 'owner-1', name: 'Academy Admin', role: 'owner', email: 'owner@llva.edu' },
  'instructor-1': { id: 'instructor-1', name: 'Dr. Selamawit Tadesse', role: 'instructor', email: 'selam@llva.edu' },
  'learner-1': { id: 'learner-1', name: 'Dawit Bekele', role: 'learner', email: 'dawit@llva.edu' },
  'applicant-1': { id: 'applicant-1', name: 'Hana Girma', role: 'learner', email: 'hana@llva.edu' },
};

// Server-side Admin authentication & HMAC session store
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const ADMIN_AUTH_KEY = '__admin_auth';
const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;

interface AdminAuthRecord {
  hash?: string;
  autoLockMin?: number;
  updatedAt?: number;
  updatedBy?: string;
}

interface AdminSessionRecord {
  id: string;
  uid: 'owner-1';
  email: string;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
  autoLockMin: number;
}

const activeAdminSessions = new Map<string, AdminSessionRecord>();
const adminLoginFailures = new Map<string, { fails: number; blockedUntil: number }>();

function getEnvAdminPasscode(): string {
  return String(process.env.ADMIN_PASSCODE || '').trim();
}

function getAdminAuthRecord(): AdminAuthRecord {
  const rec = dbData[ADMIN_AUTH_KEY];
  return rec && typeof rec === 'object' ? (rec as AdminAuthRecord) : {};
}

function getAdminAutoLockMin(): number {
  return Math.min(240, Math.max(5, Number(getAdminAuthRecord().autoLockMin) || 30));
}

function validateAdminPasswordStrength(raw: unknown): string | null {
  const pw = typeof raw === 'string' ? raw : '';
  if (pw.length < 8) return 'Use at least 8 characters for the Admin password.';
  if (pw.length > 128) return 'Password must be 128 characters or fewer.';
  if (/^(.)\1+$/.test(pw)) return 'Do not repeat a single character.';
  if (/^(0123|1234|2345|3456|4567|5678|6789)/.test(pw) && /^\d+$/.test(pw)) {
    return 'Avoid simple number sequences.';
  }
  if (pw === '54025402') return 'Choose a unique password.';
  return null;
}

function hashAdminPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyAdminPasswordHash(password: string, storedHash: string): boolean {
  const parts = String(storedHash || '').split(':');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  try {
    const derived = crypto.scryptSync(password, parts[0], 64);
    const expected = Buffer.from(parts[1], 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function verifyConstantTimeString(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hb = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(ha, hb);
}

function signAdminToken(id: string): string {
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(id).digest('hex');
  return `${id}.${sig}`;
}

function parseVerifiedTokenId(authHeader: unknown): string | null {
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const id = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!/^[a-f0-9]{48}$/.test(id) || !/^[a-f0-9]{64}$/.test(sig)) return null;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(id).digest('hex');
  try {
    if (!crypto.timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(expected, 'hex'))) {
      return null;
    }
  } catch {
    return null;
  }
  return id;
}

function verifyAdminRequest(req: express.Request): AdminSessionRecord | null {
  const id = parseVerifiedTokenId(req.headers.authorization);
  if (!id) return null;
  const sess = activeAdminSessions.get(id);
  if (!sess) return null;
  const now = Date.now();
  if (now > sess.expiresAt || now - sess.lastSeenAt > sess.autoLockMin * 60_000) {
    activeAdminSessions.delete(id);
    return null;
  }
  sess.lastSeenAt = now;
  return sess;
}

function issueAdminSession(): { token: string; session: AdminSessionRecord } {
  const id = crypto.randomBytes(24).toString('hex');
  const now = Date.now();
  const autoLockMin = getAdminAutoLockMin();
  const session: AdminSessionRecord = {
    id,
    uid: 'owner-1',
    email: 'owner@llva.edu',
    createdAt: now,
    lastSeenAt: now,
    expiresAt: now + ADMIN_SESSION_TTL_MS,
    autoLockMin,
  };
  activeAdminSessions.set(id, session);
  return { token: signAdminToken(id), session };
}

interface ActorInfo {
  uid: string;
  isOwner: boolean;
  isStaff: boolean;
  adminRole: string;
}

interface VerifiedFbUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

function resolveActor(req: express.Request): ActorInfo {
  const adminSess = verifyAdminRequest(req);
  if (adminSess) {
    return { uid: adminSess.uid, isOwner: true, isStaff: true, adminRole: 'super' };
  }
  const fbUser = (req as express.Request & { __fbUser?: VerifiedFbUser }).__fbUser;
  if (fbUser && fbUser.uid) {
    const isOwnerEmail =
      fbUser.email.toLowerCase() === OWNER_GOOGLE_EMAIL && fbUser.emailVerified;
    if (isOwnerEmail) {
      return { uid: fbUser.uid, isOwner: true, isStaff: true, adminRole: 'super' };
    }
    if (fbUser.emailVerified) {
      const rolesCfg = (dbData['config/roles'] && typeof dbData['config/roles'] === 'object'
        ? dbData['config/roles']
        : {}) as Record<string, { role?: string }>;
      const assigned = String(rolesCfg[fbUser.uid]?.role || '').trim();
      if (['super', 'content', 'finance', 'support', 'instructor'].includes(assigned)) {
        return { uid: fbUser.uid, isOwner: false, isStaff: true, adminRole: assigned };
      }
      const regDoc = dbData['regs/' + fbUser.uid] as { status?: string; role?: string } | undefined;
      if (regDoc?.status === 'approved' && regDoc?.role === 'instructor') {
        return { uid: fbUser.uid, isOwner: false, isStaff: true, adminRole: 'instructor' };
      }
    }
    return { uid: fbUser.uid, isOwner: false, isStaff: false, adminRole: 'none' };
  }
  const raw = String(req.headers['x-llva-actor'] || '').trim();
  // Only non-admin learner/applicant demo identities may be selected without Admin login.
  // Admin privileges are granted exclusively via server-verified Bearer sessions.
  if (raw === 'learner-1' || raw === 'applicant-1' || raw === 'instructor-1') {
    return { uid: raw, isOwner: false, isStaff: false, adminRole: 'none' };
  }
  return { uid: '', isOwner: false, isStaff: false, adminRole: 'none' };
}

function hasAdminRole(actor: ActorInfo, allowed: string[]): boolean {
  return actor.isOwner || (actor.isStaff && allowed.includes(actor.adminRole));
}

const isPublishedDoc = (doc: unknown): boolean => {
  if (!doc || typeof doc !== 'object') return false;
  const d = doc as { status?: string; published?: boolean };
  return d.status === 'published' || (!d.status && d.published !== false);
};

const isProtectedInternalPath = (docPath: string): boolean => {
  return (
    docPath === ADMIN_AUTH_KEY ||
    docPath.startsWith('__') ||
    docPath === 'secure/adminlock' ||
    docPath.startsWith('secure/')
  );
};

const USER_OWNED_DOC_PREFIXES = [
  'regs/', 'grants/', 'payclaims/', 'claims/', 'support/', 'feedback/',
  'clicks/', 'stats/', 'pm/', 'pmfb/', 'cbe/', 'mastery/', 'xfb/', 'peers/', 'notifications/',
];

const STAFF_ONLY_DOC_PREFIXES = [
  'jobs/', 'oer/', 'logs/', 'asks/', 'tmem/', 'vlib/', 'designs/',
  'books/', 'proposals/', 'scenarios/', 'improve/', 'conversions/',
];

const STAFF_ONLY_COLLECTIONS = new Set([
  'claims', 'creds', 'support', 'feedback', 'logs', 'clicks', 'regs', 'payclaims',
  'conversions', 'asks', 'tmem', 'xfb', 'pm', 'pmfb', 'svisits', 'vlib', 'cbe',
  'mastery', 'jobs', 'oer', 'designs', 'books', 'proposals', 'scenarios', 'improve', 'stats',
  'secure', 'notifications',
]);

function canReadDoc(actor: ActorInfo, docPath: string): boolean {
  if (isProtectedInternalPath(docPath)) return false;
  if (actor.isOwner) return true;
  if (docPath === 'config/snapshots') {
    return actor.isOwner;
  }
  if (docPath === 'config/ai' || docPath === 'config/roles') {
    return actor.isStaff;
  }
  if (docPath.startsWith('data/users/')) {
    const rest = docPath.slice('data/users/'.length);
    const ownerUid = rest.split('/')[0];
    return !!actor.uid && (actor.uid === ownerUid || actor.isStaff);
  }
  for (const pfx of USER_OWNED_DOC_PREFIXES) {
    if (docPath.startsWith(pfx)) {
      const targetUid = docPath.slice(pfx.length);
      return !!actor.uid && (actor.uid === targetUid || actor.isStaff);
    }
  }
  if (STAFF_ONLY_DOC_PREFIXES.some((p) => docPath.startsWith(p))) {
    return actor.isStaff;
  }
  if (docPath.startsWith('courses/')) {
    if (actor.isStaff) return true;
    return !Object.prototype.hasOwnProperty.call(dbData, docPath) || isPublishedDoc(dbData[docPath]);
  }
  if (docPath.startsWith('assets/')) {
    if (actor.isStaff) return true;
    return !Object.prototype.hasOwnProperty.call(dbData, docPath) || isPublishedDoc(dbData[docPath]);
  }
  return true;
}

const OWNER_ONLY_CONFIGS = new Set([
  'config/reg', 'config/approval', 'config/roles', 'config/monet', 'config/pay',
  'config/founder', 'config/cert', 'config/issuer', 'config/learning',
  'config/departments', 'config/checklist', 'config/social', 'config/engine',
  'config/assistant', 'config/prefs', 'config/langs', 'config/glossary',
  'config/xling', 'config/airoute', 'config/toolreg', 'config/academy',
  'config/snapshots', 'config/features',
]);

function validateSequentialProgress(
  courseId: string,
  incoming: Record<string, unknown>
): { ok: true } | { ok: false; error: string } {
  const courseDoc = dbData['courses/' + courseId] as
    | { strictOrder?: boolean; lessons?: Array<{ id?: string; title?: string; vUrl?: string }> }
    | undefined;
  const lrnCfg = dbData['config/learning'] as { strict?: boolean; needMedia?: boolean } | undefined;
  const strict = (courseDoc?.strictOrder !== false) && (lrnCfg?.strict !== false);
  const lessons: Array<{ id?: string; title?: string; vUrl?: string }> = Array.isArray(courseDoc?.lessons) ? courseDoc.lessons : [];
  if (!strict || !lessons.length) {
    return { ok: true };
  }
  const completed = Array.isArray(incoming.completed) ? incoming.completed.map(String) : [];
  if (!completed.length) return { ok: true };
  const completedSet = new Set(completed);
  const media = (incoming.media && typeof incoming.media === 'object' ? incoming.media : {}) as Record<
    string,
    { v?: boolean; a?: boolean } | undefined
  >;
  const needMedia = lrnCfg?.needMedia !== false;
  let seenIncomplete = false;
  for (let i = 0; i < lessons.length; i++) {
    const l: { id?: string; title?: string; vUrl?: string } = lessons[i] || {};
    const lid = String(l.id || '');
    const isDone = lid ? completedSet.has(lid) : false;
    if (!isDone) {
      seenIncomplete = true;
      continue;
    }
    if (seenIncomplete) {
      return {
        ok: false,
        error: `Structured progression enforced: complete lesson ${i} before "${String(l.title || 'Lesson ' + (i + 1))}".`,
      };
    }
    if (needMedia && typeof l.vUrl === 'string' && /^https:\/\/\S+$|^\/_blob\/[\w.-]+$/.test(l.vUrl.trim())) {
      if (!media[lid]?.v) {
        return {
          ok: false,
          error: `Watch confirmation required for video in "${String(l.title || 'Lesson ' + (i + 1))}" before completing it.`,
        };
      }
    }
  }
  return { ok: true };
}

function authorizeDocMutation(
  actor: ActorInfo,
  docPath: string,
  method: string,
  incoming: Record<string, unknown>
): { ok: true; sanitized?: Record<string, unknown> } | { ok: false; status: number; error: string } {
  if (isProtectedInternalPath(docPath)) {
    return { ok: false, status: 403, error: 'Protected authentication records cannot be modified directly' };
  }
  if (!actor.uid) {
    return { ok: false, status: 401, error: 'Authentication required' };
  }
  if (actor.isOwner) {
    return { ok: true };
  }

  // Admin lock & governance config paths are owner-only (AI autopilot & team feature updates have role checks)
  if (docPath === 'config/features') {
    if (hasAdminRole(actor, ['content', 'super'])) {
      return { ok: true };
    }
    if (actor.adminRole === 'instructor' && method !== 'DELETE') {
      const existing = (dbData['config/features'] && typeof dbData['config/features'] === 'object'
        ? dbData['config/features']
        : {}) as { coreShield?: unknown; flags?: Record<string, unknown>; modules?: Array<Record<string, unknown>> };
      if (existing.flags?.teamFeatureProposals === false) {
        return { ok: false, status: 403, error: 'Team feature proposals are paused by the Academy Owner' };
      }
      const existingMods = Array.isArray(existing.modules) ? existing.modules : [];
      const incomingMods = Array.isArray(incoming.modules) ? incoming.modules : [];
      const incomingById = new Map(incomingMods.filter((m) => m && m.id).map((m) => [String(m.id), m]));
      const nextMods: Array<Record<string, unknown>> = [];
      for (const em of existingMods) {
        const id = String(em?.id || '');
        const cand = id ? incomingById.get(id) : undefined;
        if (cand && em?.by === actor.uid) {
          nextMods.push({ ...em, ...cand, id, by: actor.uid, status: 'preview', updatedAt: Date.now() });
          incomingById.delete(id);
        } else {
          nextMods.push(em);
          if (id) incomingById.delete(id);
        }
      }
      for (const [id, cand] of incomingById.entries()) {
        nextMods.push({ ...cand, id, by: actor.uid, status: 'preview', updatedAt: Date.now() });
      }
      return {
        ok: true,
        sanitized: {
          coreShield: existing.coreShield || {},
          flags: existing.flags || {},
          modules: nextMods.slice(0, 60),
          updatedAt: Date.now(),
          updatedBy: actor.uid,
        },
      };
    }
    return { ok: false, status: 403, error: 'Owner, Content Admin, or approved Instructor access required to propose live feature modules' };
  }
  if (docPath === 'secure/adminlock' || OWNER_ONLY_CONFIGS.has(docPath)) {
    return { ok: false, status: 403, error: 'Only the admin owner can modify academy governance settings' };
  }
  if (docPath === 'config/ai') {
    if (!hasAdminRole(actor, ['content', 'super'])) {
      return { ok: false, status: 403, error: 'Admin control required' };
    }
    return { ok: true };
  }

  // Self-owned learner workspace & telemetry paths (enforce structured no-skipping progression on courses)
  if (docPath.startsWith(`data/users/${actor.uid}/`)) {
    const cid = docPath.slice(`data/users/${actor.uid}/`.length);
    if (cid && !cid.startsWith('_') && method !== 'DELETE') {
      const check = validateSequentialProgress(cid, incoming);
      if (!check.ok) return { ok: false, status: 400, error: check.error };
    }
    return { ok: true };
  }
  const selfExact = [
    `stats/${actor.uid}`,
    `feedback/${actor.uid}`,
    `clicks/${actor.uid}`,
    `svisits/${actor.uid}`,
    `peers/${actor.uid}`,
    `talk/${actor.uid}`,
    `pm/${actor.uid}`,
    `xfb/${actor.uid}`,
    `support/${actor.uid}`,
  ];
  if (selfExact.includes(docPath)) return { ok: true };

  // Learners can only mark their own server-issued notifications as read (never forge new notices)
  if (docPath === `notifications/${actor.uid}`) {
    if (method === 'DELETE') return { ok: true };
    const existing = (dbData[docPath] && typeof dbData[docPath] === 'object' ? dbData[docPath] : {}) as { items?: Array<Record<string, unknown>> };
    const prevItems = Array.isArray(existing.items) ? existing.items : [];
    const rawItems = Array.isArray(incoming.items) ? (incoming.items as Array<Record<string, unknown>>) : [];
    const readIds = new Set(rawItems.filter((x) => x && x.read && x.id).map((x) => String(x.id)));
    const nextItems = prevItems.map((it) => ({ ...it, read: readIds.has(String(it.id)) ? true : Boolean(it.read) }));
    return { ok: true, sanitized: { items: nextItems, updatedAt: Date.now() } };
  }

  // Support replies by authorized staff
  if (docPath.startsWith('support/') && hasAdminRole(actor, ['support', 'super', 'instructor'])) {
    return { ok: true };
  }
  if ((docPath.startsWith('pmfb/') || docPath.startsWith('cbe/') || docPath.startsWith('mastery/')) && actor.isStaff) {
    return { ok: true };
  }

  // Registration & course enrolment request path (regs/<uid>)
  if (docPath.startsWith('regs/')) {
    const targetUid = docPath.slice(5);
    const existing = (dbData[docPath] && typeof dbData[docPath] === 'object' ? dbData[docPath] : {}) as Record<string, unknown>;
    if (hasAdminRole(actor, ['finance', 'support', 'super'])) {
      return { ok: true };
    }
    if (method !== 'DELETE' && targetUid === actor.uid) {
      // Applicant / learner self-registration or enrolment request: prevent self-approval or role escalation
      const reqRole = incoming.role === 'instructor' ? 'instructor' : 'learner';
      const existingReqs = Array.isArray(existing.requests) ? existing.requests as Array<{ cid?: string; at?: number; status?: string }> : [];
      const incomingReqs = Array.isArray(incoming.requests) ? incoming.requests as Array<Record<string, unknown>> : [];
      const sanitizedReqs = incomingReqs.map((r) => {
        const prevMatch = existingReqs.find((x) => x.cid === r.cid && x.at === r.at && x.status === 'approved');
        return {
          ...r,
          status: prevMatch ? 'approved' : 'pending',
        };
      });
      const existingStatus = existing.status === 'approved' ? 'approved' : 'pending';
      const canKeepApproved = existingStatus === 'approved' && existing.role === reqRole;
      const sanitized: Record<string, unknown> = {
        ...incoming,
        role: reqRole,
        status: canKeepApproved ? 'approved' : 'pending',
        requests: sanitizedReqs,
      };
      if (canKeepApproved) {
        if (existing.studentId) sanitized.studentId = existing.studentId;
        if (existing.instructorId) sanitized.instructorId = existing.instructorId;
        if (existing.decidedBy) sanitized.decidedBy = existing.decidedBy;
        if (existing.decidedAt) sanitized.decidedAt = existing.decidedAt;
      } else {
        delete sanitized.decidedBy;
        delete sanitized.decidedAt;
        delete sanitized.studentId;
        delete sanitized.instructorId;
      }
      return { ok: true, sanitized };
    }
    if (method === 'DELETE' && targetUid === actor.uid) {
      return { ok: true };
    }
    return { ok: false, status: 403, error: 'Admin control required to approve or edit registrations' };
  }

  // Claims (certificate requests by own learner, never self-issued)
  if (docPath.startsWith('claims/')) {
    const targetUid = docPath.slice(7);
    if (method !== 'DELETE' && targetUid === actor.uid) {
      const existing = (dbData[docPath] && typeof dbData[docPath] === 'object' ? dbData[docPath] : {}) as { items?: Record<string, Record<string, unknown>> };
      const prevItems = existing.items || {};
      const nextItems: Record<string, unknown> = {};
      const rawItems = (incoming.items && typeof incoming.items === 'object' ? incoming.items : {}) as Record<string, Record<string, unknown>>;
      for (const [cid, item] of Object.entries(rawItems)) {
        if (prevItems[cid]?.status === 'issued') {
          nextItems[cid] = prevItems[cid];
        } else {
          nextItems[cid] = { ...item, status: 'requested' };
        }
      }
      return { ok: true, sanitized: { ...incoming, items: nextItems } };
    }
    if (method === 'DELETE' && targetUid === actor.uid) return { ok: true };
    if (actor.isStaff) return { ok: true };
    return { ok: false, status: 403, error: 'Forbidden' };
  }

  // Payment claims (learner submits pending, finance/super admin approves)
  if (docPath.startsWith('payclaims/')) {
    const targetUid = docPath.slice(10);
    if (hasAdminRole(actor, ['finance', 'super'])) return { ok: true };
    if (method === 'DELETE' && targetUid === actor.uid) return { ok: true };
    if (targetUid === actor.uid) {
      const existing = (dbData[docPath] && typeof dbData[docPath] === 'object' ? dbData[docPath] : {}) as { items?: Array<Record<string, unknown>> };
      const prevItems = Array.isArray(existing.items) ? existing.items : [];
      const rawItems = Array.isArray(incoming.items) ? incoming.items as Array<Record<string, unknown>> : [];
      const sanitizedItems = rawItems.map((it) => {
        const match = prevItems.find((p) => p.cid === it.cid && p.at === it.at);
        return { ...it, status: match?.status === 'approved' ? 'approved' : 'pending' };
      });
      return { ok: true, sanitized: { ...incoming, items: sanitizedItems } };
    }
    return { ok: false, status: 403, error: 'Admin control required' };
  }

  // Courses (staff/instructors can author drafts/submit; publishing requires content/super role unless levels === 0)
  if (docPath.startsWith('courses/')) {
    if (!actor.isStaff) {
      return { ok: false, status: 403, error: 'Admin or approved instructor access required' };
    }
    if (method === 'DELETE') {
      return { ok: false, status: 403, error: 'Only the admin owner can delete courses' };
    }
    const existing = dbData[docPath] as { authorId?: string; status?: string } | undefined;
    if (method === 'PATCH' && Object.prototype.hasOwnProperty.call(incoming, 'status') && incoming.status === 'published') {
      const reqLevels = Number((dbData['config/approval'] as { levels?: number } | undefined)?.levels ?? 1);
      if (reqLevels > 0 && existing?.status !== 'published' && !hasAdminRole(actor, ['content', 'super'])) {
        return { ok: false, status: 403, error: 'Admin approval is required before publishing' };
      }
    }
    return { ok: true };
  }

  // Finance & grants
  if (docPath.startsWith('grants/') || docPath.startsWith('offers/') || docPath.startsWith('programs/') || docPath.startsWith('conversions/')) {
    if (hasAdminRole(actor, ['finance', 'super'])) return { ok: true };
    return { ok: false, status: 403, error: 'Admin control required for finance and access grants' };
  }

  // Credentials
  if (docPath.startsWith('creds/')) {
    return { ok: false, status: 403, error: 'Only the admin owner can issue or revoke credentials' };
  }

  // General staff production & studio docs (books, designs, vlib, resources, assets, logs, asks, xlv, tmem, slinks, oer, research, proposals, scenarios, improve, jobs)
  const staffProductionPrefixes = [
    'books/', 'designs/', 'vlib/', 'resources/', 'assets/', 'logs/', 'asks/',
    'xlv/', 'tmem/', 'slinks/', 'oer/', 'research/', 'proposals/', 'scenarios/', 'improve/', 'jobs/',
  ];
  if (staffProductionPrefixes.some((p) => docPath.startsWith(p))) {
    if (!actor.isStaff) {
      return { ok: false, status: 403, error: 'Admin control required' };
    }
    return { ok: true };
  }

  return { ok: false, status: 403, error: 'Forbidden' };
}

function extractJsonText(raw: string): unknown {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.search(/[\[{]/);
    const end = Math.max(cleaned.lastIndexOf('}'), cleaned.lastIndexOf(']'));
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw Object.assign(new Error('Invalid JSON from model'), { code: 'invalid_json' });
  }
}

function buildContents(input: unknown, images?: Array<{ mimeType: string; data: string }>) {
  if (Array.isArray(input)) {
    const textParts = input.map((m: { role?: string; content?: unknown }) => {
      const role = m?.role === 'assistant' ? 'Assistant' : 'User';
      const body = typeof m?.content === 'string'
        ? m.content
        : Array.isArray(m?.content)
          ? m.content.map((p: { text?: string }) => p?.text || '').join('\n')
          : String(m?.content || '');
      return `${role}: ${body}`;
    }).join('\n\n');
    return textParts;
  }
  const text = typeof input === 'string' ? input : JSON.stringify(input ?? '');
  if (images && images.length > 0) {
    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = images.map((img) => ({
      inlineData: {
        mimeType: img.mimeType || 'image/jpeg',
        data: img.data,
      },
    }));
    parts.push({ text });
    return { parts };
  }
  return text;
}

function mapGeminiError(err: unknown): { status: number; code: string; message: string } {
  const e = err as { status?: number; code?: string; message?: string };
  const msg = String(e?.message || 'AI request failed');
  if (e?.code === 'sampling_disabled') {
    return { status: 503, code: 'sampling_disabled', message: msg };
  }
  if (e?.code === 'invalid_json') {
    return { status: 422, code: 'invalid_json', message: msg };
  }
  if (e?.status === 503 || /UNAVAILABLE|high demand|overloaded/i.test(msg)) {
    return { status: 503, code: 'rate_limited', message: 'The AI model is experiencing temporary high demand. Please try again in a moment.' };
  }
  if (e?.status === 429 || /RESOURCE_EXHAUSTED|quota|rate/i.test(msg)) {
    return { status: 429, code: 'rate_limited', message: 'The AI service is temporarily busy. Please try again in a moment.' };
  }
  if (e?.status === 403 || e?.status === 400 || /API_KEY_INVALID|PERMISSION_DENIED/i.test(msg)) {
    return { status: 400, code: 'sampling_disabled', message: 'Please check your GEMINI_API_KEY in Settings > Secrets.' };
  }
  return { status: 500, code: 'ai_error', message: msg };
}

async function startServer() {
  const app = express();

  // Verify optional Firebase Google ID token (cryptographic verification, no IAM needed)
  app.use(async (req, _res, next) => {
    const authHdr = String(req.headers.authorization || '');
    if (authHdr.startsWith('Bearer fb:')) {
      const idToken = authHdr.slice('Bearer fb:'.length).trim();
      const adminAuth = getFirebaseAdminAuthInstance();
      if (idToken && adminAuth) {
        try {
          const decoded = await adminAuth.verifyIdToken(idToken);
          (req as express.Request & { __fbUser?: VerifiedFbUser }).__fbUser = {
            uid: decoded.uid,
            email: String(decoded.email || ''),
            emailVerified: Boolean(decoded.email_verified),
          };
        } catch {
          // Ignore invalid/expired token
        }
      }
    }
    next();
  });

  // Raw body for binary asset uploads (audio, video, books, covers) must come before express.json()
  app.post('/api/assets/upload', express.raw({ type: '*/*', limit: '50mb' }), async (req, res) => {
    try {
      const actor = resolveActor(req);
      if (!actor.isStaff) {
        return res.status(403).json({ error: 'Admin or approved instructor control required to upload assets' });
      }
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || '');
      if (!buf.length) {
        return res.status(400).json({ error: 'Empty upload' });
      }
      const id = 'b-' + crypto.randomBytes(8).toString('hex');
      const contentType = String(req.headers['content-type'] || 'application/octet-stream').split(';')[0].trim();
      await fsp.writeFile(path.join(BLOBS_DIR, id + '.bin'), buf);
      await fsp.writeFile(
        path.join(BLOBS_DIR, id + '.meta.json'),
        JSON.stringify({ id, contentType, sizeBytes: buf.length, createdAt: Date.now() }),
        'utf8'
      );
      return res.json({ id, sizeBytes: buf.length, contentType });
    } catch (err) {
      console.error('Asset upload error:', err);
      return res.status(500).json({ error: 'Upload failed' });
    }
  });

  app.delete('/api/assets/:id', async (req, res) => {
    const actor = resolveActor(req);
    if (!actor.isStaff) {
      return res.status(403).json({ error: 'Admin or approved instructor control required to delete assets' });
    }
    const id = req.params.id.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!id) return res.status(400).json({ error: 'Invalid asset id' });
    await fsp.rm(path.join(BLOBS_DIR, id + '.bin'), { force: true });
    await fsp.rm(path.join(BLOBS_DIR, id + '.meta.json'), { force: true });
    return res.json({ ok: true });
  });

  app.get('/_blob/:id', async (req, res) => {
    const id = req.params.id.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!id) return res.status(404).end();
    const binPath = path.join(BLOBS_DIR, id + '.bin');
    const metaPath = path.join(BLOBS_DIR, id + '.meta.json');
    if (!fs.existsSync(binPath)) return res.status(404).end();
    let contentType = 'application/octet-stream';
    let size = 0;
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      contentType = meta.contentType || contentType;
      size = meta.sizeBytes || fs.statSync(binPath).size;
    } catch {
      size = fs.statSync(binPath).size;
    }
    const range = req.headers.range;
    res.setHeader('Content-Type', contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    if (req.query.download === '1') {
      const safeName = String(req.query.name || id).replace(/[^\w.\- ()]/g, '_').slice(0, 120) || id;
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    }
    if (range) {
      const m = /^bytes=(\d+)-(\d*)$/.exec(range);
      if (m) {
        const start = Number(m[1]);
        const end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
        if (start <= end && end < size) {
          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
          res.setHeader('Content-Length', String(end - start + 1));
          return fs.createReadStream(binPath, { start, end }).pipe(res);
        }
      }
    }
    res.setHeader('Content-Length', String(size));
    return fs.createReadStream(binPath).pipe(res);
  });

  app.use(express.json({ limit: '25mb' }));

  // Server-verified Admin authentication endpoints
  app.get('/api/admin/status', (req, res) => {
    const sess = verifyAdminRequest(req);
    const fbUser = (req as express.Request & { __fbUser?: VerifiedFbUser }).__fbUser;
    const isFbOwner = Boolean(
      fbUser && fbUser.email.toLowerCase() === OWNER_GOOGLE_EMAIL && fbUser.emailVerified
    );
    const envManaged = getEnvAdminPasscode().length > 0;
    const hasClaimed = Boolean(getAdminAuthRecord().hash);
    return res.json({
      authenticated: Boolean(sess || isFbOwner),
      needsSetup: !envManaged && !hasClaimed,
      envManaged,
      autoLockMin: sess ? sess.autoLockMin : getAdminAutoLockMin(),
      ...(sess
        ? { email: sess.email, expiresAt: sess.expiresAt }
        : isFbOwner
          ? { email: fbUser?.email }
          : {}),
    });
  });

  app.post('/api/admin/claim', async (req, res) => {
    const envPass = getEnvAdminPasscode();
    const existing = getAdminAuthRecord();
    if (envPass.length > 0 || Boolean(existing.hash)) {
      return res.status(409).json({ error: 'Admin password is already configured. Please sign in.' });
    }
    const password = String(req.body?.password || '');
    const problem = validateAdminPasswordStrength(password);
    if (problem) {
      return res.status(400).json({ error: problem });
    }
    dbData[ADMIN_AUTH_KEY] = {
      hash: hashAdminPassword(password),
      autoLockMin: 30,
      updatedAt: Date.now(),
      updatedBy: 'owner-1',
    };
    delete dbData['secure/adminlock'];
    await persistDb();
    const { token, session } = issueAdminSession();
    return res.json({
      ok: true,
      token,
      email: session.email,
      autoLockMin: session.autoLockMin,
      envManaged: false,
      expiresAt: session.expiresAt,
    });
  });

  app.post('/api/admin/login', (req, res) => {
    const ipKey = String(req.ip || req.socket.remoteAddress || 'local');
    const now = Date.now();
    const bucket = adminLoginFailures.get(ipKey) || { fails: 0, blockedUntil: 0 };
    if (now < bucket.blockedUntil) {
      const waitMin = Math.max(1, Math.ceil((bucket.blockedUntil - now) / 60_000));
      return res.status(429).json({
        error: `Too many failed login attempts. Try again in ${waitMin} minute(s).`,
      });
    }

    const envPass = getEnvAdminPasscode();
    const authRec = getAdminAuthRecord();
    if (!envPass && !authRec.hash) {
      return res.status(409).json({
        needsSetup: true,
        error: 'Admin password has not been configured yet.',
      });
    }

    const password = String(req.body?.password || '');
    const valid = envPass
      ? verifyConstantTimeString(password, envPass)
      : verifyAdminPasswordHash(password, authRec.hash || '');

    if (!valid) {
      bucket.fails += 1;
      if (bucket.fails >= 5) {
        bucket.blockedUntil = now + 15 * 60_000;
        bucket.fails = 0;
      }
      adminLoginFailures.set(ipKey, bucket);
      return res.status(401).json({
        error: bucket.blockedUntil > now
          ? 'Too many failed login attempts. Admin login is blocked for 15 minutes.'
          : 'Incorrect Admin password.',
      });
    }

    adminLoginFailures.delete(ipKey);
    const { token, session } = issueAdminSession();
    return res.json({
      ok: true,
      token,
      email: session.email,
      autoLockMin: session.autoLockMin,
      envManaged: envPass.length > 0,
      expiresAt: session.expiresAt,
    });
  });

  app.post('/api/admin/logout', (req, res) => {
    const id = parseVerifiedTokenId(req.headers.authorization);
    if (id) {
      activeAdminSessions.delete(id);
    }
    return res.json({ ok: true });
  });

  app.post('/api/admin/change-password', async (req, res) => {
    const sess = verifyAdminRequest(req);
    if (!sess) {
      return res.status(401).json({ error: 'Admin login required.' });
    }
    if (getEnvAdminPasscode().length > 0) {
      return res.status(400).json({
        error: 'Admin login is currently managed by ADMIN_PASSCODE in server environment secrets.',
      });
    }
    const authRec = getAdminAuthRecord();
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    if (!authRec.hash || !verifyAdminPasswordHash(currentPassword, authRec.hash)) {
      return res.status(401).json({ error: 'Current Admin password is incorrect.' });
    }
    const problem = validateAdminPasswordStrength(newPassword);
    if (problem) {
      return res.status(400).json({ error: problem });
    }
    dbData[ADMIN_AUTH_KEY] = {
      ...authRec,
      hash: hashAdminPassword(newPassword),
      updatedAt: Date.now(),
      updatedBy: sess.uid,
    };
    await persistDb();
    activeAdminSessions.clear();
    const fresh = issueAdminSession();
    return res.json({ ok: true, token: fresh.token, expiresAt: fresh.session.expiresAt });
  });

  app.post('/api/admin/settings', async (req, res) => {
    const sess = verifyAdminRequest(req);
    if (!sess) {
      return res.status(401).json({ error: 'Admin login required.' });
    }
    const autoLockMin = Math.min(240, Math.max(5, Math.round(Number(req.body?.autoLockMin) || 30)));
    const authRec = getAdminAuthRecord();
    dbData[ADMIN_AUTH_KEY] = {
      ...authRec,
      autoLockMin,
      updatedAt: Date.now(),
      updatedBy: sess.uid,
    };
    sess.autoLockMin = autoLockMin;
    await persistDb();
    return res.json({ ok: true, autoLockMin });
  });

  // DB API
  app.get('/api/db/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`data: ${JSON.stringify({ type: 'connected', at: Date.now() })}\n\n`);
    sseClients.add(res);
    const keepAlive = setInterval(() => {
      try { res.write(': ping\n\n'); } catch {}
    }, 25000);
    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    });
  });

  app.get('/api/db/doc', (req, res) => {
    const docPath = sanitizePath(req.query.path);
    if (!docPath) return res.status(400).json({ error: 'Invalid path' });
    const actor = resolveActor(req);
    if (!canReadDoc(actor, docPath)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const exists = Object.prototype.hasOwnProperty.call(dbData, docPath);
    const id = docPath.split('/').pop() || docPath;
    return res.json({ exists, id, data: exists ? dbData[docPath] : null });
  });

  app.get('/api/db/collection', (req, res) => {
    const colPath = sanitizePath(req.query.path);
    if (!colPath) return res.status(400).json({ error: 'Invalid path' });
    if (isProtectedInternalPath(colPath)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const actor = resolveActor(req);
    if (colPath.startsWith('data/users/')) {
      const targetUid = colPath.slice('data/users/'.length).split('/')[0];
      if (!actor.uid || (actor.uid !== targetUid && !actor.isStaff)) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    } else if (STAFF_ONLY_COLLECTIONS.has(colPath) && !actor.isStaff) {
      return res.status(403).json({ error: 'Admin control required' });
    }
    const prefix = colPath + '/';
    const docs: Array<{ id: string; data: unknown }> = [];
    for (const [k, v] of Object.entries(dbData)) {
      if (isProtectedInternalPath(k)) continue;
      if (k.startsWith(prefix)) {
        const rest = k.slice(prefix.length);
        if (rest && !rest.includes('/')) {
          if ((colPath === 'courses' || colPath === 'assets') && !actor.isStaff && !isPublishedDoc(v)) {
            continue;
          }
          docs.push({ id: rest, data: v });
        }
      }
    }
    return res.json({ docs });
  });

  const SHARE_PLATFORMS = [
    { k: 'linkedin', name: 'LinkedIn' },
    { k: 'whatsapp', name: 'WhatsApp' },
    { k: 'telegram', name: 'Telegram' },
    { k: 'facebook', name: 'Facebook' },
    { k: 'x', name: 'X' },
  ];

  function ensurePublishedShareLinks(courseId: string, actorUid: string): string[] {
    const c = dbData['courses/' + courseId];
    if (!c || !isPublishedDoc(c)) return [];
    const created: string[] = [];
    const now = Date.now();
    for (const p of SHARE_PLATFORMS) {
      const sid = ('sh-' + p.k + '-' + courseId).slice(0, 120);
      if (!dbData['slinks/' + sid]) {
        dbData['slinks/' + sid] = {
          cid: courseId,
          platform: p.name,
          name: 'Share button',
          kind: 'share',
          ad: false,
          at: now,
          by: actorUid || 'system',
        };
        created.push('slinks/' + sid);
      }
    }
    return created;
  }

  let lastAutoSnapshotAt = 0;

  function buildSnapshotPayload(label: string, by: string, kind: 'auto' | 'manual') {
    const configs: Record<string, unknown> = {};
    const courses: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(dbData)) {
      if (k.startsWith('config/') && k !== 'config/snapshots' && k !== 'config/roles') {
        configs[k] = JSON.parse(JSON.stringify(v));
      } else if (k.startsWith('courses/')) {
        courses[k] = JSON.parse(JSON.stringify(v));
      }
    }
    return {
      id: 'snap-' + Date.now().toString(36) + '-' + crypto.randomBytes(2).toString('hex'),
      label: String(label || 'Academy Save Point').slice(0, 140),
      by: String(by || 'Admin').slice(0, 80),
      kind,
      at: Date.now(),
      courseCount: Object.keys(courses).length,
      configCount: Object.keys(configs).length,
      moduleCount: Array.isArray((configs['config/features'] as { modules?: unknown[] } | undefined)?.modules)
        ? (configs['config/features'] as { modules: unknown[] }).modules.length
        : 0,
      configs,
      courses,
    };
  }

  function createAcademySnapshot(label: string, by: string, kind: 'auto' | 'manual' = 'auto', force = false) {
    const featFlags = (dbData['config/features'] as { flags?: { zeroDowntimeAutoSnapshot?: boolean } } | undefined)?.flags;
    if (kind === 'auto' && featFlags?.zeroDowntimeAutoSnapshot === false && !force) return null;
    const now = Date.now();
    if (kind === 'auto' && !force && now - lastAutoSnapshotAt < 25000) return null;
    if (kind === 'auto') lastAutoSnapshotAt = now;

    const prev = (dbData['config/snapshots'] && typeof dbData['config/snapshots'] === 'object'
      ? dbData['config/snapshots']
      : { items: [] }) as { items?: Array<Record<string, unknown>> };
    const items = Array.isArray(prev.items) ? prev.items.slice() : [];
    const snap = buildSnapshotPayload(label, by, kind);
    items.push(snap);
    dbData['config/snapshots'] = { items: items.slice(-20), updatedAt: now };
    return { id: snap.id, label: snap.label, by: snap.by, kind: snap.kind, at: snap.at, courseCount: snap.courseCount, moduleCount: snap.moduleCount };
  }

  function nonDestructiveCourseMerge(existingDoc: Record<string, unknown>, incomingDoc: Record<string, unknown>): Record<string, unknown> {
    const featFlags = (dbData['config/features'] as { flags?: { preserveTeachingAidsOnAiEdit?: boolean } } | undefined)?.flags;
    if (featFlags?.preserveTeachingAidsOnAiEdit === false) return incomingDoc;
    const merged: Record<string, unknown> = { ...existingDoc, ...incomingDoc };
    if (Array.isArray(existingDoc.lessons) && Array.isArray(incomingDoc.lessons)) {
      const prevById = new Map<string, Record<string, unknown>>();
      for (const l of existingDoc.lessons as Array<Record<string, unknown>>) {
        if (l && l.id) prevById.set(String(l.id), l);
      }
      merged.lessons = (incomingDoc.lessons as Array<Record<string, unknown>>).map((nl, idx) => {
        const prev = ((nl?.id ? prevById.get(String(nl.id)) : undefined) || (existingDoc.lessons as Array<Record<string, unknown>>)[idx]) as Record<string, unknown> | undefined;
        if (!prev || typeof prev !== 'object') return nl;
        return {
          ...prev,
          ...nl,
          vUrl: nl.vUrl || prev.vUrl || '',
          vTitle: nl.vTitle || prev.vTitle || '',
          aUrl: nl.aUrl || prev.aUrl || '',
          aTitle: nl.aTitle || prev.aTitle || '',
          icon: nl.icon || prev.icon || '',
          slides: Array.isArray(nl.slides) && nl.slides.length ? nl.slides : (prev.slides || []),
          flashcards: Array.isArray(nl.flashcards) && nl.flashcards.length ? nl.flashcards : (prev.flashcards || []),
        };
      });
    }
    return merged;
  }

  app.post('/api/db/doc', async (req, res) => {
    const docPath = sanitizePath(req.body?.path);
    if (!docPath) return res.status(400).json({ error: 'Invalid path' });
    const actor = resolveActor(req);
    const rawData = (req.body?.data && typeof req.body.data === 'object' ? req.body.data : {}) as Record<string, unknown>;
    const auth = authorizeDocMutation(actor, docPath, 'POST', rawData);
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
    if ((docPath.startsWith('config/') && docPath !== 'config/snapshots') || docPath.startsWith('courses/')) {
      if (dbData[docPath]) {
        createAcademySnapshot(`Auto save before updating ${docPath}`, actor.uid || 'Admin', 'auto');
      }
    }
    dbData[docPath] = auth.sanitized ?? (req.body?.data ?? {});
    const autoLinks = docPath.startsWith('courses/') ? ensurePublishedShareLinks(docPath.slice('courses/'.length), actor.uid) : [];
    await persistDb();
    broadcastDbChange(docPath);
    autoLinks.forEach((p) => broadcastDbChange(p));
    return res.json({ ok: true });
  });

  app.patch('/api/db/doc', async (req, res) => {
    const docPath = sanitizePath(req.body?.path);
    if (!docPath) return res.status(400).json({ error: 'Invalid path' });
    const actor = resolveActor(req);
    const existing = (dbData[docPath] && typeof dbData[docPath] === 'object' ? dbData[docPath] : {}) as Record<string, unknown>;
    const patch = (req.body?.patch && typeof req.body.patch === 'object' ? req.body.patch : {}) as Record<string, unknown>;
    const auth = authorizeDocMutation(actor, docPath, 'PATCH', patch);
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
    if ((docPath.startsWith('config/') && docPath !== 'config/snapshots') || docPath.startsWith('courses/')) {
      if (dbData[docPath]) {
        createAcademySnapshot(`Auto save before patching ${docPath}`, actor.uid || 'Admin', 'auto');
      }
    }
    const nextPayload = auth.sanitized ?? patch;
    dbData[docPath] = docPath.startsWith('courses/')
      ? nonDestructiveCourseMerge(existing, nextPayload)
      : { ...existing, ...nextPayload };
    const autoLinks = docPath.startsWith('courses/') ? ensurePublishedShareLinks(docPath.slice('courses/'.length), actor.uid) : [];
    await persistDb();
    broadcastDbChange(docPath);
    autoLinks.forEach((p) => broadcastDbChange(p));
    return res.json({ ok: true });
  });

  app.delete('/api/db/doc', async (req, res) => {
    const docPath = sanitizePath(req.query.path);
    if (!docPath) return res.status(400).json({ error: 'Invalid path' });
    const actor = resolveActor(req);
    const auth = authorizeDocMutation(actor, docPath, 'DELETE', {});
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
    delete dbData[docPath];
    await persistDb();
    broadcastDbChange(docPath);
    return res.json({ ok: true });
  });

  // Users / profiles lookup (private registrations only visible to logged-in Admin)
  app.get('/api/users', (req, res) => {
    const actor = resolveActor(req);
    if (!actor.uid) return res.status(401).json({ error: 'Authentication required' });
    const idsParam = typeof req.query.ids === 'string' ? req.query.ids.split(',').filter(Boolean) : [];
    const profiles: Record<string, { name: string; role?: string }> = {};
    for (const [id, user] of Object.entries(DEMO_USERS)) {
      if (!actor.isOwner && id !== actor.uid && id !== 'owner-1' && id !== 'instructor-1') continue;
      if (!idsParam.length || idsParam.includes(id)) {
        profiles[id] = { name: user.name, role: user.role };
      }
    }
    for (const [k, v] of Object.entries(dbData)) {
      if (k.startsWith('regs/')) {
        const uid = k.slice(5);
        if (!actor.isOwner && uid !== actor.uid) continue;
        const rec = v as { name?: string };
        if (rec?.name && (!idsParam.length || idsParam.includes(uid))) {
          profiles[uid] = { name: rec.name };
        }
      }
    }
    return res.json({ profiles });
  });

  // Gemini AI endpoint
  app.post('/api/ai/generate', async (req, res) => {
    try {
      const actor = resolveActor(req);
      if (!actor.uid) {
        return res.status(401).json({ error: 'Sign in required to use Academy AI', code: 'session_expired' });
      }
      const ai = getGeminiClient();
      const { input, json = false, modelTier = 'default', stream = false, images = [] } = req.body || {};
      const contents = buildContents(input, Array.isArray(images) ? images : []);
      const config: {
        responseMimeType?: string;
        thinkingConfig?: { thinkingLevel: ThinkingLevel };
      } = {};

      if (json) {
        config.responseMimeType = 'application/json';
      }
      if (modelTier === 'quick') {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      }

      if (stream && !json) {
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders?.();

        let fullText = '';
        const streamResp = await ai.models.generateContentStream({
          model: 'gemini-4-hydrogen',
          contents,
          config,
        });
        for await (const chunk of streamResp) {
          const delta = chunk.text || '';
          if (delta) {
            fullText += delta;
            res.write(`data: ${JSON.stringify({ delta, text: fullText })}\n\n`);
          }
        }
        res.write(`data: ${JSON.stringify({ done: true, text: fullText })}\n\n`);
        return res.end();
      }

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents,
        config,
      });
      const text = response.text || '';
      if (json) {
        const parsed = extractJsonText(text);
        return res.json({ json: parsed, text });
      }
      return res.json({ text });
    } catch (err) {
      const mapped = mapGeminiError(err);
      if (res.headersSent) {
        res.write(`data: ${JSON.stringify({ error: mapped.message, code: mapped.code })}\n\n`);
        return res.end();
      }
      return res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  // Neural Audiobook & Dialogue Speech Generation (Gemini 3.8 TTS via v1beta)
  const ALLOWED_VOICES = new Set(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']);
  app.post('/api/tts', async (req, res) => {
    try {
      const actor = resolveActor(req);
      if (!actor.isStaff) {
        return res.status(403).json({ error: 'Admin or approved instructor control required for audiobook TTS generation' });
      }
      const ttsAi = getTtsClient();
      const rawText = String(req.body?.text || '').trim().slice(0, 24000);
      if (!rawText) {
        return res.status(400).json({ error: 'Text is required for audio generation.' });
      }
      const mode = req.body?.mode === 'dialogue' ? 'dialogue' : 'single';
      const voiceName = ALLOWED_VOICES.has(String(req.body?.voiceName || '')) ? String(req.body.voiceName) : 'Kore';
      const secondVoiceName = ALLOWED_VOICES.has(String(req.body?.secondVoiceName || '')) ? String(req.body.secondVoiceName) : 'Puck';
      const style = String(req.body?.style || 'Clear, warm audiobook narrator').trim().slice(0, 140);
      const speaker1 = String(req.body?.speaker1Name || 'Narrator').trim().slice(0, 40) || 'Narrator';
      const speaker2 = String(req.body?.speaker2Name || 'Reader').trim().slice(0, 40) || 'Reader';
      const chunks = splitSpeechChunks(rawText, mode === 'dialogue' ? 1800 : 2200);
      if (!chunks.length) {
        return res.status(400).json({ error: 'No speakable text provided.' });
      }

      const wavClips: Buffer[] = [];
      for (const chunkText of chunks) {
        let b64: string | undefined;
        let lastErr: unknown;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            if (mode === 'dialogue') {
              const lines = chunkText.split('\n').map((s) => s.trim()).filter(Boolean);
              const parts: Array<{ text: string; speechMetadata: { speaker: string; style: string } }> = [];
              let anyTagged = false;
              for (const line of lines) {
                const m = line.match(/^([^:]{2,32}):\s*(.+)$/);
                if (m) {
                  anyTagged = true;
                  const spk = m[1].toLowerCase().includes(speaker2.toLowerCase()) ? speaker2 : speaker1;
                  parts.push({
                    text: `${spk}: ${m[2]}`,
                    speechMetadata: { speaker: spk, style },
                  });
                }
              }
              if (!anyTagged || parts.length < 2) {
                const mid = Math.ceil(lines.length / 2);
                const p1 = lines.slice(0, mid).join(' ') || chunkText;
                const p2 = lines.slice(mid).join(' ') || 'Let us reflect on that key point.';
                parts.length = 0;
                parts.push(
                  { text: `${speaker1}: ${p1}`, speechMetadata: { speaker: speaker1, style } },
                  { text: `${speaker2}: ${p2}`, speechMetadata: { speaker: speaker2, style: 'Engaged, curious co-reader' } }
                );
              }
              const resp = await ttsAi.models.generateContent({
                model: 'gemini-3.8-flash-tts',
                contents: [{ role: 'user', parts: parts.slice(0, 12) }],
                config: {
                  responseModalities: ['AUDIO'],
                  speechConfig: {
                    multiSpeakerVoiceConfig: {
                      speakerVoiceConfigs: [
                        { speaker: speaker1, voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
                        { speaker: speaker2, voiceConfig: { prebuiltVoiceConfig: { voiceName: secondVoiceName === voiceName ? (voiceName === 'Kore' ? 'Puck' : 'Kore') : secondVoiceName } } },
                      ],
                    },
                  },
                },
              });
              b64 = resp.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
            } else {
              const resp = await ttsAi.models.generateContent({
                model: 'gemini-3.8-flash-lite-tts',
                contents: [{
                  role: 'user',
                  parts: [{ text: chunkText, speechMetadata: { style } }],
                }],
                config: {
                  responseModalities: ['AUDIO'],
                  speechConfig: {
                    voiceConfig: {
                      prebuiltVoiceConfig: { voiceName },
                    },
                  },
                },
              });
              b64 = resp.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
            }
            if (b64) break;
          } catch (err) {
            lastErr = err;
            await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
          }
        }
        if (!b64) {
          throw lastErr || new Error('Voice synthesis returned no audio.');
        }
        wavClips.push(Buffer.from(b64, 'base64'));
      }

      const merged = mergeWavBuffers(wavClips);
      if (!merged.buffer.length) {
        return res.status(502).json({ error: 'Generated audio was empty.' });
      }
      const id = 'b-' + crypto.randomBytes(8).toString('hex');
      await fsp.writeFile(path.join(BLOBS_DIR, id + '.bin'), merged.buffer);
      await fsp.writeFile(
        path.join(BLOBS_DIR, id + '.meta.json'),
        JSON.stringify({
          id,
          contentType: 'audio/wav',
          sizeBytes: merged.buffer.length,
          durationSec: merged.durationSec,
          createdAt: Date.now(),
        }),
        'utf8'
      );

      return res.json({
        ok: true,
        id,
        url: '/_blob/' + id,
        mimeType: 'audio/wav',
        sizeBytes: merged.buffer.length,
        durationSec: merged.durationSec,
        chunks: wavClips.length,
        model: mode === 'dialogue' ? 'gemini-3.8-flash-tts' : 'gemini-3.8-flash-lite-tts',
      });
    } catch (err) {
      const mapped = mapGeminiError(err);
      return res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  // AI Book-to-Chapters, Audiobook Narration & Video Book Storyboard Structurer
  app.post('/api/books/structure', async (req, res) => {
    try {
      const actor = resolveActor(req);
      if (!actor.isStaff) {
        return res.status(403).json({ error: 'Admin or approved instructor control required for book structuring' });
      }
      const ai = getGeminiClient();
      const rawText = String(req.body?.text || '').trim().slice(0, 60000);
      const titleHint = String(req.body?.title || '').trim().slice(0, 150);
      const authorHint = String(req.body?.author || '').trim().slice(0, 120);
      const language = String(req.body?.language || 'English').trim().slice(0, 60);
      if (rawText.length < 40) {
        return res.status(400).json({ error: 'Provide at least a short book excerpt or chapter text.' });
      }

      const prompt = `You are a master audiobook producer and educational video-book director at Long Life Vision Academy.
Convert the source book text below into structured Audio Book & Video Book chapters.
Rules:
1. Preserve the author's real ideas, examples, and facts faithfully — never invent outside claims.
2. Target language for narration and visuals: ${language}.
3. Produce between 2 and 8 cohesive chapters (depending on text length).
4. Each chapter must have:
   - title: concise chapter title
   - summary: 1-2 sentence chapter overview
   - narration: natural, expressive audiobook script (120-350 words) ready to be read aloud verbatim
   - dialogueScript: a short 4-6 line exchange using "Narrator:" and "Reader:" exploring the chapter's core takeaway
   - keyTakeaways: 3 concise bullet points
   - reflectionQuestion: 1 thoughtful reflection prompt for listeners/viewers
   - scenes: 2-4 visual storyboard frames covering the narration in order, each with heading, on-screen caption (max 14 words), 2-3 visual bullet points, spokenLine (the matching sentences from narration), and visualThemeHint.

TITLE HINT: ${titleHint || 'Untitled Book'}
AUTHOR HINT: ${authorHint || 'Unknown Author'}

SOURCE BOOK TEXT:
${rawText}`;

      const modelsToTry = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'];
      let response;
      let lastErr: unknown;
      for (const mName of modelsToTry) {
        try {
          response = await ai.models.generateContent({
            model: mName,
            contents: prompt,
            config: {
              responseMimeType: 'application/json',
              ...(mName === 'gemini-4-hydrogen' ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  author: { type: Type.STRING },
                  overview: { type: Type.STRING },
                  chapters: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        title: { type: Type.STRING },
                        summary: { type: Type.STRING },
                        narration: { type: Type.STRING },
                        dialogueScript: { type: Type.STRING },
                        keyTakeaways: { type: Type.ARRAY, items: { type: Type.STRING } },
                        reflectionQuestion: { type: Type.STRING },
                        scenes: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.OBJECT,
                            properties: {
                              heading: { type: Type.STRING },
                              caption: { type: Type.STRING },
                              bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
                              spokenLine: { type: Type.STRING },
                              visualThemeHint: { type: Type.STRING },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          });
          if (response?.text) break;
        } catch (err) {
          lastErr = err;
        }
      }
      if (!response?.text) {
        throw lastErr || new Error('Book structuring returned no content.');
      }

      const structured = extractJsonText(response.text || '{}');
      return res.json({ ok: true, book: structured });
    } catch (err) {
      const mapped = mapGeminiError(err);
      return res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  const videoLookupCache = new Map<string, { vUrl: string; vTitle: string } | null>();

  function pickTopicIconKey(text: string): string {
    const s = String(text || '').toLowerCase();
    if (/\b(ai|artificial intelligence|llm|gpt|gemini|machine learning|neural|prompt|model)\b/.test(s)) return 'ai';
    if (/\b(python|code|coding|program|script|function|loop|api|javascript|html|css|sql|git|debug|data)\b/.test(s)) return 'code';
    if (/\b(health|sleep|medical|nutrition|hygiene|wellness|clinical|biology|community health|sanitation)\b/.test(s)) return 'health';
    if (/\b(lead|leader|leadership|habit|goal|time|habit|mindset|team|vision|confidence|communication)\b/.test(s)) return 'leadership';
    if (/\b(business|finance|market|sales|budget|price|birr|usd|entrepreneur|startup|project)\b/.test(s)) return 'business';
    if (/\b(book|chapter|read|literature|writing|essay|history|philosophy|story)\b/.test(s)) return 'book';
    if (/\b(video|media|presentation|slide|audio|podcast|design)\b/.test(s)) return 'video';
    return 'study';
  }

  function deriveLessonFlashcards(
    title: string,
    objective: string,
    points: string[],
    content: string
  ): Array<{ front: string; back: string; hint: string }> {
    const cards: Array<{ front: string; back: string; hint: string }> = [];
    const cleanTitle = String(title || 'Lesson').trim();
    if (objective) {
      cards.push({
        front: `Core Goal: ${cleanTitle}`,
        back: String(objective).trim().slice(0, 260),
        hint: 'Lesson objective',
      });
    }
    for (const pt of (points || []).slice(0, 3)) {
      const pStr = String(pt || '').trim();
      if (!pStr) continue;
      const colonIdx = pStr.indexOf(':');
      if (colonIdx > 2 && colonIdx < 48) {
        cards.push({
          front: pStr.slice(0, colonIdx).trim(),
          back: pStr.slice(colonIdx + 1).trim(),
          hint: cleanTitle,
        });
      } else {
        cards.push({
          front: `Key Takeaway (${cards.length + 1}): ${cleanTitle}`,
          back: pStr.slice(0, 260),
          hint: 'Main point',
        });
      }
    }
    if (cards.length < 3 && content) {
      const firstSentence = String(content).split(/(?<=[.!?])\s+/)[0]?.trim() || '';
      if (firstSentence && firstSentence.length > 20) {
        cards.push({
          front: `Explain the main concept of "${cleanTitle}"`,
          back: firstSentence.slice(0, 260),
          hint: 'From lesson reading',
        });
      }
    }
    return cards.slice(0, 5);
  }

  function deriveLessonSlides(
    title: string,
    objective: string,
    points: string[],
    practice: string,
    icon: string
  ): Array<{ icon: string; title: string; bullets: string[]; note: string }> {
    const cleanTitle = String(title || 'Lesson').trim();
    const pts = (points || []).map((p) => String(p || '').trim()).filter(Boolean);
    return [
      {
        icon,
        title: cleanTitle,
        bullets: [
          objective || `Explore the core ideas of ${cleanTitle}.`,
          pts[0] || `Step-by-step mastery with guided practice.`,
        ],
        note: `Welcome learners to ${cleanTitle} and clarify why this step matters before continuing.`,
      },
      {
        icon,
        title: `Key Concepts: ${cleanTitle}`,
        bullets: (pts.length ? pts.slice(0, 4) : [`Understand how ${cleanTitle} works`, `Connect theory to real-world execution`]),
        note: `Walk through each core takeaway slowly and connect it to previous lessons.`,
      },
      {
        icon: 'study',
        title: 'Applied Practice & Mastery Check',
        bullets: [
          practice || `Complete the hands-on activity for "${cleanTitle}".`,
          'Review flashcards and pass the lesson quiz before advancing.',
        ],
        note: 'Invite learners to pause, practice immediately, and summarize one insight aloud.',
      },
    ];
  }

  async function findRelevantYouTubeVideo(query: string): Promise<{ vUrl: string; vTitle: string } | null> {
    const cleanQ = String(query || '').replace(/[^\p{L}\p{N}\s\-:]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!cleanQ) return null;
    const cacheKey = cleanQ.toLowerCase();
    if (videoLookupCache.has(cacheKey)) {
      return videoLookupCache.get(cacheKey) ?? null;
    }

    try {
      const searchRes = await fetch(
        `https://www.youtube.com/results?search_query=${encodeURIComponent(`${cleanQ} explained tutorial`)}`,
        {
          signal: AbortSignal.timeout(4500),
          headers: {
            'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
            'Accept-Language': 'en-US,en;q=0.9',
          },
        }
      );
      if (!searchRes.ok) {
        videoLookupCache.set(cacheKey, null);
        return null;
      }
      const html = await searchRes.text();
      const ids: string[] = [];
      const seen = new Set<string>();
      for (const m of html.matchAll(/"videoId":"([A-Za-z0-9_-]{11})"/g)) {
        const id = m[1];
        if (!seen.has(id)) {
          seen.add(id);
          ids.push(id);
          if (ids.length >= 4) break;
        }
      }
      for (const id of ids) {
        try {
          const watchUrl = `https://www.youtube.com/watch?v=${id}`;
          const oRes = await fetch(
            `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`,
            { signal: AbortSignal.timeout(3000) }
          );
          if (!oRes.ok) continue;
          const meta = (await oRes.json().catch(() => null)) as { title?: string; author_name?: string } | null;
          if (meta?.title) {
            const found = {
              vUrl: watchUrl,
              vTitle: meta.author_name ? `${meta.title} (${meta.author_name})` : meta.title,
            };
            videoLookupCache.set(cacheKey, found);
            return found;
          }
        } catch {
          // Try next candidate video ID
        }
      }
    } catch {
      // Network unavailable or blocked
    }

    videoLookupCache.set(cacheKey, null);
    return null;
  }

  function ensureLessonTeachingAids(
    lesson: Record<string, unknown>,
    courseTitle: string,
    category: string
  ): Record<string, unknown> {
    const title = String(lesson.title || 'Lesson').trim();
    const objective = String(lesson.objective || '').trim();
    const content = String(lesson.content || '').trim();
    const practice = String(lesson.practice || '').trim();
    const points = Array.isArray(lesson.points) ? lesson.points.map((x) => String(x || '').trim()).filter(Boolean) : [];
    const icon = String(lesson.icon || '').trim() || pickTopicIconKey(`${title} ${category} ${courseTitle}`);
    const existingFc = Array.isArray(lesson.flashcards) ? lesson.flashcards.filter((f) => f && typeof f === 'object') : [];
    const flashcards = existingFc.length ? existingFc : deriveLessonFlashcards(title, objective, points, content);
    const existingSlides = Array.isArray(lesson.slides) ? lesson.slides.filter((s) => s && typeof s === 'object') : [];
    const slides = existingSlides.length ? existingSlides : deriveLessonSlides(title, objective, points, practice, icon);
    return {
      ...lesson,
      icon,
      points: points.length ? points : [`Core principles of ${title}`, `Applying ${title}`],
      flashcards,
      slides,
    };
  }

  async function enrichLessonsTeachingAidsAndVideos(
    lessons: Array<Record<string, unknown>>,
    courseTitle: string,
    category: string,
    overwrite = false
  ): Promise<Array<Record<string, unknown>>> {
    const normalized = lessons.map((l) => ensureLessonTeachingAids(l, courseTitle, category));
    const batchSize = 4;
    for (let i = 0; i < normalized.length; i += batchSize) {
      const slice = normalized.slice(i, i + batchSize);
      await Promise.all(
        slice.map(async (l) => {
          const curUrl = String(l.vUrl || '').trim();
          if (!overwrite && curUrl) return;
          const q = `${l.title || ''} ${courseTitle || ''} ${category || ''}`.trim();
          const hit = await findRelevantYouTubeVideo(q);
          if (hit) {
            l.vUrl = hit.vUrl;
            l.vTitle = hit.vTitle;
          }
        })
      );
    }
    return normalized;
  }

  app.post('/api/courses/find-videos', async (req, res) => {
    try {
      const actor = resolveActor(req);
      if (!actor.isStaff) {
        return res.status(403).json({ error: 'Admin or approved instructor control required to find lesson videos' });
      }
      const courseTitle = String(req.body?.courseTitle || '').trim().slice(0, 140);
      const category = String(req.body?.category || '').trim().slice(0, 80);
      const overwrite = Boolean(req.body?.overwrite);
      const rawLessons = Array.isArray(req.body?.lessons) ? req.body.lessons.slice(0, 24) : [];
      if (!rawLessons.length) {
        return res.status(400).json({ error: 'Provide at least one lesson to match with an external video.' });
      }
      const results: Array<{ index: number; id: string; vUrl: string; vTitle: string }> = new Array(rawLessons.length);
      const batchSize = 4;
      for (let i = 0; i < rawLessons.length; i += batchSize) {
        const batch = rawLessons.slice(i, i + batchSize);
        await Promise.all(
          batch.map(async (item: unknown, offset: number) => {
            const idx = i + offset;
            const rec = (item && typeof item === 'object' ? item : {}) as {
              id?: unknown;
              title?: unknown;
              objective?: unknown;
              vUrl?: unknown;
              vTitle?: unknown;
            };
            const existingUrl = String(rec.vUrl || '').trim();
            const existingTitle = String(rec.vTitle || '').trim();
            if (!overwrite && existingUrl) {
              results[idx] = { index: idx, id: String(rec.id || ''), vUrl: existingUrl, vTitle: existingTitle };
              return;
            }
            const query = `${String(rec.title || '').trim()} ${courseTitle} ${category}`.trim();
            const hit = await findRelevantYouTubeVideo(query);
            results[idx] = {
              index: idx,
              id: String(rec.id || ''),
              vUrl: hit?.vUrl || existingUrl || '',
              vTitle: hit?.vTitle || existingTitle || '',
            };
          })
        );
      }
      return res.json({ ok: true, results });
    } catch (err) {
      return res.status(500).json({ error: (err as Error)?.message || 'Failed to find lesson videos' });
    }
  });

  // Deterministic + AI-assisted Course Structuring (Book / Code / Module) under Admin Control
  function deterministicStructureCourse(params: {
    mode: string;
    title: string;
    category: string;
    level: string;
    rawText: string;
  }) {
    const { mode, title, category, level, rawText } = params;
    const text = rawText.replace(/\r\n/g, '\n').trim();
    const lines = text.split('\n');
    const modules: Array<{ name: string; lessons: Array<Record<string, unknown>> }> = [];

    const cleanUrl = (u: string): string => (/^https:\/\/\S+$/.test(u.trim()) ? u.trim().slice(0, 600) : '');

    if (mode === 'module') {
      let curMod = { name: 'Module 1: Core Foundations', lessons: [] as Array<Record<string, unknown>> };
      for (const rawLine of lines) {
        const ln = rawLine.trim();
        if (!ln) continue;
        if (/^#{1,2}\s+/.test(ln) || /^(module|unit|week|section)\s+\d*[:\- ]/i.test(ln)) {
          if (curMod.lessons.length) modules.push(curMod);
          curMod = {
            name: ln.replace(/^#{1,3}\s+/, '').trim().slice(0, 120),
            lessons: [],
          };
          continue;
        }
        const cleaned = ln.replace(/^[-*•]\s+/, '').replace(/^\d+[.)]\s+/, '');
        const parts = cleaned.split('|').map((s) => s.trim());
        const lTitle = (parts[0] || `Lesson ${curMod.lessons.length + 1}`).slice(0, 140);
        const minsMatch = (parts[1] || '').match(/\d+/);
        const minutes = minsMatch ? Math.min(180, Math.max(2, Number(minsMatch[0]))) : 6;
        const vUrl = parts.map(cleanUrl).find(Boolean) || '';
        const extraNotes = parts.slice(1).filter((p) => p !== parts[1] || !minsMatch).filter((p) => p !== vUrl).join(' — ');
        const objText = extraNotes || `Master ${lTitle} in ${curMod.name}.`;
        const contentText = extraNotes
          ? `${extraNotes}\n\nWork through the structured steps in "${lTitle}" carefully before advancing to the next lesson.`
          : `Study "${lTitle}" as part of ${curMod.name}. Review every concept, watch any linked video, and complete the check below to unlock the next step.`;
        const pts = [`Core idea of ${lTitle}`, `Applying ${lTitle} in sequence`];
        const pract = `Summarize the key action or insight you gained from "${lTitle}".`;
        const icon = pickTopicIconKey(`${lTitle} ${category} ${title}`);
        curMod.lessons.push({
          title: lTitle,
          icon,
          minutes,
          objective: objText,
          content: contentText,
          points: pts,
          practice: pract,
          vUrl,
          vTitle: vUrl ? `${lTitle} (Video)` : '',
          code: [],
          flashcards: deriveLessonFlashcards(lTitle, objText, pts, contentText),
          slides: deriveLessonSlides(lTitle, objText, pts, pract, icon),
        });
      }
      if (curMod.lessons.length) modules.push(curMod);
    } else if (mode === 'code') {
      const normalized = text.replace(
        /^(#+\s*(?:module|lesson|part|section|step)|\/\/\s*(?:module|lesson|part|section|step)|#\s*%%)/gim,
        '\n## $1'
      );
      const chunks = normalized.split(/\n##\s+/).map((s) => s.trim()).filter(Boolean);
      const bucketSize = Math.max(2, Math.ceil(chunks.length / 3));
      chunks.forEach((chunk, idx) => {
        const modIdx = Math.floor(idx / bucketSize);
        while (modules.length <= modIdx) {
          modules.push({ name: `Module ${modules.length + 1}: Code Practice`, lessons: [] });
        }
        const ls = chunk.split('\n');
        const head = ls[0].replace(/^(#|\/\/)+\s*/, '').replace(/^%%\s*/, '').trim().slice(0, 120) || `Code Unit ${idx + 1}`;
        const bodyLines = ls.slice(1);
        const codeLines: string[] = [];
        const noteLines: string[] = [];
        for (const bl of bodyLines) {
          if (/^```/.test(bl.trim())) continue;
          if (/^\s*(#|\/\/)/.test(bl) && !codeLines.length) {
            noteLines.push(bl.replace(/^\s*(#|\/\/)\s?/, ''));
          } else {
            codeLines.push(bl);
          }
        }
        const codeSrc = (codeLines.join('\n').trim() || chunk).slice(0, 12000);
        const isPy = /\b(def |import |print\(|elif |lambda\b)/m.test(codeSrc);
        const objText = `Understand and run ${head}.`;
        const contentText = noteLines.join('\n').trim() || `Explore the code module "${head}". Trace each statement step-by-step and test modifications safely.`;
        const pts = [`Inspect inputs and outputs for ${head}`, `Test edge cases before moving to the next step`];
        const pract = `Modify one variable or condition in "${head}" and describe what changed in the output.`;
        modules[modIdx].lessons.push({
          title: head,
          icon: 'code',
          minutes: 8,
          objective: objText,
          content: contentText,
          points: pts,
          practice: pract,
          code: isPy ? [{ title: head, src: codeSrc }] : [{ title: `${head} (Reference Code)`, src: `# Code snippet for ${head}\nprint(${JSON.stringify(head)})` }],
          codeSnippet: !isPy ? codeSrc : '',
          vUrl: '',
          vTitle: '',
          flashcards: deriveLessonFlashcards(head, objText, pts, contentText),
          slides: deriveLessonSlides(head, objText, pts, pract, 'code'),
        });
      });
    } else {
      // Book mode: split by headings/chapters
      let curModIdx = 0;
      const chapSplits = text.split(/\n(?=#{1,2}\s+|chapter\s+\d+|part\s+\d+)/i).map((s) => s.trim()).filter(Boolean);
      const parts = chapSplits.length >= 2 ? chapSplits : (() => {
        const words = text.split(/\s+/);
        const out: string[] = [];
        for (let i = 0; i < words.length; i += 350) {
          out.push(`Chapter ${out.length + 1}\n${words.slice(i, i + 350).join(' ')}`);
        }
        return out;
      })();
      const perMod = Math.max(2, Math.ceil(parts.length / 3));
      parts.forEach((sec, idx) => {
        curModIdx = Math.floor(idx / perMod);
        while (modules.length <= curModIdx) {
          modules.push({ name: `Module ${modules.length + 1}: Book Chapters`, lessons: [] });
        }
        const sLines = sec.split('\n');
        const head = sLines[0].replace(/^#{1,3}\s+/, '').trim().slice(0, 120) || `Chapter ${idx + 1}`;
        const body = sLines.slice(1).join('\n').trim() || sec;
        const firstUrlMatch = body.match(/https:\/\/\S+/);
        const vUrl = firstUrlMatch && /youtu|vimeo|loom|\.mp4|\.webm/i.test(firstUrlMatch[0]) ? firstUrlMatch[0] : '';
        const objText = `Read and apply key principles from ${head}.`;
        const contentText = body.slice(0, 12000);
        const pts = [`Key concept from ${head}`, `Practical application in this chapter`];
        const pract = `Write one takeaway from "${head}" that you can apply immediately.`;
        const icon = pickTopicIconKey(`${head} ${category} book`);
        modules[curModIdx].lessons.push({
          title: head,
          icon,
          minutes: Math.max(3, Math.min(25, Math.ceil(body.split(/\s+/).length / 160))),
          objective: objText,
          content: contentText,
          points: pts,
          practice: pract,
          vUrl,
          vTitle: vUrl ? `${head} — Video Companion` : '',
          code: [],
          flashcards: deriveLessonFlashcards(head, objText, pts, contentText),
          slides: deriveLessonSlides(head, objText, pts, pract, icon),
        });
      });
    }

    if (!modules.length) {
      const defTitle = title || 'Lesson 1: Overview';
      const defObj = 'Build a clear foundation before progressing.';
      const defContent = text.slice(0, 6000) || 'Lesson content.';
      const defPts = ['Core concept', 'Structured next step'];
      const defPract = 'Write one reflection sentence.';
      const icon = pickTopicIconKey(`${defTitle} ${category}`);
      modules.push({
        name: 'Module 1: Foundations',
        lessons: [
          {
            title: defTitle,
            icon,
            minutes: 6,
            objective: defObj,
            content: defContent,
            points: defPts,
            practice: defPract,
            vUrl: '',
            vTitle: '',
            code: [],
            flashcards: deriveLessonFlashcards(defTitle, defObj, defPts, defContent),
            slides: deriveLessonSlides(defTitle, defObj, defPts, defPract, icon),
          },
        ],
      });
    }

    return {
      title: title || (mode === 'book' ? 'Structured Book Course' : mode === 'code' ? 'Structured Coding Course' : 'Structured Modular Course'),
      category: category || (mode === 'code' ? 'Programming & Code' : 'General'),
      level: level || 'Beginner',
      description: `Structured ${mode} course organized sequentially across ${modules.length} module${modules.length > 1 ? 's' : ''} with no-skip progression, flashcards, PPT slides, icons, and video aids.`,
      outcomes: modules.slice(0, 5).map((m) => `Complete ${m.name} in structured order`),
      modules,
    };
  }

  app.post('/api/courses/structure', async (req, res) => {
    try {
      const actor = resolveActor(req);
      if (!hasAdminRole(actor, ['super', 'content', 'instructor'])) {
        return res.status(403).json({ error: 'Admin or approved Team/Instructor access required to structure courses' });
      }
      const modeRaw = String(req.body?.mode || 'module').toLowerCase();
      const mode = modeRaw === 'book' || modeRaw === 'code' || modeRaw === 'module' ? modeRaw : 'module';
      const title = String(req.body?.title || '').trim().slice(0, 150);
      const category = String(req.body?.category || (mode === 'code' ? 'Technology' : 'General')).trim().slice(0, 80);
      const level = ['Beginner', 'Intermediate', 'Advanced'].includes(String(req.body?.level || ''))
        ? String(req.body.level)
        : 'Beginner';
      const language = String(req.body?.language || 'English').trim().slice(0, 60);
      const rawText = String(req.body?.text || '').trim().slice(0, 60000);
      const useAi = req.body?.useAi !== false && Boolean(process.env.GEMINI_API_KEY);

      if (rawText.length < 10) {
        return res.status(400).json({ error: 'Provide source text, code, or module outline to structure.' });
      }

      const enrichStructuredCourse = async (courseObj: {
        title?: string;
        category?: string;
        modules?: Array<{ name?: string; lessons?: Array<Record<string, unknown>> }>;
      }) => {
        const cTitle = String(courseObj.title || title || 'Course');
        const cCat = String(courseObj.category || category || 'General');
        const mods = Array.isArray(courseObj.modules) ? courseObj.modules : [];
        const flatLessons: Array<{ modIdx: number; lesIdx: number; rec: Record<string, unknown> }> = [];
        mods.forEach((m, modIdx) => {
          if (!Array.isArray(m.lessons)) m.lessons = [];
          m.lessons.forEach((l, lesIdx) => {
            flatLessons.push({ modIdx, lesIdx, rec: ensureLessonTeachingAids(l, cTitle, cCat) });
          });
        });
        const enrichedFlat = await enrichLessonsTeachingAidsAndVideos(
          flatLessons.map((x) => x.rec),
          cTitle,
          cCat,
          false
        );
        flatLessons.forEach((item, i) => {
          mods[item.modIdx].lessons![item.lesIdx] = enrichedFlat[i];
        });
        return courseObj;
      };

      if (useAi) {
        const providerRaw = String(req.body?.provider || 'gemini').toLowerCase();
        try {
          const prompt = `You are an expert curriculum architect at Long life learning Academy.
Organize the SOURCE below (mode: ${mode.toUpperCase()}) into an easy-to-follow sequential course with Modules -> Ordered Lessons, complete with teaching aids (icons, flashcards, PPT slides, and external video links).
Rules:
1. Return clean JSON only matching this shape: {"title":string,"category":string,"level":"Beginner"|"Intermediate"|"Advanced","description":string,"outcomes":[string],"modules":[{"name":string,"lessons":[{"title":string,"icon":"leadership"|"ai"|"code"|"book"|"health"|"business"|"video"|"study","minutes":integer,"objective":string,"content":string,"points":[string],"practice":string,"vUrl":string,"vTitle":string,"flashcards":[{"front":string,"back":string,"hint":string}],"slides":[{"icon":string,"title":string,"bullets":[string],"note":string}],"code":[{"title":string,"src":string}]}]}]}. Target language: ${language}.
2. Organize into 2-5 logical Modules ("name" like "Module 1: Foundations") and 2-4 ordered lessons per module (strict sequential progression, no skipping).
3. Include 3-4 concise flashcards per lesson ("front" prompt/term, "back" clear explanation, "hint" 2-4 words) AND 3 PPT teaching slides per lesson ("title", 2-4 concise "bullets", 1 speaker "note").
4. If SOURCE contains external video URLs (https://youtube..., youtu.be, vimeo, loom, drive, .mp4), preserve the exact URL in that lesson's vUrl and add a descriptive vTitle!
5. If mode is "code" or source contains code, include runnable Python code blocks inside "code": [{"title": string, "src": string}] whenever applicable, plus clear explanation in "content".
6. Keep each lesson's "content" focused (100-260 words, clear paragraphs), include 2-4 concise "points", 1 "practice" prompt, and "minutes" (3-15).

COURSE TITLE HINT: ${title || 'Untitled Course'}
CATEGORY: ${category}
LEVEL: ${level}

SOURCE (${mode}):
${rawText}`;
          if (providerRaw !== 'gemini' && AI_PROVIDER_SPECS[providerRaw] && isProviderConfigured(providerRaw)) {
            const parsed = (await callExternalAiJson(providerRaw, prompt)) as {
              title?: string;
              category?: string;
              modules?: Array<{ name?: string; lessons?: Array<Record<string, unknown>> }>;
            };
            if (parsed && Array.isArray(parsed.modules) && parsed.modules.length) {
              await enrichStructuredCourse(parsed);
              return res.json({ ok: true, usedAi: true, provider: providerRaw, course: parsed });
            }
          } else if (process.env.GEMINI_API_KEY) {
            const ai = getGeminiClient();
            const response = await ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: prompt,
              config: {
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    category: { type: Type.STRING },
                    level: { type: Type.STRING },
                    description: { type: Type.STRING },
                    outcomes: { type: Type.ARRAY, items: { type: Type.STRING } },
                    modules: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          name: { type: Type.STRING },
                          lessons: {
                            type: Type.ARRAY,
                            items: {
                              type: Type.OBJECT,
                              properties: {
                                title: { type: Type.STRING },
                                icon: { type: Type.STRING },
                                minutes: { type: Type.INTEGER },
                                objective: { type: Type.STRING },
                                content: { type: Type.STRING },
                                points: { type: Type.ARRAY, items: { type: Type.STRING } },
                                practice: { type: Type.STRING },
                                vUrl: { type: Type.STRING },
                                vTitle: { type: Type.STRING },
                                flashcards: {
                                  type: Type.ARRAY,
                                  items: {
                                    type: Type.OBJECT,
                                    properties: {
                                      front: { type: Type.STRING },
                                      back: { type: Type.STRING },
                                      hint: { type: Type.STRING },
                                    },
                                  },
                                },
                                slides: {
                                  type: Type.ARRAY,
                                  items: {
                                    type: Type.OBJECT,
                                    properties: {
                                      icon: { type: Type.STRING },
                                      title: { type: Type.STRING },
                                      bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
                                      note: { type: Type.STRING },
                                    },
                                  },
                                },
                                code: {
                                  type: Type.ARRAY,
                                  items: {
                                    type: Type.OBJECT,
                                    properties: {
                                      title: { type: Type.STRING },
                                      src: { type: Type.STRING },
                                    },
                                  },
                                },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            });
            if (response?.text) {
              const parsed = extractJsonText(response.text) as {
                title?: string;
                category?: string;
                modules?: Array<{ name?: string; lessons?: Array<Record<string, unknown>> }>;
              };
              if (parsed && Array.isArray(parsed.modules) && parsed.modules.length) {
                await enrichStructuredCourse(parsed);
                return res.json({ ok: true, usedAi: true, provider: 'gemini', course: parsed });
              }
            }
          }
        } catch (aiErr) {
          console.warn('AI course structuring fell back to deterministic parser:', (aiErr as Error)?.message);
        }
      }

      const course = deterministicStructureCourse({ mode, title, category, level, rawText });
      await enrichStructuredCourse(course);
      return res.json({ ok: true, usedAi: false, course });
    } catch (err) {
      return res.status(500).json({ error: (err as Error)?.message || 'Failed to structure course' });
    }
  });

  // Multi-Provider AI Course Writer (Admin-only: Google Gemini, DeepSeek, Groq, OpenRouter, Mistral, Hugging Face + Free Web AI handoff)
  interface AiProviderSpec {
    id: string;
    name: string;
    envVar: string;
    endpoint: string;
    model: string;
    freeWebUrl: string;
    note: string;
    extraHeaders?: Record<string, string>;
  }

  const AI_PROVIDER_SPECS: Record<string, AiProviderSpec> = {
    gemini: {
      id: 'gemini',
      name: 'Google Gemini (Built-in)',
      envVar: 'GEMINI_API_KEY',
      endpoint: 'sdk:google-genai',
      model: 'gemini-4-hydrogen',
      freeWebUrl: 'https://gemini.google.com/app',
      note: 'Google Gemini server integration (gemini-4-hydrogen)',
    },
    deepseek: {
      id: 'deepseek',
      name: 'DeepSeek (deepseek-chat)',
      envVar: 'DEEPSEEK_API_KEY',
      endpoint: 'https://api.deepseek.com/chat/completions',
      model: 'deepseek-chat',
      freeWebUrl: 'https://chat.deepseek.com/',
      note: 'DeepSeek AI for curriculum drafting & coding courses',
    },
    groq: {
      id: 'groq',
      name: 'Groq Free Tier (Llama 3.3 70B)',
      envVar: 'GROQ_API_KEY',
      endpoint: 'https://api.groq.com/openai/v1/chat/completions',
      model: 'llama-3.3-70b-versatile',
      freeWebUrl: 'https://console.groq.com/',
      note: 'Fast free-tier Llama 3.3 70B inference via Groq',
    },
    openrouter: {
      id: 'openrouter',
      name: 'OpenRouter Free Models (DeepSeek / Llama Free)',
      envVar: 'OPENROUTER_API_KEY',
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
      model: 'deepseek/deepseek-chat-v3-0324:free',
      freeWebUrl: 'https://openrouter.ai/',
      note: 'Free community models including DeepSeek & Llama (:free)',
      extraHeaders: { 'HTTP-Referer': process.env.APP_URL || 'http://localhost:3000', 'X-Title': 'Long life learning Academy' },
    },
    mistral: {
      id: 'mistral',
      name: 'Mistral Le Chat / API',
      envVar: 'MISTRAL_API_KEY',
      endpoint: 'https://api.mistral.ai/v1/chat/completions',
      model: 'mistral-small-latest',
      freeWebUrl: 'https://chat.mistral.ai/chat',
      note: 'Mistral free tier & fast structured JSON drafting',
    },
    huggingface: {
      id: 'huggingface',
      name: 'Hugging Face Free Inference (Qwen 2.5 72B)',
      envVar: 'HUGGINGFACE_API_KEY',
      endpoint: 'https://router.huggingface.co/v1/chat/completions',
      model: 'Qwen/Qwen2.5-72B-Instruct',
      freeWebUrl: 'https://huggingface.co/chat/',
      note: 'Open-weight models hosted via Hugging Face',
    },
  };

  function isProviderConfigured(id: string): boolean {
    const spec = AI_PROVIDER_SPECS[id];
    if (!spec) return false;
    return Boolean(String(process.env[spec.envVar] || '').trim());
  }

  async function callExternalAiJson(providerId: string, prompt: string): Promise<unknown> {
    const spec = AI_PROVIDER_SPECS[providerId];
    if (!spec || spec.id === 'gemini') {
      throw Object.assign(new Error('Invalid external provider'), { status: 400, code: 'invalid_provider' });
    }
    const apiKey = String(process.env[spec.envVar] || '').trim();
    if (!apiKey) {
      throw Object.assign(
        new Error(`${spec.name} requires ${spec.envVar} in Settings > Secrets, or use the Free Web AI hand-off mode.`),
        { status: 422, code: 'provider_not_configured' }
      );
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 55000);
    try {
      const resp = await fetch(spec.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          ...(spec.extraHeaders || {}),
        },
        body: JSON.stringify({
          model: spec.model,
          messages: [
            {
              role: 'system',
              content: 'You are an expert curriculum designer for Long life learning Academy. Respond with valid JSON only—no markdown fences, no commentary outside JSON.',
            },
            { role: 'user', content: prompt },
          ],
          temperature: 0.4,
        }),
        signal: controller.signal,
      });
      const payload = (await resp.json().catch(() => ({}))) as {
        error?: { message?: string } | string;
        choices?: Array<{ message?: { content?: string } }>;
      };
      if (!resp.ok) {
        const errMsg = typeof payload.error === 'string' ? payload.error : payload.error?.message || `HTTP ${resp.status}`;
        throw Object.assign(new Error(`${spec.name} error: ${errMsg}`), { status: resp.status >= 400 ? resp.status : 502, code: 'provider_error' });
      }
      const rawText = String(payload.choices?.[0]?.message?.content || '').trim();
      if (!rawText) {
        throw Object.assign(new Error(`${spec.name} returned an empty response.`), { status: 502, code: 'invalid_json' });
      }
      return extractJsonText(rawText);
    } finally {
      clearTimeout(timer);
    }
  }

  app.get('/api/ai/providers', (req, res) => {
    const actor = resolveActor(req);
    if (!hasAdminRole(actor, ['super', 'content', 'instructor'])) {
      return res.status(403).json({ error: 'Admin or approved Team/Instructor access required to view AI providers' });
    }
    const serverProviders = Object.values(AI_PROVIDER_SPECS).map((p) => ({
      id: p.id,
      name: p.name,
      model: p.model,
      configured: isProviderConfigured(p.id),
      freeWebUrl: p.freeWebUrl,
      note: p.note,
    }));
    return res.json({ ok: true, serverProviders });
  });

  app.post('/api/ai/write-course', async (req, res) => {
    try {
      const actor = resolveActor(req);
      if (!hasAdminRole(actor, ['super', 'content', 'instructor'])) {
        return res.status(403).json({ error: 'Admin or approved Team/Instructor access required to write courses with AI' });
      }
      const requested = String(req.body?.provider || 'auto').toLowerCase();
      const topicOrSource = String(req.body?.source || req.body?.topic || '').trim().slice(0, 60000);
      const titleHint = String(req.body?.title || '').trim().slice(0, 150);
      const category = String(req.body?.category || 'Technology').trim().slice(0, 80);
      const level = ['Beginner', 'Intermediate', 'Advanced'].includes(String(req.body?.level || ''))
        ? String(req.body.level)
        : 'Beginner';
      const language = String(req.body?.language || 'English').trim().slice(0, 60);
      const lessonCount = Math.min(12, Math.max(3, Number(req.body?.lessonCount) || 6));
      const mode = ['topic', 'book', 'code', 'module', 'notes'].includes(String(req.body?.mode || ''))
        ? String(req.body.mode)
        : 'topic';
      const includeCode = Boolean(req.body?.includeCode) || mode === 'code';
      const strictOrder = req.body?.strictOrder !== false;

      if (topicOrSource.length < 4) {
        return res.status(400).json({ error: 'Provide a topic, book excerpt, code, or syllabus notes to write a course.' });
      }

      const courseShape = '{"title":string,"category":string,"level":"Beginner"|"Intermediate"|"Advanced","description":string,"context":string,"outcomes":[string],"rubric":string,"aiUse":string,"teacherGuide":string,"lessons":[{"module":string,"title":string,"icon":"leadership"|"ai"|"code"|"book"|"health"|"business"|"video"|"study","minutes":integer,"objective":string,"content":string,"points":[string],"practice":string,"offline":string,"teacherNotes":string,"vUrl":string,"vTitle":string,"flashcards":[{"front":string,"back":string,"hint":string}],"slides":[{"icon":string,"title":string,"bullets":[string],"note":string}],"code":[{"title":string,"src":string}],"quiz":[{"prompt":string,"options":[string],"answer":integer,"explain":string,"outcome":integer}]}]}';
      const prompt = `You are an expert instructional designer writing a complete self-paced course with rich multimedia teaching aids for Long life learning Academy.
Reply with ONLY valid JSON matching this schema: ${courseShape}

SPECIFICATIONS:
- Mode: ${mode.toUpperCase()}
- Target language: ${language}
- Title hint: ${titleHint || '(choose a clear compelling course title)'}
- Category: ${category}
- Level: ${level}
- Target lesson count: ~${lessonCount} lessons grouped sequentially into 2-4 modules ("module" like "Module 1: Foundations")
- Progression: ${strictOrder ? 'Strict no-skipping sequential order where each lesson builds directly on the previous one.' : 'Flexible modular order.'}
- Outcomes: 3-5 measurable outcomes starting with action verbs.
- Each lesson includes:
  * icon: best topic match from "leadership"|"ai"|"code"|"book"|"health"|"business"|"video"|"study"
  * objective: 1 concise sentence explaining why it matters + outcome
  * content: 130-260 words of clear teaching prose (plain paragraphs separated by blank line)
  * points: 3-5 key takeaway bullet strings
  * flashcards: 3-4 active-recall flashcards [{"front":term or question,"back":concise answer,"hint":2-4 words}]
  * slides: 3 PPT teaching slides [{"icon":string,"title":string,"bullets":[2-4 concise bullets],"note":1 presenter speaker note}]
  * practice: 1 concrete applied task or reflection prompt
  * offline: practical offline/low-bandwidth study alternative
  * teacherNotes: 1 facilitation tip
  * minutes: 4-12
  * quiz: 2-3 high-quality MCQs with 3-4 options, 0-based integer "answer", 1-sentence "explain", and 0-based "outcome" index
  * ${includeCode ? 'code: include 1 runnable Python code cell per coding lesson as [{"title":string,"src":string}]' : 'code: [] unless programming examples apply'}
  * If SOURCE mentions https:// video links, preserve them in "vUrl" + "vTitle"; otherwise leave "vUrl": "" and "vTitle": "".

SOURCE MATERIAL / TOPIC:
"""
${topicOrSource}
"""`;

      let resolvedProvider = requested;
      if (requested === 'auto') {
        resolvedProvider = ['gemini', 'deepseek', 'groq', 'openrouter', 'mistral', 'huggingface'].find(isProviderConfigured) || 'gemini';
      }

      if (!AI_PROVIDER_SPECS[resolvedProvider]) {
        return res.status(400).json({ error: `Unknown AI provider: ${requested}` });
      }

      if (!isProviderConfigured(resolvedProvider)) {
        const spec = AI_PROVIDER_SPECS[resolvedProvider];
        return res.status(422).json({
          code: 'provider_not_configured',
          provider: resolvedProvider,
          providerName: spec.name,
          freeWebUrl: spec.freeWebUrl,
          prompt,
          error: `${spec.name} server key (${spec.envVar}) is not set in Settings > Secrets. Use Google Gemini built-in or click "Open ${spec.name} Free Web Chat" to run this prompt for free and paste back the JSON.`,
        });
      }

      let courseJson: unknown;
      if (resolvedProvider === 'gemini') {
        const ai = getGeminiClient();
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
          },
        });
        courseJson = extractJsonText(response.text || '{}');
      } else {
        courseJson = await callExternalAiJson(resolvedProvider, prompt);
      }

      const c = courseJson as { title?: string; category?: string; lessons?: Array<Record<string, unknown>> };
      if (!c || !Array.isArray(c.lessons) || !c.lessons.length) {
        return res.status(422).json({
          code: 'invalid_json',
          error: `${AI_PROVIDER_SPECS[resolvedProvider].name} returned incomplete course JSON. Please retry or adjust the topic.`,
        });
      }

      c.lessons = await enrichLessonsTeachingAidsAndVideos(
        c.lessons,
        String(c.title || titleHint || topicOrSource.slice(0, 60)),
        String(c.category || category || 'General'),
        false
      );

      return res.json({
        ok: true,
        provider: resolvedProvider,
        providerName: AI_PROVIDER_SPECS[resolvedProvider].name,
        model: AI_PROVIDER_SPECS[resolvedProvider].model,
        course: c,
      });
    } catch (err) {
      const e = err as { status?: number; code?: string; message?: string };
      if (e?.code === 'provider_not_configured' || e?.code === 'provider_error' || e?.code === 'invalid_json') {
        return res.status(e.status || 422).json({ error: e.message, code: e.code });
      }
      const mapped = mapGeminiError(err);
      return res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  // Live Academic & OER Repository Search (arXiv, Crossref, OERSI, Semantic Scholar)
  app.get('/api/resources/search', async (req, res) => {
    const actor = resolveActor(req);
    if (!actor.isStaff) {
      return res.status(403).json({ error: 'Admin or approved instructor control required for repository search' });
    }
    const q = String(req.query.q || '').trim().slice(0, 200);
    const source = String(req.query.source || 'all').toLowerCase();
    const limit = Math.min(12, Math.max(2, Number(req.query.limit) || 6));
    if (!q) {
      return res.status(400).json({ error: 'Search query (q) is required' });
    }

    type ResourceHit = {
      repo: string;
      title: string;
      url: string;
      creator: string;
      source: string;
      year: string;
      kind: string;
      license: string;
      summary: string;
    };

    const results: ResourceHit[] = [];
    const status: Record<string, string> = {};
    const tasks: Array<Promise<void>> = [];

    const want = (name: string) => source === 'all' || source === name;

    if (want('arxiv')) {
      tasks.push((async () => {
        try {
          const r = await fetch(
            `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(q)}&start=0&max_results=${limit}`,
            { signal: AbortSignal.timeout(6500), headers: { 'User-Agent': 'LongLifeVisionAcademy/1.0' } }
          );
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const xmlText = await r.text();
          const entries = xmlText.split('<entry>').slice(1);
          for (const entry of entries) {
            const tag = (t: string) => {
              const m = new RegExp(`<${t}[^>]*>([\\s\\S]*?)<\\/${t}>`, 'i').exec(entry);
              return m ? m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '';
            };
            const title = tag('title');
            const idUrl = tag('id').replace(/^http:\/\//, 'https://');
            const summary = tag('summary').slice(0, 220);
            const published = tag('published').slice(0, 4);
            const authors = [...entry.matchAll(/<author>\s*<name>([^<]+)<\/name>/gi)].map((m) => m[1].trim()).slice(0, 3).join(', ');
            if (title && idUrl) {
              results.push({
                repo: 'arXiv',
                title,
                url: idUrl,
                creator: authors,
                source: 'arXiv',
                year: published,
                kind: 'preprint',
                license: 'CC BY',
                summary,
              });
            }
          }
          status.arxiv = 'ok';
        } catch (err) {
          status.arxiv = (err as Error)?.message || 'unavailable';
        }
      })());
    }

    if (want('crossref')) {
      tasks.push((async () => {
        try {
          const r = await fetch(
            `https://api.crossref.org/works?query=${encodeURIComponent(q)}&rows=${limit}&select=DOI,title,author,published,container-title,license,URL`,
            { signal: AbortSignal.timeout(6500), headers: { 'User-Agent': 'LongLifeVisionAcademy/1.0 (mailto:ops@llva.edu)' } }
          );
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const data = (await r.json()) as {
            message?: {
              items?: Array<{
                title?: string[];
                URL?: string;
                DOI?: string;
                author?: Array<{ given?: string; family?: string }>;
                'container-title'?: string[];
                published?: { 'date-parts'?: number[][] };
                license?: Array<{ URL?: string }>;
              }>;
            };
          };
          for (const item of data?.message?.items || []) {
            const title = (item.title?.[0] || '').replace(/\s+/g, ' ').trim();
            const url = (item.URL || (item.DOI ? `https://doi.org/${item.DOI}` : '')).replace(/^http:\/\//, 'https://');
            const creator = (item.author || [])
              .slice(0, 3)
              .map((a) => [a.given, a.family].filter(Boolean).join(' '))
              .filter(Boolean)
              .join(', ');
            const year = String(item.published?.['date-parts']?.[0]?.[0] || '');
            const licUrl = item.license?.[0]?.URL || '';
            let license = 'All rights reserved';
            if (/by-sa/i.test(licUrl)) license = 'CC BY-SA';
            else if (/by-nc-sa/i.test(licUrl)) license = 'CC BY-NC-SA';
            else if (/by-nc/i.test(licUrl)) license = 'CC BY-NC';
            else if (/creativecommons\.org\/licenses\/by\//i.test(licUrl)) license = 'CC BY';
            else if (/zero|cc0/i.test(licUrl)) license = 'CC0';
            if (title && url) {
              results.push({
                repo: 'Crossref',
                title,
                url,
                creator,
                source: item['container-title']?.[0] || 'Crossref',
                year,
                kind: 'article',
                license,
                summary: '',
              });
            }
          }
          status.crossref = 'ok';
        } catch (err) {
          status.crossref = (err as Error)?.message || 'unavailable';
        }
      })());
    }

    if (want('oersi')) {
      tasks.push((async () => {
        try {
          const r = await fetch('https://oersi.org/resources/api/search/oer_data/_search', {
            method: 'POST',
            signal: AbortSignal.timeout(6500),
            headers: { 'Content-Type': 'application/json', 'User-Agent': 'LongLifeVisionAcademy/1.0' },
            body: JSON.stringify({
              size: limit,
              query: {
                multi_match: {
                  query: q,
                  fields: ['name^3', 'description', 'keywords'],
                },
              },
            }),
          });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const data = (await r.json()) as {
            hits?: {
              hits?: Array<{
                _source?: {
                  id?: string;
                  name?: string;
                  description?: string;
                  datePublished?: string;
                  creator?: Array<{ name?: string }>;
                  publisher?: Array<{ name?: string }>;
                  license?: { id?: string };
                };
              }>;
            };
          };
          for (const h of data?.hits?.hits || []) {
            const s = h._source;
            if (!s?.name || !s?.id) continue;
            const licId = s.license?.id || '';
            let license = 'CC BY';
            if (/by-sa/i.test(licId)) license = 'CC BY-SA';
            else if (/by-nc-sa/i.test(licId)) license = 'CC BY-NC-SA';
            else if (/by-nc/i.test(licId)) license = 'CC BY-NC';
            else if (/zero|publicdomain/i.test(licId)) license = 'CC0';
            results.push({
              repo: 'OERSI',
              title: s.name.trim(),
              url: s.id.replace(/^http:\/\//, 'https://'),
              creator: (s.creator || []).map((c) => c.name).filter(Boolean).slice(0, 3).join(', '),
              source: (s.publisher || []).map((p) => p.name).filter(Boolean)[0] || 'OERSI',
              year: String(s.datePublished || '').slice(0, 4),
              kind: 'open course',
              license,
              summary: String(s.description || '').slice(0, 220),
            });
          }
          status.oersi = 'ok';
        } catch (err) {
          status.oersi = (err as Error)?.message || 'unavailable';
        }
      })());
    }

    if (want('semanticscholar')) {
      tasks.push((async () => {
        try {
          const r = await fetch(
            `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(q)}&limit=${limit}&fields=title,authors,year,url,openAccessPdf,venue`,
            { signal: AbortSignal.timeout(6500), headers: { 'User-Agent': 'LongLifeVisionAcademy/1.0' } }
          );
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const data = (await r.json()) as {
            data?: Array<{
              title?: string;
              url?: string;
              year?: number;
              venue?: string;
              authors?: Array<{ name?: string }>;
              openAccessPdf?: { url?: string };
            }>;
          };
          for (const p of data?.data || []) {
            const url = (p.openAccessPdf?.url || p.url || '').replace(/^http:\/\//, 'https://');
            if (!p.title || !url) continue;
            results.push({
              repo: 'Semantic Scholar',
              title: p.title.trim(),
              url,
              creator: (p.authors || []).map((a) => a.name).filter(Boolean).slice(0, 3).join(', '),
              source: p.venue || 'Semantic Scholar',
              year: p.year ? String(p.year) : '',
              kind: 'article',
              license: p.openAccessPdf?.url ? 'CC BY' : 'All rights reserved',
              summary: '',
            });
          }
          status.semanticscholar = 'ok';
        } catch (err) {
          status.semanticscholar = (err as Error)?.message || 'unavailable';
        }
      })());
    }

    await Promise.all(tasks);
    return res.json({ query: q, results: results.slice(0, 30), status });
  });

  // Safe HTTPS web page & OER URL ingestion
  function isPrivateIp(ip: string): boolean {
    if (net.isIPv4(ip)) {
      const parts = ip.split('.').map(Number);
      if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
      if (parts[0] === 169 && parts[1] === 254) return true;
      if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
      if (parts[0] === 192 && parts[1] === 168) return true;
      if (parts[0] >= 224) return true;
      return false;
    }
    if (net.isIPv6(ip)) {
      const lower = ip.toLowerCase();
      return lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80');
    }
    return true;
  }

  app.post('/api/ingest/url', async (req, res) => {
    try {
      const actor = resolveActor(req);
      if (!actor.isStaff) {
        return res.status(403).json({ error: 'Admin or approved instructor control required for URL ingestion' });
      }
      const rawUrl = String(req.body?.url || '').trim();
      let parsed: URL;
      try {
        parsed = new URL(rawUrl);
      } catch {
        return res.status(400).json({ error: 'Please provide a valid https:// URL.' });
      }
      if (parsed.protocol !== 'https:') {
        return res.status(400).json({ error: 'Only https:// URLs are supported for safe ingestion.' });
      }
      const host = parsed.hostname.toLowerCase();
      if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
        return res.status(403).json({ error: 'Private or local network URLs cannot be fetched.' });
      }
      if (net.isIP(host)) {
        if (isPrivateIp(host)) return res.status(403).json({ error: 'Private IP addresses are blocked.' });
      } else {
        const lookedUp = await dns.lookup(host, { all: true }).catch(() => []);
        if (!lookedUp.length || lookedUp.some((a) => isPrivateIp(a.address))) {
          return res.status(403).json({ error: 'Host resolved to a blocked or unreachable address.' });
        }
      }

      const resp = await fetch(parsed.toString(), {
        signal: AbortSignal.timeout(8000),
        headers: { 'User-Agent': 'LongLifeVisionAcademy/1.0 (+OER-Ingestor)', Accept: 'text/html,text/plain,application/xhtml+xml' },
      });
      if (!resp.ok) {
        return res.status(502).json({ error: `Remote server returned HTTP ${resp.status}` });
      }
      const ctype = String(resp.headers.get('content-type') || '');
      if (!/text\/|html|xml|markdown|json/i.test(ctype)) {
        return res.status(400).json({ error: 'URL does not point to readable HTML or text content.' });
      }
      const rawText = (await resp.text()).slice(0, 1_500_000);
      const isHtml = /html/i.test(ctype) || /<html|<body|<h1/i.test(rawText);

      let title = parsed.hostname;
      let author = '';
      let license = '';
      let structured = rawText;

      if (isHtml) {
        const tm = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(rawText);
        if (tm) title = tm[1].replace(/\s+/g, ' ').trim();
        const am = /<meta[^>]+name=["']author["'][^>]+content=["']([^"']+)["']/i.exec(rawText);
        if (am) author = am[1].trim();
        const cleaned = rawText
          .replace(/<(script|style|noscript|svg|nav|footer)[\s\S]*?<\/\1>/gi, '\n')
          .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, '\n# $1\n')
          .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '\n## $1\n')
          .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, '\n### $1\n')
          .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '\n- $1')
          .replace(/<\/(p|div|section|article|tr)>/gi, '\n')
          .replace(/<[^>]+>/g, ' ')
          .replace(/&nbsp;/gi, ' ')
          .replace(/&amp;/gi, '&')
          .replace(/&lt;/gi, '<')
          .replace(/&gt;/gi, '>')
          .replace(/&#39;|&apos;/gi, "'")
          .replace(/&quot;/gi, '"');
        structured = cleaned
          .split('\n')
          .map((l) => l.replace(/\s+/g, ' ').trim())
          .filter((l, i, arr) => l.length > 0 && (l !== arr[i - 1]))
          .join('\n')
          .slice(0, 80_000);
      }

      if (/creativecommons\.org\/publicdomain\/zero|cc0/i.test(rawText)) license = 'CC0';
      else if (/cc\s*by-nc-sa/i.test(rawText)) license = 'CC BY-NC-SA';
      else if (/cc\s*by-sa/i.test(rawText)) license = 'CC BY-SA';
      else if (/cc\s*by-nc/i.test(rawText)) license = 'CC BY-NC';
      else if (/cc\s*by\b|creativecommons\.org\/licenses\/by\//i.test(rawText)) license = 'CC BY';

      return res.json({
        ok: true,
        url: parsed.toString(),
        title,
        author,
        source: parsed.hostname.replace(/^www\./, ''),
        year: String(new Date().getFullYear()),
        license,
        text: structured,
      });
    } catch (err) {
      return res.status(500).json({ error: (err as Error)?.message || 'URL ingestion failed' });
    }
  });

  // xAPI Learning Record Store (LRS) endpoint
  app.get('/api/xapi/statements', (req, res) => {
    const actor = resolveActor(req);
    if (!actor.isStaff) return res.status(403).json({ error: 'Admin control required' });
    const courseId = typeof req.query.courseId === 'string' ? req.query.courseId : '';
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    const list: Array<Record<string, unknown>> = [];
    for (const [k, v] of Object.entries(dbData)) {
      if (!k.startsWith('xapi/')) continue;
      const st = v as Record<string, unknown>;
      if (courseId && st.courseId !== courseId) continue;
      list.push({ id: k.slice(5), ...st });
    }
    list.sort((a, b) => Number(b.storedAt || 0) - Number(a.storedAt || 0));
    return res.json({ statements: list.slice(0, limit) });
  });

  app.post('/api/xapi/statements', async (req, res) => {
    const actor = resolveActor(req);
    if (!actor.uid) return res.status(401).json({ error: 'Authentication required' });
    const incoming = Array.isArray(req.body) ? req.body : [req.body];
    const ids: string[] = [];
    for (const item of incoming) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const id = sanitizePath(String(rec.id || '')) || ('st-' + crypto.randomBytes(8).toString('hex'));
      dbData['xapi/' + id] = {
        ...rec,
        id,
        uid: actor.uid,
        storedAt: Date.now(),
      };
      ids.push(id);
    }
    if (ids.length) {
      await persistDb();
      broadcastDbChange('xapi/' + ids[0]);
    }
    return res.status(200).json(ids);
  });

  // Cross-device learner progress merge endpoint
  app.get('/api/sync/progress', (req, res) => {
    const actor = resolveActor(req);
    const uid = sanitizePath(String(req.query.uid || ''));
    if (!uid) return res.status(400).json({ error: 'Invalid uid' });
    if (!actor.uid || (actor.uid !== uid && !actor.isStaff)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const prefix = `data/users/${uid}/`;
    const courses: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(dbData)) {
      if (k.startsWith(prefix)) {
        const rest = k.slice(prefix.length);
        if (rest && !rest.startsWith('_')) {
          courses[rest] = v;
        }
      }
    }
    return res.json({ uid, courses, serverAt: Date.now() });
  });

  app.post('/api/sync/progress', async (req, res) => {
    const actor = resolveActor(req);
    const uid = sanitizePath(String(req.body?.uid || ''));
    const incoming = req.body?.courses;
    if (!uid || !incoming || typeof incoming !== 'object') {
      return res.status(400).json({ error: 'uid and courses map required' });
    }
    if (!actor.uid || (actor.uid !== uid && !actor.isStaff)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    let updated = 0;
    for (const [cidRaw, val] of Object.entries(incoming as Record<string, unknown>)) {
      const cid = sanitizePath(cidRaw);
      if (!cid || !val || typeof val !== 'object') continue;
      if (!actor.isOwner) {
        const seqCheck = validateSequentialProgress(cid, val as Record<string, unknown>);
        if (!seqCheck.ok) {
          return res.status(400).json({ error: seqCheck.error });
        }
      }
      const docPath = `data/users/${uid}/${cid}`;
      const existing = dbData[docPath] as { updatedAt?: number } | undefined;
      const next = val as { updatedAt?: number };
      if (!existing || Number(next.updatedAt || 0) >= Number(existing.updatedAt || 0)) {
        dbData[docPath] = { ...(existing || {}), ...next, syncedAt: Date.now() };
        updated++;
        broadcastDbChange(docPath);
      }
    }
    if (updated) await persistDb();
    return res.json({ ok: true, updated, serverAt: Date.now() });
  });

  // Ensure every currently published course already has automatic Academy share links
  let seededLinks = false;
  for (const key of Object.keys(dbData)) {
    if (key.startsWith('courses/') && ensurePublishedShareLinks(key.slice('courses/'.length), 'owner-1').length) {
      seededLinks = true;
    }
  }
  if (seededLinks) await persistDb();

  const escapeMailHtml = (s: unknown): string =>
    String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  function pushUserNotification(
    targetUid: string,
    item: {
      id: string;
      kind: string;
      title: string;
      body: string;
      status?: string;
      role?: string;
      courseId?: string;
      studentId?: string;
      instructorId?: string;
      channels?: string[];
      at: number;
      read?: boolean;
    }
  ): void {
    const docPath = 'notifications/' + targetUid;
    const prev = (dbData[docPath] && typeof dbData[docPath] === 'object' ? dbData[docPath] : {}) as { items?: Array<Record<string, unknown>> };
    const list = Array.isArray(prev.items) ? prev.items.filter((x) => x && x.id !== item.id) : [];
    dbData[docPath] = {
      items: [item, ...list].slice(0, 30),
      updatedAt: Date.now(),
    };
    broadcastDbChange(docPath);
  }

  async function sendAcademyNotifications(opts: {
    event: string;
    audience: 'admin' | 'user';
    toEmail?: string;
    toPhone?: string;
    social?: string;
    handle?: string;
    subject: string;
    message: string;
    actionUrl: string;
    actionLabel?: string;
  }): Promise<{
    sentChannels: string[];
    errors: string[];
    manualLinks: { email?: string; whatsapp?: string; telegram?: string; socialUrl?: string };
  }> {
    const sentChannels: string[] = [];
    const errors: string[] = [];
    const email = String(opts.toEmail || '').trim();
    const phoneDigits = String(opts.toPhone || '').replace(/\D/g, '');
    const social = String(opts.social || '').trim();
    const handleRaw = String(opts.handle || '').trim();

    const manualLinks: { email?: string; whatsapp?: string; telegram?: string; socialUrl?: string } = {};
    if (email) {
      manualLinks.email = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(opts.subject)}&body=${encodeURIComponent(opts.message + '\n\n' + opts.actionUrl)}`;
    }
    const waText = encodeURIComponent(`${opts.subject}\n\n${opts.message}\n${opts.actionUrl}`);
    manualLinks.whatsapp = phoneDigits.length >= 7
      ? `https://wa.me/${phoneDigits}?text=${waText}`
      : `https://wa.me/?text=${waText}`;
    manualLinks.telegram = `https://t.me/share/url?url=${encodeURIComponent(opts.actionUrl)}&text=${encodeURIComponent(`${opts.subject} — ${opts.message}`)}`;
    if (social && social !== 'None' && handleRaw) {
      if (/^https:\/\//i.test(handleRaw)) {
        manualLinks.socialUrl = handleRaw;
      } else {
        const cleanH = handleRaw.replace(/^@+/, '');
        if (/telegram/i.test(social)) manualLinks.socialUrl = `https://t.me/${encodeURIComponent(cleanH)}`;
        else if (/instagram/i.test(social)) manualLinks.socialUrl = `https://instagram.com/${encodeURIComponent(cleanH)}`;
        else if (/^x$|twitter/i.test(social)) manualLinks.socialUrl = `https://x.com/${encodeURIComponent(cleanH)}`;
        else if (/facebook/i.test(social)) manualLinks.socialUrl = `https://facebook.com/${encodeURIComponent(cleanH)}`;
        else if (/linkedin/i.test(social)) manualLinks.socialUrl = `https://linkedin.com/in/${encodeURIComponent(cleanH)}`;
        else if (/tiktok/i.test(social)) manualLinks.socialUrl = `https://tiktok.com/@${encodeURIComponent(cleanH)}`;
        else if (/whatsapp/i.test(social) && phoneDigits.length >= 7) manualLinks.socialUrl = manualLinks.whatsapp;
      }
    }

    // 1. Real Email via SMTP (nodemailer) when server env vars are configured
    const smtpHost = process.env.SMTP_HOST;
    const smtpUser = process.env.SMTP_USER;
    const smtpPass = process.env.SMTP_PASS;
    if (smtpHost && smtpUser && smtpPass && email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      try {
        const port = Number(process.env.SMTP_PORT || 587);
        const transporter = nodemailer.createTransport({
          host: smtpHost,
          port,
          secure: port === 465,
          auth: { user: smtpUser, pass: smtpPass },
        });
        await transporter.sendMail({
          from: process.env.SMTP_FROM || smtpUser,
          to: email,
          subject: opts.subject,
          text: `${opts.message}\n\n${opts.actionLabel || 'Open Academy'}: ${opts.actionUrl}`,
          html: `<div style="font-family:Georgia,serif;max-width:560px;margin:0 auto;padding:20px;border:1px solid #d9d0c1;border-radius:12px;background:#faf7f2;color:#1b1f23">
            <h2 style="margin:0 0 8px;color:#0e5e46">${escapeMailHtml(opts.subject)}</h2>
            <p style="line-height:1.55;white-space:pre-line">${escapeMailHtml(opts.message)}</p>
            <p style="margin-top:18px"><a href="${escapeMailHtml(opts.actionUrl)}" style="display:inline-block;background:#0e5e46;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:700">${escapeMailHtml(opts.actionLabel || 'Open Long Life Vision Academy')}</a></p>
            <p style="font-size:12px;color:#5a6570;margin-top:16px">Long Life Vision Academy</p>
          </div>`,
        });
        sentChannels.push('Email');
      } catch (err) {
        errors.push(`Email failed: ${err instanceof Error ? err.message : 'SMTP error'}`);
      }
    }

    // 2. Real Telegram Bot dispatch when TELEGRAM_BOT_TOKEN + target chat ID are configured
    const tgToken = process.env.TELEGRAM_BOT_TOKEN;
    const tgTarget = opts.audience === 'admin'
      ? (process.env.TELEGRAM_CHAT_ID || '')
      : (/telegram/i.test(social) && /^-?\d{5,}$/.test(handleRaw) ? handleRaw : '');
    if (tgToken && tgTarget) {
      try {
        const tgRes = await fetch(`https://api.telegram.org/bot${encodeURIComponent(tgToken)}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: tgTarget,
            text: `${opts.subject}\n\n${opts.message}\n${opts.actionUrl}`,
          }),
        });
        if (tgRes.ok) sentChannels.push('Telegram');
        else errors.push(`Telegram HTTP ${tgRes.status}`);
      } catch (err) {
        errors.push(`Telegram failed: ${err instanceof Error ? err.message : 'error'}`);
      }
    }

    // 3. Optional Social / Messaging Automation Webhook (Zapier, Make, n8n, WhatsApp Business API bridge)
    const hookUrl = String(process.env.NOTIFY_WEBHOOK_URL || '').trim();
    if (/^https?:\/\/\S+/.test(hookUrl)) {
      try {
        const ac = new AbortController();
        const t = setTimeout(() => ac.abort(), 6000);
        const whRes = await fetch(hookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            event: opts.event,
            audience: opts.audience,
            toEmail: email || undefined,
            toPhone: opts.toPhone || undefined,
            social: social && social !== 'None' ? social : undefined,
            handle: handleRaw || undefined,
            subject: opts.subject,
            message: opts.message,
            actionUrl: opts.actionUrl,
            at: Date.now(),
          }),
          signal: ac.signal,
        });
        clearTimeout(t);
        if (whRes.ok) sentChannels.push('Webhook');
        else errors.push(`Webhook HTTP ${whRes.status}`);
      } catch (err) {
        errors.push(`Webhook failed: ${err instanceof Error ? err.message : 'error'}`);
      }
    }

    return { sentChannels, errors, manualLinks };
  }

  app.post('/api/notify/registration', async (req, res) => {
    const actor = resolveActor(req);
    if (!actor.uid) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const regDoc = (dbData['regs/' + actor.uid] && typeof dbData['regs/' + actor.uid] === 'object'
      ? dbData['regs/' + actor.uid]
      : {}) as Record<string, unknown>;
    const name = String(regDoc.name || req.body?.name || 'Applicant').trim().slice(0, 80);
    const role = (regDoc.role || req.body?.role) === 'instructor' ? 'instructor' : 'learner';
    const email = String(regDoc.email || req.body?.email || '').trim().slice(0, 120);
    const phone = String(regDoc.phone || req.body?.phone || '').trim().slice(0, 20);
    const social = String(regDoc.social || req.body?.social || 'None').trim().slice(0, 40);
    const handle = String(regDoc.handle || req.body?.handle || '').trim().slice(0, 120);
    const payCode = String(regDoc.payCode || req.body?.payCode || '').trim().slice(0, 80);
    const payCurrency = String(regDoc.payCurrency || req.body?.payCurrency || '').trim().slice(0, 10);
    const payAmount = String(regDoc.payAmount || req.body?.payAmount || '').trim().slice(0, 30);
    const payLink = String(regDoc.payLink || req.body?.payLink || '').trim().slice(0, 300);

    const baseUrl = String(process.env.APP_URL || `${req.protocol}://${req.get('host') || 'localhost:' + PORT}`).replace(/\/+$/, '');
    const roleLabel = role === 'instructor' ? 'Instructor' : 'Learner';
    const userChannels: string[] = ['In-app alert'];
    const socialTxt = social !== 'None' && handle ? ` or ${social} (${handle})` : '';
    const paySummary = payCode || payLink
      ? `\nPayment code: ${payCode || '—'}${payAmount ? ` (${payAmount} ${payCurrency || 'ETB'})` : ''}${payLink ? `\nReceipt link: ${payLink}` : ''}`
      : '';

    // Deliver confirmation email to the registrant if SMTP is configured
    const userSend = await sendAcademyNotifications({
      event: 'registration_submitted',
      audience: 'user',
      toEmail: email,
      toPhone: phone,
      social,
      handle,
      subject: `Registration received — Long Life Vision Academy`,
      message: `Hello ${name},\n\nWe received your ${roleLabel} registration at Long Life Vision Academy.${paySummary} Once the Admin reviews and approves your account, you will be notified here${email ? ` and via ${email}` : ''}${socialTxt}.`,
      actionUrl: baseUrl,
      actionLabel: 'Return to Academy',
    });
    userChannels.push(...userSend.sentChannels);

    pushUserNotification(actor.uid, {
      id: `n-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      kind: 'registration_submitted',
      role,
      status: 'pending',
      title: `${roleLabel} registration received`,
      body: `Thanks ${name} — your ${roleLabel.toLowerCase()} application is waiting for Admin approval.${payCode ? ` Payment code logged: ${payCode}.` : ''} You can preview courses now.`,
      channels: userChannels,
      at: Date.now(),
      read: false,
    });

    // Notify Admin via OWNER_NOTIFY_EMAIL / Telegram Bot / Webhook if configured
    const ownerEmail = String(process.env.OWNER_NOTIFY_EMAIL || '').trim();
    const adminSend = await sendAcademyNotifications({
      event: 'registration_submitted_admin',
      audience: 'admin',
      toEmail: ownerEmail,
      subject: `New ${roleLabel} registration: ${name}`,
      message: `${name} registered as a ${roleLabel}.\nContact: ${[email, phone, social !== 'None' ? `${social}: ${handle}` : ''].filter(Boolean).join(' · ') || 'See Admin Control → Registrations'}${paySummary}`,
      actionUrl: baseUrl,
      actionLabel: 'Review in Admin Control',
    });

    await persistDb();
    return res.json({
      ok: true,
      inAppSaved: true,
      sentChannels: userChannels,
      adminChannels: adminSend.sentChannels,
    });
  });

  app.post('/api/notify/payment', async (req, res) => {
    const actor = resolveActor(req);
    if (!actor.uid) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const courseId = sanitizePath(req.body?.courseId || req.body?.cid) || '';
    const courseDoc = courseId ? (dbData['courses/' + courseId] as { title?: string; price?: string } | undefined) : undefined;
    const courseTitle = String(courseDoc?.title || req.body?.courseTitle || courseId || 'Course access').trim().slice(0, 150);
    const refCode = String(req.body?.ref || '').trim().slice(0, 80);
    const payLink = String(req.body?.payLink || '').trim().slice(0, 300);
    const method = String(req.body?.method || '').trim().slice(0, 60);
    const currency = String(req.body?.currency || '').trim().slice(0, 10);
    const amount = String(req.body?.amount || courseDoc?.price || '').trim().slice(0, 40);
    if (!refCode && !payLink) {
      return res.status(400).json({ error: 'Provide a payment code or payment receipt link' });
    }
    const regDoc = (dbData['regs/' + actor.uid] && typeof dbData['regs/' + actor.uid] === 'object'
      ? dbData['regs/' + actor.uid]
      : {}) as Record<string, unknown>;
    const name = String(regDoc.name || req.body?.name || actor.uid).trim().slice(0, 80);
    const email = String(regDoc.email || '').trim().slice(0, 120);
    const baseUrl = String(process.env.APP_URL || `${req.protocol}://${req.get('host') || 'localhost:' + PORT}`).replace(/\/+$/, '');
    const actionUrl = courseId ? `${baseUrl}/course/${encodeURIComponent(courseId)}` : baseUrl;

    const msg = `${name} shared a payment code for "${courseTitle}".\nPayment code: ${refCode || '—'}${method ? ` (${method})` : ''}${amount ? `\nAmount: ${amount}${currency && !String(amount).includes(currency) ? ' ' + currency : ''}` : ''}${payLink ? `\nReceipt link: ${payLink}` : ''}`;

    pushUserNotification(actor.uid, {
      id: `p-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      kind: 'payment_submitted',
      status: 'pending',
      courseId: courseId || undefined,
      title: `Payment code sent: ${courseTitle}`,
      body: `Code ${refCode || '(link)'} received — Admin will confirm and unlock your access.`,
      channels: ['In-app alert'],
      at: Date.now(),
      read: false,
    });

    const ownerEmail = String(process.env.OWNER_NOTIFY_EMAIL || '').trim();
    const adminSend = await sendAcademyNotifications({
      event: 'payment_submitted_admin',
      audience: 'admin',
      toEmail: ownerEmail,
      toPhone: String(regDoc.phone || ''),
      subject: `Payment submitted for ${courseTitle}: ${refCode || 'Receipt link'}`,
      message: msg + (email ? `\nLearner email: ${email}` : ''),
      actionUrl,
      actionLabel: 'Verify in Admin Control',
    });

    await persistDb();
    return res.json({
      ok: true,
      inAppSaved: true,
      adminChannels: adminSend.sentChannels,
    });
  });

  app.post('/api/notify/approval', async (req, res) => {
    const actor = resolveActor(req);
    if (!actor.isOwner) {
      return res.status(403).json({ error: 'Only Admin can send approval notifications' });
    }
    const targetUid = sanitizePath(req.body?.targetUid);
    if (!targetUid) {
      return res.status(400).json({ error: 'Valid targetUid required' });
    }
    const regDoc = (dbData['regs/' + targetUid] && typeof dbData['regs/' + targetUid] === 'object'
      ? dbData['regs/' + targetUid]
      : null) as Record<string, unknown> | null;
    if (!regDoc) {
      return res.status(404).json({ error: 'Registration record not found' });
    }

    const kind = req.body?.kind === 'enrolment' ? 'enrolment' : 'registration';
    const decision = req.body?.decision === 'approved' ? 'approved' : 'rejected';
    const reason = String(req.body?.reason || regDoc.reason || '').trim().slice(0, 240);
    const courseId = sanitizePath(req.body?.courseId) || '';
    const courseDoc = courseId ? (dbData['courses/' + courseId] as { title?: string } | undefined) : undefined;
    const courseTitle = String(courseDoc?.title || courseId || 'your course').trim();

    const name = String(regDoc.name || 'Learner').trim();
    const role = regDoc.role === 'instructor' ? 'instructor' : 'learner';
    const roleLabel = role === 'instructor' ? 'Instructor' : 'Learner';
    const email = String(regDoc.email || '').trim();
    const phone = String(regDoc.phone || '').trim();
    const social = String(regDoc.social || 'None').trim();
    const handle = String(regDoc.handle || '').trim();
    const studentId = String(regDoc.studentId || '').trim();
    const instructorId = String(regDoc.instructorId || '').trim();

    const baseUrl = String(process.env.APP_URL || `${req.protocol}://${req.get('host') || 'localhost:' + PORT}`).replace(/\/+$/, '');
    const actionUrl = courseId ? `${baseUrl}/course/${encodeURIComponent(courseId)}` : baseUrl;

    let subject = '';
    let title = '';
    let message = '';
    if (kind === 'enrolment') {
      if (decision === 'approved') {
        subject = `Course access approved: ${courseTitle} — Long Life Vision Academy`;
        title = `Approved to join: ${courseTitle}`;
        message = `Congratulations ${name}! Your request to join "${courseTitle}" has been approved by the Academy Admin. Open the course link below to begin lesson 1.`;
      } else {
        subject = `Course request update: ${courseTitle} — Long Life Vision Academy`;
        title = `Course request not approved: ${courseTitle}`;
        message = `Hello ${name}, your request to join "${courseTitle}" was not approved.${reason ? ' Note: ' + reason : ''}`;
      }
    } else if (decision === 'approved') {
      const idLine = instructorId
        ? `\nInstructor ID: ${instructorId}`
        : studentId
          ? `\nStudent ID: ${studentId}`
          : '';
      subject = `${roleLabel} account approved — Long Life Vision Academy`;
      title = `Approved as ${roleLabel}${instructorId ? ` (${instructorId})` : studentId ? ` (${studentId})` : ''}`;
      message = `Congratulations ${name}! Your ${roleLabel} registration at Long Life Vision Academy has been approved.${idLine}\n\n${role === 'instructor' ? 'Instructor Studio and teaching tools are now unlocked when you sign in.' : 'You can now enroll in any published course, track sequential mastery, and earn certificates.'}`;
    } else {
      subject = `Registration update — Long Life Vision Academy`;
      title = `${roleLabel} registration needs changes`;
      message = `Hello ${name}, the Academy Admin could not approve your ${roleLabel.toLowerCase()} registration yet.${reason ? '\nReason: ' + reason : ''}\nYou can update your registration details and resubmit anytime.`;
    }

    const sendRes = await sendAcademyNotifications({
      event: `${kind}_${decision}`,
      audience: 'user',
      toEmail: email,
      toPhone: phone,
      social,
      handle,
      subject,
      message,
      actionUrl,
      actionLabel: courseId ? 'Open Course' : 'Open Academy',
    });

    const sentChannels = ['In-app alert', ...sendRes.sentChannels];
    pushUserNotification(targetUid, {
      id: `n-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      kind: `${kind}_${decision}`,
      role,
      status: decision,
      courseId: courseId || undefined,
      studentId: studentId || undefined,
      instructorId: instructorId || undefined,
      title,
      body: message,
      channels: sentChannels,
      at: Date.now(),
      read: false,
    });

    await persistDb();
    return res.json({
      ok: true,
      inAppSaved: true,
      sentChannels,
      errors: sendRes.errors,
      manualLinks: sendRes.manualLinks,
      previewText: `${subject}\n\n${message}\n${actionUrl}`,
    });
  });

  app.delete('/api/admin/courses/:id', async (req, res) => {
    const actor = resolveActor(req);
    if (!actor.isOwner) {
      return res.status(403).json({ error: 'Only signed-in Admin can delete courses' });
    }
    const courseId = sanitizePath(req.params.id);
    if (!courseId) {
      return res.status(400).json({ error: 'Valid course ID required' });
    }
    const key = 'courses/' + courseId;
    if (!Object.prototype.hasOwnProperty.call(dbData, key)) {
      return res.status(404).json({ error: 'Course not found' });
    }
    const title = String((dbData[key] as { title?: string } | undefined)?.title || courseId);
    delete dbData[key];
    const removedLinks: string[] = [];
    for (const k of Object.keys(dbData)) {
      if (k.startsWith('slinks/') && (dbData[k] as { cid?: string } | undefined)?.cid === courseId) {
        delete dbData[k];
        removedLinks.push(k);
      }
    }
    await persistDb();
    broadcastDbChange(key);
    removedLinks.forEach((lk) => broadcastDbChange(lk));
    return res.json({ ok: true, deletedId: courseId, title });
  });

  app.delete('/api/admin/members/:uid', async (req, res) => {
    const actor = resolveActor(req);
    if (!actor.isOwner) {
      return res.status(403).json({ error: 'Only signed-in Admin can delete learners or instructors' });
    }
    const targetUid = sanitizePath(req.params.uid);
    if (!targetUid || targetUid === actor.uid || targetUid === 'owner-1') {
      return res.status(400).json({ error: 'Cannot delete the active Admin owner account' });
    }
    const prefixes = [
      'regs/', 'grants/', 'payclaims/', 'claims/', 'notifications/',
      'stats/', 'feedback/', 'support/', 'clicks/', 'peers/',
      'xfb/', 'pm/', 'pmfb/', 'cbe/', 'mastery/', 'talk/',
    ];
    const removedKeys: string[] = [];
    for (const pfx of prefixes) {
      const k = pfx + targetUid;
      if (Object.prototype.hasOwnProperty.call(dbData, k)) {
        delete dbData[k];
        removedKeys.push(k);
      }
    }
    const userPrefix = `data/users/${targetUid}/`;
    for (const k of Object.keys(dbData)) {
      if (k.startsWith(userPrefix)) {
        delete dbData[k];
        removedKeys.push(k);
      }
    }
    const rolesDoc = dbData['config/roles'] as Record<string, unknown> | undefined;
    if (rolesDoc && Object.prototype.hasOwnProperty.call(rolesDoc, targetUid)) {
      delete rolesDoc[targetUid];
      broadcastDbChange('config/roles');
    }
    await persistDb();
    removedKeys.forEach((k) => broadcastDbChange(k));
    return res.json({ ok: true, deletedUid: targetUid, removedRecords: removedKeys.length });
  });

  app.post('/api/ai/improve-academy', async (req, res) => {
    try {
      const actor = resolveActor(req);
      const mode = req.body?.mode === 'course' ? 'course' : 'academy';
      if (mode === 'academy' && !actor.isOwner) {
        return res.status(403).json({ error: 'Only signed-in Admin Owner can improve Academy branding settings with AI' });
      }
      if (mode === 'course' && !hasAdminRole(actor, ['super', 'content'])) {
        return res.status(403).json({ error: 'Admin or Content Admin access required to improve courses with AI' });
      }
      const requested = String(req.body?.provider || 'auto').toLowerCase();
      const instruction = String(req.body?.instruction || 'Make the Academy clearer, warmer, inspiring, and structured for learners worldwide.').trim().slice(0, 2000);

      const bodyCourse = (req.body?.course && typeof req.body.course === 'object' ? req.body.course : null) as Record<string, unknown> | null;
      const cid = mode === 'course' ? (sanitizePath(req.body?.courseId || bodyCourse?.id) || '') : '';
      let prompt = '';
      if (mode === 'academy') {
        const rawCur = req.body?.currentAcademy ?? req.body?.current;
        const cur = (rawCur && typeof rawCur === 'object' ? rawCur : {}) as Record<string, unknown>;
        prompt = `You are upgrading the public identity and landing copy of Long Life Vision Academy using clean editorial education UX.
Return ONLY valid JSON matching this schema:
{"name":string,"tagline":string,"heroTitle":string,"heroSubtitle":string,"heroNotice":string,"visionEn":string,"footerNote":string,"aiPromise":string}

CURRENT SETTINGS:
${JSON.stringify({
  name: cur.name || 'Long life learning Academy',
  tagline: cur.tagline || '',
  heroTitle: cur.heroTitle || 'Explore courses',
  heroSubtitle: cur.heroSubtitle || '',
  heroNotice: cur.heroNotice || '',
  visionEn: cur.visionEn || '',
  footerNote: cur.footerNote || '',
})}

ADMIN IMPROVEMENT GOAL:
${instruction}

Rules: Keep copy concise, welcoming, authentic to a lifelong-learning academy, zero hype or buzzwords.`;
      } else {
        const courseDoc = ((cid && dbData['courses/' + cid]) ? dbData['courses/' + cid] : bodyCourse) as Record<string, unknown> | undefined;
        if (!courseDoc) {
          return res.status(404).json({ error: 'Course not found' });
        }
        const lessons = Array.isArray(courseDoc.lessons) ? courseDoc.lessons.slice(0, 12) : [];
        prompt = `You are improving an existing Academy course. Preserve its core educational intent and sequential order, and elevate clarity, structure, practice tasks, key points, and quiz quality.
Return ONLY valid JSON matching:
{"title":string,"description":string,"outcomes":[string],"lessons":[{"id":string,"module":string,"title":string,"objective":string,"content":string,"points":[string],"practice":string,"quiz":[{"prompt":string,"options":[string],"answer":integer,"explain":string}]}]}

CURRENT COURSE (${cid}):
${JSON.stringify({
  title: courseDoc.title,
  description: courseDoc.description,
  outcomes: courseDoc.outcomes,
  lessons: lessons.map((l: Record<string, unknown>) => ({
    id: l.id,
    module: l.module,
    title: l.title,
    objective: l.objective,
    content: String(l.content || '').slice(0, 1400),
    points: l.points,
    practice: l.practice,
    quiz: l.quiz,
  })),
})}

ADMIN IMPROVEMENT GOAL:
${instruction}`;
      }

      let resolvedProvider = requested;
      if (resolvedProvider === 'auto') {
        resolvedProvider = ['gemini', 'deepseek', 'groq', 'openrouter', 'mistral', 'huggingface'].find(isProviderConfigured) || 'gemini';
      }

      if (!AI_PROVIDER_SPECS[resolvedProvider]) {
        return res.status(400).json({ error: `Unknown AI provider: ${requested}` });
      }

      if (!isProviderConfigured(resolvedProvider)) {
        const spec = AI_PROVIDER_SPECS[resolvedProvider];
        return res.status(422).json({
          code: 'provider_not_configured',
          provider: resolvedProvider,
          providerName: spec.name,
          freeWebUrl: spec.freeWebUrl,
          googleAiStudioUrl: 'https://aistudio.google.com/',
          prompt,
          error: `${spec.name} server key (${spec.envVar}) is not configured in Settings > Secrets. Open Google AI Studio or ${spec.name} web for free with the copied prompt, then paste its JSON result back here.`,
        });
      }

      let improved: unknown;
      if (resolvedProvider === 'gemini') {
        const ai = getGeminiClient();
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
          },
        });
        improved = extractJsonText(response.text || '{}');
      } else {
        improved = await callExternalAiJson(resolvedProvider, prompt);
      }

      return res.json({
        ok: true,
        mode,
        ...(cid ? { courseId: cid } : {}),
        provider: resolvedProvider,
        providerName: AI_PROVIDER_SPECS[resolvedProvider].name,
        model: AI_PROVIDER_SPECS[resolvedProvider].model,
        improved,
      });
    } catch (err) {
      const e = err as { status?: number; code?: string; message?: string };
      if (e?.code === 'provider_not_configured' || e?.code === 'provider_error' || e?.code === 'invalid_json') {
        return res.status(e.status || 422).json({ error: e.message, code: e.code });
      }
      const mapped = mapGeminiError(err);
      return res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  app.get('/api/admin/snapshots', (req, res) => {
    const actor = resolveActor(req);
    if (!actor.isStaff) {
      return res.status(403).json({ error: 'Admin or Team access required' });
    }
    const raw = (dbData['config/snapshots'] && typeof dbData['config/snapshots'] === 'object'
      ? dbData['config/snapshots']
      : { items: [] }) as { items?: Array<Record<string, unknown>> };
    const snapshots = (Array.isArray(raw.items) ? raw.items : [])
      .slice()
      .reverse()
      .map((s) => ({
        id: s.id,
        label: s.label,
        by: s.by,
        kind: s.kind,
        at: s.at,
        courseCount: s.courseCount,
        configCount: s.configCount,
        moduleCount: s.moduleCount,
      }));
    const featCfg = (dbData['config/features'] || {}) as { coreShield?: Record<string, string>; modules?: unknown[] };
    const courses = Object.keys(dbData).filter((k) => k.startsWith('courses/'));
    const liveCourses = courses.filter((k) => (dbData[k] as { status?: string } | undefined)?.status === 'published');
    const regs = Object.keys(dbData).filter((k) => k.startsWith('regs/'));
    return res.json({
      snapshots,
      coreShield: featCfg.coreShield || {},
      stats: {
        courses: courses.length,
        liveCourses: liveCourses.length,
        members: regs.length,
        customModules: Array.isArray(featCfg.modules) ? featCfg.modules.length : 0,
      },
    });
  });

  app.post('/api/admin/snapshots', async (req, res) => {
    const actor = resolveActor(req);
    if (!hasAdminRole(actor, ['super', 'content'])) {
      return res.status(403).json({ error: 'Only Admin or Content Admin can create live restore points' });
    }
    const label = String(req.body?.label || 'Manual Live Save Point').trim().slice(0, 140) || 'Manual Live Save Point';
    const meta = createAcademySnapshot(label, actor.uid || 'Admin', 'manual', true);
    await persistDb();
    broadcastDbChange('config/snapshots');
    return res.json({ ok: true, snapshot: meta });
  });

  app.post('/api/admin/snapshots/restore', async (req, res) => {
    const actor = resolveActor(req);
    if (!actor.isOwner) {
      return res.status(403).json({ error: 'Only the signed-in Admin Owner can roll back live checkpoints' });
    }
    const snapshotId = String(req.body?.snapshotId || '').trim();
    const scope = req.body?.scope === 'courses' ? 'courses' : req.body?.scope === 'configs' ? 'configs' : 'all';
    const raw = (dbData['config/snapshots'] && typeof dbData['config/snapshots'] === 'object'
      ? dbData['config/snapshots']
      : { items: [] }) as { items?: Array<{ id?: string; label?: string; configs?: Record<string, unknown>; courses?: Record<string, unknown> }> };
    const target = (Array.isArray(raw.items) ? raw.items : []).find((x) => x.id === snapshotId);
    if (!target) {
      return res.status(404).json({ error: 'Restore checkpoint not found' });
    }
    createAcademySnapshot(`Safety backup before restoring "${String(target.label || snapshotId)}"`, actor.uid || 'Owner', 'manual', true);
    const changed: string[] = ['config/snapshots'];
    if ((scope === 'all' || scope === 'configs') && target.configs) {
      for (const [k, v] of Object.entries(target.configs)) {
        if (k.startsWith('config/') && k !== 'config/snapshots' && k !== 'config/roles') {
          dbData[k] = JSON.parse(JSON.stringify(v));
          changed.push(k);
        }
      }
    }
    if ((scope === 'all' || scope === 'courses') && target.courses) {
      for (const [k, v] of Object.entries(target.courses)) {
        if (k.startsWith('courses/')) {
          dbData[k] = JSON.parse(JSON.stringify(v));
          changed.push(k);
        }
      }
    }
    await persistDb();
    changed.forEach((p) => broadcastDbChange(p));
    return res.json({ ok: true, restored: changed.length - 1, scope, label: target.label });
  });

  app.post('/api/ai/design-feature', async (req, res) => {
    try {
      const actor = resolveActor(req);
      if (!hasAdminRole(actor, ['super', 'content', 'instructor'])) {
        return res.status(403).json({ error: 'Admin or approved Team/Instructor access required to design new features' });
      }
      const requested = String(req.body?.provider || 'auto').toLowerCase();
      const idea = String(req.body?.idea || '').trim().slice(0, 1500);
      if (idea.length < 4) {
        return res.status(400).json({ error: 'Describe the new feature you want to add.' });
      }
      const prompt = `You are an education platform architect adding a safe, non-destructive add-on feature module to "Long life learning Academy" while it operates live online.
Design a clean additive module based on the team's idea. It must NOT remove or overwrite existing features.
Return ONLY valid JSON matching this schema:
{"title":string,"description":string,"placement":"catalog-top"|"catalog-bottom"|"learning-hub"|"course-sidebar"|"toolkit-tab","kind":"announcement"|"resource-pack"|"interactive-checklist"|"ai-study-helper","badge":string,"items":[string],"ctaLabel":string,"ctaUrl":string}

Rules:
- "title": concise clear feature name (<= 90 chars).
- "description": clear learner benefit in 1-2 sentences (<= 280 chars).
- "items": 3 to 5 practical bullets or interactive checklist steps.
- "ctaUrl": leave "" unless a real verified https:// URL is requested.
- Team Idea: ${idea}`;

      let resolvedProvider = requested;
      if (resolvedProvider === 'auto') {
        resolvedProvider = ['gemini', 'deepseek', 'groq', 'openrouter', 'mistral', 'huggingface'].find(isProviderConfigured) || 'gemini';
      }
      if (!AI_PROVIDER_SPECS[resolvedProvider]) {
        return res.status(400).json({ error: `Unknown AI provider: ${requested}` });
      }
      if (!isProviderConfigured(resolvedProvider)) {
        const spec = AI_PROVIDER_SPECS[resolvedProvider];
        return res.status(422).json({
          code: 'provider_not_configured',
          provider: resolvedProvider,
          providerName: spec.name,
          freeWebUrl: spec.freeWebUrl,
          googleAiStudioUrl: 'https://aistudio.google.com/',
          prompt,
          error: `${spec.name} key (${spec.envVar}) is not set — prompt copied for free web AI.`,
        });
      }

      let feature: unknown;
      if (resolvedProvider === 'gemini') {
        const ai = getGeminiClient();
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
          },
        });
        feature = extractJsonText(response.text || '{}');
      } else {
        feature = await callExternalAiJson(resolvedProvider, prompt);
      }

      return res.json({
        ok: true,
        provider: resolvedProvider,
        providerName: AI_PROVIDER_SPECS[resolvedProvider].name,
        feature,
      });
    } catch (err) {
      const e = err as { status?: number; code?: string; message?: string };
      if (e?.code === 'provider_not_configured' || e?.code === 'provider_error' || e?.code === 'invalid_json') {
        return res.status(e.status || 422).json({ error: e.message, code: e.code });
      }
      const mapped = mapGeminiError(err);
      return res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  app.post('/api/social/ensure-course', async (req, res) => {
    const actor = resolveActor(req);
    if (!actor.isOwner) {
      return res.status(403).json({ error: 'Only Admin can ensure course share links' });
    }
    const courseId = sanitizePath(req.body?.courseId);
    if (!courseId || !dbData['courses/' + courseId]) {
      return res.status(404).json({ error: 'Course not found' });
    }
    if (ensurePublishedShareLinks(courseId, actor.uid).length) {
      await persistDb();
    }
    const baseUrl = String(process.env.APP_URL || `${req.protocol}://${req.get('host') || 'localhost:' + PORT}`).replace(/\/+$/, '');
    return res.json({
      ok: true,
      courseId,
      shareUrl: `${baseUrl}/course/${encodeURIComponent(courseId)}`,
    });
  });

  // Short tracked share redirect (/s/:code -> /course/:cid?go=:code)
  app.get('/s/:code', (req, res) => {
    const code = sanitizePath(req.params.code);
    const link = code ? (dbData['slinks/' + code] as { cid?: string } | undefined) : undefined;
    if (link?.cid && isPublishedDoc(dbData['courses/' + link.cid])) {
      return res.redirect(302, `/course/${encodeURIComponent(link.cid)}?go=${encodeURIComponent(code || '')}`);
    }
    return res.redirect(302, code ? `/?go=${encodeURIComponent(code)}` : '/');
  });

  // Serve public assets directly (works in both dev and prod)
  const publicDir = path.join(ROOT_DIR, 'public');
  if (fs.existsSync(publicDir)) {
    app.use('/brand', express.static(path.join(publicDir, 'brand')));
    app.use('/avatars', express.static(path.join(publicDir, 'avatars')));
    app.use('/academy-core.js', express.static(path.join(publicDir, 'academy-core.js')));
  }

  const escapeHtmlAttr = (s: unknown): string =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const applyCourseOgMeta = (html: string, req: express.Request, courseId: string): string => {
    const cleanId = sanitizePath(courseId);
    const courseDoc = cleanId
      ? (dbData['courses/' + cleanId] as {
          title?: string;
          description?: string;
          coverUrl?: string;
          byline?: string;
          category?: string;
          pricingType?: string;
          priceEtb?: number;
          priceUsd?: number;
          premium?: boolean;
          currency?: string;
          priceAmount?: number;
          price?: string;
          lessons?: Array<unknown>;
        } | undefined)
      : undefined;
    if (!cleanId || !courseDoc || !isPublishedDoc(courseDoc)) return html;

    const academyCfg = (dbData['config/academy'] as { name?: string } | undefined) || {};
    const academyName = String(academyCfg.name || 'Long life learning Academy').trim() || 'Long life learning Academy';
    const baseUrl = String(process.env.APP_URL || `${req.protocol}://${req.get('host') || 'localhost:' + PORT}`).replace(/\/+$/, '');
    const amt = Number(courseDoc.priceAmount) || 0;
    const etb = Number(courseDoc.priceEtb) || (courseDoc.currency === 'ETB' ? amt : 0);
    const usd = Number(courseDoc.priceUsd) || (courseDoc.currency === 'USD' ? amt : 0);
    const isPaid = Boolean(courseDoc.premium || courseDoc.pricingType === 'paid') && (etb > 0 || usd > 0 || Boolean(courseDoc.price));
    const feeParts: string[] = [];
    if (etb > 0) feeParts.push(`${etb.toLocaleString('en-US')} ETB`);
    if (usd > 0) feeParts.push(`$${usd.toLocaleString('en-US')}`);
    const fallbackPrice = String(courseDoc.price || '').trim();
    const feeLabel = isPaid ? (feeParts.length ? feeParts.join(' / ') : (fallbackPrice || 'Paid')) : 'Free';

    const title = `${String(courseDoc.title || 'Course').trim()} (${feeLabel}) · ${academyName}`;
    const lessonsLen = Array.isArray(courseDoc.lessons) ? courseDoc.lessons.length : 0;
    const descBase =
      String(courseDoc.description || '').trim() ||
      `Study ${lessonsLen} structured lessons with video, audio, PPT slides, flashcards & verified external videos on ${academyName}.`;
    const desc = `[${feeLabel}] ${descBase}${courseDoc.byline ? ' — Instructor: ' + courseDoc.byline : ''}`.slice(0, 260);
    const shareUrl = `${baseUrl}/course/${encodeURIComponent(cleanId)}`;
    const imgRaw = String(courseDoc.coverUrl || '').trim();
    const ogImg = /^https:\/\//.test(imgRaw)
      ? imgRaw
      : imgRaw.startsWith('/')
        ? `${baseUrl}${imgRaw}`
        : `${baseUrl}/brand/crest.jpg`;

    const ogBlock = [
      `<meta name="description" content="${escapeHtmlAttr(desc)}" />`,
      `<meta property="og:site_name" content="${escapeHtmlAttr(academyName)}" />`,
      `<meta property="og:title" content="${escapeHtmlAttr(title)}" />`,
      `<meta property="og:description" content="${escapeHtmlAttr(desc)}" />`,
      `<meta property="og:type" content="website" />`,
      `<meta property="og:url" content="${escapeHtmlAttr(shareUrl)}" />`,
      `<meta property="og:image" content="${escapeHtmlAttr(ogImg)}" />`,
      `<meta name="twitter:card" content="summary_large_image" />`,
      `<meta name="twitter:title" content="${escapeHtmlAttr(title)}" />`,
      `<meta name="twitter:description" content="${escapeHtmlAttr(desc)}" />`,
      `<meta name="twitter:image" content="${escapeHtmlAttr(ogImg)}" />`,
      `<link rel="canonical" href="${escapeHtmlAttr(shareUrl)}" />`,
    ].join('\n  ');

    return html
      .replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtmlAttr(title)}</title>`)
      .replace(/<meta name="description"[^>]*>/i, '')
      .replace(/<meta property="og:(?:title|description|type|site_name)"[^>]*>/gi, '')
      .replace('</head>', `  ${ogBlock}\n</head>`);
  };

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });

    app.get('/course/:id', async (req, res, next) => {
      try {
        const rawHtml = await fsp.readFile(path.join(ROOT_DIR, 'index.html'), 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        const withOg = applyCourseOgMeta(transformed, req, req.params.id);
        return res.status(200).set({ 'Content-Type': 'text/html' }).end(withOg);
      } catch (e) {
        return next(e);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.join(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('/course/:id', async (req, res) => {
      try {
        const rawHtml = await fsp.readFile(path.join(distDir, 'index.html'), 'utf8');
        return res.status(200).set({ 'Content-Type': 'text/html' }).send(applyCourseOgMeta(rawHtml, req, req.params.id));
      } catch {
        return res.sendFile(path.join(distDir, 'index.html'));
      }
    });
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Long Life Vision Academy running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server startup failed:', err);
  process.exit(1);
});
