import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { dialog, BrowserWindow } from 'electron';
import { Database } from 'sql.js';

export interface NoteRecord {
  id: string;
  title: string;
  content: string;
  category: string;
  tags: string[];
  isPinned: boolean;
  createdAt: string;
  updatedAt: string;
  voiceRecordings?: any[];
  tenantId?: string;
  authorId?: string;
  version?: number;
}

export interface NoteBackupPayload {
  version: string;
  format: 'aura-notes-backup';
  exportedAt: string;
  tenant: {
    id: string;
    name: string;
    slug: string;
  };
  stats: {
    totalNotes: number;
    totalVoiceRecordings: number;
    tagsCount: number;
  };
  notes: NoteRecord[];
}

export interface BackupOptions {
  tenantId?: string;
  userDataDir: string;
  db: Database;
  defaultFileName?: string;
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

export type ImportConflictStrategy = 'merge' | 'append' | 'replace';

export interface ImportOptions {
  filePath?: string;
  content?: string;
  tenantId?: string;
  strategy?: ImportConflictStrategy;
  userDataDir: string;
  db: Database;
  authorId?: string;
}

export interface ImportResult {
  success: boolean;
  canceled?: boolean;
  filePath?: string;
  importedCount: number;
  updatedCount: number;
  skippedCount: number;
  totalNotes: number;
  strategy: ImportConflictStrategy;
  error?: string;
}

export interface BackupFileInfo {
  fileName: string;
  filePath: string;
  fileSizeBytes: number;
  createdAt: string;
  type: 'manual' | 'migration' | 'snapshot';
}

/**
 * Loads notes scoped to tenant directly from Database instance
 */
function loadNotesFromDb(db: Database, targetTenantId?: string): NoteRecord[] {
  try {
    const colsRes = db.exec('PRAGMA table_info("notes");');
    const hasTenantId = colsRes.length > 0 && colsRes[0].values?.some((c) => String(c[1]).toLowerCase() === 'tenant_id');

    let query: string;
    let params: any[] = [];

    if (hasTenantId && targetTenantId) {
      query = `
        SELECT id, title, content, category, tags, is_pinned, created_at, updated_at, voice_recordings, tenant_id, author_id
        FROM notes
        WHERE tenant_id = ?
        ORDER BY is_pinned DESC, updated_at DESC;
      `;
      params = [targetTenantId];
    } else {
      query = `
        SELECT id, title, content, category, tags, is_pinned, created_at, updated_at, voice_recordings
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
        tenantId: row[9] ? String(row[9]) : undefined,
        authorId: row[10] ? String(row[10]) : undefined,
      });
    }
    stmt.free();
    return results;
  } catch (err) {
    console.error('[BackupManager] Error querying notes from DB:', err);
    return [];
  }
}

/**
 * Saves notes scoped to tenant directly into Database instance with atomic transaction
 */
function saveNotesToDb(
  db: Database,
  notes: NoteRecord[],
  targetTenantId: string,
  authorId: string
): void {
  const colsRes = db.exec('PRAGMA table_info("notes");');
  const hasTenantId = colsRes.length > 0 && colsRes[0].values?.some((c) => String(c[1]).toLowerCase() === 'tenant_id');

  db.run('BEGIN TRANSACTION;');
  try {
    if (hasTenantId) {
      const delStmt = db.prepare('DELETE FROM notes WHERE tenant_id = ?;');
      delStmt.run([targetTenantId]);
      delStmt.free();

      const insertStmt = db.prepare(`
        INSERT INTO notes (
          id, tenant_id, author_id, title, content, category, tags, is_pinned, created_at, updated_at, voice_recordings, version
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1);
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
        ]);
      }
      insertStmt.free();
    } else {
      db.run('DELETE FROM notes;');
      const stmt = db.prepare(`
        INSERT INTO notes (
          id, title, content, category, tags, is_pinned, created_at, updated_at, voice_recordings
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);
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
        ]);
      }
      stmt.free();
    }

    db.run('COMMIT;');
  } catch (err) {
    try {
      db.run('ROLLBACK;');
    } catch {}
    throw err;
  }
}

/**
 * Creates and exports a full backup bundle of notes to a user-chosen JSON file
 */
export async function createNotesBackup(
  mainWindow: BrowserWindow | null,
  options: BackupOptions
): Promise<BackupResult> {
  const { tenantId, userDataDir, db } = options;
  const targetTenantId = tenantId || 'tenant_personal_default';

  // Read tenant details if available
  let targetTenantName = 'Personal Workspace';
  let targetTenantSlug = 'personal-workspace';

  try {
    const tenantRes = db.exec(`SELECT name, slug FROM tenants WHERE id = '${targetTenantId}' LIMIT 1;`);
    if (tenantRes.length > 0 && tenantRes[0].values.length > 0) {
      targetTenantName = String(tenantRes[0].values[0][0]);
      targetTenantSlug = String(tenantRes[0].values[0][1]);
    }
  } catch {}

  const notes = loadNotesFromDb(db, targetTenantId);
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const defaultName = options.defaultFileName || `aura-notes-backup-${targetTenantSlug}-${dateStr}.json`;

  let chosenPath: string | undefined;

  if (mainWindow) {
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: 'Backup Notes & Workspaces',
      defaultPath: defaultName,
      filters: [
        { name: 'Aura Notes Backup (*.json)', extensions: ['json'] },
        { name: 'All Files (*.*)', extensions: ['*'] },
      ],
    });

    if (canceled || !filePath) {
      return { success: false, canceled: true, notesCount: 0 };
    }
    chosenPath = filePath;
  } else {
    // Non-window fallback: write to backups directory
    const backupsDir = path.join(userDataDir, 'backups');
    if (!fs.existsSync(backupsDir)) {
      fs.mkdirSync(backupsDir, { recursive: true });
    }
    chosenPath = path.join(backupsDir, defaultName);
  }

  // Calculate unique tags count
  const tagSet = new Set<string>();
  let voiceCount = 0;
  for (const n of notes) {
    if (n.tags && Array.isArray(n.tags)) {
      n.tags.forEach((t) => tagSet.add(t.toLowerCase()));
    }
    if (n.voiceRecordings && Array.isArray(n.voiceRecordings)) {
      voiceCount += n.voiceRecordings.length;
    }
  }

  const payload: NoteBackupPayload = {
    version: '2.0.0',
    format: 'aura-notes-backup',
    exportedAt: now.toISOString(),
    tenant: {
      id: targetTenantId,
      name: targetTenantName,
      slug: targetTenantSlug,
    },
    stats: {
      totalNotes: notes.length,
      totalVoiceRecordings: voiceCount,
      tagsCount: tagSet.size,
    },
    notes,
  };

  try {
    const jsonString = JSON.stringify(payload, null, 2);
    await fs.promises.writeFile(chosenPath, jsonString, 'utf-8');
    const stats = await fs.promises.stat(chosenPath);

    // Also write an audit log entry
    try {
      const auditStmt = db.prepare(`
        INSERT INTO audit_log (id, tenant_id, user_id, action, entity_type, entity_id, details, timestamp)
        VALUES (?, ?, ?, 'BACKUP_CREATED', 'backup', ?, ?, ?);
      `);
      auditStmt.run([
        `audit_${crypto.randomBytes(8).toString('hex')}`,
        targetTenantId,
        'usr_local_owner',
        path.basename(chosenPath),
        JSON.stringify({ notesCount: notes.length, fileSizeBytes: stats.size }),
        now.toISOString(),
      ]);
      auditStmt.free();
    } catch {}

    console.log(`[BackupManager] Successfully exported ${notes.length} note(s) to ${chosenPath}`);

    return {
      success: true,
      filePath: chosenPath,
      notesCount: notes.length,
      fileSizeBytes: stats.size,
      timestamp: now.toISOString(),
    };
  } catch (err: any) {
    console.error('[BackupManager] Failed to write backup file:', err);
    return {
      success: false,
      notesCount: 0,
      error: String(err.message || err),
    };
  }
}

/**
 * Imports notes from a backup JSON file or Markdown file with configurable conflict strategy
 */
export async function importNotesBackup(
  mainWindow: BrowserWindow | null,
  options: ImportOptions
): Promise<ImportResult> {
  const { userDataDir, db } = options;
  const targetTenantId = options.tenantId || 'tenant_personal_default';
  const authorId = options.authorId || 'usr_local_owner';
  const strategy: ImportConflictStrategy = options.strategy || 'merge';

  let targetFilePath = options.filePath;

  if (!targetFilePath && !options.content && mainWindow) {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: 'Import Notes',
      properties: ['openFile'],
      filters: [
        { name: 'Supported Files (*.json, *.md, *.txt)', extensions: ['json', 'md', 'txt'] },
        { name: 'Aura Notes Backup (*.json)', extensions: ['json'] },
        { name: 'Markdown Document (*.md)', extensions: ['md'] },
        { name: 'Text Document (*.txt)', extensions: ['txt'] },
        { name: 'All Files (*.*)', extensions: ['*'] },
      ],
    });

    if (canceled || !filePaths || filePaths.length === 0) {
      return {
        success: false,
        canceled: true,
        importedCount: 0,
        updatedCount: 0,
        skippedCount: 0,
        totalNotes: 0,
        strategy,
      };
    }
    targetFilePath = filePaths[0];
  }

  let rawContent = options.content || '';
  if (!rawContent && targetFilePath) {
    try {
      rawContent = await fs.promises.readFile(targetFilePath, 'utf-8');
    } catch (readErr: any) {
      return {
        success: false,
        importedCount: 0,
        updatedCount: 0,
        skippedCount: 0,
        totalNotes: 0,
        strategy,
        error: `Could not read file: ${readErr.message}`,
      };
    }
  }

  const ext = targetFilePath ? path.extname(targetFilePath).toLowerCase() : '.json';
  let incomingNotes: NoteRecord[] = [];

  // Parse according to format
  if (ext === '.md' || ext === '.txt') {
    // Single markdown/text file import
    const baseName = targetFilePath ? path.basename(targetFilePath, ext) : 'Imported Document';
    const nowIso = new Date().toISOString();
    incomingNotes.push({
      id: `note_${crypto.randomBytes(6).toString('hex')}`,
      title: baseName.replace(/[-_]/g, ' '),
      content: rawContent,
      category: 'Imported',
      tags: ['imported'],
      isPinned: false,
      createdAt: nowIso,
      updatedAt: nowIso,
      voiceRecordings: [],
    });
  } else {
    // JSON backup format
    try {
      const parsed = JSON.parse(rawContent);
      if (Array.isArray(parsed)) {
        incomingNotes = parsed;
      } else if (parsed && Array.isArray(parsed.notes)) {
        incomingNotes = parsed.notes;
      } else {
        throw new Error('Unrecognized backup JSON schema: missing notes array');
      }
    } catch (parseErr: any) {
      return {
        success: false,
        filePath: targetFilePath,
        importedCount: 0,
        updatedCount: 0,
        skippedCount: 0,
        totalNotes: 0,
        strategy,
        error: `Invalid JSON format: ${parseErr.message}`,
      };
    }
  }

  if (incomingNotes.length === 0) {
    return {
      success: true,
      filePath: targetFilePath,
      importedCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      totalNotes: 0,
      strategy,
    };
  }

  // Load existing notes directly from DB
  const existingNotes = loadNotesFromDb(db, targetTenantId);
  const existingMap = new Map<string, NoteRecord>();
  for (const n of existingNotes) {
    existingMap.set(n.id, n);
  }

  let importedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;

  const finalNotesMap = new Map<string, NoteRecord>();

  if (strategy === 'replace') {
    for (const inNote of incomingNotes) {
      const cleanNote = sanitizeIncomingNote(inNote, targetTenantId, authorId);
      finalNotesMap.set(cleanNote.id, cleanNote);
      importedCount++;
    }
  } else if (strategy === 'append') {
    for (const ex of existingNotes) {
      finalNotesMap.set(ex.id, ex);
    }
    for (const inNote of incomingNotes) {
      const cleanNote = sanitizeIncomingNote(inNote, targetTenantId, authorId);
      cleanNote.id = `note_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      finalNotesMap.set(cleanNote.id, cleanNote);
      importedCount++;
    }
  } else {
    // 'merge' strategy: if ID matches, update; else add
    for (const ex of existingNotes) {
      finalNotesMap.set(ex.id, ex);
    }
    for (const inNote of incomingNotes) {
      const cleanNote = sanitizeIncomingNote(inNote, targetTenantId, authorId);
      if (finalNotesMap.has(cleanNote.id)) {
        finalNotesMap.set(cleanNote.id, cleanNote);
        updatedCount++;
      } else {
        finalNotesMap.set(cleanNote.id, cleanNote);
        importedCount++;
      }
    }
  }

  const finalNotesArray = Array.from(finalNotesMap.values());

  try {
    // Save into database with transaction
    saveNotesToDb(db, finalNotesArray, targetTenantId, authorId);

    // Audit log
    try {
      const nowIso = new Date().toISOString();
      const auditStmt = db.prepare(`
        INSERT INTO audit_log (id, tenant_id, user_id, action, entity_type, entity_id, details, timestamp)
        VALUES (?, ?, ?, 'IMPORT_NOTES', 'backup', ?, ?, ?);
      `);
      auditStmt.run([
        `audit_${crypto.randomBytes(8).toString('hex')}`,
        targetTenantId,
        authorId,
        targetFilePath ? path.basename(targetFilePath) : 'direct_import',
        JSON.stringify({
          importedCount,
          updatedCount,
          strategy,
          totalResultingNotes: finalNotesArray.length,
        }),
        nowIso,
      ]);
      auditStmt.free();
    } catch {}

    console.log(
      `[BackupManager] Import complete (${strategy}): ${importedCount} added, ${updatedCount} updated, total ${finalNotesArray.length}`
    );

    return {
      success: true,
      filePath: targetFilePath,
      importedCount,
      updatedCount,
      skippedCount,
      totalNotes: finalNotesArray.length,
      strategy,
    };
  } catch (saveErr: any) {
    console.error('[BackupManager] Failed to persist imported notes:', saveErr);
    return {
      success: false,
      filePath: targetFilePath,
      importedCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      totalNotes: existingNotes.length,
      strategy,
      error: `Failed to save imported notes: ${saveErr.message || saveErr}`,
    };
  }
}

