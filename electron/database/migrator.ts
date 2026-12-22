import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { Database } from 'sql.js';
import { analyzeDatabase, SchemaAnalysisReport } from './analyzer';
import {
  MULTI_TENANT_BASE_TABLES_DDL,
  MULTI_TENANT_NOTES_TABLE_DDL,
  MULTI_TENANT_INDEXES_DDL,
  generateSchemaMermaidDefinition,
} from './schema';

export interface MigrationOptions {
  dbFilePath?: string;
  userDataDir: string;
  primaryUser?: {
    id?: string;
    email?: string;
    name?: string;
    picture?: string;
  };
  defaultTenantName?: string;
  defaultTenantSlug?: string;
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

/**
 * Executes a zero-data-loss transactional database migration from legacy schema to multi-tenant schema
 */
export async function migrateLegacyDatabase(
  db: Database,
  options: MigrationOptions
): Promise<MigrationResult> {
  const { userDataDir } = options;
  const dbFilePath = options.dbFilePath || path.join(userDataDir, 'aura_notes.sqlite');

  // 1. Initial Introspection
  const preAnalysis = await analyzeDatabase(db);

  // 2. Safety Backup creation prior to modification
  const backupsDir = path.join(userDataDir, 'backups');
  if (!fs.existsSync(backupsDir)) {
    fs.mkdirSync(backupsDir, { recursive: true });
  }

  const primaryBackupPath = path.join(backupsDir, 'legacy-pre-multitenant.bak');
  const timestampBackupPath = path.join(backupsDir, `legacy-${Date.now()}.bak`);

  try {
    if (fs.existsSync(dbFilePath)) {
      fs.copyFileSync(dbFilePath, primaryBackupPath);
      fs.copyFileSync(dbFilePath, timestampBackupPath);
      console.log(`[Migrator] Legacy database backed up to: ${primaryBackupPath}`);
    } else {
      // If DB file does not exist on disk yet, export current in-memory DB to backup
      const exported = db.export();
      fs.writeFileSync(primaryBackupPath, Buffer.from(exported));
      fs.writeFileSync(timestampBackupPath, Buffer.from(exported));
      console.log(`[Migrator] In-memory database exported to backup: ${primaryBackupPath}`);
    }
  } catch (backupErr) {
    console.error('[Migrator] Backup creation failed:', backupErr);
    throw new Error(`Failed to create database backup before migration: ${backupErr}`);
  }

  // 3. Prepare identity and workspace defaults
  const userId = options.primaryUser?.id || 'usr_local_owner';
  const userEmail = options.primaryUser?.email || 'owner@auranotes.local';
  const userName = options.primaryUser?.name || 'Workspace Owner';
  const userAvatar = options.primaryUser?.picture || '';

  const tenantId = `tenant_${crypto.randomBytes(6).toString('hex')}`;
  const tenantName = options.defaultTenantName || 'Personal Workspace';
  const tenantSlug =
    options.defaultTenantSlug ||
    tenantName
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '-')
      .replace(/-+/g, '-');
  const nowIso = new Date().toISOString();

  let finalTenantId = tenantId;
  let notesMigrated = 0;
  let tagsCreated = 0;
  let noteTagsCreated = 0;
  const auditLogId = `audit_${crypto.randomBytes(8).toString('hex')}`;

