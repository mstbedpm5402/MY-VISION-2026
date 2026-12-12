import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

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
          module: 'Module 1 · Inner Compass',
          title: 'Why Self-Leadership Comes Before Leading Others',
          minutes: 5,
          objective: 'Understand why character, clarity, and daily integrity form the bedrock of every public leadership role.',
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
          module: 'Module 1 · Inner Compass',
          title: 'Designing Your Weekly Rhythm & Focus Blocks',
          minutes: 6,
          objective: 'Structure a realistic weekly schedule that balances deep study, livelihood work, rest, and mentorship.',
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
          module: 'Module 2 · Learning Into Action',
          title: 'Turning Mistakes Into Structured Feedback Loops',
          minutes: 5,
          objective: 'Separate identity from error so setbacks become fast, reliable fuel for mastery.',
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
          module: 'Module 1 · Understanding AI',
          title: 'How Language Models Think — And Why They Make Mistakes',
          minutes: 6,
          objective: 'Understand pattern prediction in modern AI so you know when to trust it and when to double-check.',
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
          module: 'Module 2 · Safe & Ethical Practice',
          title: 'Privacy, Safeguarding & Keeping Your Own Voice',
          minutes: 5,
          objective: 'Protect sensitive personal data and use AI to sharpen your thinking instead of replacing it.',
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
          module: 'Module 1 · Brain & Rest',
          title: 'Sleep, Memory Consolidation & Daily Energy',
          minutes: 6,
          objective: 'Understand how deep sleep strengthens neural connections and clears metabolic waste from the brain.',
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

  // Assign starter departments onto starter courses if not yet set
  const deptMap: Record<string, string> = {
    'courses/c-lead-yourself': 'd-lead',
    'courses/c-ai-literacy': 'd-tech',
    'courses/c-community-health': 'd-health',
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

function broadcastDbChange(pathStr: string): void {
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
  'owner-1': { id: 'owner-1', name: 'Academy Owner', role: 'owner', email: 'owner@llva.edu' },
  'instructor-1': { id: 'instructor-1', name: 'Dr. Selamawit Tadesse', role: 'instructor', email: 'selam@llva.edu' },
  'learner-1': { id: 'learner-1', name: 'Dawit Bekele', role: 'learner', email: 'dawit@llva.edu' },
  'applicant-1': { id: 'applicant-1', name: 'Hana Girma', role: 'learner', email: 'hana@llva.edu' },
};

interface ActorInfo {
  uid: string;
  isOwner: boolean;
  isStaff: boolean;
  adminRole: string;
}

function resolveActor(req: express.Request): ActorInfo {
  const raw = String(req.headers['x-llva-actor'] || '').trim();
  const demo = DEMO_USERS[raw];
  if (!demo) {
    return { uid: '', isOwner: false, isStaff: false, adminRole: 'none' };
  }
  const uid = demo.id;
  if (demo.role === 'owner') {
    return { uid, isOwner: true, isStaff: true, adminRole: 'super' };
  }
  const grant = (dbData['grants/' + uid] || {}) as { instructor?: boolean };
  const reg = (dbData['regs/' + uid] || {}) as { role?: string; status?: string };
  const ireq = (dbData['config/reg'] as { instructorRequired?: boolean } | undefined)?.instructorRequired !== false;
  const isStaff = typeof grant.instructor === 'boolean'
    ? grant.instructor
    : (ireq ? (reg.role === 'instructor' && reg.status === 'approved') : demo.role === 'instructor');
  const roleCfg = (dbData['config/roles'] as Record<string, { role?: string }> | undefined)?.[uid]?.role || 'instructor';
  return {
    uid,
    isOwner: false,
    isStaff,
    adminRole: isStaff ? roleCfg : 'none',
  };
}

function hasAdminRole(actor: ActorInfo, allowed: string[]): boolean {
  return actor.isOwner || (actor.isStaff && allowed.includes(actor.adminRole));
}

const isPublishedDoc = (doc: unknown): boolean => {
  if (!doc || typeof doc !== 'object') return false;
  const d = doc as { status?: string; published?: boolean };
  return d.status === 'published' || (!d.status && d.published !== false);
};

const USER_OWNED_DOC_PREFIXES = [
  'regs/', 'grants/', 'payclaims/', 'claims/', 'support/', 'feedback/',
  'clicks/', 'stats/', 'pm/', 'pmfb/', 'cbe/', 'mastery/', 'xfb/', 'peers/',
];

const STAFF_ONLY_DOC_PREFIXES = [
  'jobs/', 'oer/', 'logs/', 'asks/', 'tmem/', 'vlib/', 'designs/',
  'books/', 'proposals/', 'scenarios/', 'improve/', 'conversions/',
];

const STAFF_ONLY_COLLECTIONS = new Set([
  'claims', 'creds', 'support', 'feedback', 'logs', 'clicks', 'regs', 'payclaims',
  'conversions', 'asks', 'tmem', 'xfb', 'pm', 'pmfb', 'svisits', 'vlib', 'cbe',
  'mastery', 'jobs', 'oer', 'designs', 'books', 'proposals', 'scenarios', 'improve', 'stats',
]);

function canReadDoc(actor: ActorInfo, docPath: string): boolean {
  if (actor.isOwner) return true;
  if (docPath === 'secure/adminlock' || docPath === 'config/ai' || docPath === 'config/roles') {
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
  'config/xling', 'config/airoute', 'config/toolreg',
]);

function authorizeDocMutation(
  actor: ActorInfo,
  docPath: string,
  method: string,
  incoming: Record<string, unknown>
): { ok: true; sanitized?: Record<string, unknown> } | { ok: false; status: number; error: string } {
  if (!actor.uid) {
    return { ok: false, status: 401, error: 'Authentication required' };
  }
  if (actor.isOwner) {
    return { ok: true };
  }

  // Admin lock & governance config paths are owner-only (AI autopilot runtime may update config/ai by content/super admin)
  if (docPath === 'secure/adminlock' || OWNER_ONLY_CONFIGS.has(docPath)) {
    return { ok: false, status: 403, error: 'Only the admin owner can modify academy governance settings' };
  }
  if (docPath === 'config/ai') {
    if (!hasAdminRole(actor, ['content', 'super'])) {
      return { ok: false, status: 403, error: 'Admin control required' };
    }
    return { ok: true };
  }

  // Self-owned learner workspace & telemetry paths
  if (docPath.startsWith(`data/users/${actor.uid}/`)) return { ok: true };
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

  app.post('/api/db/doc', async (req, res) => {
    const docPath = sanitizePath(req.body?.path);
    if (!docPath) return res.status(400).json({ error: 'Invalid path' });
    const actor = resolveActor(req);
    const rawData = (req.body?.data && typeof req.body.data === 'object' ? req.body.data : {}) as Record<string, unknown>;
    const auth = authorizeDocMutation(actor, docPath, 'POST', rawData);
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
    dbData[docPath] = auth.sanitized ?? (req.body?.data ?? {});
    await persistDb();
    broadcastDbChange(docPath);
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
    dbData[docPath] = { ...existing, ...(auth.sanitized ?? patch) };
    await persistDb();
    broadcastDbChange(docPath);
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

  // Users / profiles lookup
  app.get('/api/users', (req, res) => {
    const actor = resolveActor(req);
    if (!actor.uid) return res.status(401).json({ error: 'Authentication required' });
    const idsParam = typeof req.query.ids === 'string' ? req.query.ids.split(',').filter(Boolean) : [];
    const profiles: Record<string, { name: string; role?: string }> = {};
    for (const [id, user] of Object.entries(DEMO_USERS)) {
      if (!idsParam.length || idsParam.includes(id)) {
        profiles[id] = { name: user.name, role: user.role };
      }
    }
    // Include registered learner names from dbData['regs/*']
    for (const [k, v] of Object.entries(dbData)) {
      if (k.startsWith('regs/')) {
        const uid = k.slice(5);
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

      const modelsToTry = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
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

  // Serve public assets directly (works in both dev and prod)
  const publicDir = path.join(ROOT_DIR, 'public');
  if (fs.existsSync(publicDir)) {
    app.use('/brand', express.static(path.join(publicDir, 'brand')));
    app.use('/avatars', express.static(path.join(publicDir, 'avatars')));
    app.use('/academy-core.js', express.static(path.join(publicDir, 'academy-core.js')));
  }

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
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
