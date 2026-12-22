import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { BackupRestoreView } from '../components/BackupRestoreView';

describe('BackupRestoreView Component', () => {
  const mockTenant = {
    id: 'tenant-personal-default',
    name: 'Personal Workspace',
    slug: 'personal-workspace',
    type: 'personal' as const,
    ownerId: 'usr-1',
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-01T00:00:00Z',
    notesCount: 8,
  };

  const mockBackups = [
    {
      fileName: 'aura-notes-backup-2026-11-01.json',
      filePath: 'userData/backups/aura-notes-backup-2026-11-01.json',
      fileSizeBytes: 14200,
      createdAt: '2026-11-01T14:00:00Z',
      type: 'manual' as const,
    },
    {
      fileName: 'legacy-pre-multitenant.bak',
      filePath: 'userData/backups/legacy-pre-multitenant.bak',
      fileSizeBytes: 28400,
      createdAt: '2026-11-01T12:00:00Z',
      type: 'migration' as const,
    },
  ];

  beforeEach(() => {
    (window as any).api = {
      backup: {
        createBackup: vi.fn().mockResolvedValue({
          success: true,
          filePath: 'C:/backups/notes.json',
          notesCount: 8,
          fileSizeBytes: 12400,
          timestamp: '2026-11-03T12:00:00Z',
        }),
        importNotes: vi.fn().mockResolvedValue({
          success: true,
          filePath: 'C:/backups/notes.json',
          importedCount: 5,
          updatedCount: 3,
          skippedCount: 0,
          totalNotes: 16,
          strategy: 'append',
        }),
        listBackups: vi.fn().mockResolvedValue(mockBackups),
      },
    };
  });

  it('renders backup and import cards with active tenant details and snapshot list', async () => {
    render(
      <BackupRestoreView
        activeTenant={mockTenant}
        totalNotes={8}
      />
    );

    expect(screen.getByText('Note Backup & Disaster Recovery')).toBeDefined();
    expect(screen.getByText('Export Backup Bundle')).toBeDefined();
    expect(screen.getByText('Import & Restore Notes')).toBeDefined();
    expect(screen.getAllByText(/Personal Workspace/i).length).toBeGreaterThan(0);

    // Verify recent backups are listed
    await waitFor(() => {
      expect(screen.getByText('aura-notes-backup-2026-11-01.json')).toBeDefined();
      expect(screen.getByText('legacy-pre-multitenant.bak')).toBeDefined();
    });
  });

  it('triggers backup creation and displays confirmation message', async () => {
    render(
      <BackupRestoreView
        activeTenant={mockTenant}
        totalNotes={8}
      />
    );

    const exportBtn = screen.getByText('Export Notes Backup (.json)');
    fireEvent.click(exportBtn);

    await waitFor(() => {
      expect((window as any).api.backup.createBackup).toHaveBeenCalledWith({
        tenantId: 'tenant-personal-default',
      });
      expect(screen.getByText('Backup Created Successfully')).toBeDefined();
    });
  });

  it('allows switching conflict strategy and triggering import', async () => {
    const handleNotesImported = vi.fn();
    render(
      <BackupRestoreView
        activeTenant={mockTenant}
        totalNotes={8}
        onNotesImported={handleNotesImported}
      />
    );

    // Switch to Merge strategy
    const mergeBtn = screen.getByText('Merge IDs');
    fireEvent.click(mergeBtn);

    // Click Import button
    const importBtn = screen.getByText('Select File to Import...');
    fireEvent.click(importBtn);

    await waitFor(() => {
      expect((window as any).api.backup.importNotes).toHaveBeenCalledWith({
        tenantId: 'tenant-personal-default',
        strategy: 'merge',
      });
      expect(screen.getByText('Notes Imported Successfully')).toBeDefined();
      expect(handleNotesImported).toHaveBeenCalled();
    });
  });
});
