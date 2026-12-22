import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import initSqlJs, { Database, SqlJsStatic } from 'sql.js';
import {
  MULTI_TENANT_SCHEMA_DDL, TenantRole,
  TenantType
} from './database/schema';
import { analyzeDatabase, SchemaAnalysisReport, TableMetadata } from './database/analyzer';
import { migrateLegacyDatabase, MigrationOptions, MigrationResult } from './database/migrator';
import {
  createNotesBackup,
  importNotesBackup,
  listRecentBackups,
  BackupResult,
  ImportResult,
  ImportConflictStrategy,
  BackupFileInfo,
} from './database/backupManager';

export interface NoteRecord {
  id: string;
  title: string;
  content: string;
  category: string;
  tags: string[];
  isPinned: boolean;
  isLocked?: boolean;
  lockHash?: string;
  createdAt: string;
  updatedAt: string;
  voiceRecordings?: any[];
  tenantId?: string;
  authorId?: string;
  version?: number;
}

export interface TenantInfo {
  id: string;
  name: string;
  slug: string;
  type: TenantType;
  ownerId: string;
  role?: TenantRole;
  notesCount?: number;
  createdAt: string;
  updatedAt: string;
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

let SQL: SqlJsStatic | null = null;
let db: Database | null = null;
let sqliteFilePath = '';
let currentUserDataDir = '';
let activeTenantId: string | null = null;

function getSqlWasmPath(): string {
  const candidates = [
    path.join(__dirname, 'sql-wasm.wasm'),
    path.join(__dirname, '../dist-electron/sql-wasm.wasm'),
    path.join(process.resourcesPath || '', 'sql-wasm.wasm'),
    path.join(process.resourcesPath || '', 'dist-electron', 'sql-wasm.wasm'),
    path.join(__dirname, '../node_modules/sql.js/dist/sql-wasm.wasm'),
    path.join(process.cwd(), 'node_modules/sql.js/dist/sql-wasm.wasm'),
    path.join(process.cwd(), 'dist-electron/sql-wasm.wasm'),
  ];
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return candidates[0];
}

/**
 * Initializes the SQLite Database engine and loads or creates aura_notes.sqlite
 */
export async function initDatabase(userDataDir: string): Promise<void> {
  currentUserDataDir = userDataDir;
  sqliteFilePath = path.join(userDataDir, 'aura_notes.sqlite');

  if (!SQL) {
    const wasmPath = getSqlWasmPath();
    SQL = await initSqlJs({
      locateFile: () => wasmPath,
    });
  }

  // Load existing SQLite database file if it exists
  if (fs.existsSync(sqliteFilePath)) {
    try {
      const fileBuffer = await fs.promises.readFile(sqliteFilePath);
      db = new SQL.Database(fileBuffer);
    } catch (err) {
      console.error('Failed to load existing SQLite database, creating new:', err);
      db = new SQL.Database();
    }
  } else {
    db = new SQL.Database();
  }

  // Check current schema state
  const analysis = await analyzeDatabase(db);

  if (analysis.isLegacy) {
    console.log('[Database] Detected legacy schema. Initializing base tables or preserving legacy state for migration...');
    // Create base tables if fresh database
    if (analysis.tables.length === 0) {
      db.run(MULTI_TENANT_SCHEMA_DDL);
      ensureDefaultTenant();
    }
  } else {
    // Schema already has multi-tenancy
    db.run(MULTI_TENANT_SCHEMA_DDL);
    ensureDefaultTenant();
  }

  // Ensure active tenant is resolved
  const tenants = listTenants();
  if (tenants.length > 0) {
    activeTenantId = tenants[0].id;
  }

  // Automatic legacy migration: if JSON store exists but SQLite has 0 rows, migrate data
  await migrateFromJsonStoreIfEmpty(userDataDir);
}

/**
 * Ensures at least one default tenant and user exist
 */
function ensureDefaultTenant(): void {
  if (!db) return;

  try {
    const tenantsRes = db.exec('SELECT COUNT(*) FROM tenants;');
    const count = tenantsRes.length > 0 && tenantsRes[0].values.length > 0 ? (tenantsRes[0].values[0][0] as number) : 0;

    if (count === 0) {
      const defaultUserId = 'usr_local_owner';
      const defaultTenantId = 'tenant_personal_default';
      const nowIso = new Date().toISOString();

      db.run(`
        INSERT OR IGNORE INTO users (id, email, display_name, avatar_url, created_at, updated_at)
        VALUES ('${defaultUserId}', 'owner@auranotes.local', 'Primary Workspace Owner', '', '${nowIso}', '${nowIso}');

        INSERT OR IGNORE INTO tenants (id, name, slug, type, owner_id, settings, created_at, updated_at)
        VALUES ('${defaultTenantId}', 'Personal Workspace', 'personal-workspace', 'personal', '${defaultUserId}', '{}', '${nowIso}', '${nowIso}');

        INSERT OR IGNORE INTO tenant_members (id, tenant_id, user_id, role, joined_at)
        VALUES ('tm_default', '${defaultTenantId}', '${defaultUserId}', 'owner', '${nowIso}');
      `);

      activeTenantId = defaultTenantId;
      persistDatabase();
    }
  } catch (err) {
    console.warn('[Database] ensureDefaultTenant skipped/failed:', err);
  }
}

async function migrateFromJsonStoreIfEmpty(userDataDir: string): Promise<void> {
  if (!db) return;

  const res = db.exec('SELECT COUNT(*) FROM notes');
  const count = res.length > 0 && res[0].values.length > 0 ? (res[0].values[0][0] as number) : 0;
  if (count > 0) return;

  const legacyJsonPath = path.join(userDataDir, 'aura_notes_store.json');
  if (fs.existsSync(legacyJsonPath)) {
    try {
      const raw = await fs.promises.readFile(legacyJsonPath, 'utf-8');
      const legacyNotes = JSON.parse(raw);
      if (Array.isArray(legacyNotes) && legacyNotes.length > 0) {
        console.log(`Migrating ${legacyNotes.length} legacy notes into SQLite...`);
        await saveAllNotes(legacyNotes);
      }
    } catch (err) {
      console.warn('Legacy JSON migration skipped:', err);
    }
  }
}

/**
 * Returns list of all tenants in database
 */
export function listTenants(userId?: string): TenantInfo[] {
  if (!db) return [];

  try {
    const hasTenants = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='tenants';");
    if (hasTenants.length === 0 || hasTenants[0].values.length === 0) {
      return [];
    }

    let sqlQuery = `
      SELECT t.id, t.name, t.slug, t.type, t.owner_id, t.created_at, t.updated_at,
             (SELECT COUNT(*) FROM notes n WHERE n.tenant_id = t.id) as note_count
      FROM tenants t
    `;

    if (userId) {
      sqlQuery += `
        INNER JOIN tenant_members tm ON tm.tenant_id = t.id
        WHERE tm.user_id = '${userId}'
      `;
    }

    sqlQuery += ' ORDER BY t.created_at ASC;';

    const res = db.exec(sqlQuery);
    if (res.length === 0 || !res[0].values) return [];

    return res[0].values.map((row) => ({
      id: String(row[0]),
      name: String(row[1]),
      slug: String(row[2]),
      type: (row[3] as TenantType) || 'personal',
      ownerId: String(row[4]),
      createdAt: String(row[5]),
      updatedAt: String(row[6]),
      notesCount: Number(row[7] || 0),
    }));
  } catch (err) {
    console.error('Failed to list tenants:', err);
    return [];
  }
}

/**
 * Creates a new tenant workspace
 */
export function createTenant(
  name: string,
  userId?: string,
  type: TenantType = 'team'
): TenantInfo {
  if (!db) throw new Error('Database is not initialized');

  const creatorUserId = userId || 'usr_local_owner';
  const tenantId = `tenant_${crypto.randomBytes(6).toString('hex')}`;
  const slug = `${name.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${crypto.randomBytes(3).toString('hex')}`;
  const nowIso = new Date().toISOString();

  db.run('BEGIN TRANSACTION;');
  try {
    const stmt = db.prepare(`
      INSERT INTO tenants (id, name, slug, type, owner_id, settings, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, '{}', ?, ?);
    `);
    stmt.run([tenantId, name, slug, type, creatorUserId, nowIso, nowIso]);
    stmt.free();

    const memStmt = db.prepare(`
      INSERT INTO tenant_members (id, tenant_id, user_id, role, joined_at)
      VALUES (?, ?, ?, 'owner', ?);
    `);
    memStmt.run([`tm_${crypto.randomBytes(6).toString('hex')}`, tenantId, creatorUserId, nowIso]);
    memStmt.free();

    const auditStmt = db.prepare(`
      INSERT INTO audit_log (id, tenant_id, user_id, action, entity_type, entity_id, details, timestamp)
      VALUES (?, ?, ?, 'CREATE_TENANT', 'tenant', ?, ?, ?);
    `);
    auditStmt.run([
      `audit_${crypto.randomBytes(8).toString('hex')}`,
      tenantId,
      creatorUserId,
      tenantId,
      JSON.stringify({ name, slug, type }),
      nowIso,
    ]);
    auditStmt.free();

    db.run('COMMIT;');
    persistDatabase();

    return {
      id: tenantId,
      name,
      slug,
      type,
      ownerId: creatorUserId,
      notesCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } catch (err) {
    try {
      db.run('ROLLBACK;');
    } catch {}
    throw err;
  }
}

/**
 * Switches the active tenant partition
 */
export function switchTenant(tenantId: string): { success: boolean; tenant: TenantInfo } {
  const tenants = listTenants();
  const target = tenants.find((t) => t.id === tenantId);
  if (!target) {
    throw new Error(`Tenant not found: ${tenantId}`);
  }

  activeTenantId = tenantId;
  console.log(`[Database] Switched active tenant to: ${target.name} (${target.id})`);
  return { success: true, tenant: target };
}

/**
 * Returns currently active tenant
 */
export function getActiveTenant(): TenantInfo | null {
  const tenants = listTenants();
  if (tenants.length === 0) return null;
  if (!activeTenantId) {
    activeTenantId = tenants[0].id;
  }
  return tenants.find((t) => t.id === activeTenantId) || tenants[0];
}

/**
 * Sets active tenant ID explicitly
 */
export function setActiveTenant(tenantId: string): void {
  activeTenantId = tenantId;
}

/**
 * Loads notes scoped to specific tenant (or currently active tenant)
 */
function ensureNoteLockColumns(targetDb: any) {
  try {
    const colsRes = targetDb.exec('PRAGMA table_info("notes");');
    if (colsRes.length === 0 || !colsRes[0].values) return;
    const colNames = new Set(colsRes[0].values.map((c: any[]) => String(c[1]).toLowerCase()));
    if (!colNames.has('is_locked')) {
      targetDb.run('ALTER TABLE notes ADD COLUMN is_locked INTEGER NOT NULL DEFAULT 0;');
    }
    if (!colNames.has('lock_hash')) {
      targetDb.run('ALTER TABLE notes ADD COLUMN lock_hash TEXT;');
    }
  } catch (err) {
    console.warn('Could not verify/add note lock columns:', err);
  }
}

export function loadNotes(tenantId?: string): NoteRecord[] {
  if (!db) return [];

  const targetTenantId = tenantId || activeTenantId;

  try {
    ensureNoteLockColumns(db);
    // Check if notes table has tenant_id column
    const colsRes = db.exec('PRAGMA table_info("notes");');
    const hasTenantId = colsRes.length > 0 && colsRes[0].values?.some((c) => String(c[1]).toLowerCase() === 'tenant_id');

    let query: string;
    let params: any[] = [];

    if (hasTenantId && targetTenantId) {
      query = `
        SELECT id, title, content, category, tags, is_pinned, created_at, updated_at, voice_recordings, tenant_id, author_id, is_locked, lock_hash
        FROM notes
        WHERE tenant_id = ?
        ORDER BY is_pinned DESC, updated_at DESC;
      `;
      params = [targetTenantId];
    } else {
      // Legacy unpartitioned load
      query = `
        SELECT id, title, content, category, tags, is_pinned, created_at, updated_at, voice_recordings, is_locked, lock_hash
        FROM notes
        ORDER BY is_pinned DESC, updated_at DESC;
      `;
    }

    const stmt = db.prepare(query);
    const results: NoteRecord[] = [];

    if (params.length > 0) {
      stmt.bind(params);
    }

    while (stmt.step()) {
      const row = stmt.get();
      let tags: string[] = [];
      try {
        tags = JSON.parse((row[4] as string) || '[]');
      } catch {
        tags = [];
      }

      let voiceRecordings: any[] = [];
      try {
        voiceRecordings = JSON.parse((row[8] as string) || '[]');
      } catch {
        voiceRecordings = [];
      }

      results.push({
        id: String(row[0]),
        title: String(row[1] || ''),
        content: String(row[2] || ''),
        category: String(row[3] || 'General'),
        tags,
        isPinned: Boolean(row[5]),
        createdAt: String(row[6]),
        updatedAt: String(row[7]),
        voiceRecordings,
        tenantId: hasTenantId && targetTenantId && row[9] ? String(row[9]) : undefined,
        authorId: hasTenantId && targetTenantId && row[10] ? String(row[10]) : undefined,
        isLocked: Boolean(hasTenantId && targetTenantId ? row[11] : row[9]),
        lockHash:
          hasTenantId && targetTenantId
            ? row[12]
              ? String(row[12])
              : undefined
            : row[10]
            ? String(row[10])
            : undefined,
      });
    }
    stmt.free();

    return results;
  } catch (err) {
    console.error('SQLite query error in loadNotes:', err);
    return [];
  }
}

/**
 * Loads all notes (delegates to loadNotes for backward compatibility)
 */
export function loadAllNotes(): NoteRecord[] {
  return loadNotes();
}

/**
 * Saves notes scoped to tenant with atomic transaction and persistence
 */
export async function saveNotes(
  notes: NoteRecord[],
  tenantId?: string
): Promise<{ success: boolean; filePath: string; count: number }> {
  if (!db) {
    throw new Error('SQLite database is not initialized');
  }

  const targetTenantId = tenantId || activeTenantId || 'tenant_personal_default';
  const authorId = 'usr_local_owner';

  try {
    ensureNoteLockColumns(db);
    const colsRes = db.exec('PRAGMA table_info("notes");');
    const hasTenantId = colsRes.length > 0 && colsRes[0].values?.some((c) => String(c[1]).toLowerCase() === 'tenant_id');

    db.run('BEGIN TRANSACTION;');

    if (hasTenantId) {
      // Delete existing notes for this tenant only (strict partition isolation)
      const delStmt = db.prepare('DELETE FROM notes WHERE tenant_id = ?;');
      delStmt.run([targetTenantId]);
      delStmt.free();

      const insertStmt = db.prepare(`
        INSERT INTO notes (
          id, tenant_id, author_id, title, content, category, tags, is_pinned, created_at, updated_at, voice_recordings, is_locked, lock_hash, version
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      `);

      for (const note of notes) {
        insertStmt.run([
          note.id,
          targetTenantId,
          note.authorId || authorId,
          note.title || 'Untitled Note',
          note.content || '',
          note.category || 'General',
          JSON.stringify(note.tags || []),
          note.isPinned ? 1 : 0,
          note.createdAt || new Date().toISOString(),
          note.updatedAt || new Date().toISOString(),
          JSON.stringify(note.voiceRecordings || []),
          note.isLocked ? 1 : 0,
          note.lockHash || null,
        ]);
      }
      insertStmt.free();
    } else {
      // Legacy unpartitioned fallback
      db.run('DELETE FROM notes;');
      const stmt = db.prepare(`
        INSERT INTO notes (
          id, title, content, category, tags, is_pinned, created_at, updated_at, voice_recordings, is_locked, lock_hash
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const note of notes) {
        stmt.run([
          note.id,
          note.title || 'Untitled Note',
          note.content || '',
          note.category || 'General',
          JSON.stringify(note.tags || []),
          note.isPinned ? 1 : 0,
          note.createdAt || new Date().toISOString(),
          note.updatedAt || new Date().toISOString(),
          JSON.stringify(note.voiceRecordings || []),
          note.isLocked ? 1 : 0,
          note.lockHash || null,
        ]);
      }
      stmt.free();
    }

    db.run('COMMIT;');
    persistDatabase();

    return { success: true, filePath: sqliteFilePath, count: notes.length };
  } catch (err) {
    try {
      db.run('ROLLBACK;');
    } catch {}
    console.error('Failed to save notes to SQLite:', err);
    throw err;
  }
}

/**
 * Saves all notes (backward-compatibility wrapper)
 */
export async function saveAllNotes(notes: NoteRecord[]): Promise<{ success: boolean; filePath: string; count: number }> {
  return saveNotes(notes);
}

/**
 * Returns audit log entries for tenant
 */
export function getAuditLogs(tenantId?: string): any[] {
  if (!db) return [];
  const targetTenantId = tenantId || activeTenantId;

  try {
    const hasAudit = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='audit_log';");
    if (hasAudit.length === 0 || hasAudit[0].values.length === 0) return [];

    let query = 'SELECT id, tenant_id, user_id, action, entity_type, entity_id, details, timestamp FROM audit_log';
    if (targetTenantId) {
      query += ` WHERE tenant_id = '${targetTenantId}'`;
    }
    query += ' ORDER BY timestamp DESC LIMIT 100;';

    const res = db.exec(query);
    if (res.length === 0 || !res[0].values) return [];

    return res[0].values.map((row) => ({
      id: String(row[0]),
      tenantId: String(row[1]),
      userId: row[2] ? String(row[2]) : null,
      action: String(row[3]),
      entityType: String(row[4]),
      entityId: String(row[5]),
      details: row[6] ? JSON.parse(String(row[6])) : {},
      timestamp: String(row[7]),
    }));
  } catch (err) {
    console.error('Failed to query audit log:', err);
    return [];
  }
}

/**
 * Introspects legacy database
 */
export async function analyzeLegacyDb(filePath?: string): Promise<SchemaAnalysisReport> {
  const targetPath = filePath || sqliteFilePath;
  if (db && (!filePath || filePath === sqliteFilePath)) {
    return analyzeDatabase(db);
  }
  return analyzeDatabase(targetPath);
}

/**
 * Migrates database to multi-tenant schema
 */
export async function migrateLegacyDb(options?: Partial<MigrationOptions>): Promise<MigrationResult> {
  if (!db) {
    throw new Error('Database is not initialized');
  }

  const migrationOpts: MigrationOptions = {
    userDataDir: currentUserDataDir,
    dbFilePath: sqliteFilePath,
    defaultTenantName: options?.defaultTenantName || 'Personal Workspace',
    primaryUser: options?.primaryUser,
    ...options,
  };

  const result = await migrateLegacyDatabase(db, migrationOpts);
  if (result.success) {
    activeTenantId = result.defaultTenantId;
  }
  return result;
}

/**
 * Returns visualizer definition (Mermaid ER diagram and table stats)
 */
export async function getSchemaVisualizerDefinition(): Promise<{
  mermaidDiagram: string;
  tables: TableMetadata[];
  stats: DatabaseStats;
}> {
  if (!db) {
    throw new Error('Database is not initialized');
  }

  const report = await analyzeDatabase(db);
  const stats = getDatabaseStats();

  return {
    mermaidDiagram: report.mermaidDiagram,
    tables: report.tables,
    stats,
  };
}

/**
 * Backs up all notes in current/specified tenant to a JSON file
 */
export async function backupNotes(
  mainWindow: any,
  tenantId?: string,
  defaultFileName?: string
): Promise<BackupResult> {
  if (!db) throw new Error('Database is not initialized');
  return createNotesBackup(mainWindow, {
    userDataDir: currentUserDataDir,
    db,
    tenantId,
    defaultFileName,
  });
}

/**
 * Imports notes from a backup or markdown file with conflict resolution
 */
export async function importNotes(
  mainWindow: any,
  options?: {
    filePath?: string;
    content?: string;
    tenantId?: string;
    strategy?: ImportConflictStrategy;
    authorId?: string;
  }
): Promise<ImportResult> {
  if (!db) throw new Error('Database is not initialized');
  return importNotesBackup(mainWindow, {
    userDataDir: currentUserDataDir,
    db,
    tenantId: options?.tenantId,
    filePath: options?.filePath,
    content: options?.content,
    strategy: options?.strategy,
    authorId: options?.authorId,
  });
}

/**
 * Returns list of recent backup files
 */
export async function getBackupsList(): Promise<BackupFileInfo[]> {
  return listRecentBackups(currentUserDataDir);
}

/**
 * Persists SQLite binary to disk
 */
function persistDatabase(): void {
  if (!db || !sqliteFilePath) return;
  try {
    const binary = db.export();
    fs.writeFileSync(sqliteFilePath, Buffer.from(binary));
  } catch (err) {
    console.error('Failed to persist SQLite database:', err);
  }
}

/**
 * Retrieves SQLite database statistics
 */
export function getDatabaseStats(): DatabaseStats {
  let fileSizeBytes = 0;
  if (sqliteFilePath && fs.existsSync(sqliteFilePath)) {
    try {
      fileSizeBytes = fs.statSync(sqliteFilePath).size;
    } catch {}
  }

  let totalNotes = 0;
  let totalVoiceRecordings = 0;
  let tenantCount = 0;
  let schemaVersion = 'v1.2-legacy';

  if (db) {
    try {
      const res = db.exec('SELECT COUNT(*) FROM notes');
      if (res.length > 0 && res[0].values.length > 0) {
        totalNotes = res[0].values[0][0] as number;
      }
    } catch {}

    try {
      const tenants = listTenants();
      tenantCount = tenants.length;
      if (tenantCount > 0) {
        schemaVersion = 'v2.0-multitenant';
      }
    } catch {}

    const all = loadNotes();
    totalVoiceRecordings = all.reduce((sum, n) => sum + (n.voiceRecordings?.length || 0), 0);
  }

  return {
    filePath: sqliteFilePath,
    fileSizeBytes,
    totalNotes,
    totalVoiceRecordings,
    engine: 'SQLite 3 (sql.js WASM Multi-Tenant)',
    tenantCount,
    activeTenantId: activeTenantId || undefined,
    schemaVersion,
  };
}

/**
 * Closes the SQLite database
 */
export function closeDatabase(): void {
  if (db) {
    try {
      persistDatabase();
      db.close();
    } catch {}
    db = null;
  }
}
