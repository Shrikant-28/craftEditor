/**
 * Aura Notes Multi-Tenant Database Schema Definition
 *
 * Implements tenant-level partitioning and role-based access control
 * within SQLite (`sql.js`), supporting users, tenants, tenant_members,
 * notes, tags, note_tags, and audit_log.
 */

export type TenantRole = 'owner' | 'admin' | 'member' | 'read-only';
export type TenantType = 'personal' | 'organization' | 'team';

export interface UserRow {
  id: string; // Google 'sub' or user identifier
  email: string;
  display_name: string;
  avatar_url?: string;
  created_at: string;
  updated_at: string;
}

export interface TenantRow {
  id: string;
  name: string;
  slug: string;
  type: TenantType;
  owner_id: string;
  settings: string; // JSON
  created_at: string;
  updated_at: string;
}

export interface TenantMemberRow {
  id: string;
  tenant_id: string;
  user_id: string;
  role: TenantRole;
  joined_at: string;
}

export interface NoteRow {
  id: string;
  tenant_id: string;
  author_id: string;
  title: string;
  content: string;
  category: string;
  tags: string; // JSON array of tag names for quick access
  is_pinned: number;
  created_at: string;
  updated_at: string;
  voice_recordings: string; // JSON
  version: number;
}

export interface TagRow {
  id: string;
  tenant_id: string;
  name: string;
  color: string;
  created_at: string;
}

export interface NoteTagRow {
  note_id: string;
  tag_id: string;
  tenant_id: string;
}

export interface AuditLogRow {
  id: string;
  tenant_id: string;
  user_id?: string;
  action: string;
  entity_type: string;
  entity_id: string;
  details: string; // JSON
  timestamp: string;
}

/**
 * Multi-Tenant Base Tables DDL Schema Statements
 */
export const MULTI_TENANT_BASE_TABLES_DDL = `
  -- Users table: stores authenticated Google identity profiles
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    avatar_url TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  -- Tenants table: distinct workspace partitions
  CREATE TABLE IF NOT EXISTS tenants (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    type TEXT NOT NULL DEFAULT 'personal',
    owner_id TEXT NOT NULL REFERENCES users(id),
    settings TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  -- Tenant Memberships: defines user access and roles per tenant
  CREATE TABLE IF NOT EXISTS tenant_members (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'member',
    joined_at TEXT NOT NULL,
    UNIQUE(tenant_id, user_id)
  );

  -- Tags: normalized tags partitioned by tenant
  CREATE TABLE IF NOT EXISTS tags (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    color TEXT DEFAULT '#6366f1',
    created_at TEXT NOT NULL,
    UNIQUE(tenant_id, name)
  );

  -- Note Tags: associative link table linking notes with tags within a tenant
  CREATE TABLE IF NOT EXISTS note_tags (
    note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    PRIMARY KEY (note_id, tag_id)
  );

  -- Audit Log: records all administrative and data modifications per tenant
  CREATE TABLE IF NOT EXISTS audit_log (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id TEXT REFERENCES users(id),
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '{}',
    timestamp TEXT NOT NULL
  );
`;

export const MULTI_TENANT_NOTES_TABLE_DDL = `
  -- Notes: strictly scoped to a tenant and authored by a user
  CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    author_id TEXT NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'General',
    tags TEXT NOT NULL DEFAULT '[]',
    is_pinned INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    voice_recordings TEXT NOT NULL DEFAULT '[]',
    version INTEGER NOT NULL DEFAULT 1
  );
`;

export const MULTI_TENANT_INDEXES_DDL = `
  -- High performance indexes partitioned by tenant_id
  CREATE INDEX IF NOT EXISTS idx_notes_tenant ON notes(tenant_id);
  CREATE INDEX IF NOT EXISTS idx_notes_tenant_updated ON notes(tenant_id, updated_at DESC);
  CREATE INDEX IF NOT EXISTS idx_notes_tenant_pinned ON notes(tenant_id, is_pinned DESC);
  CREATE INDEX IF NOT EXISTS idx_notes_category ON notes(tenant_id, category);
  CREATE INDEX IF NOT EXISTS idx_tags_tenant ON tags(tenant_id);
  CREATE INDEX IF NOT EXISTS idx_note_tags_tenant ON note_tags(tenant_id);
  CREATE INDEX IF NOT EXISTS idx_audit_tenant_time ON audit_log(tenant_id, timestamp DESC);
  CREATE INDEX IF NOT EXISTS idx_tenant_members_user ON tenant_members(user_id);
  CREATE INDEX IF NOT EXISTS idx_tenants_owner ON tenants(owner_id);
`;

export const MULTI_TENANT_SCHEMA_DDL = `
  ${MULTI_TENANT_BASE_TABLES_DDL}
  ${MULTI_TENANT_NOTES_TABLE_DDL}
  ${MULTI_TENANT_INDEXES_DDL}
`;

/**
 * Returns dynamic Mermaid ER Diagram syntax representing the Multi-Tenant Schema
 */
export function generateSchemaMermaidDefinition(): string {
  return `erDiagram
    users {
        string id PK "Google Sub"
        string email UK
        string display_name
        string avatar_url
        string created_at
        string updated_at
    }

    tenants {
        string id PK
        string name
        string slug UK
        string type "personal | team | org"
        string owner_id FK
        string settings
        string created_at
        string updated_at
    }

    tenant_members {
        string id PK
        string tenant_id FK
        string user_id FK
        string role "owner | admin | member | read-only"
        string joined_at
    }

    notes {
        string id PK
        string tenant_id FK
        string author_id FK
        string title
        string content
        string category
        string tags "JSON Array"
        int is_pinned
        string created_at
        string updated_at
        string voice_recordings "JSON Array"
        int version
    }

    tags {
        string id PK
        string tenant_id FK
        string name
        string color
        string created_at
    }

    note_tags {
        string note_id PK,FK
        string tag_id PK,FK
        string tenant_id FK
    }

    audit_log {
        string id PK
        string tenant_id FK
        string user_id FK
        string action
        string entity_type
        string entity_id
        string details "JSON"
        string timestamp
    }

    users ||--o{ tenants : "owns"
    users ||--o{ tenant_members : "participates_in"
    tenants ||--o{ tenant_members : "has_members"
    tenants ||--o{ notes : "scopes"
    users ||--o{ notes : "authors"
    tenants ||--o{ tags : "defines"
    notes ||--o{ note_tags : "tagged_by"
    tags ||--o{ note_tags : "categorizes"
    tenants ||--o{ audit_log : "records"
    users ||--o{ audit_log : "triggers"
`;
}
