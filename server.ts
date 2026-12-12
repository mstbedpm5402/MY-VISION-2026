import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { createServer as createViteServer } from 'vite';

import type { ModuleRecord, TestCaseItem } from './src/server/types.ts';
import {
  FOUNDER_INFO,
  ACADEMY_INFO,
  LIVE_TEACHING_TOOLS_PRESETS,
} from './src/constants/academyInfo.ts';
import {
  ALLOWED_TOOL_CATEGORIES,
  PRIMARY_ADMIN_EMAIL,
  ensureAcademyConfig,
  ensureDataDirSync,
  exportUnlimitedMemoryJsonl,
  getMemoryStats,
  importUnlimitedMemoryJsonl,
  normalizeResourceType,
  normalizeToolCategory,
  queryUnlimitedMemory,
  setLastKnownBaseUrl,
  writeUnlimitedMemory,
} from './src/server/store.ts';
import { adminAuth } from './src/lib/firebase-admin.ts';
import {
  ADMIN_MASTER_CODE,
  JWT_SECRET,
  type AuthenticatedRequest,
  hasValidAdminCode,
  isAdminRequest,
  requireAdminAccess,
  requireAdminCode,
  requireAuth,
  resolveAuthenticatedUser,
  resolveUserFromRawToken,
  safeTimingEqual,
  signToken,
} from './src/middleware/auth.ts';
import {
  approveAllPendingStudentsDb,
  approveOrRejectStudentDb,
  createLocalUser,
  deleteStudentDb,
  findDbUserByEmail,
  findDbUserByUid,
  getLearnerSocialProfileDb,
  listStudentsForAdminDb,
  updateStudentProfileByAdminDb,
  upsertLearnerSocialProfileDb,
} from './src/db/users.ts';
import {
  PAYPAL_MERCHANT_ACCOUNT,
  TELEBIRR_MERCHANT_NUMBER,
  addCourseModuleDb,
  adminGrantCourseAccessDb,
  adminRevokeCourseAccessDb,
  approveOrRejectCourseDb,
  clearDemoCoursesDb,
  createCourseWithModulesDb,
  createEnrollmentInTransaction,
  createExternalToolDb,
  createInstructorDb,
  createResourceDb,
  deleteCourseDb,
  deleteCourseModuleDb,
  deleteExternalToolDb,
  getAdminAnalyticsDb,
  getCourseFullForAdminDb,
  getCourseMinPassScoreDb,
  getCourseReviewMetaDb,
  getCourseWithModulesDb,
  getDeployedCourseHtmlDb,
  getEnrollmentRecordDb,
  getModuleTestCasesDb,
  getSyncVersionSnapshotDb,
  getUserCourseScoreDb,
  issueCertificateInTransaction,
  listAllCoursesForReviewDb,
  listAllSubmissionsDb,
  listExternalToolsDb,
  listInstructorsDb,
  listPendingEnrollmentsForAdminDb,
  listPublishedCoursesPaginated,
  listResourcesDb,
  listTransactionsForAdminDb,
  listUserEnrollmentsDb,
  listUserLessonProgressDb,
  listUserSubmissionsDb,
  recordSubmissionAndScoreDb,
  redeployCourseCodeDb,
  reviewEnrollmentDb,
  reviewTransactionDb,
  setCoursePassScoreDb,
  setModuleTestCasesDb,
  syncLessonProgressWithTimestampDb,
  updateCourseFullDb,
  updateCourseModuleDb,
  updateCourseTeachingSettingsDb,
  upsertLessonProgressDb,
} from './src/db/academy.ts';
import {
  advanceApprovalWorkflowDb,
  createApprovalWorkflowDb,
  deleteApprovalWorkflowDb,
  listApprovalWorkflowsDb,
  pruneApprovalWorkflowsForUserDb,
  syncTargetApprovalWorkflowDb,
} from './src/server/approvalWorkflow.ts';
import { eq } from 'drizzle-orm';
import { db, pool } from './src/db/index.ts';
import { otpChallenges, transactions as transactionsTable } from './src/db/schema.ts';
import { evaluateCodeSubmissionQueued, sandboxQueue } from './src/server/sandbox.ts';
import { streamCourseCertificatePDF } from './src/server/pdf.ts';
import { compileProgrammedCoursePackage } from './src/server/courseDeployer.ts';
import {
  buildPptxBuffer,
  compileAttachedDocumentsCourse,
  ensureCourseMediaRootSync,
  generateModuleAiElements,
  inferMimeFromFilename,
  resolveSafeCourseMediaPath,
  synthesizeModuleSpeech,
} from './src/server/documentParser.ts';
import {
  buildMoodleGiftExport,
  buildScormZipBuffer,
  buildStandaloneBundleZip,
  convertTextModuleProgrammatically,
  generateLmsIntegrationSnippets,
  pushCourseToCanvasApi,
  pushCourseToMoodleApi,
} from './src/server/lmsExporter.ts';
import {
  flushQueuedEmails,
  getMaskedNotificationConfig,
  hasAnyAutomatedGateway,
  inspectApprovalToken,
  listNotificationsForAdmin,
  listNotificationsForUser,
  markApprovalTokenUsed,
  markStudentNotificationRead,
  notifyApprovalWorkflowUpdate,
  notifyCertificateIssued,
  notifyCourseEnrollment,
  notifyCourseSubmissionAndReview,
  notifyEnrollmentApprovalDecision,
  notifyPaymentReviewed,
  notifyStudentApprovalChange,
  notifyStudentCourseGranted,
  notifyStudentRegistration,
  resendNotificationById,
  sendDirectAdminCommunication,
  sendLearnerInterventionAlert,
  sendStudentMessageToAdmin,
  sendTestNotification,
  sendVerificationCodeNotification,
  updateNotificationConfig,
  verifyNotificationGatewayConnection,
} from './src/server/notifications.ts';
import {
  OPEN_AI_MODES,
  adaptCourseForLearner,
  assessCompetence,
  auditCourseCurriculum,
  authorCourseFromSource,
  generatePersonalizedLearningPath,
  generateQuizForCourseModule,
  generateTargetedLearnerFeedback,
  getIntelligentRecommendations,
  getLearnerCompetenceSummary,
  monitorLearnerProgress,
  runAcademyOpenAi,
  runAutonomousCourseWorkflow,
  runIntelligentTutorChat,
  runPromptImprovementAgent,
} from './src/server/ai.ts';
import {
  buildLtiLaunchPayload,
  computePredictiveAndSkillGapIntelligenceDb,
  exportHrisLearnerSyncDb,
  listXapiStatementsDb,
  recordXapiStatementDb,
  reviewAiGovernanceLogDb,
  updateAiPolicyConfig,
} from './src/server/governanceAndXapi.ts';
import {
  createHeadlessClientConfig,
  executeMcpJsonRpc,
  getAdminCognitiveAnalyticsDb,
  getMcpServerManifest,
  getUserCognitiveHistoryDb,
  getUserUnifiedRecordDb,
  issueVerifiableCredentialDb,
  listAllCredentialsAdminDb,
  listHeadlessClientsPublic,
  listMcpAgentRunsDb,
  listUserCredentialsDb,
  recordCognitiveStateDb,
  recordUnifiedLearningDb,
  revokeCredentialDb,
  revokeHeadlessClientConfig,
  runAutonomousWorkflowOrchestration,
  runMcpMultiAgentOrchestration,
  runSelfGoverningCurriculumSequencing,
  transformSourceMultimodal,
  verifyCredentialPublicDb,
  verifyHeadlessApiKey,
} from './src/server/nextWaveLms.ts';

const PORT = Number(process.env.PORT) || 3000;
const SALT_ROUNDS = Number(process.env.BCRYPT_SALT_ROUNDS) || 10;

const OTP_TTL_MS = Number(process.env.OTP_TTL_MS) || 10 * 60 * 1000;
const OTP_MAX_ATTEMPTS = Number(process.env.OTP_MAX_ATTEMPTS) || 5;
const REQUIRE_CONTACT_OTP =
  String(process.env.REQUIRE_CONTACT_OTP || 'true').toLowerCase() === 'true';

const VALID_OTP_CHANNELS = new Set(['EMAIL', 'PHONE', 'WHATSAPP', 'TELEGRAM']);

