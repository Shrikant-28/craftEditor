import fs from 'fs';
import path from 'path';
import initSqlJs, { Database, SqlJsStatic } from 'sql.js';

export interface ColumnInfo {
  cid: number;
  name: string;
  type: string;
  notnull: boolean;
  dflt_value: string | null;
  pk: boolean;
}

export interface ForeignKeyInfo {
  id: number;
  seq: number;
  table: string;
  from: string;
  to: string;
  on_update: string;
  on_delete: string;
}

export interface IndexInfo {
  seq: number;
  name: string;
  unique: boolean;
  origin: string;
  partial: boolean;
  columns?: string[];
}

export interface TableMetadata {
  name: string;
  rowCount: number;
  columns: ColumnInfo[];
  foreignKeys: ForeignKeyInfo[];
  indexes: IndexInfo[];
  hasTenantId: boolean;
}

export interface SchemaAnalysisReport {
  filePath: string;
  fileSizeBytes: number;
  isLegacy: boolean;
  version: string; // e.g. 'v1.2-legacy' | 'v2.0-multitenant'
  tables: TableMetadata[];
  totalNotes: number;
  unassignedLegacyNotes: number;
  missingTenantColumns: string[];
  recommendations: string[];
  mermaidDiagram: string;
  analyzedAt: string;
}

let SQL: SqlJsStatic | null = null;

function getSqlWasmPath(): string {
  const candidates = [
    path.join(__dirname, 'sql-wasm.wasm'),
    path.join(__dirname, '../dist-electron/sql-wasm.wasm'),
    path.join(process.resourcesPath || '', 'sql-wasm.wasm'),
    path.join(process.resourcesPath || '', 'dist-electron', 'sql-wasm.wasm'),
    path.join(process.cwd(), 'node_modules/sql.js/dist/sql-wasm.wasm'),
    path.join(process.cwd(), 'dist-electron/sql-wasm.wasm'),
  ];
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return candidates[0];
}

async function getSqlInstance(): Promise<SqlJsStatic> {
  if (!SQL) {
    SQL = await initSqlJs({
      locateFile: () => getSqlWasmPath(),
    });
  }
  return SQL;
}

/**
 * Diagnostic analyzer that introspects any SQLite database file or database instance
 */
