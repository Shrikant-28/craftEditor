import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';

/**
 * Initializes `window.electronAPI` and `window.api` adapters backed by Tauri v2
 * commands & WebviewWindow APIs when running inside the Tauri v2 runtime.
 * No-ops safely in Electron or standard web browsers/tests.
 */
export function initTauriBridge(): void {
  if (typeof window === 'undefined') return;
  const isTauri = Boolean((window as any).__TAURI_INTERNALS__);
  if (!isTauri || (window as any).electronAPI) return;

  const appWindow = getCurrentWindow();

  (window as any).electronAPI = {
    minimize: () => appWindow.minimize(),
    maximize: async () => {
      const maxed = await appWindow.isMaximized();
      if (maxed) {
        await appWindow.unmaximize();
      } else {
        await appWindow.maximize();
      }
    },
    close: () => appWindow.close(),
    isMaximized: () => appWindow.isMaximized(),
    onMaximizedChange: (cb: (isMaximized: boolean) => void) => {
      let unlisten: (() => void) | undefined;
      appWindow
        .onResized(async () => {
          cb(await appWindow.isMaximized());
        })
        .then((fn: () => void) => {
          unlisten = fn;
        })
        .catch(() => {});
      return () => {
        unlisten?.();
      };
    },
    getAppVersion: () => invoke<string>('get_app_version'),
    setAlwaysOnTop: (flag: boolean) => appWindow.setAlwaysOnTop(flag),
    setOpacity: async () => true,
    setContentProtection: (isProtected: boolean) =>
      invoke<boolean>('window_set_content_protection', { isProtected }),
    getRunningProcesses: () => invoke<string[]>('get_running_processes'),
    loadNotes: () => invoke('load_notes'),
    saveNotes: (notes: any[]) => invoke('save_notes', { notes }),
    exportNote: (noteData: { title: string; content: string }) =>
      invoke('export_note', noteData),
    backupNotes: (options?: { tenantId?: string }) =>
      invoke('backup_create', { tenantId: options?.tenantId }),
    importNotes: (options?: any) => invoke('backup_import', options || {}),
    listBackups: () => invoke('backup_list'),
    onNewNote: () => () => {},
  };

  (window as any).api = {
    auth: {
      login: async () => ({ success: false, error: 'Use local workspace or configure OAuth client in Tauri' }),
      logout: () => invoke('auth_logout'),
      getUser: () => invoke('auth_get_user'),
      refreshSession: async () => ({ success: false }),
      onAuthStateChanged: () => () => {},
    },
    tenant: {
      listTenants: () => invoke('tenant_list'),
      getActiveTenant: () => invoke('tenant_get_active'),
      switchTenant: (tenantId: string) => invoke('tenant_switch', { tenantId }),
      createTenant: (name: string) => invoke('tenant_create', { name }),
    },
    database: {
      analyzeLegacyDb: () => invoke('db_analyze_legacy'),
      migrateLegacyDb: async () => ({ success: true, notesMigrated: 0, tagsNormalized: 0, errors: [] }),
      getSchemaVisualizerDefinition: () => invoke('db_get_schema_definition'),
      getAuditLogs: (tenantId?: string) => invoke('db_get_audit_logs', { tenantId }),
    },
    backup: {
      createBackup: (options?: { tenantId?: string }) =>
        invoke('backup_create', { tenantId: options?.tenantId }),
      importNotes: (options?: any) => invoke('backup_import', options || {}),
      listBackups: () => invoke('backup_list'),
    },
  };
}