  try {
    // 4. Begin Transaction
    db.run('BEGIN TRANSACTION;');

    // 5. Ensure core multi-tenant base tables exist (users, tenants, tenant_members, tags, note_tags, audit_log)
    db.run(MULTI_TENANT_BASE_TABLES_DDL);

    // 6. Upsert Primary User
    const userStmt = db.prepare(`
      INSERT INTO users (id, email, display_name, avatar_url, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        display_name = excluded.display_name,
        avatar_url = excluded.avatar_url,
        updated_at = excluded.updated_at;
    `);
    userStmt.run([userId, userEmail, userName, userAvatar, nowIso, nowIso]);
    userStmt.free();

    // 7. Insert or Retrieve Default Tenant
    const existingTenantRes = db.exec(`SELECT id FROM tenants WHERE slug = '${tenantSlug}' LIMIT 1;`);

    if (existingTenantRes.length > 0 && existingTenantRes[0].values.length > 0) {
      finalTenantId = String(existingTenantRes[0].values[0][0]);
    } else {
      const tenantStmt = db.prepare(`
        INSERT INTO tenants (id, name, slug, type, owner_id, settings, created_at, updated_at)
        VALUES (?, ?, ?, 'personal', ?, '{}', ?, ?);
      `);
      tenantStmt.run([finalTenantId, tenantName, tenantSlug, userId, nowIso, nowIso]);
      tenantStmt.free();
    }

    // 8. Ensure Owner Membership
    const memberStmt = db.prepare(`
      INSERT INTO tenant_members (id, tenant_id, user_id, role, joined_at)
      VALUES (?, ?, ?, 'owner', ?)
      ON CONFLICT(tenant_id, user_id) DO UPDATE SET role = 'owner';
    `);
    memberStmt.run([`tm_${crypto.randomBytes(6).toString('hex')}`, finalTenantId, userId, nowIso]);
    memberStmt.free();

    // 9. Inspect existing notes table for legacy rows
    const notesTableInfo = preAnalysis.tables.find((t) => t.name.toLowerCase() === 'notes');

    if (notesTableInfo) {
      if (!notesTableInfo.hasTenantId) {
        // Legacy table lacks tenant_id! Fetch all legacy records
        const legacyRowsRes = db.exec(`
          SELECT id, title, content, category, tags, is_pinned, created_at, updated_at, voice_recordings
          FROM notes;
        `);

        interface LegacyNoteRow {
          id: string;
          title: string;
          content: string;
          category: string;
          tags: string;
          isPinned: number;
          createdAt: string;
          updatedAt: string;
          voiceRecordings: string;
        }

        const legacyNotes: LegacyNoteRow[] = [];
        if (legacyRowsRes.length > 0 && legacyRowsRes[0].values) {
          for (const row of legacyRowsRes[0].values) {
            legacyNotes.push({
              id: String(row[0]),
              title: String(row[1] || 'Untitled Note'),
              content: String(row[2] || ''),
              category: String(row[3] || 'General'),
              tags: String(row[4] || '[]'),
              isPinned: Number(row[5] || 0),
              createdAt: normalizeIsoDate(row[6]),
              updatedAt: normalizeIsoDate(row[7]),
              voiceRecordings: String(row[8] || '[]'),
            });
          }
        }

        // Drop legacy unpartitioned table and recreate with tenant_id and author_id constraints
        db.run('DROP TABLE notes;');
        db.run(MULTI_TENANT_NOTES_TABLE_DDL);

        // Insert legacy notes with tenant_id and author_id assigned
        const insertNoteStmt = db.prepare(`
          INSERT INTO notes (
            id, tenant_id, author_id, title, content, category, tags, is_pinned,
            created_at, updated_at, voice_recordings, version
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1);
        `);

        // Prepared statements for tag normalization
        const insertTagStmt = db.prepare(`
          INSERT INTO tags (id, tenant_id, name, color, created_at)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(tenant_id, name) DO NOTHING;
        `);

        const insertNoteTagStmt = db.prepare(`
          INSERT INTO note_tags (note_id, tag_id, tenant_id)
          VALUES (?, ?, ?)
          ON CONFLICT(note_id, tag_id) DO NOTHING;
        `);

        const tagMap = new Map<string, string>(); // name -> tag_id

        for (const n of legacyNotes) {
          insertNoteStmt.run([
            n.id,
            finalTenantId,
            userId,
            n.title,
            n.content,
            n.category,
            n.tags,
            n.isPinned,
            n.createdAt,
            n.updatedAt,
            n.voiceRecordings,
          ]);
          notesMigrated++;

          // Extract tags from JSON array and populate normalized tags and note_tags
          let tagNames: string[] = [];
          try {
            const parsed = JSON.parse(n.tags);
            if (Array.isArray(parsed)) {
              tagNames = parsed.map((t) => String(t).trim()).filter(Boolean);
            }
          } catch {}

          for (const tName of tagNames) {
            let tId = tagMap.get(tName.toLowerCase());
            if (!tId) {
              tId = `tag_${crypto.randomBytes(6).toString('hex')}`;
              insertTagStmt.run([tId, finalTenantId, tName, getRandomColor(tName), nowIso]);
              tagMap.set(tName.toLowerCase(), tId);
              tagsCreated++;
            }

            insertNoteTagStmt.run([n.id, tId, finalTenantId]);
            noteTagsCreated++;
          }
        }

        insertNoteStmt.free();
        insertTagStmt.free();
        insertNoteTagStmt.free();
      } else {
        // Table already has tenant_id, backfill any orphan notes where tenant_id is NULL or empty
        const updateOrphanStmt = db.prepare(`
          UPDATE notes 
          SET tenant_id = ?, author_id = ? 
          WHERE tenant_id IS NULL OR tenant_id = '';
        `);
        updateOrphanStmt.run([finalTenantId, userId]);
        updateOrphanStmt.free();
      }
    } else {
      // Notes table did not exist, create it fresh
      db.run(MULTI_TENANT_NOTES_TABLE_DDL);
    }

    // 10. Re-apply performance indexes
    db.run(MULTI_TENANT_INDEXES_DDL);

    // 11. Write Audit Trail Entry
    const auditStmt = db.prepare(`
      INSERT INTO audit_log (id, tenant_id, user_id, action, entity_type, entity_id, details, timestamp)
      VALUES (?, ?, ?, 'MIGRATE_LEGACY', 'migration', ?, ?, ?);
    `);
    auditStmt.run([
      auditLogId,
      finalTenantId,
      userId,
      finalTenantId,
      JSON.stringify({
        notesMigrated,
        tagsCreated,
        noteTagsCreated,
        backupPath: primaryBackupPath,
        fromVersion: preAnalysis.version,
        toVersion: 'v2.0-multitenant',
      }),
      nowIso,
    ]);
    auditStmt.free();

    // 12. Commit Transaction
    db.run('COMMIT;');
    console.log(`[Migrator] Migration committed successfully. Notes migrated: ${notesMigrated}`);

    // 13. Persist binary changes to file
    const exportedBinary = db.export();
    fs.writeFileSync(dbFilePath, Buffer.from(exportedBinary));

    // 14. Introspect post-migration schema
    const postReport = await analyzeDatabase(db);
    const diagram = generateSchemaMermaidDefinition();

    return {
      success: true,
      backupPath: primaryBackupPath,
      defaultTenantId: finalTenantId,
      defaultTenantName: tenantName,
      ownerUserId: userId,
      notesMigrated,
      tagsCreated,
      noteTagsCreated,
      auditLogId,
      migratedMermaidDiagram: diagram,
      report: postReport,
    };
  } catch (err: any) {
    try {
      db.run('ROLLBACK;');
    } catch {}
    console.error('[Migrator] Transaction rolled back due to error:', err);
    return {
      success: false,
      backupPath: primaryBackupPath,
      defaultTenantId: finalTenantId,
      defaultTenantName: tenantName,
      ownerUserId: userId,
      notesMigrated: 0,
      tagsCreated: 0,
      noteTagsCreated: 0,
      auditLogId: '',
      migratedMermaidDiagram: '',
      report: preAnalysis,
      error: String(err.message || err),
    };
  }
}

/**
 * Normalizes input date string or timestamp to valid ISO 8601 string
 */
function normalizeIsoDate(val: any): string {
  if (!val) return new Date().toISOString();
  try {
    const d = new Date(val);
    if (!isNaN(d.getTime())) {
      return d.toISOString();
    }
  } catch {}
  return new Date().toISOString();
}

/**
 * Deterministically generates visually distinct tag colors
 */
function getRandomColor(str: string): string {
  const colors = [
    '#6366f1', // Indigo
    '#8b5cf6', // Violet
    '#ec4899', // Pink
    '#06b6d4', // Cyan
    '#10b981', // Emerald
    '#f59e0b', // Amber
    '#3b82f6', // Blue
    '#14b8a6', // Teal
  ];
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  return colors[Math.abs(hash) % colors.length];
}
