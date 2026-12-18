import crypto from 'crypto';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';

export function createApiApp(): Express {
  const app = express();
  app.set('trust proxy', 1);

  // Normalize Netlify Function rewrite paths (`/.netlify/functions/api/...` -> `/api/...`)
  app.use((req: Request, _res: Response, next: NextFunction) => {
    const prefix = '/.netlify/functions/api';
    if (req.url === prefix || req.url.startsWith(`${prefix}/`) || req.url.startsWith(`${prefix}?`)) {
      const rest = req.url.slice(prefix.length);
      req.url = `/api${rest.startsWith('/') || rest.startsWith('?') ? rest : `/${rest}`}`;
    }
    next();
  });

  app.use(express.json({ limit: '50mb' }));

  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY || '',
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  // ---------------------------------------------------------------------------
  // Secure Server-Side Admin Auth (scrypt + HMAC-SHA256 Bearer tokens)
  // ---------------------------------------------------------------------------
  const ENV_ADMIN_PASSCODE = (process.env.ADMIN_PASSCODE || '').trim();
  const SESSION_SECRET =
    (process.env.ADMIN_SESSION_SECRET || '').trim() ||
    (ENV_ADMIN_PASSCODE
      ? crypto
          .createHash('sha256')
          .update(`slidemaker-session:${ENV_ADMIN_PASSCODE}:${process.env.SITE_ID || ''}`)
          .digest('hex')
      : crypto.randomBytes(32).toString('hex'));
  const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

  let claimedAdminCreds: { salt: string; hashHex: string } | null = null;
  const revokedTokenIds = new Set<string>();
  const failedLoginBuckets = new Map<string, { count: number; resetAt: number }>();

  function hashWithScrypt(passcode: string, saltHex: string): string {
    return crypto.scryptSync(passcode, saltHex, 64).toString('hex');
  }

  function sha256Buffer(value: string): Buffer {
    return crypto.createHash('sha256').update(value, 'utf8').digest();
  }

  function verifyAdminPasscode(candidate: string): boolean {
    if (typeof candidate !== 'string' || candidate.length < 1 || candidate.length > 128) {
      return false;
    }
    if (ENV_ADMIN_PASSCODE.length > 0) {
      return crypto.timingSafeEqual(sha256Buffer(candidate), sha256Buffer(ENV_ADMIN_PASSCODE));
    }
    if (claimedAdminCreds) {
      const derived = Buffer.from(hashWithScrypt(candidate, claimedAdminCreds.salt), 'hex');
      const stored = Buffer.from(claimedAdminCreds.hashHex, 'hex');
      if (derived.length !== stored.length) return false;
      return crypto.timingSafeEqual(derived, stored);
    }
    return false;
  }

  function signAdminToken(): { token: string; expiresAt: string } {
    const now = Date.now();
    const exp = now + SESSION_TTL_MS;
    const payload = {
      role: 'admin',
      jti: crypto.randomBytes(12).toString('hex'),
      iat: now,
      exp,
    };
    const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(payloadB64)
      .digest('base64url');
    return {
      token: `${payloadB64}.${sig}`,
      expiresAt: new Date(exp).toISOString(),
    };
  }

  function verifyAdminToken(req: Request): { jti: string; exp: number } | null {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice('Bearer '.length).trim();
    const parts = token.split('.');
    if (parts.length !== 2) return null;

    const [payloadB64, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(payloadB64)
      .digest('base64url');

    const sigBuf = Buffer.from(sig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }

    try {
      const decoded = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
        role?: string;
        jti?: string;
        exp?: number;
      };
      if (decoded.role !== 'admin' || !decoded.jti || !decoded.exp) return null;
      if (Date.now() > decoded.exp) return null;
      if (revokedTokenIds.has(decoded.jti)) return null;
      return { jti: decoded.jti, exp: decoded.exp };
    } catch {
      return null;
    }
  }

  function getClientIp(req: Request): string {
    return (req.ip || req.socket?.remoteAddress || 'unknown').slice(0, 64);
  }

  function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
    const now = Date.now();
    const entry = failedLoginBuckets.get(ip);
    if (!entry || now > entry.resetAt) {
      return { allowed: true, retryAfterSec: 0 };
    }
    if (entry.count >= 6) {
      return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
    }
    return { allowed: true, retryAfterSec: 0 };
  }

  function recordFailedAttempt(ip: string) {
    const now = Date.now();
    const windowMs = 5 * 60 * 1000;
    const existing = failedLoginBuckets.get(ip);
    if (!existing || now > existing.resetAt) {
      failedLoginBuckets.set(ip, { count: 1, resetAt: now + windowMs });
    } else {
      existing.count += 1;
    }
  }

  function clearFailedAttempts(ip: string) {
    failedLoginBuckets.delete(ip);
  }

  function requireAdmin(req: Request, res: Response, next: NextFunction) {
    const session = verifyAdminToken(req);
    if (!session) {
      res.status(401).json({ error: 'Admin authentication required or session expired.' });
      return;
    }
    next();
  }

  // ---------------------------------------------------------------------------
  // Live Runtime Platform Config, Presets & Analytics
  // ---------------------------------------------------------------------------
  interface CustomSymbolPreset {
    id: string;
    label: string;
    previewLatex: string;
    insertLatex: string;
    title: string;
  }

  interface PlatformConfig {
    ocrEnabled: boolean;
    ocrModel: 'auto' | 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite';
    thinkingLevel: 'minimal' | 'low' | 'medium';
    maxImagesPerBatch: number;
    maxProblemsPerPage: number;
    defaultSplitMode: 'auto' | 'per-photo';
    defaultTemplateId: 'dark-board' | 'classic-chalkboard' | 'modern-academic';
    maintenanceMode: boolean;
    maintenanceMessage: string;
    announcementBanner: string;
    announcementTone: 'info' | 'warning' | 'success';
    pdfQuality: number;
    pdfPixelRatio: 1 | 1.5 | 2 | 3;
    allowGuestDemo: boolean;
    customSystemPromptNote: string;
    examReferences: string[];
    customSymbols: CustomSymbolPreset[];
    updatedAt: string;
  }

  interface OcrJobRecord {
    id: string;
    timestamp: string;
    imageCount: number;
    problemsExtracted: number;
    splitMode: 'auto' | 'per-photo';
    modelUsed: string;
    durationMs: number;
    status: 'success' | 'partial' | 'error';
    error?: string;
  }

  interface ServerAuditRecord {
    id: string;
    timestamp: string;
    action: string;
    summary: string;
  }

  const DEFAULT_EXAM_REFERENCES: string[] = [
    '[ঢা. বো. ২৩]',
    '[রা. বো. ২৩]',
    '[চ. বো. ২৩]',
    '[সি. বো. ২৩]',
    '[য. বো. ২৩]',
    '[কু. বো. ২৩]',
    '[ব. বো. ২৩]',
    '[দি. বো. ২৩]',
    "[BUET '22-23]",
    "[CKRUET '22-23]",
    "[DU '22-23]",
    "[SUST '21-22]",
  ];

  const DEFAULT_CUSTOM_SYMBOLS: CustomSymbolPreset[] = [
    {
      id: 'preset_integration_by_parts',
      label: 'Int. By Parts',
      previewLatex: '\\int u\\,dv',
      insertLatex: '\\int u\\,dv = uv - \\int v\\,du',
      title: 'Integration by Parts Formula',
    },
    {
      id: 'preset_quadratic_formula',
      label: 'Quadratic Root',
      previewLatex: 'x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}',
      insertLatex: 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}',
      title: 'Quadratic Equation Roots',
    },
    {
      id: 'preset_euler_identity',
      label: 'De Moivre',
      previewLatex: '(\\cos\\theta+i\\sin\\theta)^n',
      insertLatex: '(\\cos\\theta + i\\sin\\theta)^n = \\cos(n\\theta) + i\\sin(n\\theta)',
      title: "De Moivre's Theorem",
    },
    {
      id: 'preset_vector_cross',
      label: '3D Determinant',
      previewLatex: '\\vec{a}\\times\\vec{b}',
      insertLatex:
        '\\vec{a}\\times\\vec{b} = \\begin{vmatrix} \\hat{i} & \\hat{j} & \\hat{k} \\\\ a_1 & a_2 & a_3 \\\\ b_1 & b_2 & b_3 \\end{vmatrix}',
      title: '3D Vector Cross Product Determinant',
    },
  ];

  function createDefaultConfig(): PlatformConfig {
    return {
      ocrEnabled: true,
      ocrModel: 'auto',
      thinkingLevel: 'low',
      maxImagesPerBatch: 15,
      maxProblemsPerPage: 25,
      defaultSplitMode: 'auto',
      defaultTemplateId: 'dark-board',
      maintenanceMode: false,
      maintenanceMessage:
        'SLIDE MAKER AI extraction is temporarily paused for maintenance. Your saved slides and PDF exports remain available.',
      announcementBanner: '',
      announcementTone: 'info',
      pdfQuality: 0.96,
      pdfPixelRatio: 2,
      allowGuestDemo: true,
      customSystemPromptNote: '',
      examReferences: [...DEFAULT_EXAM_REFERENCES],
      customSymbols: DEFAULT_CUSTOM_SYMBOLS.map((s) => ({ ...s })),
      updatedAt: new Date().toISOString(),
    };
  }

  let platformConfig: PlatformConfig = createDefaultConfig();

  const serverStartedAt = Date.now();
  const recentOcrJobs: OcrJobRecord[] = [];
  const serverAuditLogs: ServerAuditRecord[] = [];
  const serverMetrics = {
    totalRequests: 0,
    successfulRequests: 0,
    failedRequests: 0,
    totalImagesProcessed: 0,
    totalProblemsExtracted: 0,
    totalDurationMs: 0,
    modelUsage: {} as Record<string, number>,
  };

  function addAuditLog(action: string, summary: string) {
    serverAuditLogs.unshift({
      id: `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      timestamp: new Date().toISOString(),
      action: action.slice(0, 80),
      summary: summary.slice(0, 300),
    });
    if (serverAuditLogs.length > 80) {
      serverAuditLogs.length = 80;
    }
  }

  function getPublicConfig() {
    return {
      ocrEnabled: platformConfig.ocrEnabled,
      maintenanceMode: platformConfig.maintenanceMode,
      maintenanceMessage: platformConfig.maintenanceMessage,
      announcementBanner: platformConfig.announcementBanner,
      announcementTone: platformConfig.announcementTone,
      maxImagesPerBatch: platformConfig.maxImagesPerBatch,
      maxProblemsPerPage: platformConfig.maxProblemsPerPage,
      defaultSplitMode: platformConfig.defaultSplitMode,
      defaultTemplateId: platformConfig.defaultTemplateId,
      pdfQuality: platformConfig.pdfQuality,
      pdfPixelRatio: platformConfig.pdfPixelRatio,
      allowGuestDemo: platformConfig.allowGuestDemo,
      examReferences: platformConfig.examReferences,
      customSymbols: platformConfig.customSymbols,
      updatedAt: platformConfig.updatedAt,
    };
  }

  // ---------------------------------------------------------------------------
  // OCR Extraction Helpers
  // ---------------------------------------------------------------------------
  interface ImageInput {
    dataUrl: string;
    filename?: string;
  }

  interface ExtractedProblem {
    index: number;
    filename: string;
    title: string;
    problemNumber: string;
    subjectTag: string;
    content: string;
    equations: string[];
    error?: string;
  }

  const MAX_BASE64_CHARS = 18 * 1024 * 1024;

  const OCR_SYSTEM_INSTRUCTION = `You are a fast, accurate bilingual (Bengali and English) math textbook OCR specialist for HSC and university admission slides.

Inspect the textbook page image and extract EVERY distinct math problem into its own entry in "problems" (1 problem = 1 slide):
1. Scan top-to-bottom (and left-to-right columns). Separate numbered problems (1, 2, 3... or ১, ২, ৩... or Example 1, 2...) into separate entries.
2. If an exercise has a short shared instruction (e.g., "মান নির্ণয় কর:" or "Evaluate:") with independent sub-problems (i), (ii), (iii), split each into its own entry and prepend that short instruction so every slide is self-contained.
3. Keep creative questions (সৃজনশীল প্রশ্ন) sharing one stem (উদ্দীপক) with parts (ক), (খ), (গ) together as ONE entry.
4. EXAM REFERENCES (CRITICAL): Preserve ALL university and board exam references printed next to or after each math problem (e.g., [ঢা. বো. ২৩], [রা. বো. ১৯; চ. বো. ২১], [BUET '22-23], [DU '20-21], [CKRUET '21-22], [KUET], [RUET], [CUET], [SUST], [ব. বো.], [সি. বো.], [য. বো.], [দি. বো.], [কু. বো.], [ম. বো.]). Place those exact references right beside/at the end of that problem inside "content" (e.g., "... প্রমাণ কর যে $\\dots$ [ঢা. বো. ২৩; BUET '22-23]").
5. Convert ALL math into valid KaTeX LaTeX: use $...$ for inline math and $$...$$ on its own line for display equations/matrices/integrals. Do NOT use markdown **bold** asterisks or wrap Bengali/English prose in \\text{}.
6. Keep "equations" as [] when equations are already inside "content" to stay concise and fast.`;

  const OCR_SINGLE_PROBLEM_INSTRUCTION = `You are a fast, accurate bilingual (Bengali and English) math textbook OCR specialist.
Transcribe the image into a 1-element "problems" array:
1. Preserve ALL Bengali/English text AND all university/board exam references (e.g. [ঢা. বো. ২৩], [BUET '22-23]) right next to the problem inside "content".
2. Convert ALL math into crisp KaTeX LaTeX ($...$ inline, $$...$$ display). Never use markdown ** asterisks.
3. Keep "equations" as [] if equations are already inside "content".`;

  const OCR_RESPONSE_SCHEMA = {
    type: 'object',
    properties: {
      problems: {
        type: 'array',
        description: 'Ordered list of every distinct math problem found on the uploaded page.',
        items: {
          type: 'object',
          properties: {
            title: {
              type: 'string',
              description: 'Short, descriptive slide title in the same language as the problem.',
            },
            problemNumber: {
              type: 'string',
              description: 'Problem number or label if visible, e.g. Problem 01 or প্রশ্ন ১ (ক).',
            },
            subjectTag: {
              type: 'string',
              description:
                'Math topic category such as Calculus, Matrices, Trigonometry, Algebra, Vectors.',
            },
            content: {
              type: 'string',
              description:
                'Complete transcribed problem text (Bengali/English) with inline $...$ and display $$...$$ LaTeX equations, including any board/university exam references beside the problem.',
            },
            equations: {
              type: 'array',
              items: { type: 'string' },
              description: 'Optional standalone LaTeX formulas (leave [] if already in content).',
            },
          },
          required: ['title', 'problemNumber', 'subjectTag', 'content', 'equations'],
        },
      },
    },
    required: ['problems'],
  };

  function parseImageDataUrl(dataUrl: string): { mimeType: string; base64Data: string } | null {
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return null;
    const base64Marker = ';base64,';
    const markerIdx = dataUrl.indexOf(base64Marker);
    if (markerIdx === -1) return null;

    const headerPart = dataUrl.slice('data:'.length, markerIdx).split(';')[0].trim().toLowerCase();
    const allowed = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'];
    if (!allowed.includes(headerPart)) return null;

    const mimeType = headerPart === 'image/jpg' ? 'image/jpeg' : headerPart;
    const base64Data = dataUrl.slice(markerIdx + base64Marker.length).replace(/\s+/g, '');
    if (!base64Data) return null;

    return { mimeType, base64Data };
  }

  function parseJsonResponseText(raw: string): unknown {
    let cleaned = raw.trim();
    if (cleaned.startsWith('```')) {
      cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    }
    try {
      return JSON.parse(cleaned);
    } catch {
      const firstBrace = cleaned.indexOf('{');
      const lastBrace = cleaned.lastIndexOf('}');
      if (firstBrace !== -1 && lastBrace > firstBrace) {
        return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
      }
      throw new Error('Could not parse structured JSON from AI response.');
    }
  }

  async function extractProblemsFromImage(
    image: ImageInput,
    imageIndex: number,
    languagePreference: string,
    splitMode: 'auto' | 'per-photo',
  ): Promise<{ problems: ExtractedProblem[]; modelUsed: string }> {
    const filename =
      typeof image.filename === 'string' && image.filename.trim()
        ? image.filename.trim().slice(0, 120)
        : `Page_${imageIndex + 1}`;

    if (typeof image.dataUrl !== 'string' || image.dataUrl.length > MAX_BASE64_CHARS) {
      return {
        modelUsed: 'none',
        problems: [
          {
            index: imageIndex,
            filename,
            title: `Problem ${imageIndex + 1}`,
            problemNumber: `Problem ${String(imageIndex + 1).padStart(2, '0')}`,
            subjectTag: 'Mathematics',
            content: '',
            equations: [],
            error: 'Image file is too large or invalid. Please use an image under 12 MB.',
          },
        ],
      };
    }

    const parsedUrl = parseImageDataUrl(image.dataUrl);
    if (!parsedUrl) {
      return {
        modelUsed: 'none',
        problems: [
          {
            index: imageIndex,
            filename,
            title: `Problem ${imageIndex + 1}`,
            problemNumber: `Problem ${String(imageIndex + 1).padStart(2, '0')}`,
            subjectTag: 'Mathematics',
            content: '',
            equations: [],
            error: 'Unsupported image format. Please upload PNG, JPEG, or WebP photos.',
          },
        ],
      };
    }

    const { mimeType, base64Data } = parsedUrl;

    const promptText =
      splitMode === 'per-photo'
        ? `Extract as 1 slide. Keep all board/university references right beside the problem. Language: ${languagePreference || 'Auto'}.`
        : `Extract EVERY distinct math problem separately (1 entry = 1 slide). Keep all university/board references (e.g. [ঢা. বো.], [BUET]) right beside each problem. Language: ${languagePreference || 'Auto'}.`;

    const baseInstruction =
      splitMode === 'per-photo' ? OCR_SINGLE_PROBLEM_INSTRUCTION : OCR_SYSTEM_INSTRUCTION;
    const fullInstruction = platformConfig.customSystemPromptNote.trim()
      ? `${baseInstruction}\n\nAdmin Additional Rule:\n${platformConfig.customSystemPromptNote.trim()}`
      : baseInstruction;

    const modelsToTry =
      platformConfig.ocrModel === 'gemini-3.5-flash-lite'
        ? ['gemini-3.5-flash-lite', 'gemini-4-hydrogen']
        : ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'];

    let lastError: unknown = null;

    const isServerless = Boolean(process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME);

    for (const model of modelsToTry) {
      try {
        const thinkingLevel =
          model === 'gemini-3.5-flash-lite' || isServerless
            ? 'minimal'
            : platformConfig.thinkingLevel || 'low';

        const interaction = await ai.interactions.create({
          model,
          system_instruction: fullInstruction,
          input: [
            {
              type: 'image',
              mime_type: mimeType,
              data: base64Data,
            },
            {
              type: 'text',
              text: promptText,
            },
          ],
          generation_config: {
            thinking_level: thinkingLevel,
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: OCR_RESPONSE_SCHEMA,
          },
          store: false,
        });

        const rawJson = interaction.output_text?.trim();
        if (!rawJson) {
          throw new Error(`Empty response from ${model} (status: ${interaction.status || 'unknown'}).`);
        }

        const parsed = parseJsonResponseText(rawJson) as {
          problems?: Array<{
            title?: string;
            problemNumber?: string;
            subjectTag?: string;
            content?: string;
            equations?: string[];
          }>;
        };

        const maxProbs = Math.min(30, Math.max(1, platformConfig.maxProblemsPerPage));
        const rawProblems = Array.isArray(parsed.problems) ? parsed.problems.slice(0, maxProbs) : [];
        if (rawProblems.length === 0) {
          lastError = new Error('No math problems were detected in this image.');
          break;
        }

        return {
          modelUsed: model,
          problems: rawProblems.map((prob, pIdx) => ({
            index: pIdx,
            filename,
            title: (prob.title || `Problem ${pIdx + 1}`).trim(),
            problemNumber: (prob.problemNumber || `Problem ${String(pIdx + 1).padStart(2, '0')}`).trim(),
            subjectTag: (prob.subjectTag || 'Mathematics').trim(),
            content: (prob.content || '').trim(),
            equations: Array.isArray(prob.equations)
              ? prob.equations.filter((eq): eq is string => typeof eq === 'string' && eq.trim().length > 0)
              : [],
          })),
        };
      } catch (err) {
        lastError = err;
        console.error(`[OCR] Model ${model} failed for ${filename}:`, err);
        continue;
      }
    }

    const errorMessage = lastError instanceof Error ? lastError.message : String(lastError);
    let friendlyError = `OCR failed: ${errorMessage.slice(0, 180)}`;
    if (errorMessage.includes('API_KEY') || errorMessage.includes('403') || errorMessage.includes('PERMISSION_DENIED')) {
      friendlyError = 'Gemini API key is missing or invalid. Please check Settings > Secrets / Environment Variables for GEMINI_API_KEY.';
    } else if (errorMessage.includes('429') || errorMessage.includes('RESOURCE_EXHAUSTED')) {
      friendlyError = 'AI quota reached for the moment. Please wait a few seconds and retry.';
    }

    return {
      modelUsed: 'failed',
      problems: [
        {
          index: imageIndex,
          filename,
          title: `Problem ${imageIndex + 1}`,
          problemNumber: `Problem ${String(imageIndex + 1).padStart(2, '0')}`,
          subjectTag: 'Mathematics',
          content: '',
          equations: [],
          error: friendlyError,
        },
      ],
    };
  }

  // -------------------------------------------------------------------------
  // Public Health & Config Routes
  // -------------------------------------------------------------------------
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      ocrEnabled: platformConfig.ocrEnabled && !platformConfig.maintenanceMode,
    });
  });

  app.get('/api/platform-config', (_req: Request, res: Response) => {
    res.json({ config: getPublicConfig() });
  });

  // -------------------------------------------------------------------------
  // Admin Auth Routes
  // -------------------------------------------------------------------------
  app.get('/api/admin/status', (req: Request, res: Response) => {
    const mode = ENV_ADMIN_PASSCODE ? 'env' : claimedAdminCreds ? 'claimed' : 'unclaimed';
    const session = verifyAdminToken(req);
    res.json({
      mode,
      configured: mode !== 'unclaimed',
      authenticated: Boolean(session),
    });
  });

  app.post('/api/admin/claim', (req: Request, res: Response) => {
    if (ENV_ADMIN_PASSCODE) {
      res.status(409).json({
        error: 'Admin passcode is managed via server environment configuration. Please sign in directly.',
      });
      return;
    }
    if (claimedAdminCreds) {
      res.status(409).json({
        error: 'Admin passcode has already been claimed. Please sign in with the configured passcode.',
      });
      return;
    }

    const body = req.body as { passcode?: unknown } | undefined;
    const passcode = typeof body?.passcode === 'string' ? body.passcode.trim() : '';
    if (passcode.length < 4 || passcode.length > 128) {
      res.status(400).json({ error: 'Passcode must be between 4 and 128 characters.' });
      return;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const hashHex = hashWithScrypt(passcode, salt);
    claimedAdminCreds = { salt, hashHex };

    const { token, expiresAt } = signAdminToken();
    addAuditLog('ADMIN_CLAIM', 'Initial admin passcode claimed and hashed on server.');
    res.json({ token, expiresAt, mode: 'claimed' });
  });

  app.post('/api/admin/login', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const limitCheck = checkRateLimit(ip);
    if (!limitCheck.allowed) {
      res.status(429).json({
        error: `Too many failed attempts. Try again in ${limitCheck.retryAfterSec}s.`,
      });
      return;
    }

    const mode = ENV_ADMIN_PASSCODE ? 'env' : claimedAdminCreds ? 'claimed' : 'unclaimed';
    if (mode === 'unclaimed') {
      res.status(409).json({
        error: 'Admin passcode is not claimed yet. Use first-run setup to claim your passcode.',
      });
      return;
    }

    const body = req.body as { passcode?: unknown } | undefined;
    const passcode = typeof body?.passcode === 'string' ? body.passcode.trim() : '';

    if (!verifyAdminPasscode(passcode)) {
      recordFailedAttempt(ip);
      addAuditLog('ADMIN_LOGIN_FAILED', `Rejected invalid passcode attempt from ${ip}.`);
      res.status(401).json({ error: 'Invalid admin passcode.' });
      return;
    }

    clearFailedAttempts(ip);
    const { token, expiresAt } = signAdminToken();
    addAuditLog('ADMIN_LOGIN', 'Admin unlocked console via verified passcode.');
    res.json({ token, expiresAt, mode });
  });

  app.post('/api/admin/logout', (req: Request, res: Response) => {
    const session = verifyAdminToken(req);
    if (session) {
      revokedTokenIds.add(session.jti);
      addAuditLog('ADMIN_LOGOUT', 'Admin locked and revoked active session token.');
    }
    res.json({ ok: true });
  });

  app.post('/api/admin/change-passcode', requireAdmin, (req: Request, res: Response) => {
    if (ENV_ADMIN_PASSCODE) {
      res.status(400).json({
        error:
          'ADMIN_PASSCODE is set via environment secrets. Update ADMIN_PASSCODE in Environment Variables to change it.',
      });
      return;
    }

    const body = req.body as { currentPasscode?: unknown; newPasscode?: unknown } | undefined;
    const currentPasscode = typeof body?.currentPasscode === 'string' ? body.currentPasscode.trim() : '';
    const newPasscode = typeof body?.newPasscode === 'string' ? body.newPasscode.trim() : '';

    if (!verifyAdminPasscode(currentPasscode)) {
      res.status(401).json({ error: 'Current passcode does not match.' });
      return;
    }
    if (newPasscode.length < 4 || newPasscode.length > 128) {
      res.status(400).json({ error: 'New passcode must be between 4 and 128 characters.' });
      return;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    claimedAdminCreds = { salt, hashHex: hashWithScrypt(newPasscode, salt) };
    addAuditLog('PASSCODE_ROTATED', 'Admin runtime passcode updated.');
    res.json({ ok: true });
  });

  // -------------------------------------------------------------------------
  // Protected Admin Management Routes
  // -------------------------------------------------------------------------
  app.get('/api/admin/overview', requireAdmin, (_req: Request, res: Response) => {
    const avgLatencyMs =
      serverMetrics.totalRequests > 0
        ? Math.round(serverMetrics.totalDurationMs / serverMetrics.totalRequests)
        : 0;
    const successRate =
      serverMetrics.totalRequests > 0
        ? Math.round((serverMetrics.successfulRequests / serverMetrics.totalRequests) * 100)
        : 100;

    res.json({
      config: platformConfig,
      envPasscodeManaged: Boolean(ENV_ADMIN_PASSCODE),
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      uptimeSeconds: Math.floor((Date.now() - serverStartedAt) / 1000),
      metrics: {
        ...serverMetrics,
        avgLatencyMs,
        successRate,
      },
      recentJobs: recentOcrJobs,
      auditLogs: serverAuditLogs,
    });
  });

  app.put('/api/admin/config', requireAdmin, (req: Request, res: Response) => {
    const body = req.body as Partial<PlatformConfig> | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid configuration payload.' });
      return;
    }

    const next: PlatformConfig = { ...platformConfig };
    if (typeof body.ocrEnabled === 'boolean') next.ocrEnabled = body.ocrEnabled;
    if (body.ocrModel && ['auto', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite'].includes(body.ocrModel)) {
      next.ocrModel = body.ocrModel;
    }
    if (body.thinkingLevel && ['minimal', 'low', 'medium'].includes(body.thinkingLevel)) {
      next.thinkingLevel = body.thinkingLevel;
    }
    if (typeof body.maxImagesPerBatch === 'number' && Number.isFinite(body.maxImagesPerBatch)) {
      next.maxImagesPerBatch = Math.min(20, Math.max(1, Math.round(body.maxImagesPerBatch)));
    }
    if (typeof body.maxProblemsPerPage === 'number' && Number.isFinite(body.maxProblemsPerPage)) {
      next.maxProblemsPerPage = Math.min(30, Math.max(1, Math.round(body.maxProblemsPerPage)));
    }
    if (body.defaultSplitMode && ['auto', 'per-photo'].includes(body.defaultSplitMode)) {
      next.defaultSplitMode = body.defaultSplitMode;
    }
    if (
      body.defaultTemplateId &&
      ['dark-board', 'classic-chalkboard', 'modern-academic'].includes(body.defaultTemplateId)
    ) {
      next.defaultTemplateId = body.defaultTemplateId;
    }
    if (typeof body.maintenanceMode === 'boolean') next.maintenanceMode = body.maintenanceMode;
    if (typeof body.maintenanceMessage === 'string') {
      next.maintenanceMessage = body.maintenanceMessage.trim().slice(0, 300);
    }
    if (typeof body.announcementBanner === 'string') {
      next.announcementBanner = body.announcementBanner.trim().slice(0, 240);
    }
    if (body.announcementTone && ['info', 'warning', 'success'].includes(body.announcementTone)) {
      next.announcementTone = body.announcementTone;
    }
    if (typeof body.pdfQuality === 'number' && Number.isFinite(body.pdfQuality)) {
      next.pdfQuality = Math.min(0.98, Math.max(0.7, Number(body.pdfQuality.toFixed(2))));
    }
    if (
      body.pdfPixelRatio === 1 ||
      body.pdfPixelRatio === 1.5 ||
      body.pdfPixelRatio === 2 ||
      body.pdfPixelRatio === 3
    ) {
      next.pdfPixelRatio = body.pdfPixelRatio;
    }
    if (typeof body.allowGuestDemo === 'boolean') next.allowGuestDemo = body.allowGuestDemo;
    if (typeof body.customSystemPromptNote === 'string') {
      next.customSystemPromptNote = body.customSystemPromptNote.trim().slice(0, 1200);
    }

    next.updatedAt = new Date().toISOString();
    platformConfig = next;
    addAuditLog(
      'CONFIG_UPDATED',
      `Updated engine/platform settings (OCR: ${next.ocrEnabled ? 'ON' : 'OFF'}, Model: ${next.ocrModel}, Maintenance: ${next.maintenanceMode ? 'ON' : 'OFF'}).`,
    );

    res.json({ config: platformConfig });
  });

  app.put('/api/admin/presets', requireAdmin, (req: Request, res: Response) => {
    const body = req.body as
      | { examReferences?: unknown; customSymbols?: unknown }
      | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid presets payload.' });
      return;
    }

    const next: PlatformConfig = { ...platformConfig };
    if (Array.isArray(body.examReferences)) {
      next.examReferences = body.examReferences
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim().slice(0, 60))
        .slice(0, 40);
    }

    if (Array.isArray(body.customSymbols)) {
      next.customSymbols = body.customSymbols
        .filter(
          (item): item is CustomSymbolPreset =>
            Boolean(item) &&
            typeof item === 'object' &&
            typeof (item as CustomSymbolPreset).label === 'string' &&
            typeof (item as CustomSymbolPreset).insertLatex === 'string',
        )
        .map((item, idx) => ({
          id: (item.id || `sym_${Date.now().toString(36)}_${idx}`).slice(0, 64),
          label: item.label.trim().slice(0, 40),
          previewLatex: (item.previewLatex || item.insertLatex).trim().slice(0, 200),
          insertLatex: item.insertLatex.trim().slice(0, 400),
          title: (item.title || item.label).trim().slice(0, 80),
        }))
        .slice(0, 40);
    }

    next.updatedAt = new Date().toISOString();
    platformConfig = next;
    addAuditLog(
      'PRESETS_UPDATED',
      `Updated quick presets (${next.examReferences.length} exam tags, ${next.customSymbols.length} custom formulas).`,
    );

    res.json({ config: platformConfig });
  });

  app.post('/api/admin/reset-config', requireAdmin, (_req: Request, res: Response) => {
    platformConfig = createDefaultConfig();
    addAuditLog('CONFIG_RESET', 'Restored all engine controls and symbol presets to defaults.');
    res.json({ config: platformConfig });
  });

  app.post('/api/admin/test-ocr', requireAdmin, async (_req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        ok: false,
        error: 'GEMINI_API_KEY is not configured in server environment secrets.',
      });
      return;
    }

    const started = Date.now();
    const targetModel =
      platformConfig.ocrModel === 'gemini-3.5-flash-lite'
        ? 'gemini-3.5-flash-lite'
        : 'gemini-4-hydrogen';

    try {
      const interaction = await ai.interactions.create({
        model: targetModel,
        input: [{ type: 'text', text: 'Reply with OK and the integral of x dx in LaTeX.' }],
        generation_config: {
          thinking_level: targetModel === 'gemini-3.5-flash-lite' ? 'minimal' : 'low',
        },
        store: false,
      });

      const latencyMs = Date.now() - started;
      addAuditLog('AI_HEALTH_TEST', `Verified ${targetModel} connection in ${latencyMs}ms.`);
      res.json({
        ok: true,
        model: targetModel,
        latencyMs,
        sampleOutput: (interaction.output_text || 'OK').slice(0, 200),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      addAuditLog('AI_HEALTH_TEST_FAILED', `${targetModel} health check failed: ${message.slice(0, 120)}`);
      res.status(502).json({
        ok: false,
        model: targetModel,
        latencyMs: Date.now() - started,
        error: message,
      });
    }
  });

  // -------------------------------------------------------------------------
  // Public OCR Extraction Route (respects Admin Controls)
  // -------------------------------------------------------------------------
  app.post('/api/ocr/extract', async (req: Request, res: Response) => {
    if (platformConfig.maintenanceMode) {
      res.status(503).json({
        error: platformConfig.maintenanceMessage || 'Service is currently under maintenance.',
      });
      return;
    }

    if (!platformConfig.ocrEnabled) {
      res.status(503).json({
        error: 'AI textbook OCR is temporarily paused by the administrator. You can still create or edit slides manually.',
      });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in Environment Variables / Secrets to enable AI textbook OCR.',
      });
      return;
    }

    const body = req.body as
      | { images?: unknown; languageHint?: unknown; splitMode?: unknown }
      | undefined;
    if (!body || !Array.isArray(body.images) || body.images.length === 0) {
      res.status(400).json({ error: 'Please upload at least one math problem photo.' });
      return;
    }

    const batchLimit = platformConfig.maxImagesPerBatch;
    if (body.images.length > batchLimit) {
      res.status(400).json({
        error: `Please upload up to ${batchLimit} images per batch for optimal accuracy.`,
      });
      return;
    }

    const languageHint =
      typeof body.languageHint === 'string' ? body.languageHint.slice(0, 40) : 'Auto (Bengali/English)';
    const splitMode: 'auto' | 'per-photo' =
      body.splitMode === 'per-photo' ? 'per-photo' : 'auto';

    const images = body.images as ImageInput[];
    const results: ExtractedProblem[] = [];
    const started = Date.now();
    let lastModelUsed = 'none';

    const chunkSize = 5;
    for (let i = 0; i < images.length; i += chunkSize) {
      const chunk = images.slice(i, i + chunkSize);
      const chunkGroups = await Promise.all(
        chunk.map((img, offset) =>
          extractProblemsFromImage(img, i + offset, languageHint, splitMode),
        ),
      );
      for (const group of chunkGroups) {
        if (group.modelUsed && group.modelUsed !== 'none' && group.modelUsed !== 'failed') {
          lastModelUsed = group.modelUsed;
          serverMetrics.modelUsage[group.modelUsed] =
            (serverMetrics.modelUsage[group.modelUsed] || 0) + 1;
        }
        results.push(...group.problems);
      }
    }

    const durationMs = Date.now() - started;
    const indexedResults = results.map((item, idx) => ({
      ...item,
      index: idx,
    }));

    const failedCount = indexedResults.filter((r) => Boolean(r.error)).length;
    const successCount = indexedResults.length - failedCount;
    const allFailed = failedCount === indexedResults.length;

    serverMetrics.totalRequests += 1;
    serverMetrics.totalImagesProcessed += images.length;
    serverMetrics.totalProblemsExtracted += successCount;
    serverMetrics.totalDurationMs += durationMs;
    if (allFailed) {
      serverMetrics.failedRequests += 1;
    } else {
      serverMetrics.successfulRequests += 1;
    }

    recentOcrJobs.unshift({
      id: `job_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
      timestamp: new Date().toISOString(),
      imageCount: images.length,
      problemsExtracted: successCount,
      splitMode,
      modelUsed: lastModelUsed,
      durationMs,
      status: allFailed ? 'error' : failedCount > 0 ? 'partial' : 'success',
      error: allFailed ? indexedResults[0]?.error : undefined,
    });
    if (recentOcrJobs.length > 40) recentOcrJobs.length = 40;

    if (allFailed && indexedResults[0]?.error?.includes('GEMINI_API_KEY')) {
      res.status(503).json({ error: indexedResults[0].error, results: indexedResults });
      return;
    }

    res.json({ results: indexedResults });
  });

  // -------------------------------------------------------------------------
  // Free Gemini AI Assistant Chat Route (Bengali / English / LaTeX / Photo)
  // -------------------------------------------------------------------------
  const ASSISTANT_SYSTEM_INSTRUCTION = [
    'You are the SLIDE MAKER AI Assistant — a friendly, expert bilingual (Bengali, Banglish, and English) math, science, and smart-board presentation assistant.',
    'Help teachers and students solve math/physics/chemistry problems step-by-step, explain concepts clearly, draft lecture slide content, and fix LaTeX math formatting.',
    'Formatting rules:',
    '- Always write mathematical expressions using clean KaTeX-compatible LaTeX delimiters: $...$ for inline math and $$...$$ on its own lines for display equations.',
    '- Write natural Bengali Unicode (বাংলা) when the user writes in Bengali or Banglish, or asks for Bengali explanations; otherwise reply in the user’s language.',
    '- Keep explanations well-structured, accurate, and classroom-ready so teachers can copy or insert your response directly into a slide.',
    '- Never wrap the entire reply in markdown code fences unless the user explicitly asks for raw code.',
  ].join('\n');

  app.post('/api/assistant/chat', async (req: Request, res: Response) => {
    if (platformConfig.maintenanceMode) {
      res.status(503).json({
        error: platformConfig.maintenanceMessage || 'Service is currently under maintenance.',
      });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in Environment Variables / Secrets to use the AI Assistant.',
      });
      return;
    }

    const body = req.body as
      | {
          message?: unknown;
          history?: unknown;
          imageDataUrl?: unknown;
          slideContext?: {
            deckTitle?: unknown;
            slideTitle?: unknown;
            slideContent?: unknown;
          };
        }
      | undefined;

    const userMessage = typeof body?.message === 'string' ? body.message.trim().slice(0, 4000) : '';
    const rawImage = typeof body?.imageDataUrl === 'string' ? body.imageDataUrl : '';
    const parsedImg = rawImage ? parseImageDataUrl(rawImage) : null;

    if (rawImage && !parsedImg) {
      res.status(400).json({ error: 'Unsupported image format. Please attach PNG, JPEG, or WebP.' });
      return;
    }

    if (!userMessage && !parsedImg) {
      res.status(400).json({ error: 'Please type a question or attach a problem photo.' });
      return;
    }

    const historyItems = Array.isArray(body?.history)
      ? body.history
          .filter(
            (h): h is { role: string; text: string } =>
              Boolean(h) &&
              typeof h === 'object' &&
              typeof (h as { text?: unknown }).text === 'string',
          )
          .slice(-10)
      : [];

    const contextLines: string[] = [];
    if (body?.slideContext && typeof body.slideContext === 'object') {
      const deckTitle =
        typeof body.slideContext.deckTitle === 'string'
          ? body.slideContext.deckTitle.trim().slice(0, 140)
          : '';
      const slideTitle =
        typeof body.slideContext.slideTitle === 'string'
          ? body.slideContext.slideTitle.trim().slice(0, 140)
          : '';
      const slideContent =
        typeof body.slideContext.slideContent === 'string'
          ? body.slideContext.slideContent.trim().slice(0, 3500)
          : '';
      if (deckTitle || slideTitle || slideContent) {
        contextLines.push(
          `[Active Slide Context]\nDeck: ${deckTitle || 'Untitled'}\nSlide: ${slideTitle || 'Active Slide'}\nContent:\n${slideContent}`,
        );
      }
    }

    if (historyItems.length > 0) {
      const transcript = historyItems
        .map(
          (h) =>
            `${h.role === 'assistant' ? 'Assistant' : 'User'}: ${h.text.trim().slice(0, 2000)}`,
        )
        .join('\n\n');
      contextLines.push(`[Recent Conversation]\n${transcript}`);
    }

    const promptBody = [
      ...contextLines,
      userMessage || 'Please solve and explain the math problem shown in this image step by step.',
    ].join('\n\n');

    const inputBlocks: Array<
      | { type: 'image'; mime_type: string; data: string }
      | { type: 'text'; text: string }
    > = [];

    if (parsedImg) {
      inputBlocks.push({
        type: 'image',
        mime_type: parsedImg.mimeType,
        data: parsedImg.base64Data,
      });
    }
    inputBlocks.push({ type: 'text', text: promptBody });

    const modelsToTry = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'] as const;
    let lastError: unknown = null;

    for (const model of modelsToTry) {
      try {
        const interaction = await ai.interactions.create({
          model,
          system_instruction: ASSISTANT_SYSTEM_INSTRUCTION,
          input: inputBlocks,
          generation_config: {
            thinking_level: model === 'gemini-3.5-flash-lite' ? 'minimal' : 'low',
          },
          store: false,
        });

        const reply = interaction.output_text?.trim();
        if (!reply) {
          throw new Error(`Empty reply from ${model}.`);
        }

        res.json({ reply, model });
        return;
      } catch (err) {
        lastError = err;
      }
    }

    const message =
      lastError instanceof Error ? lastError.message : 'AI Assistant could not respond right now.';
    res.status(502).json({ error: message });
  });

  // Ensure any Express/body-parser error always returns JSON instead of HTML or empty body
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : 'Unexpected server error.';
    if (!res.headersSent) {
      res.status(500).json({ error: message });
    }
  });

  return app;
}