/**
 * Lists available backup files in userData/backups
 */
export async function listRecentBackups(userDataDir: string): Promise<BackupFileInfo[]> {
  const backupsDir = path.join(userDataDir, 'backups');
  if (!fs.existsSync(backupsDir)) {
    return [];
  }

  try {
    const files = await fs.promises.readdir(backupsDir);
    const results: BackupFileInfo[] = [];

    for (const f of files) {
      const fullPath = path.join(backupsDir, f);
      try {
        const stat = await fs.promises.stat(fullPath);
        if (stat.isFile()) {
          let type: 'manual' | 'migration' | 'snapshot' = 'manual';
          if (f.includes('legacy') || f.includes('pre-multitenant')) {
            type = 'migration';
          } else if (f.endsWith('.bak')) {
            type = 'snapshot';
          }

          results.push({
            fileName: f,
            filePath: fullPath,
            fileSizeBytes: stat.size,
            createdAt: stat.mtime.toISOString(),
            type,
          });
        }
      } catch {}
    }

    results.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return results;
  } catch (err) {
    console.warn('[BackupManager] Failed to list backups:', err);
    return [];
  }
}

/**
 * Sanitizes and normalizes an incoming note to conform to multi-tenant schema requirements
 */
function sanitizeIncomingNote(
  raw: any,
  tenantId: string,
  authorId: string
): NoteRecord {
  const nowIso = new Date().toISOString();

  let tags: string[] = [];
  if (Array.isArray(raw.tags)) {
    tags = raw.tags.map((t: any) => String(t).trim()).filter(Boolean);
  } else if (typeof raw.tags === 'string') {
    try {
      const parsed = JSON.parse(raw.tags);
      if (Array.isArray(parsed)) tags = parsed;
    } catch {
      tags = raw.tags.split(',').map((s: string) => s.trim()).filter(Boolean);
    }
  }

  let voiceRecordings: any[] = [];
  if (Array.isArray(raw.voiceRecordings)) {
    voiceRecordings = raw.voiceRecordings;
  }

  return {
    id: raw.id ? String(raw.id) : `note_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    title: raw.title ? String(raw.title).trim() : 'Untitled Note',
    content: raw.content ? String(raw.content) : '',
    category: raw.category ? String(raw.category).trim() : 'General',
    tags,
    isPinned: Boolean(raw.isPinned || raw.is_pinned),
    createdAt: raw.createdAt || raw.created_at || nowIso,
    updatedAt: raw.updatedAt || raw.updated_at || nowIso,
    voiceRecordings,
    tenantId,
    authorId,
    version: typeof raw.version === 'number' ? raw.version : 1,
  };
}
