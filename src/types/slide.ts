export type TemplateId = 'dark-board' | 'classic-chalkboard' | 'modern-academic' | 'custom';

export type TextAlign = 'left' | 'center' | 'right';

export type BlockKind = 'heading' | 'mixed' | 'equation';

export interface SlideBlock {
  id: string;
  kind: BlockKind;
  content: string;
  /** Virtual coordinates on 1920x1080 stage */
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  color: string;
  align: TextAlign;
  bold: boolean;
  italic: boolean;
}

export interface Slide {
  id: string;
  title: string;
  problemNumber: string;
  subjectTag: string;
  blocks: SlideBlock[];
}

export interface SlideDeck {
  id: string;
  ownerId: string;
  title: string;
  subject: string;
  templateId: TemplateId;
  customBackgroundUrl?: string;
  slideCount: number;
  slides: Slide[];
  pdfUrl?: string;
  isDemo?: boolean;
  featured?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  institution?: string;
  status?: 'active' | 'suspended';
  createdAt?: string;
  updatedAt?: string;
}

export interface AdminUserRecord {
  uid: string;
  email: string;
  grantedBy: string;
  createdAt?: string;
}

export interface AuditLogRecord {
  id: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  target?: string;
  summary: string;
  createdAt: string;
}

export interface CustomSymbolPreset {
  id: string;
  label: string;
  previewLatex: string;
  insertLatex: string;
  title: string;
}

export interface PlatformPublicConfig {
  ocrEnabled: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  announcementBanner: string;
  announcementTone: 'info' | 'warning' | 'success';
  maxImagesPerBatch: number;
  maxProblemsPerPage: number;
  defaultSplitMode: 'auto' | 'per-photo';
  defaultTemplateId: Exclude<TemplateId, 'custom'>;
  pdfQuality: number;
  pdfPixelRatio: 1 | 1.5 | 2 | 3;
  allowGuestDemo: boolean;
  examReferences: string[];
  customSymbols: CustomSymbolPreset[];
  updatedAt: string;
}

export interface AdminPlatformConfig extends PlatformPublicConfig {
  ocrModel: 'auto' | 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite';
  thinkingLevel: 'minimal' | 'low' | 'medium';
  customSystemPromptNote: string;
}

export interface OcrJobRecord {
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

export interface ServerAuditRecord {
  id: string;
  timestamp: string;
  action: string;
  summary: string;
}

export interface AdminOverviewResponse {
  config: AdminPlatformConfig;
  envPasscodeManaged: boolean;
  geminiConfigured: boolean;
  uptimeSeconds: number;
  metrics: {
    totalRequests: number;
    successfulRequests: number;
    failedRequests: number;
    totalImagesProcessed: number;
    totalProblemsExtracted: number;
    totalDurationMs: number;
    avgLatencyMs: number;
    successRate: number;
    modelUsage: Record<string, number>;
  };
  recentJobs: OcrJobRecord[];
  auditLogs: ServerAuditRecord[];
}

export interface UploadedProblemPhoto {
  id: string;
  filename: string;
  dataUrl: string;
  sizeBytes: number;
}

export interface OcrExtractedItem {
  index: number;
  filename: string;
  title: string;
  problemNumber: string;
  subjectTag: string;
  content: string;
  equations: string[];
  error?: string;
}
