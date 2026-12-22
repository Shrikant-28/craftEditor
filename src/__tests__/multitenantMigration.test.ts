import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import initSqlJs, { Database, SqlJsStatic } from 'sql.js';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { analyzeDatabase } from '../../electron/database/analyzer';
import { migrateLegacyDatabase } from '../../electron/database/migrator';
import { MULTI_TENANT_SCHEMA_DDL } from '../../electron/database/schema';

describe('Multi-Tenant Database Introspection & Migration Engine', () => {
  let SQL: SqlJsStatic;
  let tempDir: string;

  beforeEach(async () => {
    SQL = await initSqlJs();
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aura-test-'));
  });

  afterEach(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {}
  });

  it('correctly introspects a legacy single-tenant SQLite database', async () => {
    const db = new SQL.Database();
    // Create legacy v1.2 schema
    db.run(`
      CREATE TABLE notes (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'General',
        tags TEXT NOT NULL DEFAULT '[]',
        is_pinned INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        voice_recordings TEXT NOT NULL DEFAULT '[]'
      );
      INSERT INTO notes VALUES (
        'note-1', 'Legacy Note', 'Content of legacy note', 'Work', '["design", "sprint"]', 1,
        '2026-10-25T10:00:00Z', '2026-10-26T12:00:00Z', '[]'
      );
    `);

    const report = await analyzeDatabase(db);

    expect(report.isLegacy).toBe(true);
    expect(report.version).toBe('v1.2-legacy');
    expect(report.totalNotes).toBe(1);
    expect(report.unassignedLegacyNotes).toBe(1);
    expect(report.missingTenantColumns).toContain('notes.tenant_id');
    expect(report.recommendations.length).toBeGreaterThan(0);
    expect(report.mermaidDiagram).toContain('notes {');
    db.close();
  });

  it('performs transactional zero-data-loss migration to multi-tenant schema with tag normalization', async () => {
    const dbFilePath = path.join(tempDir, 'aura_notes.sqlite');
    const db = new SQL.Database();

    // 1. Setup legacy notes
    db.run(`
      CREATE TABLE notes (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'General',
        tags TEXT NOT NULL DEFAULT '[]',
        is_pinned INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        voice_recordings TEXT NOT NULL DEFAULT '[]'
      );
      INSERT INTO notes VALUES
        ('note-1', 'Roadmap 2027', 'Q1 deliverables', 'Planning', '["strategy", "q1"]', 1, '2026-10-01T00:00:00Z', '2026-10-02T00:00:00Z', '[]'),
        ('note-2', 'Architecture Review', 'Electron 34 migration', 'Engineering', '["strategy", "electron"]', 0, '2026-10-03T00:00:00Z', '2026-10-04T00:00:00Z', '[]');
    `);

    // Write file to disk
    const binary = db.export();
    fs.writeFileSync(dbFilePath, Buffer.from(binary));

    // 2. Execute Migration
    const result = await migrateLegacyDatabase(db, {
      userDataDir: tempDir,
      dbFilePath,
      defaultTenantName: 'Acme Corp Workspace',
      primaryUser: {
        id: 'usr_goog_12345',
        email: 'alex@acme.com',
        name: 'Alex Chen',
      },
    });

    expect(result.success).toBe(true);
    expect(result.notesMigrated).toBe(2);
    expect(result.tagsCreated).toBe(3); // 'strategy', 'q1', 'electron'
    expect(result.noteTagsCreated).toBe(4); // 2 tags for note-1, 2 tags for note-2
    expect(result.defaultTenantName).toBe('Acme Corp Workspace');
    expect(fs.existsSync(result.backupPath)).toBe(true);

    // 3. Verify Database Contents
    // Check users table
    const usersRes = db.exec("SELECT id, email, display_name FROM users WHERE id = 'usr_goog_12345';");
    expect(usersRes[0].values[0][1]).toBe('alex@acme.com');

    // Check tenants table
    const tenantsRes = db.exec(`SELECT id, name, owner_id FROM tenants WHERE id = '${result.defaultTenantId}';`);
    expect(tenantsRes[0].values[0][1]).toBe('Acme Corp Workspace');
    expect(tenantsRes[0].values[0][2]).toBe('usr_goog_12345');

    // Check tenant_members table
    const membersRes = db.exec(`SELECT role FROM tenant_members WHERE tenant_id = '${result.defaultTenantId}' AND user_id = 'usr_goog_12345';`);
    expect(membersRes[0].values[0][0]).toBe('owner');

    // Check notes table with tenant_id and author_id
    const notesRes = db.exec(`SELECT id, tenant_id, author_id, title FROM notes WHERE tenant_id = '${result.defaultTenantId}';`);
    expect(notesRes[0].values.length).toBe(2);
    expect(notesRes[0].values[0][1]).toBe(result.defaultTenantId);
    expect(notesRes[0].values[0][2]).toBe('usr_goog_12345');

    // Check normalized tags
    const tagsRes = db.exec(`SELECT name FROM tags WHERE tenant_id = '${result.defaultTenantId}' ORDER BY name ASC;`);
    const tagNames = tagsRes[0].values.map((v) => v[0]);
    expect(tagNames).toEqual(['electron', 'q1', 'strategy']);

    // Check audit_log
    const auditRes = db.exec(`SELECT action, entity_type FROM audit_log WHERE tenant_id = '${result.defaultTenantId}';`);
    expect(auditRes[0].values[0][0]).toBe('MIGRATE_LEGACY');
    expect(auditRes[0].values[0][1]).toBe('migration');

    // 4. Introspect post-migration
    const postReport = await analyzeDatabase(db);
    expect(postReport.isLegacy).toBe(false);
    expect(postReport.version).toBe('v2.0-multitenant');
    expect(postReport.unassignedLegacyNotes).toBe(0);

    db.close();
  });
});

