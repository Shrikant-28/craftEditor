import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import initSqlJs, { Database, SqlJsStatic } from 'sql.js';
import fs from 'fs';
import path from 'path';
import os from 'os';
import {
  createNotesBackup,
  importNotesBackup,
  listRecentBackups,
  NoteBackupPayload,
} from '../../electron/database/backupManager';
import { MULTI_TENANT_SCHEMA_DDL } from '../../electron/database/schema';

describe('Note Backup and Import Pipeline', () => {
  let SQL: SqlJsStatic;
  let tempDir: string;
  let db: Database;
  const tenantId = 'tenant_personal_default';

  beforeEach(async () => {
    SQL = await initSqlJs();
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aura-backup-test-'));
    db = new SQL.Database();
    db.run(MULTI_TENANT_SCHEMA_DDL);

    // Setup default user & tenant
    db.run(`
      INSERT INTO users (id, email, display_name, created_at, updated_at)
      VALUES ('usr_local_owner', 'owner@auranotes.local', 'Owner', '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z');

      INSERT INTO tenants (id, name, slug, owner_id, created_at, updated_at)
      VALUES ('${tenantId}', 'Personal Workspace', 'personal-workspace', 'usr_local_owner', '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z');

      INSERT INTO tenant_members (id, tenant_id, user_id, role, joined_at)
      VALUES ('tm_1', '${tenantId}', 'usr_local_owner', 'owner', '2026-11-01T00:00:00Z');
    `);

    // Insert sample notes
    db.run(`
      INSERT INTO notes (id, tenant_id, author_id, title, content, category, tags, is_pinned, created_at, updated_at, voice_recordings)
      VALUES
        ('note-alpha', '${tenantId}', 'usr_local_owner', 'Alpha Note', '# Alpha content', 'Work', '["design", "ux"]', 1, '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z', '[{"id": "v1"}]'),
        ('note-beta', '${tenantId}', 'usr_local_owner', 'Beta Note', 'Beta content', 'Personal', '["goals"]', 0, '2026-11-02T00:00:00Z', '2026-11-02T00:00:00Z', '[]');
    `);
  });

  afterEach(() => {
    try {
      db.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {}
  });

  it('exports a complete structured JSON backup bundle with metadata and stats', async () => {
    const backupResult = await createNotesBackup(null, {
      userDataDir: tempDir,
      db,
      tenantId,
      defaultFileName: 'test-backup.json',
    });

    expect(backupResult.success).toBe(true);
    expect(backupResult.notesCount).toBe(2);
    expect(backupResult.filePath).toBeDefined();

    // Verify backup file content on disk
    const content = fs.readFileSync(backupResult.filePath!, 'utf-8');
    const payload: NoteBackupPayload = JSON.parse(content);

    expect(payload.format).toBe('aura-notes-backup');
    expect(payload.version).toBe('2.0.0');
    expect(payload.stats.totalNotes).toBe(2);
    expect(payload.stats.totalVoiceRecordings).toBe(1);
    expect(payload.stats.tagsCount).toBe(3); // 'design', 'ux', 'goals'
    expect(payload.notes.length).toBe(2);
    expect(payload.notes[0].title).toBe('Alpha Note');

    // Verify audit_log entry was created
    const auditRes = db.exec("SELECT action, entity_type FROM audit_log WHERE action = 'BACKUP_CREATED';");
    expect(auditRes.length).toBeGreaterThan(0);
    expect(auditRes[0].values[0][0]).toBe('BACKUP_CREATED');
  });

  it('imports notes using "merge" strategy (updates existing, adds new)', async () => {
    const incomingBackup: NoteBackupPayload = {
      version: '2.0.0',
      format: 'aura-notes-backup',
      exportedAt: new Date().toISOString(),
      tenant: { id: tenantId, name: 'Personal Workspace', slug: 'personal' },
      stats: { totalNotes: 2, totalVoiceRecordings: 0, tagsCount: 2 },
      notes: [
        {
          id: 'note-alpha', // Existing ID -> should update content
          title: 'Alpha Note Updated',
          content: 'Updated content from backup',
          category: 'Work',
          tags: ['updated'],
          isPinned: true,
          createdAt: '2026-11-01T00:00:00Z',
          updatedAt: '2026-11-03T12:00:00Z',
        },
        {
          id: 'note-gamma', // New ID -> should add
          title: 'Gamma Note',
          content: 'Brand new note',
          category: 'Ideas',
          tags: ['innovation'],
          isPinned: false,
          createdAt: '2026-11-03T10:00:00Z',
          updatedAt: '2026-11-03T10:00:00Z',
        },
      ],
    };

    const importResult = await importNotesBackup(null, {
      userDataDir: tempDir,
      db,
      tenantId,
      content: JSON.stringify(incomingBackup),
      strategy: 'merge',
    });

    expect(importResult.success).toBe(true);
    expect(importResult.importedCount).toBe(1); // note-gamma added
    expect(importResult.updatedCount).toBe(1); // note-alpha updated
    expect(importResult.totalNotes).toBe(3); // alpha, beta, gamma

    // Verify database row for note-alpha updated
    const alphaRes = db.exec("SELECT title, content FROM notes WHERE id = 'note-alpha';");
    expect(alphaRes[0].values[0][0]).toBe('Alpha Note Updated');
    expect(alphaRes[0].values[0][1]).toBe('Updated content from backup');

    // Verify database row for note-gamma added
    const gammaRes = db.exec("SELECT title FROM notes WHERE id = 'note-gamma';");
    expect(gammaRes[0].values[0][0]).toBe('Gamma Note');
  });

  it('imports notes using "append" strategy (regenerates IDs so none are overwritten)', async () => {
    const incomingNotes = [
      {
        id: 'note-alpha', // Collides with existing note-alpha
        title: 'Alpha Duplicate',
        content: 'Should be kept alongside existing Alpha Note with new ID',
        category: 'Work',
        tags: ['duplicate'],
        isPinned: false,
        createdAt: '2026-11-03T00:00:00Z',
        updatedAt: '2026-11-03T00:00:00Z',
      },
    ];

    const importResult = await importNotesBackup(null, {
      userDataDir: tempDir,
      db,
      tenantId,
      content: JSON.stringify(incomingNotes),
      strategy: 'append',
    });

    expect(importResult.success).toBe(true);
    expect(importResult.importedCount).toBe(1);
    expect(importResult.totalNotes).toBe(3); // original alpha, beta, and new duplicate

    // Original note-alpha is preserved
    const origRes = db.exec("SELECT title FROM notes WHERE id = 'note-alpha';");
    expect(origRes[0].values[0][0]).toBe('Alpha Note');

    // Duplicate is present with a new ID
    const dupRes = db.exec("SELECT id FROM notes WHERE title = 'Alpha Duplicate';");
    expect(dupRes.length).toBeGreaterThan(0);
    expect(dupRes[0].values[0][0]).not.toBe('note-alpha');
  });

  it('imports notes using "replace" strategy (overwrites workspace entirely)', async () => {
    const incomingNotes = [
      {
        id: 'replacement-1',
        title: 'Sole Replacement Note',
        content: 'All prior notes removed',
        category: 'Clean',
        tags: ['fresh'],
        isPinned: true,
        createdAt: '2026-11-03T00:00:00Z',
        updatedAt: '2026-11-03T00:00:00Z',
      },
    ];

    const importResult = await importNotesBackup(null, {
      userDataDir: tempDir,
      db,
      tenantId,
      content: JSON.stringify(incomingNotes),
      strategy: 'replace',
    });

    expect(importResult.success).toBe(true);
    expect(importResult.totalNotes).toBe(1);

    const countRes = db.exec("SELECT COUNT(*) FROM notes WHERE tenant_id = '" + tenantId + "';");
    expect(countRes[0].values[0][0]).toBe(1);

    const titleRes = db.exec("SELECT title FROM notes WHERE id = 'replacement-1';");
    expect(titleRes[0].values[0][0]).toBe('Sole Replacement Note');
  });

  it('imports Markdown file (.md) as a note', async () => {
    const mdPath = path.join(tempDir, 'Meeting_Notes_Q4.md');
    fs.writeFileSync(mdPath, '# Project Kickoff\n\n- Milestone 1\n- Milestone 2', 'utf-8');

    const importResult = await importNotesBackup(null, {
      userDataDir: tempDir,
      db,
      tenantId,
      filePath: mdPath,
      strategy: 'append',
    });

    expect(importResult.success).toBe(true);
    expect(importResult.importedCount).toBe(1);
    expect(importResult.totalNotes).toBe(3);

    const mdNoteRes = db.exec("SELECT title, content, category FROM notes WHERE title LIKE '%Meeting Notes Q4%';");
    expect(mdNoteRes[0].values.length).toBe(1);
    expect(mdNoteRes[0].values[0][1]).toContain('# Project Kickoff');
  });

  it('lists available backup snapshots in userData/backups directory', async () => {
    const backupsDir = path.join(tempDir, 'backups');
    fs.mkdirSync(backupsDir, { recursive: true });

    fs.writeFileSync(path.join(backupsDir, 'legacy-pre-multitenant.bak'), 'binary-snapshot-data');
    fs.writeFileSync(path.join(backupsDir, 'manual-backup-2026-11-01.json'), '{"notes":[]}');

    const list = await listRecentBackups(tempDir);
    expect(list.length).toBe(2);
    expect(list.some((b) => b.type === 'migration')).toBe(true);
    expect(list.some((b) => b.fileName.includes('manual-backup'))).toBe(true);
  });
});

