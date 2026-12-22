import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SchemaVisualizer } from '../components/SchemaVisualizer';

describe('SchemaVisualizer React 19 Component', () => {
  const mockTenant = {
    id: 'tenant-123',
    name: 'Personal Workspace',
    slug: 'personal-workspace',
    type: 'personal' as const,
    ownerId: 'usr-1',
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-01T00:00:00Z',
    notesCount: 5,
  };

  const mockAnalysis = {
    filePath: 'userData/aura_notes.sqlite',
    fileSizeBytes: 4096,
    isLegacy: false,
    version: 'v2.0-multitenant',
    tables: [
      {
        name: 'notes',
        rowCount: 5,
        columns: [
          { cid: 0, name: 'id', type: 'TEXT', notnull: true, dflt_value: null, pk: true },
          { cid: 1, name: 'tenant_id', type: 'TEXT', notnull: true, dflt_value: null, pk: false },
        ],
        foreignKeys: [],
        indexes: [],
        hasTenantId: true,
      },
    ],
    totalNotes: 5,
    unassignedLegacyNotes: 0,
    missingTenantColumns: [],
    recommendations: ['Database matches modern v2.0 multi-tenant specifications'],
    mermaidDiagram: 'erDiagram\n    tenants ||--o{ notes : scopes',
    analyzedAt: '2026-11-01T00:00:00Z',
  };

  beforeEach(() => {
    (window as any).api = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          id: 'goog-1',
          name: 'Alex Chen',
          email: 'alex@auranotes.io',
        }),
        login: vi.fn().mockResolvedValue({
          id: 'goog-1',
          name: 'Alex Chen',
          email: 'alex@auranotes.io',
        }),
        logout: vi.fn().mockResolvedValue(true),
        devLogin: vi.fn().mockResolvedValue({
          id: 'goog-1',
          name: 'Alex Chen',
          email: 'alex@auranotes.io',
        }),
        refreshSession: vi.fn().mockResolvedValue(null),
        onAuthStateChanged: vi.fn(() => () => {}),
      },
      tenant: {
        getActiveTenant: vi.fn().mockResolvedValue(mockTenant),
        listTenants: vi.fn().mockResolvedValue([mockTenant]),
        switchTenant: vi.fn().mockResolvedValue({ success: true, tenant: mockTenant }),
        createTenant: vi.fn().mockResolvedValue({
          ...mockTenant,
          id: 'tenant-456',
          name: 'Marketing Team',
        }),
      },
      database: {
        getSchemaVisualizerDefinition: vi.fn().mockResolvedValue({
          mermaidDiagram: 'erDiagram\n    tenants ||--o{ notes : scopes',
          tables: mockAnalysis.tables,
          stats: { totalNotes: 5 },
        }),
        analyzeLegacyDb: vi.fn().mockResolvedValue(mockAnalysis),
        migrateLegacyDb: vi.fn().mockResolvedValue({
          success: true,
          backupPath: 'userData/backups/legacy-pre-multitenant.bak',
          defaultTenantId: 'tenant-123',
          defaultTenantName: 'Personal Workspace',
          ownerUserId: 'usr-1',
          notesMigrated: 5,
          tagsCreated: 2,
          noteTagsCreated: 5,
          auditLogId: 'audit-1',
          migratedMermaidDiagram: 'erDiagram\n    tenants ||--o{ notes : scopes',
          report: mockAnalysis,
        }),
        getAuditLogs: vi.fn().mockResolvedValue([
          {
            id: 'audit-1',
            tenantId: 'tenant-123',
            userId: 'usr-1',
            action: 'MIGRATE_LEGACY',
            entityType: 'migration',
            entityId: 'tenant-123',
            details: { count: 5 },
            timestamp: '2026-11-01T00:00:00Z',
          },
        ]),
      },
    };
  });

  it('renders SchemaVisualizer and displays header, active partition, and user info', async () => {
    render(<SchemaVisualizer />);

    await waitFor(() => {
      expect(screen.getByText('Multi-Tenant Schema & Identity Hub')).toBeDefined();
      expect(screen.getByText('Alex Chen')).toBeDefined();
      expect(screen.getByText('alex@auranotes.io')).toBeDefined();
    });
  });

  it('switches between ER diagram, migration, tenants, and audit tabs', async () => {
    render(<SchemaVisualizer />);

    await waitFor(() => {
      expect(screen.getByText('Entity Relationship ER Diagram')).toBeDefined();
    });

    // Switch to Legacy Analyzer & Migration tab
    fireEvent.click(screen.getByText(/Legacy Analyzer & Migration/i));
    await waitFor(() => {
      expect(screen.getByText('Zero-Data-Loss Migration Pipeline')).toBeDefined();
      expect(screen.getByText('Execute Transactional Migration')).toBeDefined();
    });

    // Switch to Workspaces & Tenants tab
    fireEvent.click(screen.getByText(/Workspaces & Tenants/i));
    await waitFor(() => {
      expect(screen.getByText('Provision New Workspace Partition')).toBeDefined();
      expect(screen.getByText('Available Tenant Partitions')).toBeDefined();
    });

    // Switch to Audit Trail tab
    fireEvent.click(screen.getByText(/Audit Trail/i));
    await waitFor(() => {
      expect(screen.getByText('MIGRATE_LEGACY')).toBeDefined();
    });
  });
});
