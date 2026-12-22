import { contextBridge, ipcRenderer } from 'electron';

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
  backupNotes: (options?: { tenantId?: string; defaultFileName?: string }) => Promise<BackupResult>;
  importNotes: (options?: { filePath?: string; content?: string; tenantId?: string; strategy?: 'merge' | 'append' | 'replace' }) => Promise<ImportResult>;
  openExternalUrl: (url: string) => Promise<boolean>;
  onNewNote?: (callback: () => void) => () => void;
  setAlwaysOnTop: (alwaysOnTop: boolean) => Promise<boolean>;
  isAlwaysOnTop: () => Promise<boolean>;
  setOpacity: (opacity: number) => Promise<number>;
  getOpacity: () => Promise<number>;
  setContentProtection: (enable: boolean) => Promise<{ success: boolean; isProtected: boolean; error?: string }>;
  getContentProtection: () => Promise<boolean>;
  getRunningProcesses: () => Promise<string[]>;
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
    migrateLegacyDb: (options?: any) => Promise<MigrationResult>;
    getSchemaVisualizerDefinition: () => Promise<{ mermaidDiagram: string; tables: TableMetadata[]; stats: DatabaseStats }>;
    getAuditLogs: (tenantId?: string) => Promise<AuditLogEntry[]>;
  };
  backup: {
    createBackup: (options?: { tenantId?: string; defaultFileName?: string }) => Promise<BackupResult>;
    importNotes: (options?: { filePath?: string; content?: string; tenantId?: string; strategy?: 'merge' | 'append' | 'replace' }) => Promise<ImportResult>;
    listBackups: () => Promise<BackupFileInfo[]>;
  };
}

const electronAPI: ElectronAPI = {
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  maximizeWindow: () => ipcRenderer.invoke('window:maximize'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  getSystemInfo: () => ipcRenderer.invoke('app:get-system-info'),
  getAppVersion: () => ipcRenderer.invoke('app:get-version'),
  loadNotes: (tenantId) => ipcRenderer.invoke('storage:load-notes', tenantId),
  saveNotes: (notes, tenantId) => ipcRenderer.invoke('storage:save-notes', notes, tenantId),
  getDatabaseStats: () => ipcRenderer.invoke('storage:get-db-stats'),
  exportNote: (data) => ipcRenderer.invoke('dialog:export-note', data),
  backupNotes: (options) => ipcRenderer.invoke('backup:create', options),
  importNotes: (options) => ipcRenderer.invoke('backup:import', options),
  openExternalUrl: (url) => ipcRenderer.invoke('shell:open-external', url),
  onNewNote: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('shortcut:new-note', handler);
    return () => {
      ipcRenderer.removeListener('shortcut:new-note', handler);
    };
  },
  setAlwaysOnTop: (flag: boolean) => ipcRenderer.invoke('window:set-always-on-top', flag),
  isAlwaysOnTop: () => ipcRenderer.invoke('window:is-always-on-top'),
  setOpacity: (opacity: number) => ipcRenderer.invoke('window:set-opacity', opacity),
  getOpacity: () => ipcRenderer.invoke('window:get-opacity'),
  setContentProtection: (enable: boolean) => ipcRenderer.invoke('window:set-content-protection', enable),
  getContentProtection: () => ipcRenderer.invoke('window:get-content-protection'),
  getRunningProcesses: () => ipcRenderer.invoke('system:get-running-processes'),
};

const api: AppApi = {
  auth: {
    login: () => ipcRenderer.invoke('auth:login'),
    logout: () => ipcRenderer.invoke('auth:logout'),
    getUser: () => ipcRenderer.invoke('auth:get-current-user'),
    refreshSession: () => ipcRenderer.invoke('auth:refresh-session'),
    devLogin: (customProfile) => ipcRenderer.invoke('auth:dev-login', customProfile),
    onAuthStateChanged: (callback: (user: UserProfile | null) => void) => {
      const handler = (_: any, user: UserProfile | null) => callback(user);
      ipcRenderer.on('auth:state-changed', handler);
      return () => {
        ipcRenderer.removeListener('auth:state-changed', handler);
      };
    },
  },
  tenant: {
    listTenants: () => ipcRenderer.invoke('tenant:list'),
    switchTenant: (id: string) => ipcRenderer.invoke('tenant:switch', id),
    createTenant: (name: string) => ipcRenderer.invoke('tenant:create', name),
    getActiveTenant: () => ipcRenderer.invoke('tenant:get-active'),
  },
  database: {
    analyzeLegacyDb: (path?: string) => ipcRenderer.invoke('database:analyze', path),
    migrateLegacyDb: (options?: any) => ipcRenderer.invoke('database:migrate', options),
    getSchemaVisualizerDefinition: () => ipcRenderer.invoke('database:get-schema-visualizer-definition'),
    getAuditLogs: (tenantId?: string) => ipcRenderer.invoke('database:get-audit-logs', tenantId),
  },
  backup: {
    createBackup: (options) => ipcRenderer.invoke('backup:create', options),
    importNotes: (options) => ipcRenderer.invoke('backup:import', options),
    listBackups: () => ipcRenderer.invoke('backup:list'),
  },
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);
contextBridge.exposeInMainWorld('api', api);