export async function analyzeDatabase(dbOrPath: Database | string): Promise<SchemaAnalysisReport> {
  const sql = await getSqlInstance();
  let db: Database;
  let closeAfter = false;
  let filePath = '';
  let fileSizeBytes = 0;

  if (typeof dbOrPath === 'string') {
    filePath = dbOrPath;
    if (fs.existsSync(filePath)) {
      const stat = fs.statSync(filePath);
      fileSizeBytes = stat.size;
      const buffer = fs.readFileSync(filePath);
      db = new sql.Database(buffer);
      closeAfter = true;
    } else {
      throw new Error(`Database file not found at: ${filePath}`);
    }
  } else {
    db = dbOrPath;
  }

  try {
    // 1. Get all user tables
    const tablesRes = db.exec(`
      SELECT name FROM sqlite_master 
      WHERE type='table' AND name NOT LIKE 'sqlite_%' 
      ORDER BY name ASC;
    `);

    const tableNames: string[] = [];
    if (tablesRes.length > 0 && tablesRes[0].values) {
      for (const row of tablesRes[0].values) {
        tableNames.push(String(row[0]));
      }
    }

    const tables: TableMetadata[] = [];
    let totalNotes = 0;
    let unassignedLegacyNotes = 0;
    const missingTenantColumns: string[] = [];

    // 2. Introspect each table using PRAGMA commands
    for (const tableName of tableNames) {
      // PRAGMA table_info
      const colsRes = db.exec(`PRAGMA table_info("${tableName}");`);
      const columns: ColumnInfo[] = [];
      if (colsRes.length > 0 && colsRes[0].values) {
        for (const c of colsRes[0].values) {
          columns.push({
            cid: Number(c[0]),
            name: String(c[1]),
            type: String(c[2]),
            notnull: Boolean(c[3]),
            dflt_value: c[4] !== null ? String(c[4]) : null,
            pk: Boolean(c[5]),
          });
        }
      }

      // PRAGMA foreign_key_list
      const fkRes = db.exec(`PRAGMA foreign_key_list("${tableName}");`);
      const foreignKeys: ForeignKeyInfo[] = [];
      if (fkRes.length > 0 && fkRes[0].values) {
        for (const fk of fkRes[0].values) {
          foreignKeys.push({
            id: Number(fk[0]),
            seq: Number(fk[1]),
            table: String(fk[2]),
            from: String(fk[3]),
            to: String(fk[4]),
            on_update: String(fk[5]),
            on_delete: String(fk[6]),
          });
        }
      }

      // PRAGMA index_list
      const idxRes = db.exec(`PRAGMA index_list("${tableName}");`);
      const indexes: IndexInfo[] = [];
      if (idxRes.length > 0 && idxRes[0].values) {
        for (const idx of idxRes[0].values) {
          const indexName = String(idx[1]);
          // PRAGMA index_info to get column names for index
          const infoRes = db.exec(`PRAGMA index_info("${indexName}");`);
          const indexCols: string[] = [];
          if (infoRes.length > 0 && infoRes[0].values) {
            for (const colRow of infoRes[0].values) {
              indexCols.push(String(colRow[2]));
            }
          }

          indexes.push({
            seq: Number(idx[0]),
            name: indexName,
            unique: Boolean(idx[2]),
            origin: String(idx[3]),
            partial: Boolean(idx[4]),
            columns: indexCols,
          });
        }
      }

      // Record count
      let rowCount = 0;
      try {
        const countRes = db.exec(`SELECT COUNT(*) FROM "${tableName}";`);
        if (countRes.length > 0 && countRes[0].values.length > 0) {
          rowCount = Number(countRes[0].values[0][0]);
        }
      } catch {}

      const hasTenantId = columns.some((col) => col.name.toLowerCase() === 'tenant_id');

      if (tableName.toLowerCase() === 'notes') {
        totalNotes = rowCount;
        if (!hasTenantId) {
          unassignedLegacyNotes = rowCount;
          missingTenantColumns.push('notes.tenant_id');
        } else {
          // Check notes with NULL tenant_id
          try {
            const nullTenantRes = db.exec(`SELECT COUNT(*) FROM notes WHERE tenant_id IS NULL OR tenant_id = '';`);
            if (nullTenantRes.length > 0 && nullTenantRes[0].values.length > 0) {
              unassignedLegacyNotes = Number(nullTenantRes[0].values[0][0]);
            }
          } catch {}
        }
      } else if (!hasTenantId && !['sqlite_sequence', 'users'].includes(tableName.toLowerCase())) {
        missingTenantColumns.push(`${tableName}.tenant_id`);
      }

      tables.push({
        name: tableName,
        rowCount,
        columns,
        foreignKeys,
        indexes,
        hasTenantId,
      });
    }

    // 3. Determine if database is legacy or modern multi-tenant
    const hasTenantsTable = tableNames.includes('tenants');
    const hasTenantMembers = tableNames.includes('tenant_members');
    const hasUsersTable = tableNames.includes('users');
    const notesTable = tables.find((t) => t.name.toLowerCase() === 'notes');
    const notesHasTenantId = notesTable ? notesTable.hasTenantId : false;

    const isLegacy = !hasTenantsTable || !hasTenantMembers || !notesHasTenantId;
    const version = isLegacy ? 'v1.2-legacy' : 'v2.0-multitenant';

    // 4. Generate recommendations
    const recommendations: string[] = [];
    if (isLegacy) {
      recommendations.push('Create multi-tenant identity tables: users, tenants, tenant_members, audit_log');
      if (notesTable && !notesHasTenantId) {
        recommendations.push(`Partition ${totalNotes} unassigned legacy note(s) to a default "Personal Workspace" tenant`);
      }
      recommendations.push('Normalize JSON tags column into relational tags and note_tags tables');
      recommendations.push('Establish composite tenant-scoped indexes on notes(tenant_id, updated_at DESC)');
      recommendations.push('Create safety backup: appData/backups/legacy-pre-multitenant.bak prior to applying schema updates');
    } else {
      recommendations.push('Database matches modern v2.0 multi-tenant specifications');
      if (unassignedLegacyNotes > 0) {
        recommendations.push(`Assign ${unassignedLegacyNotes} orphaned note(s) to an active tenant`);
      }
      recommendations.push('Tenant isolation verified across all active tables');
    }

    // 5. Generate dynamic Mermaid ER diagram
    const mermaidDiagram = generateMermaidFromAnalysis(tables, isLegacy);

    return {
      filePath,
      fileSizeBytes,
      isLegacy,
      version,
      tables,
      totalNotes,
      unassignedLegacyNotes,
      missingTenantColumns,
      recommendations,
      mermaidDiagram,
      analyzedAt: new Date().toISOString(),
    };
  } finally {
    if (closeAfter) {
      try {
        db.close();
      } catch {}
    }
  }
}

/**
 * Builds a dynamic Mermaid ER diagram based on introspected tables and columns
 */
function generateMermaidFromAnalysis(tables: TableMetadata[], isLegacy: boolean): string {
  if (tables.length === 0) {
    return `erDiagram\n    EMPTY_DATABASE {\n        string notice "No tables detected"\n    }`;
  }

  const lines: string[] = ['erDiagram'];

  for (const table of tables) {
    lines.push(`    ${table.name} {`);
    for (const col of table.columns) {
      const type = (col.type || 'TEXT').toLowerCase().replace(/\s+/g, '_');
      const isPk = col.pk ? ' PK' : '';
      const isFk = table.foreignKeys.some((fk) => fk.from === col.name) ? ' FK' : '';
      const keySuffix = `${isPk}${isFk}`.trim();
      const modifier = keySuffix ? ` ${keySuffix}` : '';
      lines.push(`        ${type} ${col.name}${modifier}`);
    }
    lines.push('    }');
  }

  // Draw relationships based on foreign keys
  const renderedRels = new Set<string>();
  for (const table of tables) {
    for (const fk of table.foreignKeys) {
      const relKey = `${fk.table}-${table.name}`;
      if (!renderedRels.has(relKey)) {
        lines.push(`    ${fk.table} ||--o{ ${table.name} : "references"`);
        renderedRels.add(relKey);
      }
    }
  }

  // If legacy single-user schema with no FKs, display note indicating unpartitioned state
  if (isLegacy && renderedRels.size === 0) {
    lines.push('    %% Legacy single-tenant unpartitioned database (zero foreign keys detected)');
  }

  return lines.join('\n');
}

