export interface SystemInfo {
  platform: string;
  arch: string;
  nodeVersion: string;
  electronVersion: string;
  chromeVersion: string;
  appVersion: string;
  appPath: string;
  userDataPath: string;
  databaseEngine?: string;
}

export interface DatabaseStats {
  filePath: string;
  fileSizeBytes: number;
  totalNotes: number;
  totalVoiceRecordings: number;
  engine: string;
  tenantCount?: number;
  activeTenantId?: string;
  schemaVersion?: string;
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  picture?: string;
  givenName?: string;
  familyName?: string;
}

export interface TenantInfo {
  id: string;
  name: string;
  slug: string;
  type: 'personal' | 'organization' | 'team';
  ownerId: string;
  role?: string;
  notesCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface ColumnInfo {
  cid: number;
  name: string;
  type: string;
  notnull: boolean;
  dflt_value: string | null;
  pk: boolean;
}

export interface TableMetadata {
  name: string;
  rowCount: number;
  columns: ColumnInfo[];
  foreignKeys: any[];
  indexes: any[];
  hasTenantId: boolean;
}

export interface SchemaAnalysisReport {
  filePath: string;
  fileSizeBytes: number;
  isLegacy: boolean;
  version: string;
  tables: TableMetadata[];
  totalNotes: number;
  unassignedLegacyNotes: number;
  missingTenantColumns: string[];
  recommendations: string[];
  mermaidDiagram: string;
  analyzedAt: string;
}

export interface MigrationOptions {
  dbFilePath?: string;
  defaultTenantName?: string;
  defaultTenantSlug?: string;
  primaryUser?: {
    id?: string;
    email?: string;
    name?: string;
    picture?: string;
  };
}

export interface MigrationResult {
  success: boolean;
  backupPath: string;
  defaultTenantId: string;
  defaultTenantName: string;
  ownerUserId: string;
  notesMigrated: number;
  tagsCreated: number;
  noteTagsCreated: number;
  auditLogId: string;
  migratedMermaidDiagram: string;
  report: SchemaAnalysisReport;
  error?: string;
}

export interface AuditLogEntry {
  id: string;
  tenantId: string;
  userId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  details: Record<string, any>;
  timestamp: string;
}

export interface BackupResult {
  success: boolean;
  canceled?: boolean;
  filePath?: string;
  notesCount: number;
  fileSizeBytes?: number;
  timestamp?: string;
  error?: string;
}

export interface ImportResult {
  success: boolean;
  canceled?: boolean;
  filePath?: string;
  importedCount: number;
  updatedCount: number;
  skippedCount: number;
  totalNotes: number;
  strategy: 'merge' | 'append' | 'replace';
  error?: string;
}

export interface BackupFileInfo {
  fileName: string;
  filePath: string;
  fileSizeBytes: number;
  createdAt: string;
  type: 'manual' | 'migration' | 'snapshot';
}

export interface ElectronAPI {
  minimizeWindow: () => Promise<void>;
  maximizeWindow: () => Promise<boolean>;
  closeWindow: () => Promise<void>;
  isMaximized: () => Promise<boolean>;
  getSystemInfo: () => Promise<SystemInfo>;
  getAppVersion: () => Promise<string>;
  loadNotes: (tenantId?: string) => Promise<any[]>;
  saveNotes: (notes: any[], tenantId?: string) => Promise<{ success: boolean; filePath?: string; count?: number; engine?: string; error?: string }>;
  getDatabaseStats: () => Promise<DatabaseStats | null>;
  exportNote: (data: { title: string; content: string }) => Promise<{ canceled: boolean; filePath?: string; error?: string }>;
  backupNotes?: (options?: { tenantId?: string; defaultFileName?: string }) => Promise<BackupResult>;
  importNotes?: (options?: { filePath?: string; content?: string; tenantId?: string; strategy?: 'merge' | 'append' | 'replace' }) => Promise<ImportResult>;
  openExternalUrl: (url: string) => Promise<boolean>;
  onNewNote?: (callback: () => void) => () => void;
  setAlwaysOnTop?: (alwaysOnTop: boolean) => Promise<boolean>;
  isAlwaysOnTop?: () => Promise<boolean>;
  setOpacity?: (opacity: number) => Promise<number>;
  getOpacity?: () => Promise<number>;
  setContentProtection?: (enable: boolean) => Promise<{ success: boolean; isProtected: boolean; error?: string }>;
  getContentProtection?: () => Promise<boolean>;
  getRunningProcesses?: () => Promise<string[]>;
}

export interface AppApi {
  auth: {
    login: () => Promise<UserProfile | null>;
    logout: () => Promise<boolean>;
    getUser: () => Promise<UserProfile | null>;
    refreshSession: () => Promise<UserProfile | null>;
    devLogin: (customProfile?: Partial<UserProfile>) => Promise<UserProfile>;
    onAuthStateChanged: (callback: (user: UserProfile | null) => void) => () => void;
  };
  tenant: {
    listTenants: () => Promise<TenantInfo[]>;
    switchTenant: (id: string) => Promise<{ success: boolean; tenant: TenantInfo }>;
    createTenant: (name: string) => Promise<TenantInfo>;
    getActiveTenant: () => Promise<TenantInfo | null>;
  };
  database: {
    analyzeLegacyDb: (path?: string) => Promise<SchemaAnalysisReport>;
    migrateLegacyDb: (options?: MigrationOptions) => Promise<MigrationResult>;
    getSchemaVisualizerDefinition: () => Promise<{ mermaidDiagram: string; tables: TableMetadata[]; stats: DatabaseStats }>;
    getAuditLogs: (tenantId?: string) => Promise<AuditLogEntry[]>;
  };
  backup: {
    createBackup: (options?: { tenantId?: string; defaultFileName?: string }) => Promise<BackupResult>;
    importNotes: (options?: { filePath?: string; content?: string; tenantId?: string; strategy?: 'merge' | 'append' | 'replace' }) => Promise<ImportResult>;
    listBackups: () => Promise<BackupFileInfo[]>;
  };
}

declare global {
  const __APP_VERSION__: string;

  interface Window {
    api?: AppApi;
    electronAPI?: ElectronAPI;
    dataLayer?: any[];
    gtag?: (...args: any[]) => void;
  }
}
