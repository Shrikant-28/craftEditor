import React, { useState, useEffect, useRef, useCallback } from 'react';
import mermaid from 'mermaid';
import {
  Database,
  GitBranch,
  ShieldCheck,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Copy,
  Check,
  User,
  LogIn,
  LogOut,
  Building,
  Clock,
  Sparkles,
  Table,
  Archive,
} from 'lucide-react';
import {
  UserProfile,
  TenantInfo,
  SchemaAnalysisReport,
  MigrationResult,
  AuditLogEntry,
} from '../types/electron';
import { BackupRestoreView } from './BackupRestoreView';

interface SchemaVisualizerProps {
  onTenantSwitched?: (tenant: TenantInfo) => void;
  className?: string;
}

export const SchemaVisualizer: React.FC<SchemaVisualizerProps> = ({
  onTenantSwitched,
  className = '',
}) => {
  // Tabs: 'diagram' | 'migration' | 'tenants' | 'audit' | 'backup'
  const [activeTab, setActiveTab] = useState<'diagram' | 'migration' | 'tenants' | 'audit' | 'backup'>('diagram');

  // Auth state
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState(false);

  // Tenants state
  const [tenants, setTenants] = useState<TenantInfo[]>([]);
  const [activeTenant, setActiveTenant] = useState<TenantInfo | null>(null);
  const [newTenantName, setNewTenantName] = useState('');
  const [isCreatingTenant, setIsCreatingTenant] = useState(false);

  // Schema & Analysis state
  const [mermaidCode, setMermaidCode] = useState<string>('');
  const [analysisReport, setAnalysisReport] = useState<SchemaAnalysisReport | null>(null);
  const [migrationResult, setMigrationResult] = useState<MigrationResult | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isMigrating, setIsMigrating] = useState<boolean>(false);
  const [customWorkspaceName, setCustomWorkspaceName] = useState('Personal Workspace');

  // Zoom & Pan state for diagram
  const [zoom, setZoom] = useState<number>(1);
  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const [renderError, setRenderError] = useState<string | null>(null);

  const mermaidContainerRef = useRef<HTMLDivElement>(null);
  const diagramSeq = useRef<number>(0);

  // 1. Initial Load of Auth, Tenants, and Schema
  const refreshAllData = useCallback(async () => {
    setIsLoading(true);
    try {
      if (window.api) {
        // Auth
        const user = await window.api.auth.getUser();
        setCurrentUser(user);

        // Active Tenant & List
        const [active, list] = await Promise.all([
          window.api.tenant.getActiveTenant(),
          window.api.tenant.listTenants(),
        ]);
        setActiveTenant(active);
        setTenants(list);

        // Schema & Analysis
        const [schemaDef, analysis, logs] = await Promise.all([
          window.api.database.getSchemaVisualizerDefinition(),
          window.api.database.analyzeLegacyDb(),
          window.api.database.getAuditLogs(active?.id),
        ]);

        setMermaidCode(schemaDef.mermaidDiagram);
        setAnalysisReport(analysis);
        setAuditLogs(logs);
      } else {
        // Browser mock mode for preview/tests
        setMermaidCode(`erDiagram
    users ||--o{ tenants : "owns"
    users ||--o{ tenant_members : "joins"
    tenants ||--o{ notes : "scopes"
    notes ||--o{ note_tags : "tagged_by"
    tags ||--o{ note_tags : "applies_to"
`);
      }
    } catch (err: any) {
      console.error('Failed to load schema visualizer data:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAllData();

    // Subscribe to auth state changes
    if (window.api?.auth?.onAuthStateChanged) {
      const unsubscribe = window.api.auth.onAuthStateChanged((user) => {
        setCurrentUser(user);
        refreshAllData();
      });
      return unsubscribe;
    }
  }, [refreshAllData]);

  // 2. Render Mermaid Diagram via mermaid.run()
  useEffect(() => {
    if (!mermaidCode || activeTab !== 'diagram') return;

    let isMounted = true;
    diagramSeq.current += 1;
    const currentSeq = diagramSeq.current;

    const renderDiagram = async () => {
      setRenderError(null);
      const isLight = document.documentElement.getAttribute('data-theme') === 'light';

      try {
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'loose',
          theme: isLight ? 'default' : 'dark',
          er: {
            useMaxWidth: true,
          },
          themeVariables: isLight
            ? {
                primaryColor: '#0284c7',
                primaryTextColor: '#0f172a',
                lineColor: '#64748b',
                secondaryColor: '#6d28d9',
              }
            : {
                darkMode: true,
                background: '#0b0f19',
                primaryColor: '#8b5cf6',
                primaryTextColor: '#f9fafb',
                lineColor: '#38bdf8',
                secondaryColor: '#06b6d4',
              },
        });

        if (mermaidContainerRef.current) {
          mermaidContainerRef.current.innerHTML = '';

          const element = document.createElement('pre');
          element.className = 'mermaid';
          element.textContent = mermaidCode;
          mermaidContainerRef.current.appendChild(element);

          await mermaid.run({
            nodes: [element],
          });
        }
      } catch (err: any) {
        if (!isMounted || currentSeq !== diagramSeq.current) return;
        console.warn('mermaid.run() render error:', err);
        try {
          const uniqueId = `mermaid-schema-${Date.now()}`;
          const { svg } = await mermaid.render(uniqueId, mermaidCode);
          if (mermaidContainerRef.current && isMounted) {
            mermaidContainerRef.current.innerHTML = svg;
          }
        } catch (fallbackErr: any) {
          setRenderError(fallbackErr.message || String(fallbackErr));
        }
      }
    };

    renderDiagram();

    return () => {
      isMounted = false;
    };
  }, [mermaidCode, activeTab]);

  // Actions
  const handleGoogleSignIn = async () => {
    if (!window.api?.auth) return;
    setIsAuthLoading(true);
    try {
      const user = await window.api.auth.login();
      if (user) {
        setCurrentUser(user);
        await refreshAllData();
      }
    } catch (err) {
      console.error('Google Sign-in failed:', err);
    } finally {
      setIsAuthLoading(false);
    }
  };

  const handleDevSignIn = async () => {
    if (!window.api?.auth?.devLogin) return;
    setIsAuthLoading(true);
    try {
      const user = await window.api.auth.devLogin({
        email: 'alex.chen@auranotes.io',
        name: 'Alex Chen',
      });
      setCurrentUser(user);
      await refreshAllData();
    } catch (err) {
      console.error('Developer Sign-in failed:', err);
    } finally {
      setIsAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    if (!window.api?.auth) return;
    setIsAuthLoading(true);
    try {
      await window.api.auth.logout();
      setCurrentUser(null);
      await refreshAllData();
    } catch (err) {
      console.error('Sign out failed:', err);
    } finally {
      setIsAuthLoading(false);
    }
  };

  const handleSwitchTenant = async (tenantId: string) => {
    if (!window.api?.tenant) return;
    try {
      const res = await window.api.tenant.switchTenant(tenantId);
      if (res.success) {
        setActiveTenant(res.tenant);
        onTenantSwitched?.(res.tenant);
        await refreshAllData();
      }
    } catch (err) {
      console.error('Switch tenant error:', err);
    }
  };

  const handleCreateTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTenantName.trim() || !window.api?.tenant) return;
    setIsCreatingTenant(true);
    try {
      const created = await window.api.tenant.createTenant(newTenantName.trim());
      setNewTenantName('');
      setActiveTenant(created);
      onTenantSwitched?.(created);
      await refreshAllData();
    } catch (err) {
      console.error('Create tenant error:', err);
    } finally {
      setIsCreatingTenant(false);
    }
  };

  const handleRunMigration = async () => {
    if (!window.api?.database) return;
    setIsMigrating(true);
    try {
      const result = await window.api.database.migrateLegacyDb({
        defaultTenantName: customWorkspaceName.trim() || 'Personal Workspace',
        primaryUser: currentUser || undefined,
      });

      setMigrationResult(result);
      if (result.success) {
        setMermaidCode(result.migratedMermaidDiagram);
        setAnalysisReport(result.report);
        const [active, list] = await Promise.all([
          window.api.tenant.getActiveTenant(),
          window.api.tenant.listTenants(),
        ]);
        setActiveTenant(active);
        setTenants(list);
        if (active) onTenantSwitched?.(active);
      }
    } catch (err: any) {
      console.error('Migration failed:', err);
    } finally {
      setIsMigrating(false);
    }
  };

  const handleCopyMermaid = () => {
    navigator.clipboard.writeText(mermaidCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  return (
    <div
      className={className}
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        backgroundColor: 'var(--bg-surface, #111827)',
        color: 'var(--text-primary)',
        borderRadius: 'var(--radius-lg, 12px)',
        border: '1px solid var(--border-subtle)',
        overflow: 'hidden',
        fontFamily: 'var(--font-sans)',
      }}
    >
      {/* Header bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '14px 20px',
          borderBottom: '1px solid var(--border-subtle)',
          backgroundColor: 'var(--bg-titlebar, #070a12)',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div
            style={{
              width: '36px',
              height: '36px',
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
            <Database size={18} />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <h2 style={{ fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)' }}>
                Multi-Tenant Schema & Identity Hub
              </h2>
              <span
                style={{
                  fontSize: '10px',
                  padding: '2px 8px',
                  borderRadius: '999px',
                  fontWeight: 600,
                  border: '1px solid',
                  backgroundColor: analysisReport?.isLegacy
                    ? 'rgba(245, 158, 11, 0.15)'
                    : 'rgba(16, 185, 129, 0.15)',
                  borderColor: analysisReport?.isLegacy
                    ? 'rgba(245, 158, 11, 0.35)'
                    : 'rgba(16, 185, 129, 0.35)',
                  color: analysisReport?.isLegacy ? 'var(--accent-amber)' : 'var(--accent-emerald)',
                }}
              >
                {analysisReport?.isLegacy ? 'v1.2 Single-Tenant Legacy' : 'v2.0 Multi-Tenant Partitioned'}
              </span>
            </div>
            <p style={{ fontSize: '11px', color: 'var(--text-tertiary)', marginTop: '2px' }}>
              Native Google OAuth 2.0 PKCE • Encrypted safeStorage Vault • Strict sql.js Isolation
            </p>
          </div>
        </div>

        {/* Auth / Identity Pill */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {currentUser ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '4px 10px',
                borderRadius: '8px',
                backgroundColor: 'rgba(255, 255, 255, 0.05)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              {currentUser.picture ? (
                <img
                  src={currentUser.picture}
                  alt={currentUser.name}
                  style={{ width: '22px', height: '22px', borderRadius: '50%' }}
                />
              ) : (
                <User size={14} style={{ color: 'var(--accent-cyan)' }} />
              )}
              <div style={{ textAlign: 'left' }}>
                <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-primary)' }}>
                  {currentUser.name}
                </div>
                <div style={{ fontSize: '9px', color: 'var(--text-tertiary)' }}>{currentUser.email}</div>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                disabled={isAuthLoading}
                title="Sign out"
                className="btn-icon"
                style={{ width: '22px', height: '22px', marginLeft: '4px' }}
              >
                <LogOut size={12} style={{ color: 'var(--accent-rose)' }} />
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={isAuthLoading}
                className="btn btn-primary"
                style={{ padding: '6px 12px', fontSize: '11px', gap: '6px' }}
              >
                <LogIn size={13} />
                <span>Sign in with Google</span>
              </button>
              <button
                type="button"
                onClick={handleDevSignIn}
                disabled={isAuthLoading}
                className="btn btn-ghost"
                style={{ padding: '5px 10px', fontSize: '11px', border: '1px solid var(--border-subtle)' }}
                title="Sign in with offline local developer identity"
              >
                Dev Login
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={refreshAllData}
            disabled={isLoading}
            className="btn-icon"
            style={{ width: '30px', height: '30px', border: '1px solid var(--border-subtle)' }}
            title="Refresh database metadata"
          >
            <RefreshCw size={13} className={isLoading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          padding: '8px 16px',
          borderBottom: '1px solid var(--border-subtle)',
          backgroundColor: 'var(--bg-titlebar, #070a12)',
          overflowX: 'auto',
        }}
      >
        <button
          type="button"
          onClick={() => setActiveTab('diagram')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '6px 12px',
            borderRadius: '6px',
            fontSize: '12px',
            fontWeight: 600,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            border: activeTab === 'diagram' ? '1px solid var(--border-focus)' : '1px solid transparent',
            backgroundColor: activeTab === 'diagram' ? 'rgba(6, 182, 212, 0.15)' : 'transparent',
            color: activeTab === 'diagram' ? 'var(--accent-cyan)' : 'var(--text-secondary)',
          }}
        >
          <GitBranch size={13} />
          <span>Entity Relationship ER Diagram</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('migration')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '6px 12px',
            borderRadius: '6px',
            fontSize: '12px',
            fontWeight: 600,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            border: activeTab === 'migration' ? '1px solid var(--border-focus)' : '1px solid transparent',
            backgroundColor: activeTab === 'migration' ? 'rgba(6, 182, 212, 0.15)' : 'transparent',
            color: activeTab === 'migration' ? 'var(--accent-cyan)' : 'var(--text-secondary)',
          }}
        >
          <Sparkles size={13} />
          <span>Legacy Analyzer & Migration</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('tenants')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '6px 12px',
            borderRadius: '6px',
            fontSize: '12px',
            fontWeight: 600,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            border: activeTab === 'tenants' ? '1px solid var(--border-focus)' : '1px solid transparent',
            backgroundColor: activeTab === 'tenants' ? 'rgba(6, 182, 212, 0.15)' : 'transparent',
            color: activeTab === 'tenants' ? 'var(--accent-cyan)' : 'var(--text-secondary)',
          }}
        >
          <Building size={13} />
          <span>Workspaces & Tenants ({tenants.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('audit')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '6px 12px',
            borderRadius: '6px',
            fontSize: '12px',
            fontWeight: 600,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            border: activeTab === 'audit' ? '1px solid var(--border-focus)' : '1px solid transparent',
            backgroundColor: activeTab === 'audit' ? 'rgba(6, 182, 212, 0.15)' : 'transparent',
            color: activeTab === 'audit' ? 'var(--accent-cyan)' : 'var(--text-secondary)',
          }}
        >
          <Clock size={13} />
          <span>Audit Trail</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('backup')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '6px 12px',
            borderRadius: '6px',
            fontSize: '12px',
            fontWeight: 600,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            border: activeTab === 'backup' ? '1px solid rgba(16, 185, 129, 0.4)' : '1px solid transparent',
            backgroundColor: activeTab === 'backup' ? 'rgba(16, 185, 129, 0.15)' : 'transparent',
            color: activeTab === 'backup' ? '#34d399' : 'var(--text-secondary)',
          }}
        >
          <Archive size={13} />
          <span>Backup & Import</span>
        </button>
      </div>

      {/* Main Content Body */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '20px' }}>
        {/* ========================================================= */}
        {/* TAB 1: ER DIAGRAM */}
        {/* ========================================================= */}
        {activeTab === 'diagram' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', height: '100%' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '12px', color: 'var(--text-secondary)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span>Active Partition:</span>
                <span
                  style={{
                    fontWeight: 600,
                    color: 'var(--text-primary)',
                    backgroundColor: 'rgba(255, 255, 255, 0.06)',
                    padding: '2px 8px',
                    borderRadius: '4px',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  {activeTenant?.name || 'Default Partition'}
                </span>
                <span>•</span>
                <span>Role: <strong style={{ color: 'var(--accent-cyan)' }}>Owner (Full Isolation)</strong></span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(z + 0.15, 2.0))}
                  className="btn-icon"
                  style={{ width: '28px', height: '28px', border: '1px solid var(--border-subtle)' }}
                  title="Zoom in"
                >
                  <ZoomIn size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(z - 0.15, 0.5))}
                  className="btn-icon"
                  style={{ width: '28px', height: '28px', border: '1px solid var(--border-subtle)' }}
                  title="Zoom out"
                >
                  <ZoomOut size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom(1)}
                  className="btn-icon"
                  style={{ width: '28px', height: '28px', border: '1px solid var(--border-subtle)' }}
                  title="Reset zoom"
                >
                  <RotateCcw size={14} />
                </button>
                <button
                  type="button"
                  onClick={handleCopyMermaid}
                  className="btn btn-ghost"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '4px 10px',
                    fontSize: '11px',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  {copiedCode ? <Check size={13} style={{ color: 'var(--accent-emerald)' }} /> : <Copy size={13} />}
                  <span>{copiedCode ? 'Copied' : 'Copy ER Syntax'}</span>
                </button>
              </div>
            </div>

            {/* Mermaid SVG Container */}
            <div
              style={{
                position: 'relative',
                flex: 1,
                minHeight: '380px',
                backgroundColor: 'var(--bg-main, #0b0f19)',
                borderRadius: 'var(--radius-md, 10px)',
                border: '1px solid var(--border-subtle)',
                overflow: 'auto',
                padding: '20px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {renderError ? (
                <div style={{ textAlign: 'center', padding: '20px', maxWidth: '450px' }}>
                  <AlertTriangle size={32} style={{ color: 'var(--accent-amber)', margin: '0 auto 8px' }} />
                  <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
                    Mermaid Render Notice
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '4px', fontFamily: 'monospace' }}>
                    {renderError}
                  </div>
                </div>
              ) : (
                <div
                  ref={mermaidContainerRef}
                  style={{ transform: `scale(${zoom})`, transformOrigin: 'center center', transition: 'transform 0.15s ease' }}
                />
              )}
            </div>

            {/* Metrics */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                gap: '12px',
              }}
            >
              <div
                style={{
                  padding: '12px',
                  borderRadius: 'var(--radius-sm, 6px)',
                  backgroundColor: 'var(--bg-card, rgba(255, 255, 255, 0.03))',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>Total Tables</div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {analysisReport?.tables.length || 0}
                </div>
              </div>
              <div
                style={{
                  padding: '12px',
                  borderRadius: 'var(--radius-sm, 6px)',
                  backgroundColor: 'var(--bg-card, rgba(255, 255, 255, 0.03))',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>Total Notes in SQLite</div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {analysisReport?.totalNotes || 0}
                </div>
              </div>
              <div
                style={{
                  padding: '12px',
                  borderRadius: 'var(--radius-sm, 6px)',
                  backgroundColor: 'var(--bg-card, rgba(255, 255, 255, 0.03))',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>Active Workspaces</div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {tenants.length}
                </div>
              </div>
              <div
                style={{
                  padding: '12px',
                  borderRadius: 'var(--radius-sm, 6px)',
                  backgroundColor: 'var(--bg-card, rgba(255, 255, 255, 0.03))',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>Security Vault</div>
                <div
                  style={{
                    fontSize: '12px',
                    fontWeight: 600,
                    color: 'var(--accent-emerald)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    marginTop: '4px',
                  }}
                >
                  <ShieldCheck size={14} />
                  <span>safeStorage DPAPI</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* TAB 2: LEGACY ANALYZER & MIGRATION */}
        {/* ========================================================= */}
        {activeTab === 'migration' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', maxWidth: '800px', margin: '0 auto' }}>
            {/* Banner */}
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '12px',
                padding: '16px',
                borderRadius: 'var(--radius-md, 10px)',
                backgroundColor: analysisReport?.isLegacy ? 'rgba(245, 158, 11, 0.12)' : 'rgba(16, 185, 129, 0.12)',
                border: analysisReport?.isLegacy ? '1px solid rgba(245, 158, 11, 0.35)' : '1px solid rgba(16, 185, 129, 0.35)',
              }}
            >
              {analysisReport?.isLegacy ? (
                <AlertTriangle size={20} style={{ color: 'var(--accent-amber)', flexShrink: 0, marginTop: '2px' }} />
              ) : (
                <CheckCircle2 size={20} style={{ color: 'var(--accent-emerald)', flexShrink: 0, marginTop: '2px' }} />
              )}
              <div>
                <h4 style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {analysisReport?.isLegacy
                    ? 'Legacy Single-User Schema Detected (Requires Partitioning)'
                    : 'Database Schema Modernized to v2.0 Multi-Tenant Specification'}
                </h4>
                <p style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px', lineHeight: '1.5' }}>
                  {analysisReport?.isLegacy
                    ? 'Existing notes lack tenant isolation. A zero-data-loss transactional migration will map all notes to a default workspace, create relational tags, and establish composite tenant indexes.'
                    : 'Strict tenant isolation is active. Every query, note, tag, and index is partitioned by tenant_id.'}
                </p>
              </div>
            </div>

            {/* Migration Control Card */}
            <div
              style={{
                padding: '18px',
                borderRadius: 'var(--radius-md, 10px)',
                backgroundColor: 'var(--bg-card, rgba(255, 255, 255, 0.03))',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <h3 style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
                <Sparkles size={16} style={{ color: 'var(--accent-cyan)' }} />
                Zero-Data-Loss Migration Pipeline
              </h3>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '14px', marginBottom: '16px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                    Default Workspace Name
                  </label>
                  <input
                    type="text"
                    value={customWorkspaceName}
                    onChange={(e) => setCustomWorkspaceName(e.target.value)}
                    placeholder="Personal Workspace"
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      fontSize: '12px',
                      borderRadius: 'var(--radius-sm, 6px)',
                      backgroundColor: 'var(--bg-input, rgba(17, 24, 39, 0.85))',
                      border: '1px solid var(--border-subtle)',
                      color: 'var(--text-primary)',
                      outline: 'none',
                    }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                    Safety Backup Target
                  </label>
                  <div
                    style={{
                      padding: '8px 12px',
                      fontSize: '11px',
                      fontFamily: 'monospace',
                      borderRadius: 'var(--radius-sm, 6px)',
                      backgroundColor: 'var(--bg-titlebar, #070a12)',
                      border: '1px solid var(--border-subtle)',
                      color: 'var(--text-tertiary)',
                    }}
                  >
                    userData/backups/legacy-pre-multitenant.bak
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: '12px', borderTop: '1px solid var(--border-subtle)', flexWrap: 'wrap', gap: '12px' }}>
                <div style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>
                  {analysisReport?.isLegacy
                    ? `${analysisReport.totalNotes} legacy note(s) will be migrated transactionally.`
                    : 'Schema is up-to-date. Re-running migration safely backfills any orphan records.'}
                </div>
                <button
                  type="button"
                  onClick={handleRunMigration}
                  disabled={isMigrating}
                  className="btn btn-primary"
                  style={{ padding: '8px 18px', fontSize: '12px', fontWeight: 600, gap: '6px' }}
                >
                  <Sparkles size={14} className={isMigrating ? 'animate-spin' : ''} />
                  <span>{isMigrating ? 'Migrating Database...' : 'Execute Transactional Migration'}</span>
                </button>
              </div>
            </div>

            {/* Post Migration Success Card */}
            {migrationResult && (
              <div
                style={{
                  padding: '16px',
                  borderRadius: 'var(--radius-md, 10px)',
                  backgroundColor: 'rgba(16, 185, 129, 0.1)',
                  border: '1px solid rgba(16, 185, 129, 0.35)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--accent-emerald)', fontWeight: 700, fontSize: '13px', marginBottom: '10px' }}>
                  <CheckCircle2 size={16} />
                  <span>Migration Successfully Completed (Zero Data Loss)</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px', fontSize: '11px' }}>
                  <div style={{ backgroundColor: 'rgba(0,0,0,0.2)', padding: '8px', borderRadius: '6px' }}>
                    <span style={{ color: 'var(--text-tertiary)', display: 'block' }}>Notes Migrated</span>
                    <strong style={{ color: 'var(--text-primary)', fontSize: '14px' }}>{migrationResult.notesMigrated}</strong>
                  </div>
                  <div style={{ backgroundColor: 'rgba(0,0,0,0.2)', padding: '8px', borderRadius: '6px' }}>
                    <span style={{ color: 'var(--text-tertiary)', display: 'block' }}>Tags Created</span>
                    <strong style={{ color: 'var(--text-primary)', fontSize: '14px' }}>{migrationResult.tagsCreated}</strong>
                  </div>
                  <div style={{ backgroundColor: 'rgba(0,0,0,0.2)', padding: '8px', borderRadius: '6px' }}>
                    <span style={{ color: 'var(--text-tertiary)', display: 'block' }}>Note Tags</span>
                    <strong style={{ color: 'var(--text-primary)', fontSize: '14px' }}>{migrationResult.noteTagsCreated}</strong>
                  </div>
                  <div style={{ backgroundColor: 'rgba(0,0,0,0.2)', padding: '8px', borderRadius: '6px' }}>
                    <span style={{ color: 'var(--text-tertiary)', display: 'block' }}>Default Tenant</span>
                    <strong style={{ color: 'var(--text-primary)', fontSize: '12px' }}>{migrationResult.defaultTenantName}</strong>
                  </div>
                </div>
              </div>
            )}

            {/* Table Details */}
            <div
              style={{
                padding: '16px',
                borderRadius: 'var(--radius-md, 10px)',
                backgroundColor: 'var(--bg-card, rgba(255, 255, 255, 0.03))',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <h4 style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-secondary)', marginBottom: '12px' }}>
                Detected Tables & Column Specifications
              </h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {analysisReport?.tables.map((table) => (
                  <div
                    key={table.name}
                    style={{
                      padding: '10px 12px',
                      borderRadius: '6px',
                      backgroundColor: 'rgba(255, 255, 255, 0.02)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Table size={14} style={{ color: 'var(--accent-cyan)' }} />
                        <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)' }}>{table.name}</span>
                        <span style={{ fontSize: '10px', padding: '1px 6px', borderRadius: '4px', backgroundColor: 'rgba(255, 255, 255, 0.08)', color: 'var(--text-secondary)' }}>
                          {table.rowCount} records
                        </span>
                      </div>
                      <span
                        style={{
                          fontSize: '10px',
                          padding: '1px 6px',
                          borderRadius: '4px',
                          backgroundColor: table.hasTenantId ? 'rgba(16, 185, 129, 0.15)' : 'rgba(255, 255, 255, 0.06)',
                          color: table.hasTenantId ? 'var(--accent-emerald)' : 'var(--text-tertiary)',
                        }}
                      >
                        {table.hasTenantId ? 'Partitioned (tenant_id)' : 'Global'}
                      </span>
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                      {table.columns.map((col) => (
                        <span
                          key={col.name}
                          style={{
                            fontSize: '10px',
                            fontFamily: 'monospace',
                            padding: '2px 6px',
                            borderRadius: '4px',
                            backgroundColor: col.pk ? 'rgba(245, 158, 11, 0.15)' : 'rgba(255, 255, 255, 0.05)',
                            color: col.pk ? 'var(--accent-amber)' : 'var(--text-secondary)',
                            border: col.pk ? '1px solid rgba(245, 158, 11, 0.3)' : '1px solid var(--border-subtle)',
                          }}
                        >
                          {col.name}: {col.type || 'TEXT'}{col.pk ? ' (PK)' : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* TAB 3: WORKSPACES & TENANTS */}
        {/* ========================================================= */}
        {activeTab === 'tenants' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', maxWidth: '800px', margin: '0 auto' }}>
            <div
              style={{
                padding: '18px',
                borderRadius: 'var(--radius-md, 10px)',
                backgroundColor: 'var(--bg-card, rgba(255, 255, 255, 0.03))',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <h3 style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                <Building size={16} style={{ color: 'var(--accent-cyan)' }} />
                Provision New Workspace Partition
              </h3>
              <form onSubmit={handleCreateTenant} style={{ display: 'flex', gap: '10px' }}>
                <input
                  type="text"
                  value={newTenantName}
                  onChange={(e) => setNewTenantName(e.target.value)}
                  placeholder="e.g. Engineering Team, Client Work, Marketing..."
                  style={{
                    flex: 1,
                    padding: '8px 12px',
                    fontSize: '12px',
                    borderRadius: 'var(--radius-sm, 6px)',
                    backgroundColor: 'var(--bg-input, rgba(17, 24, 39, 0.85))',
                    border: '1px solid var(--border-subtle)',
                    color: 'var(--text-primary)',
                    outline: 'none',
                  }}
                />
                <button
                  type="submit"
                  disabled={isCreatingTenant || !newTenantName.trim()}
                  className="btn btn-primary"
                  style={{ padding: '8px 16px', fontSize: '12px', fontWeight: 600 }}
                >
                  Create Workspace
                </button>
              </form>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <h4 style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>
                Available Tenant Partitions
              </h4>

              {tenants.map((t) => {
                const isActive = activeTenant?.id === t.id;
                return (
                  <div
                    key={t.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '14px 16px',
                      borderRadius: 'var(--radius-md, 10px)',
                      backgroundColor: isActive ? 'rgba(6, 182, 212, 0.08)' : 'var(--bg-card, rgba(255, 255, 255, 0.03))',
                      border: isActive ? '1px solid var(--border-focus)' : '1px solid var(--border-subtle)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <div
                        style={{
                          width: '32px',
                          height: '32px',
                          borderRadius: '8px',
                          backgroundColor: isActive ? 'var(--accent-cyan)' : 'rgba(255, 255, 255, 0.08)',
                          color: isActive ? '#ffffff' : 'var(--text-secondary)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Building size={16} />
                      </div>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>{t.name}</span>
                          {isActive && (
                            <span style={{ fontSize: '9px', padding: '1px 6px', borderRadius: '4px', backgroundColor: 'rgba(6, 182, 212, 0.2)', color: 'var(--accent-cyan)', fontWeight: 600 }}>
                              Active Partition
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '10px', color: 'var(--text-tertiary)', marginTop: '2px', fontFamily: 'monospace' }}>
                          ID: {t.id} • Slug: {t.slug} • Notes: {t.notesCount ?? 0}
                        </div>
                      </div>
                    </div>

                    <div>
                      {isActive ? (
                        <span style={{ fontSize: '12px', color: 'var(--accent-emerald)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <Check size={14} /> Connected
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleSwitchTenant(t.id)}
                          className="btn btn-ghost"
                          style={{ padding: '6px 12px', fontSize: '11px', fontWeight: 600, border: '1px solid var(--border-subtle)' }}
                        >
                          Switch
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* TAB 4: AUDIT TRAIL */}
        {/* ========================================================= */}
        {activeTab === 'audit' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', maxWidth: '800px', margin: '0 auto' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '12px', color: 'var(--text-secondary)' }}>
              <span>Audit trail scoped to: <strong style={{ color: 'var(--text-primary)' }}>{activeTenant?.name}</strong></span>
              <span>{auditLogs.length} events logged</span>
            </div>

            <div
              style={{
                borderRadius: 'var(--radius-md, 10px)',
                backgroundColor: 'var(--bg-card, rgba(255, 255, 255, 0.03))',
                border: '1px solid var(--border-subtle)',
                overflow: 'hidden',
              }}
            >
              <table style={{ width: '100%', textAlign: 'left', borderCollapse: 'collapse', fontSize: '11px' }}>
                <thead>
                  <tr style={{ backgroundColor: 'var(--bg-titlebar, #070a12)', borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}>
                    <th style={{ padding: '10px 14px', fontWeight: 600 }}>Timestamp</th>
                    <th style={{ padding: '10px 14px', fontWeight: 600 }}>Action</th>
                    <th style={{ padding: '10px 14px', fontWeight: 600 }}>Entity Type</th>
                    <th style={{ padding: '10px 14px', fontWeight: 600 }}>User ID</th>
                    <th style={{ padding: '10px 14px', fontWeight: 600 }}>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ padding: '24px', textAlign: 'center', color: 'var(--text-tertiary)' }}>
                        No audit events recorded yet
                      </td>
                    </tr>
                  ) : (
                    auditLogs.map((log) => (
                      <tr key={log.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                        <td style={{ padding: '8px 14px', color: 'var(--text-tertiary)', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
                          {new Date(log.timestamp).toLocaleString()}
                        </td>
                        <td style={{ padding: '8px 14px' }}>
                          <span style={{ padding: '2px 6px', borderRadius: '4px', backgroundColor: 'rgba(6, 182, 212, 0.15)', color: 'var(--accent-cyan)', fontWeight: 600 }}>
                            {log.action}
                          </span>
                        </td>
                        <td style={{ padding: '8px 14px', color: 'var(--text-primary)', fontFamily: 'monospace' }}>{log.entityType}</td>
                        <td style={{ padding: '8px 14px', color: 'var(--text-secondary)', fontFamily: 'monospace' }}>{log.userId || 'system'}</td>
                        <td style={{ padding: '8px 14px', color: 'var(--text-secondary)', fontFamily: 'monospace', maxWidth: '240px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {JSON.stringify(log.details)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* TAB 5: BACKUP & RESTORE */}
        {/* ========================================================= */}
        {activeTab === 'backup' && (
          <div style={{ maxWidth: '800px', margin: '0 auto' }}>
            <BackupRestoreView
              activeTenant={activeTenant}
              totalNotes={analysisReport?.totalNotes || 0}
              onNotesImported={() => {
                refreshAllData();
                if (activeTenant) onTenantSwitched?.(activeTenant);
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
};
