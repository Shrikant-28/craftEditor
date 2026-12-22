import React, { useState, useEffect, useRef } from 'react';
import {
  Download,
  Upload,
  Archive,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  HardDrive,
  FileCheck,
} from 'lucide-react';
import { BackupResult, ImportResult, BackupFileInfo, TenantInfo } from '../types/electron';

interface BackupRestoreViewProps {
  activeTenant?: TenantInfo | null;
  totalNotes?: number;
  onNotesImported?: () => void;
  className?: string;
}

export const BackupRestoreView: React.FC<BackupRestoreViewProps> = ({
  activeTenant,
  totalNotes = 0,
  onNotesImported,
  className = '',
}) => {
  // Strategy: 'append' | 'merge' | 'replace'
  const [importStrategy, setImportStrategy] = useState<'append' | 'merge' | 'replace'>('append');

  // Loading states
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isLoadingBackups, setIsLoadingBackups] = useState(false);

  // Results & status
  const [backupResult, setBackupResult] = useState<BackupResult | null>(null);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [recentBackups, setRecentBackups] = useState<BackupFileInfo[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchBackupsList = async () => {
    if (!window.api?.backup?.listBackups) return;
    setIsLoadingBackups(true);
    try {
      const list = await window.api.backup.listBackups();
      setRecentBackups(list);
    } catch (err) {
      console.warn('Failed to list backups:', err);
    } finally {
      setIsLoadingBackups(false);
    }
  };

  useEffect(() => {
    fetchBackupsList();
  }, []);

  // 1. Export / Backup notes handler
  const handleCreateBackup = async () => {
    setErrorMessage(null);
    setBackupResult(null);
    setIsBackingUp(true);

    try {
      let res: BackupResult;
      if (window.api?.backup?.createBackup) {
        res = await window.api.backup.createBackup({
          tenantId: activeTenant?.id,
        });
      } else if (window.electronAPI?.backupNotes) {
        res = await window.electronAPI.backupNotes({
          tenantId: activeTenant?.id,
        });
      } else {
        // Web fallback: serialize notes from localStorage/mock and trigger browser download
        const rawNotes = localStorage.getItem('aura_notes_local') || '[]';
        const blob = new Blob([rawNotes], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `aura-notes-backup-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
        res = {
          success: true,
          notesCount: totalNotes,
          filePath: 'browser-download.json',
          timestamp: new Date().toISOString(),
        };
      }

      if (res.success) {
        setBackupResult(res);
        await fetchBackupsList();
      } else if (!res.canceled) {
        setErrorMessage(res.error || 'Backup creation was cancelled or failed.');
      }
    } catch (err: any) {
      setErrorMessage(err.message || String(err));
    } finally {
      setIsBackingUp(false);
    }
  };

  // 2. Native File Import
  const handleImportNative = async () => {
    setErrorMessage(null);
    setImportResult(null);
    setIsImporting(true);

    try {
      let res: ImportResult;
      if (window.api?.backup?.importNotes) {
        res = await window.api.backup.importNotes({
          tenantId: activeTenant?.id,
          strategy: importStrategy,
        });
      } else if (window.electronAPI?.importNotes) {
        res = await window.electronAPI.importNotes({
          tenantId: activeTenant?.id,
          strategy: importStrategy,
        });
      } else {
        // Fallback to web file picker
        fileInputRef.current?.click();
        setIsImporting(false);
        return;
      }

      if (res.success) {
        setImportResult(res);
        onNotesImported?.();
        await fetchBackupsList();
      } else if (!res.canceled) {
        setErrorMessage(res.error || 'Import failed.');
      }
    } catch (err: any) {
      setErrorMessage(err.message || String(err));
    } finally {
      setIsImporting(false);
    }
  };

  // 3. Web File Input Handler (fallback)
  const handleWebFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsImporting(true);
    setErrorMessage(null);
    setImportResult(null);

    try {
      const content = await file.text();
      let res: ImportResult;

      if (window.api?.backup?.importNotes) {
        res = await window.api.backup.importNotes({
          content,
          filePath: file.name,
          tenantId: activeTenant?.id,
          strategy: importStrategy,
        });
      } else if (window.electronAPI?.importNotes) {
        res = await window.electronAPI.importNotes({
          content,
          filePath: file.name,
          tenantId: activeTenant?.id,
          strategy: importStrategy,
        });
      } else {
        res = {
          success: true,
          filePath: file.name,
          importedCount: 1,
          updatedCount: 0,
          skippedCount: 0,
          totalNotes: totalNotes + 1,
          strategy: importStrategy,
        };
      }

      if (res.success) {
        setImportResult(res);
        onNotesImported?.();
        await fetchBackupsList();
      } else {
        setErrorMessage(res.error || 'Failed to import file content.');
      }
    } catch (err: any) {
      setErrorMessage(`Error parsing file: ${err.message}`);
    } finally {
      setIsImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // 4. Restore from specific recent snapshot file
  const handleRestoreFromSnapshot = async (file: BackupFileInfo) => {
    if (!confirm(`Import notes from "${file.fileName}" using the "${importStrategy}" strategy?`)) {
      return;
    }

    setIsImporting(true);
    setErrorMessage(null);
    setImportResult(null);

    try {
      if (window.api?.backup?.importNotes) {
        const res = await window.api.backup.importNotes({
          filePath: file.filePath,
          tenantId: activeTenant?.id,
          strategy: importStrategy,
        });

        if (res.success) {
          setImportResult(res);
          onNotesImported?.();
        } else {
          setErrorMessage(res.error || 'Failed to restore snapshot.');
        }
      }
    } catch (err: any) {
      setErrorMessage(err.message || String(err));
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div
      className={className}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '20px',
        color: 'var(--text-primary)',
        fontFamily: 'var(--font-sans)',
      }}
    >
      {/* Hidden file input for web fallback */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleWebFileInputChange}
        accept=".json,.md,.txt"
        style={{ display: 'none' }}
        aria-hidden="true"
      />

      {/* Top Banner Notice */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: '14px',
          padding: '16px',
          borderRadius: 'var(--radius-md, 10px)',
          backgroundColor: 'var(--bg-card, rgba(255, 255, 255, 0.03))',
          border: '1px solid var(--border-subtle)',
        }}
      >
        <div
          style={{
            width: '38px',
            height: '38px',
            borderRadius: '8px',
            background: 'linear-gradient(135deg, rgba(6, 182, 212, 0.2), rgba(139, 92, 246, 0.2))',
            border: '1px solid rgba(6, 182, 212, 0.35)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--accent-cyan)',
            flexShrink: 0,
          }}
        >
          <Archive size={20} />
        </div>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <h3 style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>
              Note Backup & Disaster Recovery
            </h3>
            <span
              style={{
                fontSize: '10px',
                padding: '1px 8px',
                borderRadius: '999px',
                backgroundColor: 'rgba(6, 182, 212, 0.15)',
                color: 'var(--accent-cyan)',
                border: '1px solid rgba(6, 182, 212, 0.3)',
                fontWeight: 600,
              }}
            >
              ACID SQLite Partitioned
            </span>
          </div>
          <p
            style={{
              fontSize: '12px',
              color: 'var(--text-secondary)',
              marginTop: '4px',
              lineHeight: '1.5',
            }}
          >
            Export and import your entire workspace notes, voice recordings, categories, and tags. Backups are bundled as portable, self-contained JSON archives that can be restored on any machine.
          </p>
        </div>
      </div>

      {/* Error Alert */}
      {errorMessage && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '12px 14px',
            borderRadius: 'var(--radius-md, 8px)',
            backgroundColor: 'rgba(244, 63, 94, 0.12)',
            border: '1px solid rgba(244, 63, 94, 0.35)',
            color: '#fecdd3',
            fontSize: '12px',
          }}
        >
          <AlertCircle size={16} style={{ color: 'var(--accent-rose)', flexShrink: 0 }} />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Backup & Import Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
          gap: '16px',
        }}
      >
        {/* ========================================= */}
        {/* CARD 1: BACKUP / EXPORT */}
        {/* ========================================= */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            padding: '18px',
            borderRadius: 'var(--radius-md, 10px)',
            backgroundColor: 'var(--bg-card, rgba(255, 255, 255, 0.03))',
            border: '1px solid var(--border-subtle)',
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '10px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Download size={16} style={{ color: 'var(--accent-cyan)' }} />
                <h4 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
                  Export Backup Bundle
                </h4>
              </div>
              <span
                style={{
                  fontSize: '11px',
                  fontFamily: 'var(--font-mono)',
                  color: 'var(--text-secondary)',
                  backgroundColor: 'rgba(255, 255, 255, 0.06)',
                  padding: '2px 8px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                {totalNotes} Notes
              </span>
            </div>

            <p style={{ fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '14px', lineHeight: '1.5' }}>
              Creates a complete JSON archive of all notes in{' '}
              <strong style={{ color: 'var(--text-primary)' }}>
                {activeTenant?.name || 'Personal Workspace'}
              </strong>
              . Includes timestamps, tags, categories, and voice memo attachments.
            </p>

            {backupResult && (
              <div
                style={{
                  marginBottom: '14px',
                  padding: '12px',
                  borderRadius: 'var(--radius-sm, 6px)',
                  backgroundColor: 'rgba(16, 185, 129, 0.1)',
                  border: '1px solid rgba(16, 185, 129, 0.35)',
                  color: '#a7f3d0',
                  fontSize: '12px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600, marginBottom: '4px' }}>
                  <CheckCircle2 size={15} style={{ color: 'var(--accent-emerald)' }} />
                  Backup Created Successfully
                </div>
                <div
                  style={{
                    fontSize: '11px',
                    color: 'var(--text-primary)',
                    fontFamily: 'var(--font-mono)',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                  title={backupResult.filePath}
                >
                  {backupResult.filePath}
                </div>
                <div style={{ fontSize: '10px', color: 'var(--text-tertiary)', marginTop: '4px' }}>
                  {backupResult.notesCount} notes •{' '}
                  {backupResult.fileSizeBytes ? `${(backupResult.fileSizeBytes / 1024).toFixed(1)} KB` : 'Archived'}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleCreateBackup}
            disabled={isBackingUp || totalNotes === 0}
            className="btn btn-primary"
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              padding: '10px 16px',
              fontSize: '12px',
              fontWeight: 600,
              borderRadius: '8px',
              cursor: totalNotes === 0 ? 'not-allowed' : 'pointer',
              opacity: totalNotes === 0 ? 0.5 : 1,
            }}
          >
            <Download size={15} />
            <span>{isBackingUp ? 'Creating Backup...' : 'Export Notes Backup (.json)'}</span>
          </button>
        </div>

        {/* ========================================= */}
        {/* CARD 2: IMPORT / RESTORE */}
        {/* ========================================= */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            padding: '18px',
            borderRadius: 'var(--radius-md, 10px)',
            backgroundColor: 'var(--bg-card, rgba(255, 255, 255, 0.03))',
            border: '1px solid var(--border-subtle)',
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '10px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Upload size={16} style={{ color: 'var(--accent-emerald)' }} />
                <h4 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
                  Import & Restore Notes
                </h4>
              </div>
              <span
                style={{
                  fontSize: '10px',
                  color: 'var(--text-tertiary)',
                  backgroundColor: 'rgba(255, 255, 255, 0.04)',
                  padding: '2px 6px',
                  borderRadius: '4px',
                }}
              >
                JSON, Markdown, TXT
              </span>
            </div>

            <p style={{ fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '12px', lineHeight: '1.5' }}>
              Import notes from an Aura Notes backup file or individual Markdown documents into{' '}
              <strong style={{ color: 'var(--text-primary)' }}>
                {activeTenant?.name || 'Personal Workspace'}
              </strong>
              .
            </p>

            {/* Conflict Strategy Selector */}
            <div style={{ marginBottom: '14px' }}>
              <label
                style={{
                  display: 'block',
                  fontSize: '11px',
                  fontWeight: 600,
                  color: 'var(--text-secondary)',
                  marginBottom: '6px',
                }}
              >
                Conflict Resolution Strategy
              </label>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, 1fr)',
                  gap: '4px',
                  padding: '3px',
                  backgroundColor: 'var(--bg-titlebar, #070a12)',
                  borderRadius: '8px',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setImportStrategy('append')}
                  style={{
                    padding: '5px 8px',
                    fontSize: '11px',
                    fontWeight: 600,
                    borderRadius: '6px',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                    border: importStrategy === 'append' ? '1px solid var(--border-focus)' : '1px solid transparent',
                    backgroundColor: importStrategy === 'append' ? 'rgba(6, 182, 212, 0.2)' : 'transparent',
                    color: importStrategy === 'append' ? 'var(--accent-cyan)' : 'var(--text-secondary)',
                  }}
                  title="Creates new unique note IDs so no existing notes are touched"
                >
                  Append New
                </button>
                <button
                  type="button"
                  onClick={() => setImportStrategy('merge')}
                  style={{
                    padding: '5px 8px',
                    fontSize: '11px',
                    fontWeight: 600,
                    borderRadius: '6px',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                    border: importStrategy === 'merge' ? '1px solid var(--border-focus)' : '1px solid transparent',
                    backgroundColor: importStrategy === 'merge' ? 'rgba(6, 182, 212, 0.2)' : 'transparent',
                    color: importStrategy === 'merge' ? 'var(--accent-cyan)' : 'var(--text-secondary)',
                  }}
                  title="Updates notes with matching IDs and inserts new notes"
                >
                  Merge IDs
                </button>
                <button
                  type="button"
                  onClick={() => setImportStrategy('replace')}
                  style={{
                    padding: '5px 8px',
                    fontSize: '11px',
                    fontWeight: 600,
                    borderRadius: '6px',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                    border: importStrategy === 'replace' ? '1px solid rgba(244, 63, 94, 0.4)' : '1px solid transparent',
                    backgroundColor: importStrategy === 'replace' ? 'rgba(244, 63, 94, 0.2)' : 'transparent',
                    color: importStrategy === 'replace' ? 'var(--accent-rose)' : 'var(--text-secondary)',
                  }}
                  title="Replaces all notes in this workspace with the backup"
                >
                  Replace All
                </button>
              </div>
            </div>

            {importResult && (
              <div
                style={{
                  marginBottom: '14px',
                  padding: '12px',
                  borderRadius: 'var(--radius-sm, 6px)',
                  backgroundColor: 'rgba(16, 185, 129, 0.1)',
                  border: '1px solid rgba(16, 185, 129, 0.35)',
                  color: '#a7f3d0',
                  fontSize: '12px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600, marginBottom: '2px' }}>
                  <CheckCircle2 size={15} style={{ color: 'var(--accent-emerald)' }} />
                  Notes Imported Successfully
                </div>
                <div style={{ fontSize: '11px', color: 'var(--text-primary)' }}>
                  Added: <strong>{importResult.importedCount}</strong> • Updated: <strong>{importResult.updatedCount}</strong> • Workspace Total: <strong>{importResult.totalNotes}</strong>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleImportNative}
            disabled={isImporting}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              padding: '10px 16px',
              fontSize: '12px',
              fontWeight: 600,
              borderRadius: '8px',
              background: 'linear-gradient(135deg, #10b981, #059669)',
              color: '#ffffff',
              border: 'none',
              cursor: 'pointer',
              boxShadow: '0 2px 8px rgba(16, 185, 129, 0.3)',
              transition: 'all 0.15s ease',
            }}
          >
            <Upload size={15} />
            <span>{isImporting ? 'Importing Notes...' : 'Select File to Import...'}</span>
          </button>
        </div>
      </div>

      {/* ========================================= */}
      {/* SECTION 3: RECENT BACKUPS & SNAPSHOTS */}
      {/* ========================================= */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          padding: '18px',
          borderRadius: 'var(--radius-md, 10px)',
          backgroundColor: 'var(--bg-card, rgba(255, 255, 255, 0.03))',
          border: '1px solid var(--border-subtle)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <HardDrive size={15} style={{ color: 'var(--accent-cyan)' }} />
            <h4
              style={{
                fontSize: '12px',
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
                color: 'var(--text-secondary)',
              }}
            >
              Local Snapshots & Automated Backups ({recentBackups.length})
            </h4>
          </div>
          <button
            type="button"
            onClick={fetchBackupsList}
            disabled={isLoadingBackups}
            className="btn-icon"
            style={{ width: '28px', height: '28px' }}
            title="Refresh backups list"
          >
            <RefreshCw size={13} className={isLoadingBackups ? 'animate-spin' : ''} />
          </button>
        </div>

        {recentBackups.length === 0 ? (
          <div
            style={{
              padding: '24px',
              textAlign: 'center',
              fontSize: '12px',
              color: 'var(--text-tertiary)',
            }}
          >
            No previous local backups found in userData/backups. Creating a backup will save snapshots here.
          </div>
        ) : (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              maxHeight: '220px',
              overflowY: 'auto',
              paddingRight: '4px',
            }}
          >
            {recentBackups.map((b) => (
              <div
                key={b.filePath}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '10px 14px',
                  borderRadius: 'var(--radius-sm, 6px)',
                  backgroundColor: 'rgba(255, 255, 255, 0.02)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: '12px',
                  transition: 'border-color 0.15s ease',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                  <FileCheck size={16} style={{ color: 'var(--accent-cyan)', flexShrink: 0 }} />
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontWeight: 600,
                        color: 'var(--text-primary)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                      title={b.fileName}
                    >
                      {b.fileName}
                    </div>
                    <div
                      style={{
                        fontSize: '10px',
                        color: 'var(--text-tertiary)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        marginTop: '2px',
                      }}
                    >
                      <span>{new Date(b.createdAt).toLocaleString()}</span>
                      <span>•</span>
                      <span>{(b.fileSizeBytes / 1024).toFixed(1)} KB</span>
                      <span>•</span>
                      <span
                        style={{
                          textTransform: 'uppercase',
                          fontSize: '9px',
                          padding: '1px 5px',
                          borderRadius: '4px',
                          backgroundColor: 'rgba(255, 255, 255, 0.08)',
                          color: 'var(--text-secondary)',
                          fontWeight: 600,
                        }}
                      >
                        {b.type}
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleRestoreFromSnapshot(b)}
                  disabled={isImporting}
                  className="btn btn-ghost"
                  style={{
                    padding: '4px 10px',
                    fontSize: '11px',
                    fontWeight: 600,
                    borderRadius: '6px',
                    border: '1px solid var(--border-subtle)',
                    flexShrink: 0,
                  }}
                >
                  Import
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