function escapeHtmlSafe(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveRequestBaseUrl(req: Request): string {
  const fwdProtoRaw = req.headers['x-forwarded-proto'];
  const proto =
    typeof fwdProtoRaw === 'string' && fwdProtoRaw.trim()
      ? fwdProtoRaw.split(',')[0].trim()
      : req.protocol || 'https';
  const fwdHostRaw = req.headers['x-forwarded-host'];
  const host =
    typeof fwdHostRaw === 'string' && fwdHostRaw.trim()
      ? fwdHostRaw.split(',')[0].trim()
      : req.get('host') || '';
  if (host) {
    const resolved = `${proto}://${host}`;
    setLastKnownBaseUrl(resolved);
    return resolved;
  }
  return (process.env.APP_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');
}

function isValidHttpUrl(rawUrl: unknown): boolean {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function normalizeSocialLinks(rawLinks: unknown): Record<string, string> {
  const allowedKeys = new Set([
    'whatsapp',
    'telegram',
    'linkedin',
    'youtube',
    'x',
    'twitter',
    'facebook',
    'instagram',
    'github',
    'tiktok',
    'website',
  ]);
  const clean: Record<string, string> = {};
  if (rawLinks && typeof rawLinks === 'object') {
    for (const [k, v] of Object.entries(rawLinks as Record<string, unknown>)) {
      const key = String(k).trim().toLowerCase();
      const val = String(v ?? '').trim();
      if (allowedKeys.has(key) && val) {
        clean[key] = val;
      }
    }
  }
  return clean;
}

function parseNonNegativeMoney(val: unknown, fieldName: string): string {
  if (val === undefined || val === null || val === '') {
    return '0.00';
  }
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) {
    const err = new Error(`${fieldName} must be a non-negative number`) as Error & {
      statusCode?: number;
    };
    err.statusCode = 400;
    throw err;
  }
  return num.toFixed(2);
}

async function processGatewayPayment(params: {
  amount: string;
  currency: string;
  paymentMethod: string;
  purpose: 'COURSE_ENROLLMENT' | 'CERTIFICATE';
  userId: string;
  courseId: string;
  transactionRef?: string;
}) {
  const normCurrency = String(params.currency || '').trim().toUpperCase();
  const normMethod = String(params.paymentMethod || '').trim().toUpperCase();

  const supportedMethodsByCurrency: Record<string, string[]> = {
    ETB: ['TELEBIRR', 'CBE_BIRR'],
    USD: ['PAYPAL'],
  };

  const allowedMethods = supportedMethodsByCurrency[normCurrency];
  if (!allowedMethods) {
    const err = new Error(
      `Unsupported currency "${params.currency}". Supported currencies: ETB, USD.`
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  if (!allowedMethods.includes(normMethod)) {
    const err = new Error(
      `Payment method "${params.paymentMethod}" is not supported for ${normCurrency}. Allowed: ${allowedMethods.join(', ')}.`
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  const numericAmount = Number(params.amount);
  if (!Number.isFinite(numericAmount) || numericAmount < 0) {
    const err = new Error('Invalid payment amount') as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  const prefixMap: Record<string, string> = {
    TELEBIRR: 'TB',
    CBE_BIRR: 'CBE',
    PAYPAL: 'PP',
  };

  const cleanTxRef = String(params.transactionRef || '').trim();
  const receiverAccount =
    normCurrency === 'USD' ? PAYPAL_MERCHANT_ACCOUNT : TELEBIRR_MERCHANT_NUMBER;
  const requiresAdminVerification = numericAmount > 0;

  return {
    status: (requiresAdminVerification ? 'PENDING_VERIFICATION' : 'COMPLETED') as
      | 'PENDING_VERIFICATION'
      | 'COMPLETED',
    amount: numericAmount.toFixed(2),
    currency: normCurrency as 'ETB' | 'USD',
    paymentMethod: normMethod as 'TELEBIRR' | 'CBE_BIRR' | 'PAYPAL',
    purpose: params.purpose,
    providerRef:
      cleanTxRef ||
      `${prefixMap[normMethod] || 'PAY'}_${params.purpose}_${Date.now()}_${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    receiverAccount,
    requiresAdminVerification,
    paidAt: new Date().toISOString(),
  };
}

function buildModulesFromSource(params: {
  courseId: string;
  sourceType?: string;
  sourceTitle?: string;
  sourceUrl?: string;
  sourceText?: string;
  chapters?: Array<{
    title?: string;
    contentUrl?: string;
    language?: string;
    contentType?: string;
    starterCode?: string;
    summary?: string;
    orderIndex?: number;
  }>;
  programmingLanguage?: string;
}): ModuleRecord[] {
  const sourceType = params.sourceType || 'BOOK';
  const sourceTitle = params.sourceTitle || 'Converted Material';
  const programmingLanguage = params.programmingLanguage || 'Any Programming Language';
  const safeUrl = isValidHttpUrl(params.sourceUrl)
    ? String(params.sourceUrl).trim()
    : 'https://example.org/resource';

  if (Array.isArray(params.chapters) && params.chapters.length > 0) {
    return params.chapters.map((ch, idx) => ({
      id: `mod_${crypto.randomBytes(5).toString('hex')}`,
      courseId: params.courseId,
      title: String(ch.title || `${sourceTitle} — Section ${idx + 1}`).trim(),
      contentUrl: isValidHttpUrl(ch.contentUrl) ? String(ch.contentUrl).trim() : safeUrl,
      language: ch.language ? String(ch.language).trim() : programmingLanguage,
      contentType: String(
        ch.contentType || (sourceType === 'BOOK' ? 'ARTICLE' : 'CODE_REPO')
      )
        .trim()
        .toUpperCase(),
      starterCode: ch.starterCode
        ? String(ch.starterCode)
        : ch.summary
        ? String(ch.summary).trim()
        : null,
      orderIndex: ch.orderIndex !== undefined ? Number(ch.orderIndex) : idx + 1,
    }));
  }

  const cleanText = String(params.sourceText || '').trim();
  if (!cleanText) {
    return [
      {
        id: `mod_${crypto.randomBytes(5).toString('hex')}`,
        courseId: params.courseId,
        title: `${sourceTitle} — Core ${sourceType} Module`,
        contentUrl: safeUrl,
        language: programmingLanguage,
        contentType: sourceType === 'BOOK' ? 'ARTICLE' : 'CODE_REPO',
        starterCode: null,
        orderIndex: 1,
      },
    ];
  }

  const sections: Array<{ title: string; body: string[] }> = [];
  let current: { title: string; body: string[] } | null = null;
  for (const line of cleanText.split(/\r?\n/)) {
    const trimmed = line.trim();
    const isHeading =
      /^#{1,4}\s+/.test(trimmed) || /^(chapter|module|part|unit|section)\s+\d+/i.test(trimmed);
    if (isHeading) {
      if (current) sections.push(current);
      current = { title: trimmed.replace(/^#{1,4}\s+/, '').slice(0, 140), body: [] };
    } else {
      if (!current) current = { title: `${sourceTitle} — Part 1`, body: [] };
      current.body.push(line);
    }
  }
  if (current) sections.push(current);

  return sections.map((sec, idx) => ({
    id: `mod_${crypto.randomBytes(5).toString('hex')}`,
    courseId: params.courseId,
    title: sec.title || `${sourceTitle} — Unit ${idx + 1}`,
    contentUrl: safeUrl,
    language: programmingLanguage,
    contentType: sourceType === 'BOOK' ? 'ARTICLE' : 'CODE_REPO',
    starterCode: sec.body.join('\n').trim().slice(0, 12000) || null,
    orderIndex: idx + 1,
  }));
}

function createRateLimiter({ windowMs = 60_000, max = 40 } = {}) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const key = req.ip || String(req.headers['x-forwarded-for'] || 'unknown');
    const entry = hits.get(key);

    if (!entry || now > entry.resetAt) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (entry.count >= max) {
      return res.status(429).json({ error: 'Too many requests. Please try again shortly.' });
    }
    entry.count += 1;
    next();
  };
}

function normalizeOtpTarget(channel: string, rawTarget: unknown): string {
  const trimmed = String(rawTarget || '').trim();
  if (!trimmed) return '';
  if (channel === 'EMAIL') {
    return trimmed.toLowerCase();
  }
  if (channel === 'TELEGRAM') {
    return trimmed.startsWith('@') ? trimmed.toLowerCase() : `@${trimmed.toLowerCase()}`;
  }
  return trimmed.replace(/[\s()-]+/g, '');
}

function hashOtpCode(channel: string, target: string, code: string): string {
  return crypto
    .createHmac('sha256', JWT_SECRET)
    .update(`${channel}:${target}:${String(code).trim()}`)
    .digest('hex');
}

function signContactVerificationToken(params: { channel: string; target: string }): string {
  return jwt.sign(
    { purpose: 'CONTACT_VERIFICATION', channel: params.channel, target: params.target },
    JWT_SECRET,
    { expiresIn: '20m' }
  );
}

function verifyContactVerificationToken(
  token: unknown,
  expectedChannel: string,
  expectedTarget: string
): boolean {
  if (!token) return false;
  try {
    const decoded = jwt.verify(String(token).trim(), JWT_SECRET) as {
      purpose?: string;
      channel?: string;
      target?: string;
    };
    if (decoded.purpose !== 'CONTACT_VERIFICATION') return false;
    return (
      decoded.channel === expectedChannel &&
      normalizeOtpTarget(expectedChannel, decoded.target) === expectedTarget
    );
  } catch {
    return false;
  }
}

async function createApp() {
  ensureDataDirSync();
  await ensureAcademyConfig();

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: false,
      frameguard: false,
      crossOriginOpenerPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );
  app.use(cors({ origin: true, credentials: true }));
  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));
  app.use((req, _res, next) => {
    resolveRequestBaseUrl(req);
    next();
  });

  const authLimiter = createRateLimiter({ windowMs: 60_000, max: 35 });
  const paymentLimiter = createRateLimiter({ windowMs: 60_000, max: 35 });

  app.get('/api/health', async (_req, res) => {
    const cfg = await ensureAcademyConfig();
    res.status(200).json({
      status: 'ok',
      academy: cfg.academyName,
      tagline: cfg.tagline,
      primaryAdminEmail: PRIMARY_ADMIN_EMAIL,
      sandboxQueue: sandboxQueue.stats(),
    });
  });

  app.get('/api/sync/version', async (req, res, next) => {
    try {
      let uid: string | null = null;
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        const token = authHeader.slice(7).trim();
        if (token) {
          try {
            const decodedFirebase = await adminAuth.verifyIdToken(token);
            uid = decodedFirebase.uid;
          } catch {
            try {
              const decoded = jwt.verify(token, JWT_SECRET) as {
                userId?: string;
                sub?: string;
                uid?: string;
                id?: string;
              };
              uid = decoded.userId || decoded.sub || decoded.uid || decoded.id || null;
            } catch {
              // Ignore invalid/expired token for lightweight public version probe
            }
          }
        }
      }
      const snapshot = await getSyncVersionSnapshotDb(uid);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json(snapshot);
    } catch (err) {
      next(err);
    }
  });

  // Bidirectional Offline + Multi-Device Progress Sync (newest timestamp wins)
  app.get('/api/sync/progress', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const courseId = req.query.courseId ? String(req.query.courseId).trim() : '';
      const since = req.query.since ? new Date(String(req.query.since)) : null;
      const rows = await listUserLessonProgressDb(req.user!.id);
      const filtered = rows.filter((r) => {
        if (courseId && r.courseId !== courseId) return false;
        if (since && !Number.isNaN(since.getTime())) {
          return new Date(r.updatedAt).getTime() > since.getTime();
        }
        return true;
      });
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({
        progress: filtered,
        serverTimestamp: new Date().toISOString(),
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/sync/progress', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      if (req.user!.role !== 'ADMIN' && req.user!.approvalStatus !== 'APPROVED') {
        return res.status(403).json({
          error: `Admin approval required before syncing progress (status: ${req.user!.approvalStatus}).`,
        });
      }

      const incomingEvents = Array.isArray(req.body?.events)
        ? req.body.events
        : req.body?.courseId && req.body?.moduleId
        ? [req.body]
        : [];

      if (incomingEvents.length === 0) {
        return res.status(400).json({
          error: 'Provide courseId and moduleId (or an events array) to sync progress.',
        });
      }

      const results: Array<{
        courseId: string;
        moduleId: string;
        status: 'created' | 'updated' | 'conflict';
        progress?: unknown;
        serverData?: unknown;
      }> = [];

      for (const evt of incomingEvents.slice(0, 50)) {
        const courseId = String(evt?.courseId || '').trim();
        const moduleId = String(evt?.moduleId || '').trim();
        if (!courseId || !moduleId) continue;

        if (req.user!.role !== 'ADMIN') {
          const enrollment = await getEnrollmentRecordDb(req.user!.id, courseId);
          if (!enrollment || enrollment.paymentStatus !== 'COMPLETED') {
            return res.status(403).json({
              error: `Verified enrollment is required to sync progress for course ${courseId}.`,
            });
          }
        }

        const synced = await syncLessonProgressWithTimestampDb({
          userUid: req.user!.id,
          courseId,
          moduleId,
          completed: evt?.completed !== undefined ? Boolean(evt.completed) : undefined,
          quizScore:
            evt?.quizScore !== undefined && evt?.quizScore !== null
              ? Number(evt.quizScore)
              : undefined,
          note: evt?.note !== undefined ? String(evt.note) : undefined,
          clientTimestamp: evt?.clientTimestamp ? String(evt.clientTimestamp) : undefined,
        });

        if (synced.status !== 'conflict' && synced.progress) {
          await monitorLearnerProgress({
            userId: req.user!.id,
            courseId,
            moduleId,
            score: synced.progress.quizScore ?? undefined,
            completedLesson: synced.progress.completed,
            mindsetNote: synced.progress.note,
          }).catch(() => {});
        }

        results.push({
          courseId,
          moduleId,
          ...synced,
        });
      }

      if (results.length === 0) {
        return res.status(400).json({ error: 'No valid progress events were supplied.' });
      }

      if (!Array.isArray(req.body?.events) && results.length === 1) {
        return res.status(200).json(results[0]);
      }

      return res.status(200).json({
        results,
        serverTimestamp: new Date().toISOString(),
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/payment-config', (_req, res) => {
    res.status(200).json({
      local: {
        currency: 'ETB',
        method: 'TELEBIRR',
        label: 'Telebirr (Local ETB)',
        number: TELEBIRR_MERCHANT_NUMBER,
        accountName: 'Long life learning Academy',
        alternateMethod: 'CBE_BIRR',
      },
      international: {
        currency: 'USD',
        method: 'PAYPAL',
        label: 'PayPal (International USD)',
        account: PAYPAL_MERCHANT_ACCOUNT,
      },
    });
  });

  app.get('/api/academy/profile', async (_req, res, next) => {
    try {
      const cfg = await ensureAcademyConfig();
      const memStats = await getMemoryStats();
      return res.status(200).json({
        academy: cfg,
        descriptions: ACADEMY_INFO.descriptions,
        founder: FOUNDER_INFO,
        liveTeachingTools: LIVE_TEACHING_TOOLS_PRESETS,
        openAiModes: Object.values(OPEN_AI_MODES),
        memory: memStats,
      });
    } catch (err) {
      next(err);
    }
  });

  // --- Signed One-Click Admin Approval Page (Email / WhatsApp / Telegram) ---
  app.get('/api/approval-action', async (req, res, next) => {
    try {
      const rawToken = String(req.query.token || '').trim();
      const record = await inspectApprovalToken(rawToken);
      if (!record) {
        return res
          .status(404)
          .send(
            '<!doctype html><html><body style="font-family:system-ui;padding:40px;max-width:560px;margin:auto;color:#0f172a;"><h2>Approval Link Invalid</h2><p>This approval link could not be found.</p></body></html>'
          );
      }
      if (record.usedAt) {
        return res
          .status(200)
          .send(
            `<!doctype html><html><body style="font-family:system-ui;padding:40px;max-width:560px;margin:auto;color:#0f172a;"><h2>Already Processed</h2><p>This ${escapeHtmlSafe(record.actionType)} request was already completed on ${escapeHtmlSafe(record.usedAt.toISOString())}.</p><p><a href="/" style="color:#1d4ed8;font-weight:600;">Return to Long life learning Academy</a></p></body></html>`
          );
      }
      if (record.expired) {
        return res
          .status(410)
          .send(
            '<!doctype html><html><body style="font-family:system-ui;padding:40px;max-width:560px;margin:auto;color:#0f172a;"><h2>Approval Link Expired</h2><p>Please review the request inside Admin Console -> Students Approval / Payments.</p><p><a href="/" style="color:#1d4ed8;font-weight:600;">Open Portal</a></p></body></html>'
          );
      }

      let subjectSummary = record.targetId;
      if (record.actionType === 'STUDENT_APPROVAL') {
        const stu = await findDbUserByUid(record.targetId);
        if (stu) {
          subjectSummary = `${stu.name} (${stu.email})${stu.school ? ` · ${stu.school}` : ''}`;
        }
      } else if (record.actionType === 'PAYMENT_APPROVAL') {
        const txRows = await db
          .select()
          .from(transactionsTable)
          .where(eq(transactionsTable.id, record.targetId))
          .limit(1);
        if (txRows[0]) {
          subjectSummary = `Payment Ref ${txRows[0].providerRef} · ${txRows[0].amount} ${txRows[0].currency} (${txRows[0].paymentMethod})`;
        }
      }

      const isApprove = record.decision === 'APPROVE';
      return res.status(200).send(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>Admin Approval — ${escapeHtmlSafe(ACADEMY_INFO.name)}</title></head>
<body style="font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a;padding:32px 16px;">
  <main style="max-width:540px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:28px;">
    <p style="margin:0 0 8px;font-size:12px;font-weight:700;color:#1e40af;text-transform:uppercase;letter-spacing:.04em;">${escapeHtmlSafe(ACADEMY_INFO.name)}</p>
    <h1 style="margin:0 0 12px;font-size:22px;">${isApprove ? 'Confirm Student / Payment Approval' : 'Confirm Request Decline'}</h1>
    <p style="margin:0 0 16px;font-size:14px;color:#475569;">Action Type: <strong>${escapeHtmlSafe(record.actionType.replace('_', ' '))}</strong></p>
    <div style="background:#f1f5f9;border-radius:10px;padding:14px;margin-bottom:20px;font-size:14px;">
      <strong>Target:</strong> ${escapeHtmlSafe(subjectSummary)}
    </div>
    <form method="POST" action="/api/approval-action" style="display:flex;gap:12px;flex-wrap:wrap;">
      <input type="hidden" name="token" value="${escapeHtmlSafe(rawToken)}" />
      <button type="submit" name="overrideDecision" value="APPROVE" style="background:#047857;color:#ffffff;border:none;border-radius:8px;padding:12px 20px;font-size:14px;font-weight:600;cursor:pointer;">Approve &amp; Activate Now</button>
      <button type="submit" name="overrideDecision" value="REJECT" style="background:#ffffff;color:#b91c1c;border:1px solid #fca5a5;border-radius:8px;padding:12px 20px;font-size:14px;font-weight:600;cursor:pointer;">Decline</button>
    </form>
  </main>
</body>
</html>`);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/approval-action', async (req, res, next) => {
    try {
      const rawToken = String(req.body?.token || '').trim();
      const record = await inspectApprovalToken(rawToken);
      if (!record || record.usedAt || record.expired) {
        return res
          .status(400)
          .send(
            '<!doctype html><html><body style="font-family:system-ui;padding:40px;max-width:560px;margin:auto;"><h2>Link Expired or Already Used</h2><p><a href="/">Return to Academy Portal</a></p></body></html>'
          );
      }

      const override = String(req.body?.overrideDecision || record.decision).toUpperCase();
      const decision: 'APPROVE' | 'REJECT' = override === 'REJECT' ? 'REJECT' : 'APPROVE';
      const baseUrl = resolveRequestBaseUrl(req);
      let outcomeSummary = '';

      if (record.actionType === 'STUDENT_APPROVAL') {
        const student = await approveOrRejectStudentDb({
          uid: record.targetId,
          action: decision,
        });
        await syncTargetApprovalWorkflowDb({
          requestType: 'STUDENT_REGISTRATION',
          targetId: student.id,
          decision,
          actorName: PRIMARY_ADMIN_EMAIL,
          actorEmail: PRIMARY_ADMIN_EMAIL,
        }).catch(() => {});
        const profile = await getLearnerSocialProfileDb(student.id);
        try {
          await notifyStudentApprovalChange({
            student: {
              id: student.id,
              name: student.name,
              email: student.email,
              phone: student.phone,
            },
            profile,
            status: student.approvalStatus,
            baseUrl,
          });
        } catch (notifErr) {
          console.error('Approval action notification error:', notifErr);
        }
        outcomeSummary = `${student.name} (${student.email}) -> ${student.approvalStatus}`;
      } else if (record.actionType === 'PAYMENT_APPROVAL') {
        const transaction = await reviewTransactionDb({
          transactionId: record.targetId,
          action: decision,
        });
        const [student, profile, course] = await Promise.all([
          findDbUserByUid(transaction.userUid),
          getLearnerSocialProfileDb(transaction.userUid),
          getCourseWithModulesDb(transaction.courseId),
        ]);
        if (student) {
          try {
            await notifyPaymentReviewed({
              student,
              profile,
              courseTitle: course?.title || transaction.courseId,
              amount: transaction.amount,
              currency: transaction.currency,
              paymentMethod: transaction.paymentMethod,
              providerRef: transaction.providerRef,
              action: decision,
              baseUrl,
            });
          } catch (notifErr) {
            console.error('Payment approval action notification error:', notifErr);
          }
        }
        outcomeSummary = `Payment ${transaction.providerRef} -> ${transaction.status}`;
      }

      await markApprovalTokenUsed(record.tokenHash);
      return res.status(200).send(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>Action Completed — ${escapeHtmlSafe(ACADEMY_INFO.name)}</title></head>
<body style="font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a;padding:32px 16px;">
  <main style="max-width:540px;margin:0 auto;background:#ffffff;border:1px solid #cbd5e1;border-radius:16px;padding:28px;">
    <p style="margin:0 0 8px;font-size:12px;font-weight:700;color:${decision === 'APPROVE' ? '#047857' : '#b91c1c'};text-transform:uppercase;">${decision === 'APPROVE' ? 'Approved ✓' : 'Declined'}</p>
    <h1 style="margin:0 0 12px;font-size:22px;">${escapeHtmlSafe(outcomeSummary)}</h1>
    <p style="margin:0 0 20px;font-size:14px;color:#475569;">All connected devices will synchronize automatically and the learner has been notified across their active Email, WhatsApp, or Telegram channels.</p>
    <a href="/" style="display:inline-block;background:#1e40af;color:#ffffff;text-decoration:none;border-radius:8px;padding:10px 18px;font-size:14px;font-weight:600;">Open Academy Portal</a>
  </main>
</body>
</html>`);
    } catch (err) {
      next(err);
    }
  });

  // --- Firebase Session Sync (Google Sign-In) & Live User Refresh ---
  app.post('/api/auth/session', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.user!;
      const profile = await getLearnerSocialProfileDb(user.uid);
      if (user.isNewRegistration) {
        try {
          await notifyStudentRegistration({
            user: {
              id: user.id,
              name: user.name,
              email: user.email,
              passwordHash: '',
              role: user.role,
              approvalStatus: user.approvalStatus,
              school: user.school || '',
              roleTitle: user.roleTitle || '',
              phone: user.phone ?? null,
              approvedBy: null,
              approvedAt: null,
              createdAt: new Date().toISOString(),
            },
            profile,
            source: 'Google Sign-In',
            baseUrl: resolveRequestBaseUrl(req),
          });
        } catch (notifErr) {
          console.error('Google registration notification error:', notifErr);
        }
      }
      return res.status(200).json({
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          approvalStatus: user.approvalStatus,
          school: user.school || '',
          roleTitle: user.roleTitle || '',
          phone: user.phone ?? null,
        },
        profile,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/auth/me', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.user!;
      const profile = await getLearnerSocialProfileDb(user.uid);
      return res.status(200).json({
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          approvalStatus: user.approvalStatus,
          school: user.school || '',
          roleTitle: user.roleTitle || '',
          phone: user.phone ?? null,
        },
        profile,
      });
    } catch (err) {
      next(err);
    }
  });

  // --- Auth, Persistent Multi-Device OTP & Easy Request Registration ---
  app.post('/api/auth/request-otp', authLimiter, async (req, res, next) => {
    try {
      let channel = String(req.body.channel || 'EMAIL').trim().toUpperCase();
      const rawTarget = String(req.body.target || '').trim();
      if (channel === 'EMAIL' && rawTarget && !rawTarget.includes('@')) {
        if (/^\+?[0-9\s-]{7,}$/.test(rawTarget)) {
          channel = 'WHATSAPP';
        } else {
          return res.status(400).json({
            error: 'Enter a valid email address for Email verification, or switch Channel to Phone / WhatsApp / Telegram.',
          });
        }
      }
      const target = normalizeOtpTarget(channel, rawTarget);
      if (!VALID_OTP_CHANNELS.has(channel)) {
        return res
          .status(400)
          .json({ error: 'channel must be EMAIL, PHONE, WHATSAPP, or TELEGRAM.' });
      }
      if (!target) {
        return res.status(400).json({ error: 'target is required for verification.' });
      }

      const code = String(crypto.randomInt(100000, 1000000));
      const storeKey = `${channel}:${target}`;
      const expiresAt = new Date(Date.now() + OTP_TTL_MS);

      await db
        .insert(otpChallenges)
        .values({
          key: storeKey,
          codeHash: hashOtpCode(channel, target, code),
          expiresAt,
          attempts: 0,
        })
        .onConflictDoUpdate({
          target: otpChallenges.key,
          set: {
            codeHash: hashOtpCode(channel, target, code),
            expiresAt,
            attempts: 0,
          },
        });

      const rawRegEmail = String(req.body.registrationEmail || req.body.email || '')
        .trim()
        .toLowerCase();
      const registrationEmail =
        rawRegEmail.includes('@') && !rawRegEmail.endsWith('@llla.local') ? rawRegEmail : undefined;

      const baseUrl = resolveRequestBaseUrl(req);
      let dispatchResult: {
        notifications: Array<{
          channel: string;
          deliveryStatus: string;
          providerInfo: string;
        }>;
        emailedTo: string | null;
        adminCopiedTo: string;
      } = {
        notifications: [],
        emailedTo: registrationEmail || (channel === 'EMAIL' ? target : null),
        adminCopiedTo: PRIMARY_ADMIN_EMAIL,
      };
      try {
        dispatchResult = await sendVerificationCodeNotification({
          channel: channel as 'EMAIL' | 'PHONE' | 'WHATSAPP' | 'TELEGRAM',
          target,
          registrationEmail,
          code,
          baseUrl,
        });
      } catch (dispatchErr) {
        console.error('OTP gateway dispatch error:', dispatchErr);
      }

      const emailRec = dispatchResult.notifications.find((n) => n.channel === 'EMAIL');
      const primaryRec = emailRec || dispatchResult.notifications[0];
      const deliveryStatus = primaryRec?.deliveryStatus || 'QUEUED_MANUAL_LINK';
      const targetEmail = dispatchResult.emailedTo;
      const adminCopiedTo = dispatchResult.adminCopiedTo;
      const gw = await hasAnyAutomatedGateway();

      return res.status(200).json({
        message:
          deliveryStatus === 'SENT'
            ? targetEmail
              ? `Verification code emailed to ${targetEmail} (copy sent to Admin: ${adminCopiedTo}). Check your email — codes are never shown in the system.`
              : `Verification code sent to ${channel} (${target}) and copied to Admin (${adminCopiedTo}). Codes are never shown in the system.`
            : targetEmail
            ? `Email gateway is not configured yet in Admin -> Notifications, so the code could not be emailed automatically. You can submit your registration directly below for Admin approval.`
            : `Automated ${channel} gateway is not configured yet in Admin -> Notifications. You can submit your registration directly below for Admin approval.`,
        channel,
        target,
        emailedTo: targetEmail,
        adminCopiedTo,
        deliveryStatus,
        gatewayReady: gw.anyConfigured,
        providerInfo: primaryRec?.providerInfo || 'Verification code logged.',
        expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/verify-otp', authLimiter, async (req, res, next) => {
    try {
      const channel = String(req.body.channel || '').trim().toUpperCase();
      const target = normalizeOtpTarget(channel, req.body.target);
      const code = String(req.body.code || '').trim();

      if (!VALID_OTP_CHANNELS.has(channel) || !target || !code) {
        return res.status(400).json({ error: 'channel, target, and code are required.' });
      }

      const storeKey = `${channel}:${target}`;
      const rows = await db
        .select()
        .from(otpChallenges)
        .where(eq(otpChallenges.key, storeKey))
        .limit(1);
      const entry = rows[0];

      if (!entry || Date.now() > entry.expiresAt.getTime()) {
        await db.delete(otpChallenges).where(eq(otpChallenges.key, storeKey));
        return res.status(400).json({ error: 'Verification code expired or not requested.' });
      }

      if (entry.attempts >= OTP_MAX_ATTEMPTS) {
        await db.delete(otpChallenges).where(eq(otpChallenges.key, storeKey));
        return res.status(429).json({ error: 'Too many invalid attempts. Request a new code.' });
      }

      const actualHex = hashOtpCode(channel, target, code);
      const isValidFormat = /^\d{6}$/.test(code);
      const isMatch =
        isValidFormat &&
        actualHex.length === entry.codeHash.length &&
        crypto.timingSafeEqual(Buffer.from(actualHex, 'hex'), Buffer.from(entry.codeHash, 'hex'));

      if (!isMatch) {
        const nextAttempts = entry.attempts + 1;
        await db
          .update(otpChallenges)
          .set({ attempts: nextAttempts })
          .where(eq(otpChallenges.key, storeKey));
        return res.status(400).json({
          error: 'Invalid verification code.',
          attemptsRemaining: Math.max(0, OTP_MAX_ATTEMPTS - nextAttempts),
        });
      }

      await db.delete(otpChallenges).where(eq(otpChallenges.key, storeKey));
      const verificationToken = signContactVerificationToken({ channel, target });
      return res.status(200).json({ verified: true, channel, target, verificationToken });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/quick-request', authLimiter, async (req, res, next) => {
    try {
      const { name, contactChannel, contactValue, school, roleTitle, password, courseTitle } =
        req.body || {};

      const cleanName = String(name || '').trim();
      const channel = String(contactChannel || 'EMAIL').trim().toUpperCase();
      const rawContact = String(contactValue || '').trim();

      if (!cleanName || !rawContact) {
        return res
          .status(400)
          .json({ error: 'Full name and Email / WhatsApp / Telegram contact are required.' });
      }

      const isEmailChannel = channel === 'EMAIL' || rawContact.includes('@');
      const normalizedEmail = isEmailChannel ? rawContact.toLowerCase() : '';
      const cleanPhone = channel === 'WHATSAPP' ? rawContact : '';
      const cleanTelegram =
        channel === 'TELEGRAM'
          ? rawContact.startsWith('@')
            ? rawContact
            : `@${rawContact}`
          : '';

      const slug = rawContact.replace(/[^a-zA-Z0-9]+/g, '').toLowerCase();
      const lookupEmail = normalizedEmail || `${slug || crypto.randomBytes(4).toString('hex')}@llla.local`;

      let user = await findDbUserByEmail(lookupEmail);
      let profile = user ? await getLearnerSocialProfileDb(user.id) : null;
      let issuedTempPassword: string | null = null;

      if (!user) {
        const rawPassword =
          password && String(password).trim().length >= 6
            ? String(password).trim()
            : crypto.randomBytes(6).toString('base64url');
        if (!password || String(password).trim().length < 6) {
          issuedTempPassword = rawPassword;
        }
        const passwordHash = await bcrypt.hash(rawPassword, SALT_ROUNDS);
        const created = await createLocalUser({
          name: cleanName,
          email: lookupEmail,
          passwordHash,
          school: school ? String(school).trim() : '',
          roleTitle: roleTitle ? String(roleTitle).trim() : 'Learner',
          phone: cleanPhone || null,
          profile: {
            email: normalizedEmail || null,
            phone: cleanPhone || null,
            whatsapp: cleanPhone || null,
            telegram: cleanTelegram || null,
            socialLinks: {},
            preferredChannels: ['EMAIL', 'WHATSAPP', 'TELEGRAM'],
          },
        });
        user = created.user;
        profile = created.profile;
      }

      const notifResult = await notifyStudentRegistration({
        user,
        profile,
        source: `1-Click Quick Request (${channel})`,
        baseUrl: resolveRequestBaseUrl(req),
        requestedCourseTitle: courseTitle ? String(courseTitle).trim() : null,
      });

      await createApprovalWorkflowDb({
        requestType: 'STUDENT_REGISTRATION',
        requesterId: user.id,
        requesterName: user.name,
        requesterEmail: user.email,
        targetId: user.id,
        targetLabel: courseTitle
          ? `${user.name} · Requested: ${String(courseTitle).trim()}`
          : `${user.name} (${channel})`,
      }).catch(() => {});

      const safeUser = {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        approvalStatus: user.approvalStatus,
        school: user.school,
        roleTitle: user.roleTitle,
        phone: user.phone,
        createdAt: user.createdAt,
      };
      const token = signToken(safeUser);

      return res.status(201).json({
        user: safeUser,
        profile,
        token,
        issuedTempPassword,
        approveUrl: notifResult.approveUrl,
        rejectUrl: notifResult.rejectUrl,
        adminManualLinks: notifResult.adminManualLinks,
        notificationsSentCount: notifResult.records.length,
        gatewayResults: notifResult.records.map((r) => ({
          channel: r.channel,
          recipientRole: r.recipientRole,
          status: r.deliveryStatus,
          info: r.providerInfo,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/register', authLimiter, async (req, res, next) => {
    try {
      const {
        name,
        email,
        password,
        role,
        school,
        roleTitle,
        phone,
        whatsapp,
        telegram,
        preferredChannels,
      } = req.body;
      if (!name || !email || !password) {
        return res.status(400).json({ error: 'Name, email, and password are required' });
      }
      if (String(password).length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters long' });
      }

      const normalizedEmail = String(email).trim().toLowerCase();
      if (await findDbUserByEmail(normalizedEmail)) {
        return res.status(409).json({ error: 'Email is already registered' });
      }

      const passwordHash = await bcrypt.hash(String(password), SALT_ROUNDS);
      const assignedRole: 'ADMIN' | 'STUDENT' =
        normalizedEmail === PRIMARY_ADMIN_EMAIL || role === 'ADMIN' ? 'ADMIN' : 'STUDENT';

      const { user, profile } = await createLocalUser({
        name: String(name).trim(),
        email: normalizedEmail,
        passwordHash,
        role: assignedRole,
        school: school ? String(school).trim() : '',
        roleTitle: roleTitle ? String(roleTitle).trim() : '',
        phone: phone ? String(phone).trim() : null,
        profile: {
          email: normalizedEmail,
          phone: phone ? String(phone).trim() : null,
          whatsapp: whatsapp ? String(whatsapp).trim() : phone ? String(phone).trim() : null,
          telegram: telegram ? String(telegram).trim() : null,
          socialLinks: {},
          preferredChannels: Array.isArray(preferredChannels) ? preferredChannels : undefined,
        },
      });

      let notificationsSentCount = 0;
      let approveUrl: string | null = null;
      let adminManualLinks: { email: string | null; whatsapp: string | null; telegram: string | null } | null = null;
      if (user.role === 'STUDENT') {
        try {
          const dispatched = await notifyStudentRegistration({
            user,
            profile,
            source: 'Email Registration',
            baseUrl: resolveRequestBaseUrl(req),
          });
          notificationsSentCount = dispatched.records.length;
          approveUrl = dispatched.approveUrl;
          adminManualLinks = dispatched.adminManualLinks;
          await createApprovalWorkflowDb({
            requestType: 'STUDENT_REGISTRATION',
            requesterId: user.id,
            requesterName: user.name,
            requesterEmail: user.email,
            targetId: user.id,
            targetLabel: `${user.name} (${user.email})`,
          }).catch(() => {});
        } catch (notifErr) {
          console.error('Registration notification error:', notifErr);
        }
      }

      const safeUser = {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        approvalStatus: user.approvalStatus,
        school: user.school,
        roleTitle: user.roleTitle,
        phone: user.phone,
        createdAt: user.createdAt,
      };
      const token = signToken(safeUser);
      return res
        .status(201)
        .json({ user: safeUser, profile, token, notificationsSentCount, approveUrl, adminManualLinks });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/register-multi', authLimiter, async (req, res, next) => {
    try {
      const {
        name,
        email,
        phone,
        whatsapp,
        telegram,
        school,
        roleTitle,
        password,
        socialLinks,
        verificationToken,
        preferredChannels,
      } = req.body;

      const cleanPhone = String(phone || '').trim();
      const cleanWhatsapp = String(whatsapp || '').trim();
      const cleanTelegram = String(telegram || '').trim();
      const rawEmail = String(email || '').trim().toLowerCase();

      if (!name || !password) {
        return res.status(400).json({ error: 'Full name and password are required.' });
      }
      if (!rawEmail && !cleanPhone && !cleanWhatsapp && !cleanTelegram) {
        return res.status(400).json({
          error: 'Provide at least one channel: Email, Phone, WhatsApp, or Telegram.',
        });
      }
      if (String(password).length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
      }

      if (REQUIRE_CONTACT_OTP) {
        const gw = await hasAnyAutomatedGateway();
        const checks = [
          cleanPhone ? { channel: 'PHONE', target: normalizeOtpTarget('PHONE', cleanPhone) } : null,
          cleanWhatsapp
            ? { channel: 'WHATSAPP', target: normalizeOtpTarget('WHATSAPP', cleanWhatsapp) }
            : null,
          cleanTelegram
            ? { channel: 'TELEGRAM', target: normalizeOtpTarget('TELEGRAM', cleanTelegram) }
            : null,
        ].filter((c): c is { channel: string; target: string } => Boolean(c));

        if (gw.anyConfigured && checks.length > 0 && !rawEmail) {
          const verified = checks.some((c) =>
            verifyContactVerificationToken(verificationToken, c.channel, c.target)
          );
          if (!verified) {
            return res.status(403).json({
              error:
                'Contact verification required: request and verify a 6-digit code for Phone, WhatsApp, or Telegram first (or provide an email).',
            });
          }
        }
      }

      const contactSlug = (cleanPhone || cleanWhatsapp || cleanTelegram)
        .replace(/[^a-zA-Z0-9]+/g, '')
        .toLowerCase();
      const effectiveEmail =
        rawEmail || `${contactSlug || crypto.randomBytes(4).toString('hex')}@llla.local`;

      if (await findDbUserByEmail(effectiveEmail)) {
        return res.status(409).json({ error: 'An account with this contact already exists.' });
      }

      const passwordHash = await bcrypt.hash(String(password), SALT_ROUNDS);
      const linkedSocials = normalizeSocialLinks({
        ...(socialLinks || {}),
        ...(cleanWhatsapp ? { whatsapp: cleanWhatsapp } : {}),
        ...(cleanTelegram ? { telegram: cleanTelegram } : {}),
      });

      const { user, profile } = await createLocalUser({
        name: String(name).trim(),
        email: effectiveEmail,
        passwordHash,
        school: school ? String(school).trim() : '',
        roleTitle: roleTitle ? String(roleTitle).trim() : '',
        phone: cleanPhone || cleanWhatsapp || null,
        profile: {
          email: rawEmail || null,
          phone: cleanPhone || null,
          whatsapp: cleanWhatsapp || cleanPhone || null,
          telegram: cleanTelegram || null,
          socialLinks: linkedSocials,
          preferredChannels: Array.isArray(preferredChannels) ? preferredChannels : undefined,
        },
      });

      let notificationsSentCount = 0;
      let approveUrl: string | null = null;
      let adminManualLinks: { email: string | null; whatsapp: string | null; telegram: string | null } | null = null;
      let gatewayResults: Array<{
        channel: string;
        recipientRole: string;
        status: string;
        info: string;
      }> = [];
      if (user.role === 'STUDENT') {
        try {
          const dispatched = await notifyStudentRegistration({
            user,
            profile,
            source: 'Multi-Channel Registration',
            baseUrl: resolveRequestBaseUrl(req),
          });
          notificationsSentCount = dispatched.records.length;
          approveUrl = dispatched.approveUrl;
          adminManualLinks = dispatched.adminManualLinks;
          gatewayResults = dispatched.records.map((r) => ({
            channel: r.channel,
            recipientRole: r.recipientRole,
            status: r.deliveryStatus,
            info: r.providerInfo,
          }));
          await createApprovalWorkflowDb({
            requestType: 'STUDENT_REGISTRATION',
            requesterId: user.id,
            requesterName: user.name,
            requesterEmail: user.email,
            targetId: user.id,
            targetLabel: `${user.name} (${user.email})`,
          }).catch(() => {});
        } catch (notifErr) {
          console.error('Multi-channel registration notification error:', notifErr);
        }
      }

      const safeUser = {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        approvalStatus: user.approvalStatus,
        school: user.school,
        roleTitle: user.roleTitle,
        phone: user.phone,
        createdAt: user.createdAt,
      };
      const token = signToken(safeUser);
      return res.status(201).json({
        user: safeUser,
        profile,
        token,
        notificationsSentCount,
        approveUrl,
        adminManualLinks,
        gatewayResults,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/login', authLimiter, async (req, res, next) => {
    try {
      const { email, password } = req.body;
      if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required' });
      }

      const normalizedEmail = String(email).trim().toLowerCase();
      const user = await findDbUserByEmail(normalizedEmail);
      if (!user || !user.passwordHash) {
        return res.status(401).json({ error: 'Invalid credentials' });
      }

      const isMatch = await bcrypt.compare(String(password), user.passwordHash);
      if (!isMatch) {
        return res.status(401).json({ error: 'Invalid credentials' });
      }

      const safeUser = {
        id: user.id,
        name: user.name,
        email: user.email,
        role: (normalizedEmail === PRIMARY_ADMIN_EMAIL ? 'ADMIN' : user.role) as
          | 'ADMIN'
          | 'STUDENT',
        approvalStatus: user.approvalStatus,
        school: user.school,
        roleTitle: user.roleTitle,
        phone: user.phone,
      };
      const token = signToken(safeUser);
      const profile = await getLearnerSocialProfileDb(user.id);
      return res.status(200).json({ user: safeUser, profile, token });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/profile/socials', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const userUid = req.user!.uid;
      const updated = await upsertLearnerSocialProfileDb({
        userUid,
        email: req.user!.email,
        phone: req.body.phone !== undefined ? String(req.body.phone).trim() || null : undefined,
        whatsapp:
          req.body.whatsapp !== undefined ? String(req.body.whatsapp).trim() || null : undefined,
        telegram:
          req.body.telegram !== undefined ? String(req.body.telegram).trim() || null : undefined,
        socialLinks: normalizeSocialLinks(req.body.socialLinks),
        preferredChannels: Array.isArray(req.body.preferredChannels)
          ? req.body.preferredChannels
          : undefined,
      });
      return res.status(200).json({ profile: updated });
    } catch (err) {
      next(err);
    }
  });

  // --- Public Catalog (Metadata-Only until Admin Approved) & Gated Deployed HTML Courses ---
  app.get('/api/courses', async (req: AuthenticatedRequest, res, next) => {
    try {
      const adminOverride = await isAdminRequest(req);
      const authUser = adminOverride ? null : await resolveAuthenticatedUser(req);
      const hasFullCourseAccess =
        adminOverride ||
        authUser?.role === 'ADMIN' ||
        authUser?.approvalStatus === 'APPROVED';

      const wantsAll = String(req.query.includeAll || '') === '1';
      const includeUnpublished = wantsAll ? adminOverride : false;
      const data = await listPublishedCoursesPaginated({
        limit: Number(req.query.limit) || 24,
        cursor: req.query.cursor ? String(req.query.cursor).trim() : null,
        language: req.query.language ? String(req.query.language) : '',
        q: req.query.q ? String(req.query.q) : '',
        includeUnpublished,
      });

      if (hasFullCourseAccess) {
        return res.status(200).json(data);
      }

      // Never expose lesson content, starter code, live links, or deployed packages to unapproved users
      return res.status(200).json({
        ...data,
        courses: data.courses.map((course) => ({
          ...course,
          liveSessionUrl: null,
          deployedPackageUrl: null,
          codeFiles: [],
          modules: (course.modules || []).map((mod) => ({
            id: mod.id,
            courseId: mod.courseId,
            title: mod.title,
            contentUrl: '',
            language: mod.language,
            contentType: mod.contentType,
            starterCode: null,
            orderIndex: mod.orderIndex,
            durationMins: mod.durationMins,
            lessonContent: null,
            quizQuestion: null,
            quizOptions: [],
            quizAnswerIndex: null,
            quizExplanation: null,
            mediaData: null,
          })),
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  async function verifyCourseContentAccess(
    req: AuthenticatedRequest,
    courseId: string
  ): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
    const queryAdminCode = String(req.query.adminCode || '').trim();
    if (
      (await isAdminRequest(req)) ||
      (queryAdminCode && safeTimingEqual(queryAdminCode, String(ADMIN_MASTER_CODE)))
    ) {
      return { ok: true };
    }
    const queryToken = String(req.query.token || '').trim();
    const authUser =
      (await resolveAuthenticatedUser(req)) ||
      (queryToken ? await resolveUserFromRawToken(queryToken) : null);
    if (!authUser) {
      return {
        ok: false,
        status: 401,
        error: 'Sign in and Admin approval are required to access course media and packages.',
      };
    }
    if (authUser.role === 'ADMIN') return { ok: true };
    if (authUser.approvalStatus !== 'APPROVED') {
      return {
        ok: false,
        status: 403,
        error: `Student registration is ${authUser.approvalStatus}. Admin approval is required before accessing any course.`,
      };
    }
    const enrollment = await getEnrollmentRecordDb(authUser.id, courseId);
    if (!enrollment || enrollment.paymentStatus !== 'COMPLETED') {
      return {
        ok: false,
        status: 403,
        error: 'Active enrollment is required to open this course asset.',
      };
    }
    return { ok: true };
  }

  app.get('/api/courses/:id/deployed', async (req: AuthenticatedRequest, res, next) => {
    try {
      const courseId = String(req.params.id || '');
      const access = await verifyCourseContentAccess(req, courseId);
      if (!access.ok) {
        return res.status(access.status).json({ error: access.error });
      }

      const html = await getDeployedCourseHtmlDb(courseId);
      if (!html) {
        return res.status(404).send('Deployed interactive course package not found.');
      }
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.status(200).send(html);
    } catch (err) {
      next(err);
    }
  });

  app.get(
    '/api/course-media/:courseId/:fileName',
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const courseId = String(req.params.courseId || '');
        const fileName = String(req.params.fileName || '');
        if (
          !courseId ||
          !fileName ||
          courseId.includes('..') ||
          fileName.includes('..') ||
          fileName.includes('/') ||
          fileName.includes('\\')
        ) {
          return res.status(400).json({ error: 'Invalid course media path.' });
        }

        const access = await verifyCourseContentAccess(req, courseId);
        if (!access.ok) {
          return res.status(access.status).json({ error: access.error });
        }

        const safePath = resolveSafeCourseMediaPath(courseId, fileName);
        if (!safePath || !fs.existsSync(safePath)) {
          return res.status(404).json({ error: 'Media asset not found.' });
        }

        const stat = fs.statSync(safePath);
        const mime = inferMimeFromFilename(fileName);
        const range = req.headers.range;
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Type', mime);

        if (range) {
          const match = range.match(/bytes=(\d*)-(\d*)/);
          const start = match?.[1] ? parseInt(match[1], 10) : 0;
          const end = match?.[2] ? Math.min(parseInt(match[2], 10), stat.size - 1) : stat.size - 1;
          if (start >= stat.size || end < start) {
            return res.status(416).end();
          }
          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
          res.setHeader('Content-Length', String(end - start + 1));
          return fs.createReadStream(safePath, { start, end }).pipe(res);
        }

        res.setHeader('Content-Length', String(stat.size));
        return fs.createReadStream(safePath).pipe(res);
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    '/api/courses/:courseId/modules/:moduleId/export-pptx',
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const courseId = String(req.params.courseId || '');
        const moduleId = String(req.params.moduleId || '');
        const access = await verifyCourseContentAccess(req, courseId);
        if (!access.ok) {
          return res.status(access.status).json({ error: access.error });
        }

        const course = await getCourseWithModulesDb(courseId);
        if (!course) {
          return res.status(404).json({ error: 'Course not found.' });
        }
        const mod = course.modules.find((m) => m.id === moduleId) || course.modules[0];
        if (!mod) {
          return res.status(404).json({ error: 'Module not found.' });
        }
        const slides =
          mod.mediaData?.slides && mod.mediaData.slides.length > 0
            ? mod.mediaData.slides
            : [
                {
                  slideNumber: 1,
                  heading: mod.title,
                  bulletPoints: [
                    course.title,
                    mod.lessonContent ? mod.lessonContent.slice(0, 220) : course.description,
                  ],
                  speakerNote: 'Exported from Long life learning Academy.',
                },
              ];
        const pptxBuf = buildPptxBuffer(mod.title, slides);
        const safeName = mod.title.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 60) || 'slides';
        res.setHeader(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.presentationml.presentation'
        );
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}.pptx"`);
        return res.status(200).send(pptxBuf);
      } catch (err) {
        next(err);
      }
    }
  );

  // --- Admin Course Authoring Upload (Restricted to Admin Only) ---
  app.post(
    '/api/student-courses/upload',
    requireAdminAccess,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const {
          title,
          description,
          programmingLanguage,
          priceETB,
          priceUSD,
          certFeeETB,
          certFeeUSD,
          starterCode,
          sourceCode,
          deployedHtml,
          fileName,
          files,
          deliveryMode,
          testCases,
          minPassScore,
          contentUrl,
        } = req.body;

        const rawCode = String(deployedHtml || sourceCode || starterCode || '').trim();
        const hasFiles = Array.isArray(files) && files.length > 0;

        if (!title || !description) {
          return res.status(400).json({ error: 'Course title and description are required.' });
        }

        const courseId = `course_${crypto.randomBytes(5).toString('hex')}`;
        const approvalMeta = {
          status: 'PENDING_APPROVAL' as const,
          uploadedByLearnerId: req.user!.id,
          uploadedByName: req.user!.name,
          uploadedByContact: req.user!.email,
          submittedAt: new Date().toISOString(),
          reviewedBy: null,
          reviewedAt: null,
          reviewNotes: '',
        };

        let draftCourse;
        if (hasFiles || rawCode) {
          const compiled = compileProgrammedCoursePackage({
            courseId,
            title: String(title).trim(),
            description: String(description).trim(),
            programmingLanguage: programmingLanguage ? String(programmingLanguage).trim() : undefined,
            fileName: fileName ? String(fileName).trim() : undefined,
            sourceCode: rawCode || undefined,
            deployedHtml: deployedHtml ? String(deployedHtml) : undefined,
            files,
            testCases,
          });

          draftCourse = await createCourseWithModulesDb({
            id: courseId,
            title: compiled.resolvedTitle || String(title).trim(),
            description: compiled.resolvedDescription || String(description).trim(),
            thumbnail: null,
            programmingLanguage: compiled.programmingLanguage,
            priceETB: parseNonNegativeMoney(priceETB ?? 0, 'priceETB'),
            priceUSD: parseNonNegativeMoney(priceUSD ?? 0, 'priceUSD'),
            certFeeETB: parseNonNegativeMoney(certFeeETB ?? 100, 'certFeeETB'),
            certFeeUSD: parseNonNegativeMoney(certFeeUSD ?? 2, 'certFeeUSD'),
            isPublished: false,
            minPassScore: minPassScore !== undefined ? Number(minPassScore) : undefined,
            deliveryMode:
              deliveryMode === 'LIVE' || deliveryMode === 'HYBRID' ? deliveryMode : 'SELF_PACED',
            instructorName: req.user!.name,
            deployedHtml: compiled.deployedHtml,
            deployedPackageUrl: `/api/courses/${courseId}/deployed`,
            sourceFormat: compiled.sourceFormat,
            codeFiles: compiled.codeFiles,
            modules: compiled.modules,
            generalTestCases: compiled.testCases,
            reviewMeta: approvalMeta,
          });
        } else {
          const lang = String(programmingLanguage || 'Any Programming Language').trim();
          const modList: Array<Omit<ModuleRecord, 'courseId'>> = contentUrl
            ? [
                {
                  id: `mod_${crypto.randomBytes(5).toString('hex')}`,
                  title: `${String(title).trim()} — Submitted Lab`,
                  contentUrl: isValidHttpUrl(contentUrl)
                    ? String(contentUrl).trim()
                    : 'https://github.com',
                  language: lang,
                  contentType: 'CODE_REPO',
                  starterCode: null,
                  orderIndex: 1,
                },
              ]
            : [];

          draftCourse = await createCourseWithModulesDb({
            id: courseId,
            title: String(title).trim(),
            description: String(description).trim(),
            thumbnail: null,
            programmingLanguage: lang,
            priceETB: parseNonNegativeMoney(priceETB ?? 0, 'priceETB'),
            priceUSD: parseNonNegativeMoney(priceUSD ?? 0, 'priceUSD'),
            certFeeETB: parseNonNegativeMoney(certFeeETB ?? 100, 'certFeeETB'),
            certFeeUSD: parseNonNegativeMoney(certFeeUSD ?? 2, 'certFeeUSD'),
            isPublished: false,
            instructorName: req.user!.name,
            modules: modList,
            reviewMeta: approvalMeta,
          });
        }

        try {
          const uploader = await findDbUserByUid(req.user!.id);
          const uploaderProfile = await getLearnerSocialProfileDb(req.user!.id);
          await notifyCourseSubmissionAndReview({
            eventType: 'COURSE_SUBMITTED',
            courseTitle: draftCourse.title,
            programmingLanguage: draftCourse.programmingLanguage,
            uploader,
            uploaderProfile,
            status: 'PENDING_APPROVAL',
          });
        } catch (notifErr) {
          console.error('Course submission notification error:', notifErr);
        }

        return res.status(201).json({
          message: 'Programmed course uploaded and compiled! Submitted for Admin approval.',
          course: draftCourse,
          approval: { courseId: draftCourse.id, ...approvalMeta },
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // --- Approved Learner & Unrestricted Admin Interactive Sandbox Evaluation ---
  app.post('/api/courses/:id/preview-evaluate', authLimiter, async (req: AuthenticatedRequest, res, next) => {
    try {
      const courseId = String(req.params.id || '');
      const { moduleId, language, code } = req.body;
      if (!courseId || !code || !String(code).trim()) {
        return res
          .status(400)
          .json({ error: 'courseId and code are required for sandbox evaluation.' });
      }

      const adminOverride = await isAdminRequest(req);
      let authUser: AuthenticatedRequest['user'] | null = null;
      if (!adminOverride) {
        authUser = await resolveAuthenticatedUser(req);
        if (!authUser) {
          return res.status(401).json({
            error: 'Sign in and Admin approval are required before accessing any course.',
          });
        }
        if (authUser.role !== 'ADMIN' && authUser.approvalStatus !== 'APPROVED') {
          return res.status(403).json({
            error: `Student registration is ${authUser.approvalStatus}. Admin approval is required before accessing any course.`,
          });
        }
      }

      const course = await getCourseWithModulesDb(courseId);
      if (!course || (!course.isPublished && !adminOverride)) {
        return res.status(404).json({ error: 'Course not found or unpublished.' });
      }

      const isFreeCourse = Number(course.priceETB) === 0 && Number(course.priceUSD) === 0;
      if (!isFreeCourse && !adminOverride) {
        const enrollment = authUser ? await getEnrollmentRecordDb(authUser.id, courseId) : null;
        if (!enrollment || enrollment.paymentStatus !== 'COMPLETED') {
          return res.status(403).json({
            error: 'Confirmed enrollment is required to run paid course labs.',
          });
        }
      }

      const modId = String(moduleId || 'general');
      const testCases = await getModuleTestCasesDb(courseId, modId);
      const normLang = String(language || course.programmingLanguage || 'JavaScript').trim();

      const evaluation = await evaluateCodeSubmissionQueued({
        language: normLang,
        code: String(code),
        testCases,
      });

      return res.status(200).json({
        courseTitle: course.title,
        adminAccess: adminOverride,
        evaluation,
      });
    } catch (err) {
      next(err);
    }
  });

  // --- Enrollment, Lesson Progress, Submissions & Score-Gated Certificates ---
  app.post(
    '/api/enroll',
    requireAuth,
    paymentLimiter,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        if (req.user!.approvalStatus === 'REJECTED' && req.user!.role !== 'ADMIN') {
          return res.status(403).json({
            error:
              'Student registration was declined by the Academy Administrator. Contact mohammedscho2023@gmail.com.',
          });
        }
        if (req.user!.approvalStatus !== 'APPROVED' && req.user!.role !== 'ADMIN') {
          return res.status(403).json({
            error: `Admin approval required: your registration status is ${req.user!.approvalStatus}. No student can enroll in or access any course without Admin approval.`,
          });
        }

        const userId = req.user!.id;
        const { courseId, currency, paymentMethod, transactionRef, payerContact } = req.body;
        if (!courseId || !currency || !paymentMethod) {
          return res
            .status(400)
            .json({ error: 'courseId, currency, and paymentMethod are required' });
        }

        const course = await getCourseWithModulesDb(String(courseId));
        if (!course || !course.isPublished) {
          return res.status(404).json({ error: 'Course not found or unpublished' });
        }

        const normCurrency = String(currency).trim().toUpperCase();
        const amount = normCurrency === 'USD' ? course.priceUSD : course.priceETB;
        const paymentResult = await processGatewayPayment({
          amount,
          currency: normCurrency,
          paymentMethod,
          purpose: 'COURSE_ENROLLMENT',
          userId,
          courseId: course.id,
          transactionRef,
        });

        const outcome = await createEnrollmentInTransaction({
          userUid: userId,
          courseId: course.id,
          amount: paymentResult.amount,
          currency: paymentResult.currency,
          paymentMethod: paymentResult.paymentMethod,
          providerRef: paymentResult.providerRef,
          receiverAccount: paymentResult.receiverAccount,
          payerContact: payerContact ? String(payerContact).trim() : null,
          requiresAdminVerification: paymentResult.requiresAdminVerification,
        });

        let notificationsSentCount = 0;
        try {
          const [studentUser, studentProfile] = await Promise.all([
            findDbUserByUid(userId),
            getLearnerSocialProfileDb(userId),
          ]);
          if (studentUser) {
            const dispatched = await notifyCourseEnrollment({
              student: studentUser,
              profile: studentProfile,
              course,
              transaction: outcome.transaction,
              paymentStatus: outcome.enrollment.paymentStatus,
              baseUrl: resolveRequestBaseUrl(req),
            });
            notificationsSentCount = dispatched.length;
          }
        } catch (notifErr) {
          console.error('Enrollment notification dispatch error:', notifErr);
        }

        return res.status(201).json({ ...outcome, notificationsSentCount });
      } catch (err) {
        next(err);
      }
    }
  );

  app.get('/api/my-courses', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      if (req.user!.role !== 'ADMIN' && req.user!.approvalStatus !== 'APPROVED') {
        return res.status(200).json({
          enrollments: [],
          approvalRequired: true,
          approvalStatus: req.user!.approvalStatus,
        });
      }
      const enrollments = await listUserEnrollmentsDb(req.user!.id);
      return res.status(200).json({ enrollments });
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/courses/:courseId/lessons/:moduleId/progress',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        if (req.user!.role !== 'ADMIN' && req.user!.approvalStatus !== 'APPROVED') {
          return res.status(403).json({
            error: `Admin approval required: student status is ${req.user!.approvalStatus}.`,
          });
        }
        const userId = req.user!.id;
        const courseId = String(req.params.courseId);
        const moduleId = String(req.params.moduleId);

        const enrollment = await getEnrollmentRecordDb(userId, courseId);
        if (
          req.user!.role !== 'ADMIN' &&
          (!enrollment || enrollment.paymentStatus !== 'COMPLETED')
        ) {
          return res.status(403).json({
            error: 'Verified enrollment is required to save self-paced lesson progress.',
          });
        }

        const progress = await upsertLessonProgressDb({
          userUid: userId,
          courseId,
          moduleId,
          completed: req.body.completed !== undefined ? Boolean(req.body.completed) : undefined,
          quizScore:
            req.body.quizScore !== undefined && req.body.quizScore !== null
              ? Number(req.body.quizScore)
              : undefined,
          note: req.body.note !== undefined ? String(req.body.note) : undefined,
        });

        await monitorLearnerProgress({
          userId,
          courseId,
          moduleId,
          score: progress.quizScore ?? undefined,
          completedLesson: progress.completed,
          mindsetNote: progress.note,
        });

        try {
          const courseObj = await getCourseWithModulesDb(courseId);
          const modObj = courseObj?.modules.find((m) => m.id === moduleId);
          await recordXapiStatementDb({
            actorUid: userId,
            actorName: req.user!.name,
            actorEmail: req.user!.email,
            verb: progress.completed ? 'completed' : 'experienced',
            objectType: 'Module',
            objectId: `${courseId}/modules/${moduleId}`,
            objectName: modObj ? `${courseObj?.title} — ${modObj.title}` : `${courseId}:${moduleId}`,
            resultScore: progress.quizScore ?? null,
            resultCompletion: progress.completed,
            resultSuccess:
              progress.quizScore !== null ? progress.quizScore >= 70 : progress.completed || null,
          });
          if (progress.completed) {
            await recordUnifiedLearningDb({
              userUid: userId,
              sphere: 'FORMAL',
              activityType: 'MODULE_COMPLETED',
              title: modObj ? `${courseObj?.title} — ${modObj.title}` : `Module ${moduleId}`,
              provider: 'Long life learning Academy',
              skillsTags: courseObj ? [courseObj.programmingLanguage] : ['Self-Paced Coding'],
              durationMins: modObj?.durationMins || 10,
              score: progress.quizScore ?? null,
              metadata: { courseId, moduleId },
            });
          }
        } catch (xapiErr) {
          console.error('Lesson xAPI logging error:', xapiErr);
        }

        return res.status(200).json({ progress });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post('/api/submissions', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const userId = req.user!.id;
      const { courseId, moduleId, language, code, notes } = req.body;
      if (!courseId || !code) {
        return res.status(400).json({ error: 'courseId and code are required' });
      }

      const adminBypass = req.user!.role === 'ADMIN' || hasValidAdminCode(req);
      if (!adminBypass && req.user!.approvalStatus !== 'APPROVED') {
        return res.status(403).json({
          error: `Admin approval required: student status is ${req.user!.approvalStatus}.`,
        });
      }

      const enrollment = await getEnrollmentRecordDb(userId, String(courseId));
      if (!adminBypass && (!enrollment || enrollment.paymentStatus !== 'COMPLETED')) {
        return res.status(403).json({ error: 'Enroll in the course before submitting code' });
      }

      const modId = moduleId || 'general';
      const testCases = await getModuleTestCasesDb(String(courseId), String(modId));
      const normLang = String(language || 'Any Programming Language').trim();

      const evaluation = await evaluateCodeSubmissionQueued({
        language: normLang,
        code: String(code),
        testCases,
      });

      const { submission, scoreSummary } = await recordSubmissionAndScoreDb({
        userUid: userId,
        studentName: req.user!.name,
        courseId: String(courseId),
        moduleId: String(modId),
        language: normLang,
        code: String(code),
        notes: notes ? String(notes).trim() : '',
        evaluation,
      });

      try {
        const courseObj = await getCourseWithModulesDb(String(courseId));
        await recordXapiStatementDb({
          actorUid: userId,
          actorName: req.user!.name,
          actorEmail: req.user!.email,
          verb: evaluation.score >= 75 ? 'passed' : 'attempted',
          objectType: 'Assessment',
          objectId: `${courseId}/lab/${modId}`,
          objectName: `${courseObj?.title || courseId} — Code Lab (${normLang})`,
          resultScore: evaluation.score,
          resultSuccess: evaluation.score >= 75,
          resultCompletion: evaluation.score >= 75,
        });
      } catch (xapiErr) {
        console.error('Submission xAPI logging error:', xapiErr);
      }

      return res.status(201).json({ submission, evaluation, scoreSummary });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/submissions', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const submissions = await listUserSubmissionsDb(req.user!.id);
      return res.status(200).json({ submissions });
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/certificate/:courseId',
    requireAuth,
    paymentLimiter,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        if (req.user!.approvalStatus !== 'APPROVED' && req.user!.role !== 'ADMIN') {
          return res.status(403).json({
            error: `Student registration is ${req.user!.approvalStatus}. Admin approval is required.`,
          });
        }

        const userId = req.user!.id;
        const courseId = String(req.params.courseId);
        const { currency, paymentMethod, transactionRef, payerContact } = req.body;

        let enrollment = await getEnrollmentRecordDb(userId, courseId);
        const course = await getCourseWithModulesDb(courseId);
        const user = await findDbUserByUid(userId);

        if (!enrollment || enrollment.paymentStatus !== 'COMPLETED' || !course || !user) {
          return res.status(403).json({
            error: 'You must have a confirmed enrollment in this course before requesting a certificate.',
          });
        }

        const requiredScore = await getCourseMinPassScoreDb(courseId);
        const scoreInfo = await getUserCourseScoreDb(userId, courseId);

        if (enrollment.certificateStatus !== 'ISSUED' && scoreInfo.bestScore < requiredScore) {
          return res.status(403).json({
            error: `Certificate locked: minimum test-case score is ${requiredScore}%, your best score is ${scoreInfo.bestScore}%.`,
            requiredScore,
            currentBestScore: scoreInfo.bestScore,
          });
        }

        if (enrollment.certificateStatus !== 'ISSUED') {
          if (!currency || !paymentMethod) {
            return res.status(400).json({ error: 'currency and paymentMethod are required' });
          }

          const normCurrency = String(currency).trim().toUpperCase();
          const certFee = normCurrency === 'USD' ? course.certFeeUSD : course.certFeeETB;

          const paymentResult = await processGatewayPayment({
            amount: certFee,
            currency: normCurrency,
            paymentMethod,
            purpose: 'CERTIFICATE',
            userId,
            courseId,
            transactionRef,
          });

          enrollment = await issueCertificateInTransaction({
            userUid: userId,
            courseId,
            amount: paymentResult.amount,
            currency: paymentResult.currency,
            paymentMethod: paymentResult.paymentMethod,
            providerRef: paymentResult.providerRef,
            receiverAccount: paymentResult.receiverAccount,
            payerContact: payerContact ? String(payerContact).trim() : null,
          });
        }

        try {
          await recordXapiStatementDb({
            actorUid: userId,
            actorName: user.name,
            actorEmail: user.email,
            verb: 'passed',
            objectType: 'Certificate',
            objectId: `certificate/${courseId}`,
            objectName: `${course.title} — Official Certificate`,
            resultScore: scoreInfo.bestScore,
            resultSuccess: true,
            resultCompletion: true,
          });
          await issueVerifiableCredentialDb({
            userUid: userId,
            courseId,
            credentialType: 'FULL_CERT',
            title: `${course.title} — Official Completion Certificate`,
            skills: [course.programmingLanguage, 'Problem Solving', 'Verified Code Mastery'],
            scoreEarned: scoreInfo.bestScore,
          });
        } catch (xapiErr) {
          console.error('Certificate xAPI / VC logging error:', xapiErr);
        }

        try {
          const profile = await getLearnerSocialProfileDb(userId);
          await notifyCertificateIssued({
            student: user,
            profile,
            courseTitle: course.title,
            certificateLabel: 'Official Course Certificate',
            baseUrl: resolveRequestBaseUrl(req),
          });
        } catch (notifErr) {
          console.error('Certificate email notification error:', notifErr);
        }

        const cfg = await ensureAcademyConfig();
        return streamCourseCertificatePDF(res, {
          academyName: cfg.academyName,
          academyTagline: cfg.tagline,
          studentName: user.name,
          courseTitle: `${course.title} (Score: ${scoreInfo.bestScore}%)`,
          programmingLanguage: course.programmingLanguage,
          issuedDate: enrollment.certifiedAt || new Date(),
          certificateId: enrollment.id,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    '/api/certificate/:courseId/download',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        if (req.user!.role !== 'ADMIN' && req.user!.approvalStatus !== 'APPROVED') {
          return res.status(403).json({
            error: `Student registration is ${req.user!.approvalStatus}. Admin approval is required.`,
          });
        }
        const userId = req.user!.id;
        const courseId = String(req.params.courseId);
        const enrollment = await getEnrollmentRecordDb(userId, courseId);
        const course = await getCourseWithModulesDb(courseId);
        const user = await findDbUserByUid(userId);

        if (!enrollment || enrollment.certificateStatus !== 'ISSUED' || !course || !user) {
          return res.status(403).json({ error: 'Certificate has not been issued yet' });
        }

        const requiredScore = await getCourseMinPassScoreDb(courseId);
        const scoreInfo = await getUserCourseScoreDb(userId, courseId);
        if (scoreInfo.bestScore < requiredScore) {
          return res.status(403).json({
            error: `Certificate requires at least ${requiredScore}% score (current best: ${scoreInfo.bestScore}%).`,
          });
        }

        const cfg = await ensureAcademyConfig();
        return streamCourseCertificatePDF(res, {
          academyName: cfg.academyName,
          academyTagline: cfg.tagline,
          studentName: user.name,
          courseTitle: `${course.title} (Score: ${scoreInfo.bestScore}%)`,
          programmingLanguage: course.programmingLanguage,
          issuedDate: enrollment.certifiedAt || new Date(),
          certificateId: enrollment.id,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // --- Resource Library, External Tools & Instructors ---
  app.get('/api/resources', async (req, res, next) => {
    try {
      const items = await listResourcesDb({
        type: String(req.query.type || ''),
        q: String(req.query.q || ''),
      });
      return res.status(200).json({ resources: items });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/external-tools', async (req, res, next) => {
    try {
      const tools = await listExternalToolsDb({
        category: req.query.category ? String(req.query.category) : '',
        courseId: req.query.courseId ? String(req.query.courseId).trim() : '',
      });
      return res.status(200).json({
        categories: Array.from(ALLOWED_TOOL_CATEGORIES),
        tools,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/instructors', async (_req, res, next) => {
    try {
      const instructors = await listInstructorsDb();
      return res.status(200).json({ instructors });
    } catch (err) {
      next(err);
    }
  });

  // --- Unlimited Persistent Memory & AI Studio (Admin-Only) ---
  app.post('/api/memory', requireAdminAccess, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { scope, entityId, title, content, tags } = req.body;
      if (!content || !String(content).trim()) {
        return res.status(400).json({ error: 'Memory content is required.' });
      }

      const authorId = req.user?.id || 'admin';
      const authorName = req.user?.name || 'Academy Admin';
      const memory = await writeUnlimitedMemory({
        scope: scope || 'LEARNER',
        entityId: entityId || authorId,
        agentId: 'MEMORY_STORE',
        title: title || `Note by ${authorName}`,
        content,
        tags: Array.isArray(tags) ? tags : String(tags || '').split(','),
        meta: { authorId, authorName },
      });

      return res.status(201).json({ memory });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/memory', requireAdminAccess, async (req, res, next) => {
    try {
      const result = await queryUnlimitedMemory({
        q: String(req.query.q || ''),
        scope: String(req.query.scope || ''),
        entityId: String(req.query.entityId || ''),
        cursor: req.query.cursor ? String(req.query.cursor) : null,
        limit: Number(req.query.limit) || 30,
      });
      const stats = await getMemoryStats();
      return res.status(200).json({ ...result, stats });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/memory/export', requireAdminAccess, async (req, res, next) => {
    try {
      const backup = await exportUnlimitedMemoryJsonl();
      if (String(req.query.format || '').toLowerCase() === 'json') {
        return res.status(200).json(backup);
      }
      const stamp = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="academy-memory-${stamp}.jsonl"`);
      return res.status(200).send(backup.jsonl);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/memory/import', requireAdminAccess, async (req, res, next) => {
    try {
      const { jsonlText, records, regenerateIds } = req.body;
      const result = await importUnlimitedMemoryJsonl({
        jsonlText,
        records,
        regenerateIds: Boolean(regenerateIds),
      });
      return res.status(200).json({
        message: `Imported ${result.importedCount} memory record(s) (${result.skippedDuplicateCount} duplicate(s) skipped).`,
        ...result,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/ai/agent/run', requireAdminAccess, async (req, res, next) => {
    try {
      const { agentId, targetScope, courseId, prompt, autoApply } = req.body;
      const outcome = await runPromptImprovementAgent({
        agentId,
        targetScope: String(targetScope || 'COURSE').toUpperCase(),
        courseId,
        prompt,
        autoApply: autoApply !== undefined ? Boolean(autoApply) : true,
      });
      return res.status(200).json(outcome);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/ai/workflow/create-course', requireAdminAccess, async (req, res, next) => {
    try {
      const outcome = await runAutonomousCourseWorkflow(req.body || {});
      return res.status(201).json(outcome);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/open-ai/studio', requireAdminAccess, async (req, res, next) => {
    try {
      const { mode, prompt, codeContext, courseId } = req.body;
      const course = courseId ? await getCourseWithModulesDb(String(courseId)) : null;
      const result = await runAcademyOpenAi({
        mode,
        prompt,
        codeContext,
        course,
      });
      return res.status(200).json({ ...result, availableModes: Object.values(OPEN_AI_MODES) });
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/open-ai/monitor/track',
    requireAdminAccess,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const targetUid = String(req.body?.userId || req.user?.id || 'admin');
        const telemetry = await monitorLearnerProgress({
          userId: targetUid,
          courseId: req.body.courseId || 'general',
          moduleId: req.body.moduleId || 'general',
          score: req.body.score,
          timeSpentMinutes: req.body.timeSpentMinutes,
          completedLesson: Boolean(req.body.completedLesson),
          mindsetNote: req.body.mindsetNote,
        });
        return res.status(200).json({ telemetry });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/open-ai/adapt-course',
    requireAdminAccess,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const targetUid = String(req.body?.userId || req.user?.id || 'admin');
        const adaptation = await adaptCourseForLearner({
          userId: targetUid,
          courseId: req.body.courseId,
          goal: req.body.goal,
          pace: req.body.pace,
        });
        return res.status(200).json({ adaptation });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/open-ai/competence/assess',
    requireAdminAccess,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const targetUid = String(req.body?.userId || req.user?.id || 'admin');
        const outcome = await assessCompetence({
          userId: targetUid,
          courseId: req.body.courseId || 'general',
          competencyId: req.body.competencyId,
          competencyName: req.body.competencyName,
          evidenceScore: req.body.evidenceScore,
          evidenceNotes: req.body.evidenceNotes,
        });
        let issuedCredential = null;
        if (outcome.competency.bestScore >= 85 && req.user?.id) {
          try {
            issuedCredential = await issueVerifiableCredentialDb({
              userUid: targetUid,
              courseId: req.body.courseId || null,
              credentialType: 'COMPETENCY_BADGE',
              title: `Mastery Badge: ${outcome.competency.competencyName}`,
              skills: [outcome.competency.competencyName],
              scoreEarned: outcome.competency.bestScore,
            });
          } catch (vcErr) {
            console.error('Auto competency badge issuance error:', vcErr);
          }
        }
        return res.status(200).json({ ...outcome, issuedCredential });
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    '/api/open-ai/competence',
    requireAdminAccess,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const courseId = String(req.query.courseId || 'general');
        const targetUid = String(req.query.userId || req.user?.id || 'admin');
        const summary = await getLearnerCompetenceSummary(targetUid, courseId);
        return res.status(200).json(summary);
      } catch (err) {
        next(err);
      }
    }
  );

  // --- Protected Admin Routes ---
  app.post('/api/admin/courses', requireAdminCode, async (req, res, next) => {
    try {
      const {
        title,
        description,
        thumbnail,
        programmingLanguage,
        priceETB,
        priceUSD,
        certFeeETB,
        certFeeUSD,
        isPublished,
        deliveryMode,
        liveSessionUrl,
        liveSchedule,
        instructorName,
      } = req.body;

      if (!title || !description) {
        return res.status(400).json({ error: 'title and description are required' });
      }

      const course = await createCourseWithModulesDb({
        title: String(title).trim(),
        description: String(description).trim(),
        thumbnail: thumbnail ? String(thumbnail).trim() : null,
        programmingLanguage: String(programmingLanguage || 'Any Programming Language').trim(),
        priceETB: parseNonNegativeMoney(priceETB, 'priceETB'),
        priceUSD: parseNonNegativeMoney(priceUSD, 'priceUSD'),
        certFeeETB: parseNonNegativeMoney(certFeeETB, 'certFeeETB'),
        certFeeUSD: parseNonNegativeMoney(certFeeUSD, 'certFeeUSD'),
        isPublished: isPublished !== undefined ? Boolean(isPublished) : true,
        deliveryMode:
          deliveryMode === 'LIVE' || deliveryMode === 'HYBRID' ? deliveryMode : 'SELF_PACED',
        liveSessionUrl: liveSessionUrl ? String(liveSessionUrl).trim() : null,
        liveSchedule: liveSchedule ? String(liveSchedule).trim() : null,
        instructorName: instructorName ? String(instructorName).trim() : 'Mohammed Academy Lead',
      });

      return res.status(201).json({ course });
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/admin/courses/deploy-multimodal',
    requireAdminAccess,
    async (req, res, next) => {
      try {
        const {
          title,
          description,
          programmingLanguage,
          sourceText,
          attachedFiles,
          capabilities,
          voiceName,
          voiceStyle,
          presenterName,
          deliveryMode,
          priceETB,
          priceUSD,
          certFeeETB,
          certFeeUSD,
          minPassScore,
          isPublished,
          instructorName,
          toolIds,
        } = req.body || {};

        const hasFiles = Array.isArray(attachedFiles) && attachedFiles.length > 0;
        const hasSource = Boolean(String(sourceText || '').trim());
        if (!hasFiles && !hasSource) {
          return res.status(400).json({
            error: 'Attach at least one document/media file or paste source content to deploy.',
          });
        }

        const courseId = `course_${crypto.randomBytes(5).toString('hex')}`;
        const compiled = await compileAttachedDocumentsCourse({
          courseId,
          title: String(title || '').trim() || 'Attached Document Multimodal Course',
          description: description ? String(description).trim() : undefined,
          programmingLanguage: programmingLanguage ? String(programmingLanguage).trim() : undefined,
          sourceText: sourceText ? String(sourceText) : undefined,
          attachedFiles: Array.isArray(attachedFiles) ? attachedFiles : [],
          capabilities: capabilities || {},
          voiceName: voiceName ? String(voiceName) : undefined,
          voiceStyle: voiceStyle ? String(voiceStyle) : undefined,
          presenterName: presenterName ? String(presenterName) : undefined,
        });

        const created = await createCourseWithModulesDb({
          id: courseId,
          title: compiled.title,
          description: compiled.description,
          programmingLanguage: compiled.programmingLanguage,
          priceETB: parseNonNegativeMoney(priceETB ?? 0, 'priceETB'),
          priceUSD: parseNonNegativeMoney(priceUSD ?? 0, 'priceUSD'),
          certFeeETB: parseNonNegativeMoney(certFeeETB ?? 150, 'certFeeETB'),
          certFeeUSD: parseNonNegativeMoney(certFeeUSD ?? 3, 'certFeeUSD'),
          isPublished: isPublished !== undefined ? Boolean(isPublished) : true,
          minPassScore:
            minPassScore !== undefined && Number.isFinite(Number(minPassScore))
              ? Number(minPassScore)
              : undefined,
          deliveryMode:
            deliveryMode === 'LIVE' || deliveryMode === 'HYBRID' ? deliveryMode : 'SELF_PACED',
          instructorName: instructorName ? String(instructorName).trim() : 'Mohammed Academy Lead',
          deployedHtml: compiled.deployedHtml,
          deployedPackageUrl: `/api/courses/${courseId}/deployed`,
          sourceFormat: compiled.sourceFormat,
          codeFiles: compiled.codeFiles,
          modules: compiled.modules,
          generalTestCases: compiled.testCases,
          linkedToolIds: Array.isArray(toolIds) ? toolIds.map(String) : undefined,
          reviewMeta: {
            status: isPublished === false ? 'PENDING_APPROVAL' : 'APPROVED',
            uploadedByName: PRIMARY_ADMIN_EMAIL,
            reviewedBy: PRIMARY_ADMIN_EMAIL,
            reviewedAt: new Date().toISOString(),
            reviewNotes: `Deployed multimodal document course (${compiled.attachments.length} attachment(s), AI=${compiled.aiUsed}).`,
          },
        });

        return res.status(201).json({
          course: created,
          attachmentsCount: compiled.attachments.length,
          aiUsed: compiled.aiUsed,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/admin/courses/programmatic-convert',
    requireAdminAccess,
    async (req, res, next) => {
      try {
        const {
          title,
          sourceText,
          programmingLanguage,
          framework,
          bloomLevel,
          voiceName,
          presenterName,
          deliveryMode,
          priceETB,
          priceUSD,
          certFeeETB,
          certFeeUSD,
          minPassScore,
          isPublished,
          instructorName,
          toolIds,
        } = req.body || {};

        const cleanTitle = String(title || '').trim();
        const cleanSource = String(sourceText || '').trim();
        if (!cleanTitle) {
          return res.status(400).json({ error: 'Course title is required for programmatic conversion.' });
        }
        if (cleanSource.length < 20) {
          return res.status(400).json({
            error: 'Provide at least 20 characters of text or Markdown module content.',
          });
        }

        const allowedFrameworks = new Set([
          'ADDIE_BLOOMS',
          'COURSEKIT_PIPELINE',
          'SCORM_AGENTS',
          'POSTEXT_SCORM',
        ]);
        const resolvedFramework = allowedFrameworks.has(String(framework))
          ? (String(framework) as
              | 'ADDIE_BLOOMS'
              | 'COURSEKIT_PIPELINE'
              | 'SCORM_AGENTS'
              | 'POSTEXT_SCORM')
          : 'ADDIE_BLOOMS';

        const courseId = `course_${crypto.randomBytes(5).toString('hex')}`;
        const { compiled, addieBlueprint } = await convertTextModuleProgrammatically({
          courseId,
          title: cleanTitle,
          sourceText: cleanSource,
          programmingLanguage: programmingLanguage
            ? String(programmingLanguage).trim()
            : 'Multimodal Curriculum',
          framework: resolvedFramework,
          bloomLevel: bloomLevel ? String(bloomLevel).trim() : 'Apply & Analyze',
          voiceName: voiceName ? String(voiceName) : undefined,
          presenterName: presenterName ? String(presenterName) : undefined,
        });

        const created = await createCourseWithModulesDb({
          id: courseId,
          title: compiled.title,
          description: compiled.description,
          programmingLanguage: compiled.programmingLanguage,
          priceETB: parseNonNegativeMoney(priceETB ?? 0, 'priceETB'),
          priceUSD: parseNonNegativeMoney(priceUSD ?? 0, 'priceUSD'),
          certFeeETB: parseNonNegativeMoney(certFeeETB ?? 150, 'certFeeETB'),
          certFeeUSD: parseNonNegativeMoney(certFeeUSD ?? 3, 'certFeeUSD'),
          isPublished: isPublished !== undefined ? Boolean(isPublished) : true,
          minPassScore:
            minPassScore !== undefined && Number.isFinite(Number(minPassScore))
              ? Number(minPassScore)
              : undefined,
          deliveryMode:
            deliveryMode === 'LIVE' || deliveryMode === 'HYBRID' ? deliveryMode : 'SELF_PACED',
          instructorName: instructorName ? String(instructorName).trim() : 'Mohammed Academy Lead',
          deployedHtml: compiled.deployedHtml,
          deployedPackageUrl: `/api/courses/${courseId}/deployed`,
          sourceFormat: compiled.sourceFormat,
          codeFiles: compiled.codeFiles,
          modules: compiled.modules,
          generalTestCases: compiled.testCases,
          linkedToolIds: Array.isArray(toolIds) ? toolIds.map(String) : undefined,
          reviewMeta: {
            status: isPublished === false ? 'PENDING_APPROVAL' : 'APPROVED',
            uploadedByName: PRIMARY_ADMIN_EMAIL,
            reviewedBy: PRIMARY_ADMIN_EMAIL,
            reviewedAt: new Date().toISOString(),
            reviewNotes: `Programmatically converted via ${resolvedFramework} (${addieBlueprint.bloomLevel}).`,
          },
        });

        return res.status(201).json({
          course: created,
          addieBlueprint,
          aiUsed: compiled.aiUsed,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  app.get('/api/admin/courses/:id/export-scorm', requireAdminAccess, async (req, res, next) => {
    try {
      const course = await getCourseWithModulesDb(String(req.params.id));
      if (!course) {
        return res.status(404).json({ error: 'Course not found.' });
      }
      const version = req.query.version === '2004' ? '2004' : '1.2';
      const zipBuf = buildScormZipBuffer({ course, version });
      const safeSlug = course.title.replace(/[^a-z0-9-_]+/gi, '_').slice(0, 48) || 'course';
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${safeSlug}_scorm_${version}.zip"`
      );
      return res.status(200).send(zipBuf);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/admin/courses/:id/export-bundle', requireAdminAccess, async (req, res, next) => {
    try {
      const course = await getCourseWithModulesDb(String(req.params.id));
      if (!course) {
        return res.status(404).json({ error: 'Course not found.' });
      }
      const zipBuf = buildStandaloneBundleZip(course);
      const safeSlug = course.title.replace(/[^a-z0-9-_]+/gi, '_').slice(0, 48) || 'course';
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}_bundle.zip"`);
      return res.status(200).send(zipBuf);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/admin/courses/:id/export-gift', requireAdminAccess, async (req, res, next) => {
    try {
      const course = await getCourseWithModulesDb(String(req.params.id));
      if (!course) {
        return res.status(404).json({ error: 'Course not found.' });
      }
      const giftText = buildMoodleGiftExport(course);
      const safeSlug = course.title.replace(/[^a-z0-9-_]+/gi, '_').slice(0, 48) || 'course';
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}_quizzes.gift.txt"`);
      return res.status(200).send(giftText);
    } catch (err) {
      next(err);
    }
  });

  app.get(
    '/api/admin/courses/:id/integration-scripts',
    requireAdminAccess,
    async (req, res, next) => {
      try {
        const course = await getCourseWithModulesDb(String(req.params.id));
        if (!course) {
          return res.status(404).json({ error: 'Course not found.' });
        }
        return res.status(200).json({
          courseId: course.id,
          title: course.title,
          snippets: generateLmsIntegrationSnippets(course),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post('/api/admin/courses/:id/push-moodle', requireAdminAccess, async (req, res) => {
    try {
      const course = await getCourseWithModulesDb(String(req.params.id));
      if (!course) {
        return res.status(404).json({ error: 'Course not found.' });
      }
      const { baseUrl, token, categoryId, shortname } = req.body || {};
      const result = await pushCourseToMoodleApi({
        baseUrl: String(baseUrl || ''),
        token: String(token || ''),
        categoryId: categoryId !== undefined ? Number(categoryId) : 1,
        shortname: shortname ? String(shortname) : undefined,
        course,
      });
      return res.status(200).json({
        ok: result.ok,
        moodleCourseId: result.moodleCourseId,
        shortname: result.shortname,
        endpointUsed: result.endpointUsed,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Moodle API push failed.';
      return res.status(400).json({ error: message });
    }
  });

  app.post('/api/admin/courses/:id/push-canvas', requireAdminAccess, async (req, res) => {
    try {
      const course = await getCourseWithModulesDb(String(req.params.id));
      if (!course) {
        return res.status(404).json({ error: 'Course not found.' });
      }
      const { baseUrl, token, canvasCourseId } = req.body || {};
      const result = await pushCourseToCanvasApi({
        baseUrl: String(baseUrl || ''),
        token: String(token || ''),
        canvasCourseId: String(canvasCourseId || ''),
        course,
      });
      return res.status(200).json(result);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Canvas API push failed.';
      return res.status(400).json({ error: message });
    }
  });

  app.post('/api/admin/courses/deploy-code', requireAdminAccess, async (req, res, next) => {
    try {
      const {
        title,
        description,
        programmingLanguage,
        deliveryMode,
        liveSessionUrl,
        liveSchedule,
        liveStatus,
        instructorName,
        priceETB,
        priceUSD,
        certFeeETB,
        certFeeUSD,
        minPassScore,
        deployedHtml,
        sourceCode,
        fileName,
        files,
        isPublished,
        modules: rawModules,
        testCases,
        toolIds,
      } = req.body;

      const resolvedTitle = String(title || '').trim();
      const rawCode = String(deployedHtml || sourceCode || '').trim();
      const hasFiles = Array.isArray(files) && files.length > 0;

      if (!resolvedTitle) {
        return res.status(400).json({ error: 'Course title is required.' });
      }
      if (!rawCode && !hasFiles && (!Array.isArray(rawModules) || rawModules.length === 0)) {
        return res.status(400).json({
          error: 'Provide course code, uploaded files, or at least one module.',
        });
      }

      const courseId = `course_${crypto.randomBytes(5).toString('hex')}`;
      const compiled = compileProgrammedCoursePackage({
        courseId,
        title: resolvedTitle,
        description: String(description || '').trim(),
        programmingLanguage: programmingLanguage ? String(programmingLanguage).trim() : undefined,
        fileName: fileName ? String(fileName).trim() : undefined,
        sourceCode: sourceCode ? String(sourceCode) : undefined,
        deployedHtml: deployedHtml ? String(deployedHtml) : undefined,
        files,
        rawModules,
        testCases,
      });

      const mode =
        deliveryMode === 'LIVE' || deliveryMode === 'HYBRID' ? deliveryMode : 'SELF_PACED';

      const course = await createCourseWithModulesDb({
        id: courseId,
        title: compiled.resolvedTitle || resolvedTitle,
        description:
          compiled.resolvedDescription ||
          String(description || '').trim() ||
          `Deployed ${compiled.programmingLanguage} course (${mode.replace('_', ' ')}).`,
        programmingLanguage: compiled.programmingLanguage,
        priceETB: parseNonNegativeMoney(priceETB ?? 0, 'priceETB'),
        priceUSD: parseNonNegativeMoney(priceUSD ?? 0, 'priceUSD'),
        certFeeETB: parseNonNegativeMoney(certFeeETB ?? 150, 'certFeeETB'),
        certFeeUSD: parseNonNegativeMoney(certFeeUSD ?? 3, 'certFeeUSD'),
        isPublished: isPublished !== undefined ? Boolean(isPublished) : true,
        minPassScore:
          minPassScore !== undefined && minPassScore !== null && minPassScore !== ''
            ? Number(minPassScore)
            : undefined,
        deliveryMode: mode,
        liveSessionUrl:
          liveSessionUrl && isValidHttpUrl(liveSessionUrl) ? String(liveSessionUrl).trim() : null,
        liveSchedule: liveSchedule ? String(liveSchedule).trim() : null,
        liveStatus:
          liveStatus === 'LIVE_NOW' || liveStatus === 'ENDED' ? liveStatus : 'SCHEDULED',
        instructorName: instructorName ? String(instructorName).trim() : 'Mohammed Academy Lead',
        deployedHtml: compiled.deployedHtml,
        deployedPackageUrl: `/api/courses/${courseId}/deployed`,
        sourceFormat: compiled.sourceFormat,
        codeFiles: compiled.codeFiles,
        modules: compiled.modules,
        generalTestCases: compiled.testCases,
        linkedToolIds: Array.isArray(toolIds) ? toolIds.map(String) : undefined,
        reviewMeta: {
          status: isPublished === false ? 'PENDING_APPROVAL' : 'APPROVED',
          uploadedByName: instructorName ? String(instructorName).trim() : PRIMARY_ADMIN_EMAIL,
          reviewedBy: PRIMARY_ADMIN_EMAIL,
          reviewedAt: new Date().toISOString(),
          reviewNotes: `Compiled from ${compiled.sourceFormat} (${compiled.codeFiles.length} file(s))`,
        },
      });

      return res.status(201).json({
        message: `Compiled & deployed "${course.title}" (${compiled.programmingLanguage} · ${compiled.sourceFormat}) with ${course.modules.length} unit(s).`,
        course,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/verify-code', requireAdminCode, (_req, res) => {
    return res.status(200).json({ ok: true });
  });

  app.get('/api/admin/courses/:id/full', requireAdminCode, async (req, res, next) => {
    try {
      const full = await getCourseFullForAdminDb(String(req.params.id));
      if (!full) {
        return res.status(404).json({ error: 'Course not found.' });
      }
      return res.status(200).json(full);
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/admin/courses/:id', requireAdminCode, async (req, res, next) => {
    try {
      const courseId = String(req.params.id);
      const existing = await getCourseWithModulesDb(courseId);
      if (!existing) {
        return res.status(404).json({ error: 'Course not found.' });
      }

      const {
        title,
        description,
        programmingLanguage,
        priceETB,
        priceUSD,
        certFeeETB,
        certFeeUSD,
        minPassScore,
        deliveryMode,
        liveSessionUrl,
        liveSchedule,
        liveStatus,
        instructorName,
        isPublished,
        redeployCode,
        preserveModules,
        sourceCode,
        deployedHtml,
        fileName,
        files,
        testCases,
        toolIds,
      } = req.body;

      if (liveSessionUrl && !isValidHttpUrl(liveSessionUrl)) {
        return res
          .status(400)
          .json({ error: 'Live session URL must start with http:// or https://.' });
      }

      let compiledCode: ReturnType<typeof compileProgrammedCoursePackage> | null = null;
      const rawCode = String(deployedHtml || sourceCode || '').trim();
      const hasFiles = Array.isArray(files) && files.length > 0;
      const shouldRecompile = Boolean(redeployCode) && (Boolean(rawCode) || hasFiles);

      if (shouldRecompile) {
        compiledCode = compileProgrammedCoursePackage({
          courseId,
          title: String(title || existing.title).trim(),
          description: String(description || existing.description).trim(),
          programmingLanguage:
            programmingLanguage !== undefined
              ? String(programmingLanguage).trim()
              : existing.programmingLanguage,
          fileName: fileName ? String(fileName).trim() : undefined,
          sourceCode: sourceCode ? String(sourceCode) : undefined,
          deployedHtml: deployedHtml ? String(deployedHtml) : undefined,
          files,
          testCases,
        });
      }

      let parsedMinPass: number | undefined;
      if (minPassScore !== undefined && minPassScore !== null && minPassScore !== '') {
        const n = Number(minPassScore);
        if (!Number.isFinite(n) || n < 0 || n > 100) {
          return res.status(400).json({ error: 'minPassScore must be between 0 and 100.' });
        }
        parsedMinPass = n;
      }

      const updated = await updateCourseFullDb({
        courseId,
        title: compiledCode?.resolvedTitle || (title !== undefined ? String(title).trim() : undefined),
        description:
          compiledCode?.resolvedDescription ||
          (description !== undefined ? String(description).trim() : undefined),
        programmingLanguage:
          compiledCode?.programmingLanguage ||
          (programmingLanguage !== undefined ? String(programmingLanguage).trim() : undefined),
        priceETB: priceETB !== undefined ? parseNonNegativeMoney(priceETB, 'priceETB') : undefined,
        priceUSD: priceUSD !== undefined ? parseNonNegativeMoney(priceUSD, 'priceUSD') : undefined,
        certFeeETB:
          certFeeETB !== undefined ? parseNonNegativeMoney(certFeeETB, 'certFeeETB') : undefined,
        certFeeUSD:
          certFeeUSD !== undefined ? parseNonNegativeMoney(certFeeUSD, 'certFeeUSD') : undefined,
        minPassScore: parsedMinPass,
        deliveryMode:
          deliveryMode === 'LIVE' || deliveryMode === 'HYBRID' || deliveryMode === 'SELF_PACED'
            ? deliveryMode
            : undefined,
        liveSessionUrl:
          liveSessionUrl !== undefined ? String(liveSessionUrl || '').trim() || null : undefined,
        liveSchedule:
          liveSchedule !== undefined ? String(liveSchedule || '').trim() || null : undefined,
        liveStatus:
          liveStatus === 'LIVE_NOW' || liveStatus === 'ENDED' || liveStatus === 'SCHEDULED'
            ? liveStatus
            : undefined,
        instructorName:
          instructorName !== undefined ? String(instructorName || '').trim() || null : undefined,
        isPublished: isPublished !== undefined ? Boolean(isPublished) : undefined,
        deployedHtml: compiledCode ? compiledCode.deployedHtml : undefined,
        sourceFormat: compiledCode ? compiledCode.sourceFormat : undefined,
        codeFiles: compiledCode ? compiledCode.codeFiles : undefined,
        modules: compiledCode ? compiledCode.modules : undefined,
        preserveModules: Boolean(preserveModules),
        testCases: Array.isArray(testCases)
          ? testCases
          : compiledCode && compiledCode.testCases.length > 0
          ? compiledCode.testCases
          : undefined,
        toolIds: Array.isArray(toolIds) ? toolIds.map(String) : undefined,
      });

      return res.status(200).json({
        message: compiledCode
          ? `Updated & recompiled "${updated.title}" (${compiledCode.sourceFormat}).`
          : `Updated "${updated.title}" successfully.`,
        course: updated,
      });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/admin/courses/:id/code', requireAdminCode, async (req, res, next) => {
    try {
      const courseId = String(req.params.id);
      const existing = await getCourseWithModulesDb(courseId);
      if (!existing) {
        return res.status(404).json({ error: 'Course not found.' });
      }

      const {
        title,
        description,
        programmingLanguage,
        priceETB,
        priceUSD,
        certFeeETB,
        certFeeUSD,
        minPassScore,
        deliveryMode,
        liveSessionUrl,
        liveSchedule,
        liveStatus,
        instructorName,
        isPublished,
        preserveModules,
        sourceCode,
        deployedHtml,
        fileName,
        files,
        testCases,
      } = req.body;

      const compiled = compileProgrammedCoursePackage({
        courseId,
        title: String(title || existing.title).trim(),
        description: String(description || existing.description).trim(),
        programmingLanguage:
          programmingLanguage !== undefined
            ? String(programmingLanguage).trim()
            : existing.programmingLanguage,
        fileName: fileName ? String(fileName).trim() : undefined,
        sourceCode: sourceCode ? String(sourceCode) : undefined,
        deployedHtml: deployedHtml ? String(deployedHtml) : undefined,
        files,
        testCases,
      });

      const updated = await redeployCourseCodeDb({
        courseId,
        title: compiled.resolvedTitle || undefined,
        description: compiled.resolvedDescription || undefined,
        programmingLanguage: compiled.programmingLanguage,
        priceETB: priceETB !== undefined ? parseNonNegativeMoney(priceETB, 'priceETB') : undefined,
        priceUSD: priceUSD !== undefined ? parseNonNegativeMoney(priceUSD, 'priceUSD') : undefined,
        certFeeETB:
          certFeeETB !== undefined ? parseNonNegativeMoney(certFeeETB, 'certFeeETB') : undefined,
        certFeeUSD:
          certFeeUSD !== undefined ? parseNonNegativeMoney(certFeeUSD, 'certFeeUSD') : undefined,
        minPassScore:
          minPassScore !== undefined && minPassScore !== null && minPassScore !== ''
            ? Number(minPassScore)
            : undefined,
        deliveryMode:
          deliveryMode === 'LIVE' || deliveryMode === 'HYBRID' || deliveryMode === 'SELF_PACED'
            ? deliveryMode
            : undefined,
        liveSessionUrl:
          liveSessionUrl !== undefined ? String(liveSessionUrl || '').trim() || null : undefined,
        liveSchedule:
          liveSchedule !== undefined ? String(liveSchedule || '').trim() || null : undefined,
        liveStatus:
          liveStatus === 'LIVE_NOW' || liveStatus === 'ENDED' || liveStatus === 'SCHEDULED'
            ? liveStatus
            : undefined,
        instructorName:
          instructorName !== undefined ? String(instructorName || '').trim() || null : undefined,
        isPublished: isPublished !== undefined ? Boolean(isPublished) : undefined,
        preserveModules: Boolean(preserveModules),
        deployedHtml: compiled.deployedHtml,
        sourceFormat: compiled.sourceFormat,
        codeFiles: compiled.codeFiles,
        modules: compiled.modules,
        testCases: compiled.testCases,
      });

      return res.status(200).json({
        message: `Redeployed code package for "${updated.title}" (${compiled.sourceFormat}).`,
        course: updated,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/courses/clear-demo', requireAdminCode, async (_req, res, next) => {
    try {
      const result = await clearDemoCoursesDb();
      return res.status(200).json({
        message:
          result.deletedCount > 0
            ? `Cleared ${result.deletedCount} demo/test course(s) across all devices.`
            : 'No demo or test courses remain in the catalog.',
        ...result,
      });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/admin/courses/:id', requireAdminCode, async (req, res, next) => {
    try {
      const courseId = String(req.params.id);
      const removed = await deleteCourseDb(courseId);
      if (!removed) {
        return res.status(404).json({ error: 'Course not found.' });
      }
      return res.status(200).json({ deleted: true, id: courseId });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/admin/courses/:id/teaching', requireAdminCode, async (req, res, next) => {
    try {
      const courseId = String(req.params.id);
      const {
        deliveryMode,
        liveSessionUrl,
        liveSchedule,
        liveStatus,
        instructorName,
        isPublished,
        priceETB,
        priceUSD,
        toolIds,
        deployedHtml,
      } = req.body;

      if (liveSessionUrl && !isValidHttpUrl(liveSessionUrl)) {
        return res
          .status(400)
          .json({ error: 'Live session URL must start with http:// or https://.' });
      }

      const course = await updateCourseTeachingSettingsDb({
        courseId,
        deliveryMode:
          deliveryMode === 'LIVE' || deliveryMode === 'HYBRID' || deliveryMode === 'SELF_PACED'
            ? deliveryMode
            : undefined,
        liveSessionUrl:
          liveSessionUrl !== undefined ? String(liveSessionUrl || '').trim() || null : undefined,
        liveSchedule:
          liveSchedule !== undefined ? String(liveSchedule || '').trim() || null : undefined,
        liveStatus:
          liveStatus === 'LIVE_NOW' || liveStatus === 'ENDED' || liveStatus === 'SCHEDULED'
            ? liveStatus
            : undefined,
        instructorName:
          instructorName !== undefined ? String(instructorName || '').trim() || null : undefined,
        isPublished: isPublished !== undefined ? Boolean(isPublished) : undefined,
        priceETB: priceETB !== undefined ? parseNonNegativeMoney(priceETB, 'priceETB') : undefined,
        priceUSD: priceUSD !== undefined ? parseNonNegativeMoney(priceUSD, 'priceUSD') : undefined,
        toolIds: Array.isArray(toolIds) ? toolIds.map(String) : undefined,
        deployedHtml: deployedHtml !== undefined ? String(deployedHtml) : undefined,
      });

      return res.status(200).json({ course });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/admin/courses/review-queue', requireAdminCode, async (_req, res, next) => {
    try {
      const courses = await listAllCoursesForReviewDb();
      return res.status(200).json({ courses });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/courses/:id/approve', requireAdminCode, async (req, res, next) => {
    try {
      const courseId = String(req.params.id);
      const action = String(req.body.action || 'APPROVE').trim().toUpperCase();
      const notes = req.body.notes ? String(req.body.notes).trim() : '';
      const result = await approveOrRejectCourseDb({
        courseId,
        action: action === 'REJECT' ? 'REJECT' : 'APPROVE',
        notes,
      });

      try {
        const meta = await getCourseReviewMetaDb(courseId);
        const uploader = meta?.uploadedByLearnerId
          ? await findDbUserByUid(meta.uploadedByLearnerId)
          : null;
        const uploaderProfile = meta?.uploadedByLearnerId
          ? await getLearnerSocialProfileDb(meta.uploadedByLearnerId)
          : null;
        if (result.course) {
          await notifyCourseSubmissionAndReview({
            eventType: 'COURSE_APPROVAL_UPDATED',
            courseTitle: result.course.title,
            programmingLanguage: result.course.programmingLanguage,
            uploader,
            uploaderProfile,
            status: result.approval.status,
            notes,
          });
        }
      } catch (notifErr) {
        console.error('Course review notification error:', notifErr);
      }

      return res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/courses/:id/pass-score', requireAdminCode, async (req, res, next) => {
    try {
      const minScore = Number(req.body.minScore);
      if (!Number.isFinite(minScore) || minScore < 0 || minScore > 100) {
        return res.status(400).json({ error: 'minScore must be between 0 and 100.' });
      }
      const result = await setCoursePassScoreDb(String(req.params.id), minScore);
      return res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/courses/:id/modules', requireAdminAccess, async (req, res, next) => {
    try {
      const {
        title,
        contentUrl,
        language,
        contentType,
        starterCode,
        orderIndex,
        durationMins,
        lessonContent,
        quizQuestion,
        quizOptions,
        quizAnswerIndex,
        quizExplanation,
        mediaData,
      } = req.body;
      if (!title) {
        return res.status(400).json({ error: 'Module / lesson title is required' });
      }
      const createdModule = await addCourseModuleDb({
        courseId: String(req.params.id),
        title,
        contentUrl: isValidHttpUrl(contentUrl)
          ? String(contentUrl).trim()
          : 'https://developer.mozilla.org',
        language,
        contentType,
        starterCode,
        orderIndex,
        durationMins: durationMins !== undefined ? Number(durationMins) : undefined,
        lessonContent: lessonContent ? String(lessonContent) : null,
        quizQuestion: quizQuestion ? String(quizQuestion) : null,
        quizOptions: Array.isArray(quizOptions) ? quizOptions.map(String) : undefined,
        quizAnswerIndex:
          quizAnswerIndex !== undefined && quizAnswerIndex !== null
            ? Number(quizAnswerIndex)
            : null,
        quizExplanation: quizExplanation ? String(quizExplanation) : null,
        mediaData: mediaData ?? null,
      });
      return res.status(201).json({ module: createdModule });
    } catch (err) {
      next(err);
    }
  });

  app.put(
    '/api/admin/courses/:id/modules/:moduleId',
    requireAdminAccess,
    async (req, res, next) => {
      try {
        const courseId = String(req.params.id);
        const moduleId = String(req.params.moduleId);
        const {
          title,
          contentUrl,
          language,
          contentType,
          starterCode,
          orderIndex,
          durationMins,
          lessonContent,
          quizQuestion,
          quizOptions,
          quizAnswerIndex,
          quizExplanation,
          mediaData,
        } = req.body;

        const updatedModule = await updateCourseModuleDb({
          courseId,
          moduleId,
          title: title !== undefined ? String(title).trim() : undefined,
          contentUrl:
            contentUrl !== undefined
              ? isValidHttpUrl(contentUrl)
                ? String(contentUrl).trim()
                : undefined
              : undefined,
          language: language !== undefined ? String(language).trim() : undefined,
          contentType: contentType !== undefined ? String(contentType).trim() : undefined,
          starterCode: starterCode !== undefined ? (starterCode ? String(starterCode) : null) : undefined,
          orderIndex: orderIndex !== undefined ? Number(orderIndex) : undefined,
          durationMins: durationMins !== undefined ? Number(durationMins) : undefined,
          lessonContent:
            lessonContent !== undefined ? (lessonContent ? String(lessonContent) : null) : undefined,
          quizQuestion:
            quizQuestion !== undefined ? (quizQuestion ? String(quizQuestion) : null) : undefined,
          quizOptions: Array.isArray(quizOptions) ? quizOptions.map(String) : undefined,
          quizAnswerIndex:
            quizAnswerIndex !== undefined
              ? quizAnswerIndex === null
                ? null
                : Number(quizAnswerIndex)
              : undefined,
          quizExplanation:
            quizExplanation !== undefined
              ? quizExplanation
                ? String(quizExplanation)
                : null
              : undefined,
          mediaData: mediaData !== undefined ? mediaData : undefined,
        });

        return res.status(200).json({ module: updatedModule });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/admin/courses/:id/modules/:moduleId/ai-studio-elements',
    requireAdminAccess,
    async (req, res, next) => {
      try {
        const courseId = String(req.params.id);
        const moduleId = String(req.params.moduleId);
        const course = await getCourseWithModulesDb(courseId);
        if (!course) {
          return res.status(404).json({ error: 'Course not found.' });
        }
        const mod = course.modules.find((m) => m.id === moduleId);
        if (!mod) {
          return res.status(404).json({ error: 'Module not found in course.' });
        }

        const {
          headers = true,
          pointers = true,
          tts = true,
          video = true,
          promptFocus,
          voiceName,
          voiceStyle,
          dualSpeaker,
          presenterName,
        } = req.body || {};

        const result = await generateModuleAiElements({
          courseId,
          courseTitle: course.title,
          module: mod,
          elements: {
            headers: Boolean(headers),
            pointers: Boolean(pointers),
            tts: Boolean(tts),
            video: Boolean(video),
          },
          promptFocus: promptFocus ? String(promptFocus) : undefined,
          voiceName: voiceName ? String(voiceName) : undefined,
          voiceStyle: voiceStyle ? String(voiceStyle) : undefined,
          dualSpeaker: Boolean(dualSpeaker),
          presenterName: presenterName ? String(presenterName) : undefined,
        });

        const updatedModule = await updateCourseModuleDb({
          courseId,
          moduleId,
          mediaData: result.mediaData,
        });

        return res.status(200).json({
          module: updatedModule,
          aiUsed: result.aiUsed,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post('/api/admin/tts/synthesize', requireAdminAccess, async (req, res, next) => {
    try {
      const {
        courseId = 'studio_tts',
        moduleIndex = 0,
        text,
        voiceName,
        voiceStyle,
        dualSpeaker,
        secondSpeakerText,
        secondVoiceName,
      } = req.body || {};
      if (!String(text || '').trim()) {
        return res.status(400).json({ error: 'Text is required to synthesize speech.' });
      }
      const synthesized = await synthesizeModuleSpeech({
        courseId: String(courseId),
        moduleIndex: Number(moduleIndex) || 0,
        text: String(text),
        voiceName: voiceName ? String(voiceName) : undefined,
        voiceStyle: voiceStyle ? String(voiceStyle) : undefined,
        dualSpeaker: Boolean(dualSpeaker),
        secondSpeakerText: secondSpeakerText ? String(secondSpeakerText) : undefined,
        secondVoiceName: secondVoiceName ? String(secondVoiceName) : undefined,
      });
      return res.status(200).json(synthesized);
    } catch (err) {
      next(err);
    }
  });

  app.delete(
    '/api/admin/courses/:id/modules/:moduleId',
    requireAdminCode,
    async (req, res, next) => {
      try {
        const removed = await deleteCourseModuleDb(
          String(req.params.id),
          String(req.params.moduleId)
        );
        if (!removed) {
          return res.status(404).json({ error: 'Module not found in course.' });
        }
        return res.status(200).json({ deleted: true, moduleId: String(req.params.moduleId) });
      } catch (err) {
        next(err);
      }
    }
  );

  app.get('/api/admin/students', requireAdminCode, async (_req, res, next) => {
    try {
      const students = await listStudentsForAdminDb();
      return res.status(200).json({ students });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/students', requireAdminCode, async (req, res, next) => {
    try {
      const {
        name,
        email,
        phone,
        whatsapp,
        telegram,
        preferredChannels,
        school,
        roleTitle,
        password,
        approvalStatus,
      } = req.body;
      if (!name || !email) {
        return res.status(400).json({ error: 'Student name and email are required.' });
      }
      const normalizedEmail = String(email).trim().toLowerCase();
      if (await findDbUserByEmail(normalizedEmail)) {
        return res.status(409).json({ error: 'A learner with this email is already registered.' });
      }

      const rawPassword = String(password || crypto.randomBytes(6).toString('hex')).trim();
      if (rawPassword.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
      }
      const passwordHash = await bcrypt.hash(rawPassword, SALT_ROUNDS);

      const { user, profile } = await createLocalUser({
        name: String(name).trim(),
        email: normalizedEmail,
        passwordHash,
        role: 'STUDENT',
        approvalStatus: approvalStatus === 'PENDING' ? 'PENDING' : 'APPROVED',
        school: school ? String(school).trim() : '',
        roleTitle: roleTitle ? String(roleTitle).trim() : '',
        phone: phone ? String(phone).trim() : null,
        profile: {
          email: normalizedEmail,
          phone: phone ? String(phone).trim() : null,
          whatsapp: whatsapp ? String(whatsapp).trim() : phone ? String(phone).trim() : null,
          telegram: telegram ? String(telegram).trim() : null,
          socialLinks: {},
          preferredChannels: Array.isArray(preferredChannels) ? preferredChannels : undefined,
        },
      });

      let approvalLinks = null;
      try {
        approvalLinks = await notifyStudentRegistration({
          user,
          profile,
          source: 'Admin Console Onboarding',
          baseUrl: resolveRequestBaseUrl(req),
        });
      } catch (notifErr) {
        console.error('Admin student creation notification error:', notifErr);
      }

      return res.status(201).json({
        student: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          approvalStatus: user.approvalStatus,
          school: user.school,
          roleTitle: user.roleTitle,
          phone: user.phone,
          approvedBy: user.approvedBy,
          approvedAt: user.approvedAt,
          createdAt: user.createdAt,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/students/approve-all-pending', requireAdminCode, async (_req, res, next) => {
    try {
      const allStudents = await listStudentsForAdminDb();
      const pendingList = allStudents.filter(
        (s) => s.role === 'STUDENT' && s.approvalStatus === 'PENDING'
      );
      const result = await approveAllPendingStudentsDb();

      for (const st of pendingList) {
        await syncTargetApprovalWorkflowDb({
          requestType: 'STUDENT_REGISTRATION',
          targetId: st.id,
          decision: 'APPROVE',
          actorName: PRIMARY_ADMIN_EMAIL,
          actorEmail: PRIMARY_ADMIN_EMAIL,
        }).catch(() => {});
        try {
          const prof = await getLearnerSocialProfileDb(st.id);
          await notifyStudentApprovalChange({
            student: { id: st.id, name: st.name, email: st.email, phone: st.phone },
            profile: prof,
            status: 'APPROVED',
          });
        } catch (notifErr) {
          console.error('Bulk approval notification error:', notifErr);
        }
      }

      return res.status(200).json({
        message: `Approved ${result.approvedCount} pending student registration(s).`,
        ...result,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/students/:uid/approval', requireAdminCode, async (req, res, next) => {
    try {
      const rawAction = String(req.body.action || 'APPROVE').trim().toUpperCase();
      const action =
        rawAction === 'REJECT' ? 'REJECT' : rawAction === 'PENDING' ? 'PENDING' : 'APPROVE';
      const student = await approveOrRejectStudentDb({
        uid: String(req.params.uid),
        action,
      });

      if (action === 'APPROVE' || action === 'REJECT') {
        await syncTargetApprovalWorkflowDb({
          requestType: 'STUDENT_REGISTRATION',
          targetId: student.id,
          decision: action,
          actorName: PRIMARY_ADMIN_EMAIL,
          actorEmail: PRIMARY_ADMIN_EMAIL,
        }).catch(() => {});
      }

      const grantCourseId = req.body?.courseId ? String(req.body.courseId).trim() : '';
      let grantedCourseTitle: string | null = null;
      if (action === 'APPROVE' && grantCourseId) {
        await adminGrantCourseAccessDb({ userUid: student.id, courseId: grantCourseId });
        const courseObj = await getCourseWithModulesDb(grantCourseId);
        grantedCourseTitle = courseObj?.title || grantCourseId;
      }

      try {
        const profile = await getLearnerSocialProfileDb(student.id);
        await notifyStudentApprovalChange({
          student: {
            id: student.id,
            name: student.name,
            email: student.email,
            phone: student.phone,
          },
          profile,
          status: student.approvalStatus,
          baseUrl: resolveRequestBaseUrl(req),
        });
        if (action === 'APPROVE' && grantCourseId && grantedCourseTitle) {
          await notifyStudentCourseGranted({
            student: {
              id: student.id,
              name: student.name,
              email: student.email,
              phone: student.phone,
            },
            profile,
            courseTitle: grantedCourseTitle,
            baseUrl: resolveRequestBaseUrl(req),
          });
        }
      } catch (notifErr) {
        console.error('Student approval notification error:', notifErr);
      }

      return res.status(200).json({ student, grantedCourseTitle });
    } catch (err) {
      next(err);
    }
  });

  // Multi-Step Governed Admin Approval Workflows (with self-approval & consecutive approver safeguards)
  app.get('/api/admin/approval-workflows', requireAdminAccess, async (_req, res, next) => {
    try {
      const workflows = await listApprovalWorkflowsDb();
      return res.status(200).json({ workflows });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/approval-workflows', requireAdminAccess, async (req: AuthenticatedRequest, res, next) => {
    try {
      const {
        requestType,
        requesterId,
        requesterName,
        requesterEmail,
        targetId,
        targetLabel,
        stepRoles,
        allowAdminFallback,
      } = req.body || {};

      if (!targetId || !targetLabel) {
        return res.status(400).json({ error: 'targetId and targetLabel are required.' });
      }
      const allowedTypes = new Set(['STUDENT_REGISTRATION', 'COURSE_ENROLLMENT', 'COURSE_PUBLISH']);
      const resolvedType = allowedTypes.has(String(requestType))
        ? (String(requestType) as 'STUDENT_REGISTRATION' | 'COURSE_ENROLLMENT' | 'COURSE_PUBLISH')
        : 'COURSE_ENROLLMENT';

      const workflow = await createApprovalWorkflowDb({
        requestType: resolvedType,
        requesterId: String(requesterId || req.user?.id || 'system'),
        requesterName: String(requesterName || req.user?.name || 'Academy Request'),
        requesterEmail: String(requesterEmail || req.user?.email || PRIMARY_ADMIN_EMAIL),
        targetId: String(targetId).trim(),
        targetLabel: String(targetLabel).trim(),
        stepRoles: Array.isArray(stepRoles) ? stepRoles.map(String).filter(Boolean) : undefined,
        allowAdminFallback: allowAdminFallback !== false,
      });

      return res.status(201).json({ workflow });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/approval-workflows/:id/step', requireAdminAccess, async (req: AuthenticatedRequest, res) => {
    try {
      const decision = String(req.body?.decision || 'APPROVE').toUpperCase() === 'REJECT' ? 'REJECT' : 'APPROVE';
      const actorId = String(req.body?.actorId || req.user?.id || 'admin-master').trim();
      const actorEmail = String(req.body?.actorEmail || req.user?.email || PRIMARY_ADMIN_EMAIL).trim();
      const actorName = String(req.body?.actorName || req.user?.name || 'Academy Administrator').trim();
      const rawActorRole = String(req.body?.actorRole || req.user?.role || 'ADMIN').toUpperCase();
      const actorRole =
        rawActorRole === 'INSTRUCTOR' || rawActorRole === 'REVIEWER' || rawActorRole === 'STUDENT'
          ? (rawActorRole as 'INSTRUCTOR' | 'REVIEWER' | 'STUDENT')
          : 'ADMIN';

      const workflow = await advanceApprovalWorkflowDb({
        workflowId: String(req.params.id),
        decision,
        actorId,
        actorEmail,
        actorName,
        actorRole,
        notes: req.body?.notes ? String(req.body.notes) : undefined,
        escalateFallback: Boolean(req.body?.escalateFallback),
      });

      // Propagate final outcome to the underlying student / enrollment / course entity
      if (workflow.status === 'APPROVED' || workflow.status === 'REJECTED') {
        const finalAction = workflow.status === 'APPROVED' ? 'APPROVE' : 'REJECT';
        if (workflow.requestType === 'STUDENT_REGISTRATION') {
          await approveOrRejectStudentDb({ uid: workflow.targetId, action: finalAction }).catch(() => {});
        } else if (workflow.requestType === 'COURSE_ENROLLMENT' && finalAction === 'APPROVE') {
          await adminGrantCourseAccessDb({
            userUid: workflow.requesterId,
            courseId: workflow.targetId,
          }).catch(() => {});
        } else if (workflow.requestType === 'COURSE_PUBLISH') {
          await approveOrRejectCourseDb({ courseId: workflow.targetId, action: finalAction }).catch(() => {});
        }
      }

      try {
        const profile = workflow.requesterId
          ? await getLearnerSocialProfileDb(workflow.requesterId).catch(() => null)
          : null;
        await notifyApprovalWorkflowUpdate({
          requesterId: workflow.requesterId,
          requesterName: workflow.requesterName,
          requesterEmail: workflow.requesterEmail,
          requestType: workflow.requestType,
          targetLabel: workflow.targetLabel,
          workflowStatus: workflow.status,
          stepNumber: workflow.currentStep,
          actorName,
          notes: req.body?.notes ? String(req.body.notes) : undefined,
          profile,
          baseUrl: resolveRequestBaseUrl(req),
        });
      } catch (notifErr) {
        console.error('Approval workflow notification error:', notifErr);
      }

      return res.status(200).json({ workflow });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Approval workflow step failed.';
      return res.status(400).json({ error: msg });
    }
  });

  app.delete('/api/admin/approval-workflows/:id', requireAdminAccess, async (req, res, next) => {
    try {
      const deleted = await deleteApprovalWorkflowDb(String(req.params.id));
      if (!deleted) {
        return res.status(404).json({ error: 'Approval workflow record not found.' });
      }
      return res.status(200).json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/admin/students/:uid', requireAdminCode, async (req, res, next) => {
    try {
      const uid = String(req.params.uid);
      const deleted = await deleteStudentDb(uid);
      if (!deleted) {
        return res.status(404).json({ error: 'Student account not found.' });
      }
      await pruneApprovalWorkflowsForUserDb(uid).catch(() => {});
      return res.status(200).json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/admin/students/:uid', requireAdminCode, async (req, res, next) => {
    try {
      const uid = String(req.params.uid);
      const { name, email, phone, whatsapp, telegram, school, roleTitle, approvalStatus, password } =
        req.body || {};

      let passwordHash: string | undefined;
      if (password && String(password).trim()) {
        if (String(password).trim().length < 6) {
          return res.status(400).json({ error: 'New password must be at least 6 characters.' });
        }
        passwordHash = await bcrypt.hash(String(password).trim(), SALT_ROUNDS);
      }

      const rawStatus = approvalStatus ? String(approvalStatus).trim().toUpperCase() : undefined;
      const validStatus =
        rawStatus === 'APPROVED' || rawStatus === 'REJECTED' || rawStatus === 'PENDING'
          ? rawStatus
          : undefined;

      const existingBefore = await findDbUserByUid(uid);
      const student = await updateStudentProfileByAdminDb({
        uid,
        name: name !== undefined ? String(name) : undefined,
        email: email !== undefined ? String(email) : undefined,
        phone: phone !== undefined ? (String(phone).trim() || null) : undefined,
        whatsapp: whatsapp !== undefined ? (String(whatsapp).trim() || null) : undefined,
        telegram: telegram !== undefined ? (String(telegram).trim() || null) : undefined,
        school: school !== undefined ? String(school) : undefined,
        roleTitle: roleTitle !== undefined ? String(roleTitle) : undefined,
        approvalStatus: validStatus,
        passwordHash,
      });

      if (validStatus && existingBefore && existingBefore.approvalStatus !== validStatus) {
        try {
          const profile = await getLearnerSocialProfileDb(student.id);
          await notifyStudentApprovalChange({
            student: { id: student.id, name: student.name, email: student.email, phone: student.phone },
            profile,
            status: student.approvalStatus,
            baseUrl: resolveRequestBaseUrl(req),
          });
        } catch (notifErr) {
          console.error('Student update approval notification error:', notifErr);
        }
      }

      return res.status(200).json({ student });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/students/:uid/enroll', requireAdminAccess, async (req, res, next) => {
    try {
      const uid = String(req.params.uid);
      const courseId = String(req.body?.courseId || '').trim();
      if (!courseId) {
        return res.status(400).json({ error: 'courseId is required to grant course access.' });
      }
      const outcome = await adminGrantCourseAccessDb({ userUid: uid, courseId });
      try {
        const [student, profile, course] = await Promise.all([
          findDbUserByUid(uid),
          getLearnerSocialProfileDb(uid),
          getCourseWithModulesDb(courseId),
        ]);
        if (student && course) {
          await notifyStudentCourseGranted({
            student,
            profile,
            courseTitle: course.title,
            baseUrl: resolveRequestBaseUrl(req),
          });
        }
      } catch (notifErr) {
        console.error('Course grant notification error:', notifErr);
      }
      return res.status(200).json(outcome);
    } catch (err) {
      next(err);
    }
  });

  app.delete(
    '/api/admin/students/:uid/enrollments/:courseId',
    requireAdminCode,
    async (req, res, next) => {
      try {
        const uid = String(req.params.uid);
        const courseId = String(req.params.courseId);
        const removed = await adminRevokeCourseAccessDb({ userUid: uid, courseId });
        if (!removed) {
          return res.status(404).json({ error: 'Student enrollment record not found.' });
        }
        return res.status(200).json({ revoked: true });
      } catch (err) {
        next(err);
      }
    }
  );

  app.get('/api/admin/payments', requireAdminCode, async (_req, res, next) => {
    try {
      const payments = await listTransactionsForAdminDb();
      return res.status(200).json({ payments });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/payments/:id/review', requireAdminCode, async (req, res, next) => {
    try {
      const rawAction = String(req.body.action || 'APPROVE').trim().toUpperCase();
      const action = rawAction === 'REJECT' ? 'REJECT' : 'APPROVE';
      const transaction = await reviewTransactionDb({
        transactionId: String(req.params.id),
        action,
      });

      try {
        const [student, profile, course] = await Promise.all([
          findDbUserByUid(transaction.userUid),
          getLearnerSocialProfileDb(transaction.userUid),
          getCourseWithModulesDb(transaction.courseId),
        ]);
        if (student) {
          await notifyPaymentReviewed({
            student,
            profile,
            courseTitle: course?.title || transaction.courseId,
            amount: transaction.amount,
            currency: transaction.currency,
            paymentMethod: transaction.paymentMethod,
            providerRef: transaction.providerRef,
            action,
          });
        }
      } catch (notifErr) {
        console.error('Payment review notification error:', notifErr);
      }

      return res.status(200).json({ transaction });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/admin/enrollments/pending', requireAdminAccess, async (_req, res, next) => {
    try {
      const enrollments = await listPendingEnrollmentsForAdminDb();
      return res.status(200).json({ enrollments });
    } catch (err) {
      next(err);
    }
  });

  const handleEnrollmentReviewRoute = async (
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    try {
      const enrollmentId = String(req.params.id || req.body?.enrollmentId || '').trim();
      if (!enrollmentId) {
        return res.status(400).json({ error: 'enrollmentId is required' });
      }
      const rawAction = String(req.body?.action || 'APPROVE').trim().toUpperCase();
      const action = rawAction === 'REJECT' ? 'REJECT' : 'APPROVE';
      const notes = req.body?.notes ? String(req.body.notes).trim() : undefined;

      const enrollment = await reviewEnrollmentDb({
        enrollmentId,
        action,
      });

      await syncTargetApprovalWorkflowDb({
        requestType: 'COURSE_ENROLLMENT',
        targetId: enrollment.courseId,
        decision: action,
        actorName: PRIMARY_ADMIN_EMAIL,
        actorEmail: PRIMARY_ADMIN_EMAIL,
      }).catch(() => {});

      let notificationsSentCount = 0;
      let emailDelivered = false;
      try {
        const [student, profile, course] = await Promise.all([
          findDbUserByUid(enrollment.userUid),
          getLearnerSocialProfileDb(enrollment.userUid),
          getCourseWithModulesDb(enrollment.courseId),
        ]);
        if (student) {
          const dispatched = await notifyEnrollmentApprovalDecision({
            student,
            profile,
            courseTitle: course?.title || enrollment.courseId,
            action,
            notes,
            baseUrl: resolveRequestBaseUrl(req),
          });
          notificationsSentCount = dispatched.length;
          emailDelivered = dispatched.some(
            (n) => n.recipientRole === 'STUDENT' && n.channel === 'EMAIL' && n.deliveryStatus === 'SENT'
          );
        }
      } catch (notifErr) {
        console.error('Enrollment review notification error:', notifErr);
      }

      return res.status(200).json({
        enrollment,
        notificationsSentCount,
        emailDelivered,
      });
    } catch (err) {
      next(err);
    }
  };

  app.post('/api/admin/enrollments/:id/review', requireAdminAccess, handleEnrollmentReviewRoute);
  app.post('/api/admin/approve-enrollment', requireAdminAccess, handleEnrollmentReviewRoute);

  app.post('/api/admin/courses/:id/test-cases', requireAdminCode, async (req, res, next) => {
    try {
      const { moduleId, testCases } = req.body;
      if (!Array.isArray(testCases) || testCases.length === 0) {
        return res.status(400).json({ error: 'testCases must be a non-empty array' });
      }
      const result = await setModuleTestCasesDb({
        courseId: String(req.params.id),
        moduleId: moduleId || 'general',
        testCases: testCases as TestCaseItem[],
      });
      return res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/courses/convert-source', requireAdminCode, async (req, res, next) => {
    try {
      const {
        courseTitle,
        description,
        programmingLanguage,
        sourceType,
        sourceUrl,
        sourceText,
        chapters,
        priceETB,
        priceUSD,
        certFeeETB,
        certFeeUSD,
        toolIds,
        isPublished,
      } = req.body;

      const resolvedTitle = String(courseTitle || '').trim();
      if (!resolvedTitle) {
        return res.status(400).json({ error: 'courseTitle is required.' });
      }

      const normType = normalizeResourceType(sourceType || 'BOOK');
      const lang = String(programmingLanguage || 'Any Programming Language').trim();
      const courseId = `course_${crypto.randomBytes(5).toString('hex')}`;
      const builtModules = buildModulesFromSource({
        courseId,
        sourceType: normType,
        sourceTitle: resolvedTitle,
        sourceUrl,
        sourceText,
        chapters,
        programmingLanguage: lang,
      });

      const allTools = await listExternalToolsDb({});
      const linkedSet = new Set(Array.isArray(toolIds) ? toolIds.map(String) : []);
      for (const tool of allTools) {
        if (tool.requiredForCourses) linkedSet.add(tool.id);
      }

      const createdCourse = await createCourseWithModulesDb({
        id: courseId,
        title: resolvedTitle,
        description: String(
          description || `Converted ${normType.toLowerCase()} course: ${resolvedTitle}`
        ).trim(),
        thumbnail: null,
        programmingLanguage: lang,
        priceETB: parseNonNegativeMoney(priceETB ?? 0, 'priceETB'),
        priceUSD: parseNonNegativeMoney(priceUSD ?? 0, 'priceUSD'),
        certFeeETB: parseNonNegativeMoney(certFeeETB ?? 150, 'certFeeETB'),
        certFeeUSD: parseNonNegativeMoney(certFeeUSD ?? 3, 'certFeeUSD'),
        isPublished: isPublished !== undefined ? Boolean(isPublished) : true,
        modules: builtModules,
        linkedToolIds: Array.from(linkedSet),
        resourceRecord: {
          id: `res_${crypto.randomBytes(4).toString('hex')}`,
          title: resolvedTitle,
          resourceType: normType,
          language: lang,
          url: isValidHttpUrl(sourceUrl) ? String(sourceUrl).trim() : null,
          convertedCourseId: courseId,
          moduleCount: builtModules.length,
          addedBy: PRIMARY_ADMIN_EMAIL,
        },
      });

      return res.status(201).json({
        message: `Converted ${normType} into "${createdCourse.title}" (${createdCourse.modules.length} modules).`,
        course: createdCourse,
        linkedToolIds: Array.from(linkedSet),
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/resources', requireAdminCode, async (req, res, next) => {
    try {
      const { title, resourceType, language, url, summary, tags } = req.body;
      if (!title) {
        return res.status(400).json({ error: 'Resource title is required.' });
      }
      if (url && !isValidHttpUrl(url)) {
        return res.status(400).json({ error: 'Resource url must start with http:// or https://.' });
      }
      const resource = await createResourceDb({ title, resourceType, language, url, summary, tags });
      return res.status(201).json({ resource });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/external-tools', requireAdminCode, async (req, res, next) => {
    try {
      const { name, category, url, description, requiredForCourses, courseId } = req.body;
      if (!name || !url) {
        return res.status(400).json({ error: 'Tool name and url are required.' });
      }
      if (!isValidHttpUrl(url)) {
        return res.status(400).json({ error: 'Tool url must be a valid http:// or https:// URL.' });
      }
      const tool = await createExternalToolDb({
        name,
        category,
        url,
        description,
        requiredForCourses,
        courseId,
      });
      return res.status(201).json({ tool });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/admin/external-tools/:id', requireAdminCode, async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const removed = await deleteExternalToolDb(id);
      if (!removed) {
        return res.status(404).json({ error: 'External tool not found.' });
      }
      return res.status(200).json({ deleted: true, id });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/instructors', requireAdminCode, async (req, res, next) => {
    try {
      const { name, email, phone, whatsapp, telegram, specialties, socialLinks } = req.body;
      if (!name) {
        return res.status(400).json({ error: 'Instructor name is required.' });
      }

      const instructor = await createInstructorDb({
        name: String(name).trim(),
        email: email ? String(email).trim().toLowerCase() : null,
        phone: phone ? String(phone).trim() : null,
        whatsapp: whatsapp ? String(whatsapp).trim() : null,
        telegram: telegram ? String(telegram).trim() : null,
        specialties: Array.isArray(specialties)
          ? specialties.map((s) => String(s).trim()).filter(Boolean)
          : String(specialties || 'Skills, Knowledge & Positive Mindset')
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
        socialLinks: normalizeSocialLinks(socialLinks),
      });

      return res.status(201).json({ instructor });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/admin/submissions', requireAdminCode, async (_req, res, next) => {
    try {
      const submissions = await listAllSubmissionsDb();
      return res.status(200).json({ submissions });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/admin/analytics', requireAdminCode, async (_req, res, next) => {
    try {
      const analytics = await getAdminAnalyticsDb();
      return res.status(200).json(analytics);
    } catch (err) {
      next(err);
    }
  });

  // --- Notifications (Email / WhatsApp / Telegram) for Students & Admin ---
  app.get('/api/notifications', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const items = await listNotificationsForUser(req.user!.id);
      return res.status(200).json({ notifications: items });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/notifications/:id/read', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const updated = await markStudentNotificationRead(String(req.params.id), req.user!.id);
      if (!updated) {
        return res.status(404).json({ error: 'Notification not found.' });
      }
      return res.status(200).json({ notification: updated });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/admin/notifications', requireAdminCode, async (req, res, next) => {
    try {
      const [items, config] = await Promise.all([
        listNotificationsForAdmin({
          channel: req.query.channel ? String(req.query.channel) : undefined,
          recipientRole: req.query.recipientRole ? String(req.query.recipientRole) : undefined,
        }),
        getMaskedNotificationConfig(),
      ]);
      return res.status(200).json({ notifications: items, config });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/admin/notifications/settings', requireAdminCode, async (req, res, next) => {
    try {
      const config = await updateNotificationConfig(req.body || {});
      return res.status(200).json({ config });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/notifications/test', requireAdminCode, async (req, res, next) => {
    try {
      const { channel, targetAddress, customMessage } = req.body || {};
      const sent = await sendTestNotification({
        channel,
        targetAddress,
        customMessage,
        baseUrl: resolveRequestBaseUrl(req),
      });
      return res.status(200).json({ sent, count: sent.length });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/notifications/verify-gateway', requireAdminCode, async (_req, res, next) => {
    try {
      const status = await verifyNotificationGatewayConnection();
      return res.status(200).json(status);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/notifications/flush', requireAdminAccess, async (_req, res, next) => {
    try {
      const result = await flushQueuedEmails(60);
      return res.status(200).json({
        ...result,
        processed: result.attempted,
        remaining: result.stillQueued,
        reason:
          result.attempted === 0 && result.stillQueued > 0
            ? 'Configure SMTP, Brevo, Resend, Webhook, or Sandbox Relay to send queued emails.'
            : undefined,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/notifications/:id/resend', requireAdminAccess, async (req, res, next) => {
    try {
      const notification = await resendNotificationById(String(req.params.id));
      return res.status(200).json({ notification });
    } catch (err) {
      next(err);
    }
  });

  // --- End-to-End Two-Way Communication (Student <-> Admin & Cohort Broadcasts) ---
  app.post('/api/communications/message', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const subject = String(req.body?.subject || '').trim();
      const message = String(req.body?.message || '').trim();
      const courseId = req.body?.courseId ? String(req.body.courseId).trim() : '';

      if (!message) {
        return res.status(400).json({ error: 'Message body is required.' });
      }

      const [studentUser, studentProfile, course] = await Promise.all([
        findDbUserByUid(req.user!.id),
        getLearnerSocialProfileDb(req.user!.id),
        courseId ? getCourseWithModulesDb(courseId) : Promise.resolve(null),
      ]);

      if (!studentUser) {
        return res.status(404).json({ error: 'User account not found.' });
      }

      const dispatched = await sendStudentMessageToAdmin({
        student: studentUser,
        profile: studentProfile,
        subject: subject || 'Student Question / Support Request',
        message,
        courseTitle: course?.title || null,
        baseUrl: resolveRequestBaseUrl(req),
      });

      return res.status(201).json({
        sent: true,
        adminDispatchedCount: dispatched.adminRecords.length,
        receipt: dispatched.studentReceipt,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/communications/send', requireAdminAccess, async (req, res, next) => {
    try {
      const targetType = String(req.body?.targetType || 'STUDENT').trim().toUpperCase();
      const studentId = req.body?.studentId ? String(req.body.studentId).trim() : '';
      const courseId = req.body?.courseId ? String(req.body.courseId).trim() : '';
      const customEmail = req.body?.customEmail ? String(req.body.customEmail).trim() : '';
      const subject = String(req.body?.subject || '').trim();
      const message = String(req.body?.message || '').trim();
      const rawChannels = Array.isArray(req.body?.channels) ? req.body.channels : undefined;
      const validSet = new Set(['EMAIL', 'WHATSAPP', 'TELEGRAM']);
      const channels = rawChannels
        ? rawChannels
            .map((c: unknown) => String(c).trim().toUpperCase())
            .filter((c: string): c is 'EMAIL' | 'WHATSAPP' | 'TELEGRAM' => validSet.has(c))
        : undefined;

      if (!subject || !message) {
        return res.status(400).json({ error: 'Subject and message are required.' });
      }

      const allStudents = await listStudentsForAdminDb();
      let selectedStudents = allStudents;
      let courseTitle: string | null = null;

      if (targetType === 'STUDENT') {
        if (!studentId) {
          return res.status(400).json({ error: 'Please select a student recipient.' });
        }
        selectedStudents = allStudents.filter((s) => s.id === studentId);
      } else if (targetType === 'COURSE') {
        if (!courseId) {
          return res.status(400).json({ error: 'Please select a course cohort.' });
        }
        const courseObj = await getCourseWithModulesDb(courseId);
        courseTitle = courseObj?.title || null;
        selectedStudents = allStudents.filter((s) =>
          (s.enrollments || []).some((e) => e.courseId === courseId && e.paymentStatus === 'COMPLETED')
        );
      } else if (targetType === 'ALL_APPROVED') {
        selectedStudents = allStudents.filter((s) => s.approvalStatus === 'APPROVED');
      } else if (targetType === 'ALL_PENDING') {
        selectedStudents = allStudents.filter((s) => s.approvalStatus === 'PENDING');
      } else if (targetType === 'CUSTOM') {
        selectedStudents = [];
        if (!customEmail || !customEmail.includes('@')) {
          return res.status(400).json({ error: 'Valid custom recipient email is required.' });
        }
      }

      if (selectedStudents.length === 0 && targetType !== 'CUSTOM') {
        return res.status(400).json({ error: 'No matching recipients found for the selected target.' });
      }

      const recipientsWithProfiles = await Promise.all(
        selectedStudents.slice(0, 100).map(async (stu) => {
          const profile = await getLearnerSocialProfileDb(stu.id).catch(() => null);
          return {
            student: {
              id: stu.id,
              name: stu.name,
              email: stu.email,
              phone: stu.phone,
            },
            profile,
          };
        })
      );

      const result = await sendDirectAdminCommunication({
        recipients: recipientsWithProfiles,
        customEmail: targetType === 'CUSTOM' ? customEmail : undefined,
        subject,
        message,
        channels,
        courseTitle,
        baseUrl: resolveRequestBaseUrl(req),
      });

      return res.status(200).json({
        recipientsCount:
          targetType === 'CUSTOM' ? 1 : recipientsWithProfiles.length,
        dispatchedCount: result.dispatchedCount,
        sentEmailsCount: result.sentEmailsCount,
        records: result.records,
      });
    } catch (err) {
      next(err);
    }
  });

  // --- AI-Era Intelligent LMS (Admin-Only Studio, Authoring & Intelligence) ---
  app.post(
    '/api/ai/personalized-path',
    requireAdminAccess,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const result = await generatePersonalizedLearningPath({
          userId: String(req.body?.userId || req.user?.id || 'admin'),
          courseId: req.body?.courseId ? String(req.body.courseId) : undefined,
          goal: req.body?.goal ? String(req.body.goal) : undefined,
          pace: req.body?.pace ? String(req.body.pace) : undefined,
        });
        return res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    '/api/ai/recommendations',
    requireAdminAccess,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const result = await getIntelligentRecommendations(
          String(req.query.userId || req.user?.id || 'admin')
        );
        return res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post('/api/ai/tutor/chat', requireAdminAccess, async (req: AuthenticatedRequest, res, next) => {
    try {
      const result = await runIntelligentTutorChat({
        userId: String(req.body?.userId || req.user?.id || 'admin'),
        userName: req.user?.name || 'Academy Admin',
        userEmail: req.user?.email || PRIMARY_ADMIN_EMAIL,
        courseId: req.body?.courseId ? String(req.body.courseId) : undefined,
        moduleId: req.body?.moduleId ? String(req.body.moduleId) : undefined,
        message: String(req.body?.message || ''),
        history: Array.isArray(req.body?.history) ? req.body.history : [],
      });
      return res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/ai/targeted-feedback',
    requireAdminAccess,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const result = await generateTargetedLearnerFeedback({
          userId: String(req.body?.userId || req.user?.id || 'admin'),
          courseId: String(req.body?.courseId || 'general'),
          moduleId: req.body?.moduleId ? String(req.body.moduleId) : undefined,
          code: req.body?.code ? String(req.body.code) : undefined,
          evaluation: req.body?.evaluation || null,
          question: req.body?.question ? String(req.body.question) : undefined,
        });
        return res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post('/api/ai/generate-quiz', requireAdminCode, async (req, res, next) => {
    try {
      const result = await generateQuizForCourseModule({
        courseId: String(req.body?.courseId || ''),
        moduleId: req.body?.moduleId ? String(req.body.moduleId) : undefined,
        topicText: req.body?.topicText ? String(req.body.topicText) : undefined,
        saveToModule: req.body?.saveToModule !== false,
      });
      return res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/courses/ai-author', requireAdminCode, async (req, res, next) => {
    try {
      const outcome = await authorCourseFromSource(req.body || {});
      return res.status(201).json(outcome);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/courses/:id/curriculum-audit', requireAdminCode, async (req, res, next) => {
    try {
      const audit = await auditCourseCurriculum(String(req.params.id));
      return res.status(200).json(audit);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/admin/intelligence', requireAdminCode, async (_req, res, next) => {
    try {
      const data = await computePredictiveAndSkillGapIntelligenceDb();
      return res.status(200).json(data);
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/admin/governance/policy', requireAdminCode, async (req, res, next) => {
    try {
      const aiPolicy = await updateAiPolicyConfig(req.body || {});
      return res.status(200).json({ aiPolicy });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/governance/ai-logs/:id/review', requireAdminCode, async (req, res, next) => {
    try {
      const status =
        String(req.body?.status || '').toUpperCase() === 'OVERRIDDEN'
          ? 'OVERRIDDEN'
          : 'APPROVED_BY_HUMAN';
      const log = await reviewAiGovernanceLogDb({
        id: String(req.params.id),
        status,
        reviewedBy: req.body?.reviewedBy ? String(req.body.reviewedBy) : PRIMARY_ADMIN_EMAIL,
      });
      return res.status(200).json({ log });
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/admin/intelligence/intervene/:uid',
    requireAdminCode,
    async (req, res, next) => {
      try {
        const uid = String(req.params.uid);
        const [student, profile, intelligence] = await Promise.all([
          findDbUserByUid(uid),
          getLearnerSocialProfileDb(uid),
          computePredictiveAndSkillGapIntelligenceDb(),
        ]);
        if (!student) {
          return res.status(404).json({ error: 'Student account not found.' });
        }
        const risk = intelligence.predictiveAtRisk.find((r) => r.userId === uid);
        const sent = await sendLearnerInterventionAlert({
          student,
          profile,
          riskLevel: risk?.riskLevel || 'WATCH',
          reasons: risk?.reasons || ['Proactive instructor outreach'],
          recommendedIntervention:
            risk?.recommendedIntervention ||
            'Review module fundamentals and use the 24/7 AI Tutor for guided practice.',
          customNote: req.body?.customNote ? String(req.body.customNote) : undefined,
        });
        return res.status(200).json({ sent, count: sent.length });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post('/api/xapi/statements', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { verb, objectType, objectId, objectName, resultScore, resultSuccess, resultCompletion } =
        req.body || {};
      if (!objectId || !objectName) {
        return res.status(400).json({ error: 'objectId and objectName are required for xAPI.' });
      }
      const statement = await recordXapiStatementDb({
        actorUid: req.user!.id,
        actorName: req.user!.name,
        actorEmail: req.user!.email,
        verb: String(verb || 'interacted'),
        objectType: objectType ? String(objectType) : 'Activity',
        objectId: String(objectId),
        objectName: String(objectName),
        resultScore: resultScore !== undefined && resultScore !== null ? Number(resultScore) : null,
        resultSuccess: resultSuccess !== undefined ? Boolean(resultSuccess) : null,
        resultCompletion: resultCompletion !== undefined ? Boolean(resultCompletion) : null,
      });
      return res.status(201).json({ statement });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/xapi/statements', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const adminHeader = req.headers['x-admin-code'];
      const isAdmin = req.user!.role === 'ADMIN' || Boolean(adminHeader);
      const statements = await listXapiStatementsDb({
        userUid: isAdmin ? undefined : req.user!.id,
        limit: Number(req.query.limit) || 60,
      });
      return res.status(200).json({ statements });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/lti/launch', requireAdminAccess, async (req: AuthenticatedRequest, res, next) => {
    try {
      const toolId = String(req.body?.toolId || '').trim();
      const tools = await listExternalToolsDb({});
      const tool = tools.find((t) => t.id === toolId);
      if (!tool) {
        return res.status(404).json({ error: 'External tool not found for LTI launch.' });
      }
      const actorUid = req.user?.uid || 'admin';
      const actorName = req.user?.name || 'Academy Admin';
      const actorEmail = req.user?.email || PRIMARY_ADMIN_EMAIL;
      const launch = buildLtiLaunchPayload({
        tool,
        user: {
          uid: actorUid,
          name: actorName,
          email: actorEmail,
          role: 'ADMIN',
        },
        courseId: req.body?.courseId ? String(req.body.courseId) : null,
      });

      await recordXapiStatementDb({
        actorUid,
        actorName,
        actorEmail,
        verb: 'launched',
        objectType: 'LtiTool',
        objectId: tool.id,
        objectName: tool.name,
        contextExtensions: { ltiVersion: '1.3', courseId: req.body?.courseId || null },
      });

      return res.status(200).json(launch);
    } catch (err) {
      next(err);
    }
  });

  app.get(
    '/api/admin/interoperability/hris-sync',
    requireAdminCode,
    async (_req, res, next) => {
      try {
        const payload = await exportHrisLearnerSyncDb();
        return res.status(200).json(payload);
      } catch (err) {
        next(err);
      }
    }
  );

  // --- Next-Wave Agentic, XR, Cognitive Load, ULR & MCP Ecosystem (Moved Under Admin Access, Credentials Remain Student-Collectible) ---
  app.post(
    '/api/agentic/mcp-orchestrate',
    requireAdminAccess,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const result = await runMcpMultiAgentOrchestration({
          userUid: String(req.body?.userId || req.user?.id || 'admin'),
          goal: String(req.body?.goal || ''),
          courseId: req.body?.courseId ? String(req.body.courseId) : null,
          contextNote: req.body?.contextNote ? String(req.body.contextNote) : undefined,
        });
        return res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/agentic/self-govern-curriculum',
    requireAdminAccess,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const courseId = String(req.body?.courseId || '').trim();
        if (!courseId) {
          return res.status(400).json({ error: 'courseId is required.' });
        }
        const result = await runSelfGoverningCurriculumSequencing({
          userUid: String(req.body?.userId || req.user?.id || 'admin'),
          courseId,
        });
        return res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  app.get('/api/agentic/runs', requireAdminAccess, async (_req: AuthenticatedRequest, res, next) => {
    try {
      const runs = await listMcpAgentRunsDb(undefined, 25);
      return res.status(200).json({ runs });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/agentic/workflow', requireAdminAccess, async (req, res, next) => {
    try {
      const result = await runAutonomousWorkflowOrchestration({
        goal: req.body?.goal ? String(req.body.goal) : undefined,
        dispatchAlerts: Boolean(req.body?.dispatchAlerts),
      });
      return res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/courses/multimodal-transform', requireAdminAccess, async (req, res, next) => {
    try {
      const result = await transformSourceMultimodal({
        title: req.body?.title ? String(req.body.title) : undefined,
        sourceText: String(req.body?.sourceText || ''),
        programmingLanguage: req.body?.programmingLanguage
          ? String(req.body.programmingLanguage)
          : undefined,
        twinPreset: req.body?.twinPreset,
        createCourse: Boolean(req.body?.createCourse),
      });
      return res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/cognitive-state', requireAdminAccess, async (req: AuthenticatedRequest, res, next) => {
    try {
      const snapshot = await recordCognitiveStateDb({
        userUid: String(req.body?.userId || req.user?.id || 'admin'),
        courseId: req.body?.courseId ? String(req.body.courseId) : null,
        moduleId: req.body?.moduleId ? String(req.body.moduleId) : null,
        emotionState: String(req.body?.emotionState || 'FOCUSED'),
        cognitiveLoad: Number(req.body?.cognitiveLoad ?? 45),
        focusLevel: Number(req.body?.focusLevel ?? 75),
        selfReportedNote: req.body?.selfReportedNote ? String(req.body.selfReportedNote) : undefined,
      });
      return res.status(201).json({ snapshot });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/cognitive-state', requireAdminAccess, async (req: AuthenticatedRequest, res, next) => {
    try {
      const history = await getUserCognitiveHistoryDb(
        String(req.query.userId || req.user?.id || 'admin'),
        req.query.courseId ? String(req.query.courseId) : undefined
      );
      return res.status(200).json({ history, latest: history[0] || null });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/admin/cognitive-analytics', requireAdminAccess, async (_req, res, next) => {
    try {
      const analytics = await getAdminCognitiveAnalyticsDb();
      return res.status(200).json(analytics);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/credentials/issue', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      if (
        req.user!.role !== 'ADMIN' &&
        !hasValidAdminCode(req) &&
        req.user!.approvalStatus !== 'APPROVED'
      ) {
        return res.status(403).json({
          error: `Admin approval required before issuing course credentials (status: ${req.user!.approvalStatus}).`,
        });
      }
      const courseId = req.body?.courseId ? String(req.body.courseId) : null;
      let title = String(req.body?.title || '').trim();
      let scoreEarned = Number(req.body?.scoreEarned ?? 0);
      let skills: string[] = Array.isArray(req.body?.skills) ? req.body.skills.map(String) : [];

      if (courseId) {
        const course = await getCourseWithModulesDb(courseId);
        if (!course) {
          return res.status(404).json({ error: 'Course not found.' });
        }
        const required = await getCourseMinPassScoreDb(courseId);
        const scoreInfo = await getUserCourseScoreDb(req.user!.id, courseId);
        if (scoreInfo.bestScore < required && req.user!.role !== 'ADMIN') {
          return res.status(403).json({
            error: `Micro-credential requires at least ${required}% score on "${course.title}" (your best: ${scoreInfo.bestScore}%).`,
          });
        }
        title = title || `${course.title} — Verified Micro-Credential`;
        scoreEarned = Math.max(scoreEarned, scoreInfo.bestScore);
        if (skills.length === 0) {
          skills = [course.programmingLanguage, 'Applied Implementation'];
        }
      }

      if (!title) {
        return res.status(400).json({ error: 'Credential title or courseId is required.' });
      }

      const credential = await issueVerifiableCredentialDb({
        userUid: req.user!.id,
        courseId,
        credentialType: req.body?.credentialType || 'MICRO_CREDENTIAL',
        title,
        skills,
        scoreEarned,
      });

      try {
        const [student, profile] = await Promise.all([
          findDbUserByUid(req.user!.id),
          getLearnerSocialProfileDb(req.user!.id),
        ]);
        if (student) {
          await notifyCertificateIssued({
            student,
            profile,
            courseTitle: title,
            certificateLabel: 'Verified Course Credential',
            credentialCode: credential.credentialCode,
            baseUrl: resolveRequestBaseUrl(req),
          });
        }
      } catch (notifErr) {
        console.error('Credential email notification error:', notifErr);
      }

      return res.status(201).json({ credential });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/credentials/my', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const credentials = await listUserCredentialsDb(req.user!.id);
      return res.status(200).json({ credentials });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/credentials/verify/:code', async (req, res, next) => {
    try {
      const result = await verifyCredentialPublicDb(String(req.params.code));
      if (!result.found) {
        return res.status(404).json(result);
      }
      return res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/admin/credentials', requireAdminAccess, async (_req, res, next) => {
    try {
      const credentials = await listAllCredentialsAdminDb();
      return res.status(200).json({ credentials });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/credentials/:id/revoke', requireAdminAccess, async (req, res, next) => {
    try {
      const credential = await revokeCredentialDb(String(req.params.id));
      return res.status(200).json({ credential });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/ulr', requireAdminAccess, async (req: AuthenticatedRequest, res, next) => {
    try {
      const record = await recordUnifiedLearningDb({
        userUid: String(req.body?.userId || req.user?.id || 'admin'),
        sphere: req.body?.sphere || 'INFORMAL',
        activityType: String(req.body?.activityType || 'SELF_DIRECTED_PROJECT'),
        title: String(req.body?.title || ''),
        provider: req.body?.provider ? String(req.body.provider) : 'External / Workplace',
        skillsTags: Array.isArray(req.body?.skillsTags)
          ? req.body.skillsTags.map(String)
          : String(req.body?.skillsTags || '')
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
        durationMins: Number(req.body?.durationMins ?? 30),
        score: req.body?.score !== undefined && req.body?.score !== null ? Number(req.body.score) : null,
      });
      return res.status(201).json({ record });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/ulr/my', requireAdminAccess, async (req: AuthenticatedRequest, res, next) => {
    try {
      const ulr = await getUserUnifiedRecordDb(String(req.query.userId || req.user?.id || 'admin'));
      return res.status(200).json(ulr);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/xr/sessions/log', requireAdminAccess, async (req: AuthenticatedRequest, res, next) => {
    try {
      const actorUid = String(req.body?.userId || req.user?.id || 'admin');
      const actorName = req.user?.name || 'Academy Admin';
      const actorEmail = req.user?.email || PRIMARY_ADMIN_EMAIL;
      const preset = String(req.body?.twinPreset || 'robotics');
      const inspectedCount = Math.max(1, Number(req.body?.inspectedPartsCount || 1));
      const durationMins = Math.max(1, Number(req.body?.durationMins || 5));
      const title = String(req.body?.title || `3D/XR Digital Twin Lab (${preset.toUpperCase()})`);
      const courseId = req.body?.courseId ? String(req.body.courseId) : null;

      const [statement, ulrRecord] = await Promise.all([
        recordXapiStatementDb({
          actorUid,
          actorName,
          actorEmail,
          verb: 'experienced',
          objectType: 'XRSimulation',
          objectId: `xr-twin/${preset}`,
          objectName: title,
          resultScore: Math.min(100, inspectedCount * 20),
          resultCompletion: true,
          resultSuccess: true,
          contextExtensions: { twinPreset: preset, inspectedCount, courseId, xrMode: Boolean(req.body?.webXrActive) },
        }),
        recordUnifiedLearningDb({
          userUid: actorUid,
          sphere: 'XR_SIMULATION',
          activityType: 'WEBGL_DIGITAL_TWIN',
          title,
          provider: 'Long life learning Academy XR Lab',
          skillsTags: ['3D Spatial Reasoning', 'Digital Twin Inspection', preset.toUpperCase()],
          durationMins,
          score: Math.min(100, inspectedCount * 20),
          metadata: { preset, inspectedCount, courseId },
        }),
      ]);

      return res.status(201).json({ statement, ulrRecord });
    } catch (err) {
      next(err);
    }
  });

  // Open MCP Server & Headless LMS API (Admin-Only RPC)
  app.get('/api/mcp/manifest', (_req, res) => {
    return res.status(200).json(getMcpServerManifest());
  });

  app.post('/api/mcp/rpc', requireAdminAccess, async (req, res, next) => {
    try {
      const rpcResult = await executeMcpJsonRpc(req.body || {});
      return res.status(200).json(rpcResult);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/admin/headless/clients', requireAdminCode, async (_req, res, next) => {
    try {
      const clients = await listHeadlessClientsPublic();
      return res.status(200).json({ clients });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/headless/clients', requireAdminCode, async (req, res, next) => {
    try {
      const created = await createHeadlessClientConfig({
        name: String(req.body?.name || ''),
        scopes: Array.isArray(req.body?.scopes) ? req.body.scopes : undefined,
      });
      return res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/admin/headless/clients/:id', requireAdminCode, async (req, res, next) => {
    try {
      const result = await revokeHeadlessClientConfig(String(req.params.id));
      return res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/headless/v1/courses', async (req, res, next) => {
    try {
      const rawKey = req.headers['x-headless-key'] ? String(req.headers['x-headless-key']) : '';
      const client = await verifyHeadlessApiKey(rawKey);
      if (!client) {
        return res.status(401).json({
          error: 'Valid active x-headless-key header required. Issue a key in Admin -> Intelligence.',
        });
      }
      const data = await listPublishedCoursesPaginated({
        limit: Math.min(Math.max(Number(req.query.limit) || 20, 1), 100),
        language: req.query.language ? String(req.query.language) : '',
        q: req.query.q ? String(req.query.q) : '',
      });
      return res.status(200).json({
        headlessClient: client.name,
        apiVersion: 'v1',
        totalReturned: data.courses.length,
        courses: data.courses.map((c) => ({
          id: c.id,
          title: c.title,
          description: c.description,
          programmingLanguage: c.programmingLanguage,
          deliveryMode: c.deliveryMode,
          modulesCount: c.modules.length,
          embedUrl: `/api/courses/${c.id}/deployed`,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/headless/v1/courses/:id', async (req, res, next) => {
    try {
      const rawKey = req.headers['x-headless-key'] ? String(req.headers['x-headless-key']) : '';
      const client = await verifyHeadlessApiKey(rawKey);
      if (!client) {
        return res.status(401).json({
          error: 'Valid active x-headless-key header required.',
        });
      }
      const course = await getCourseWithModulesDb(String(req.params.id));
      if (!course || !course.isPublished) {
        return res.status(404).json({ error: 'Published course not found.' });
      }
      return res.status(200).json({ headlessClient: client.name, apiVersion: 'v1', course });
    } catch (err) {
      next(err);
    }
  });

  // Unknown /api routes return JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  // Mount Vite in dev, or serve static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const errorObj = err as { statusCode?: number; message?: string; stack?: string };
    console.error(errorObj?.stack || err);
    const statusCode = errorObj?.statusCode || 500;
    res.status(statusCode).json({ error: errorObj?.message || 'Internal Server Error' });
  });

  ensureCourseMediaRootSync();
  const outboxTimer = setInterval(() => {
    flushQueuedEmails(25).catch(() => {});
  }, 60_000);

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Long life learning Academy running on http://0.0.0.0:${PORT}`);
    flushQueuedEmails(20).catch(() => {});
  });

  const gracefulShutdown = async (signal: string) => {
    console.log(`Received ${signal}. Closing HTTP server and database pool...`);
    clearInterval(outboxTimer);
    server.close(async () => {
      try {
        await pool.end();
      } catch (err) {
        console.error('Error closing SQL pool:', err);
      }
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'));
}

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Promise Rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
});

createApp().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
