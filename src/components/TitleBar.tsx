import React, { useState, useEffect } from 'react';
import { Minus, Square, X, Sun, Moon, PanelLeft, Settings, Pin, Shield, Database } from 'lucide-react';

interface TitleBarProps {
  totalNotes?: number;
  theme?: 'dark' | 'light';
  onToggleTheme?: () => void;
  isSidebarOpen?: boolean;
  onToggleSidebar?: () => void;
  isMobile?: boolean;
  onOpenSettings?: () => void;
  isAlwaysOnTop?: boolean;
  onToggleAlwaysOnTop?: () => void;
  windowOpacity?: number;
  isContentProtectionActive?: boolean;
  onOpenScreenProtectionSettings?: () => void;
  onOpenSchemaSettings?: () => void;
  activeTenantName?: string;
}

export const TitleBar: React.FC<TitleBarProps> = ({
  totalNotes,
  theme: externalTheme,
  onToggleTheme,
  isSidebarOpen,
  onToggleSidebar,
  isMobile,
  onOpenSettings,
  isAlwaysOnTop,
  onToggleAlwaysOnTop,
  windowOpacity,
  isContentProtectionActive,
  onOpenScreenProtectionSettings,
  onOpenSchemaSettings,
  activeTenantName,
}) => {
  const [isElectron, setIsElectron] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);

  const [internalTheme, setInternalTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem('aura_notes_theme');
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  const currentTheme = externalTheme || internalTheme;

  const handleToggle = () => {
    if (onToggleTheme) {
      onToggleTheme();
    } else {
      const nextTheme = currentTheme === 'dark' ? 'light' : 'dark';
      setInternalTheme(nextTheme);
      document.documentElement.setAttribute('data-theme', nextTheme);
      try {
        localStorage.setItem('aura_notes_theme', nextTheme);
      } catch {}
    }
  };
  const [appVersion, setAppVersion] = useState<string>(() => {
    try {
      return typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0';
    } catch {
      return '1.0.0';
    }
  });

  useEffect(() => {
    if (window.electronAPI) {
      setIsElectron(true);
      window.electronAPI.isMaximized().then(setIsMaximized);
      if (window.electronAPI.getAppVersion) {
        window.electronAPI.getAppVersion().then((v) => {
          if (v) setAppVersion(v);
        }).catch(() => {});
      }
    }
  }, []);

  const handleMinimize = () => window.electronAPI?.minimizeWindow();
  const handleMaximize = async () => {
    if (window.electronAPI) {
      const state = await window.electronAPI.maximizeWindow();
      setIsMaximized(state);
    }
  };
  const handleClose = () => window.electronAPI?.closeWindow();

  return (
    <div
      style={{
        height: '42px',
        backgroundColor: 'var(--bg-titlebar, #070a12)',
        borderBottom: '1px solid var(--border-subtle)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 12px',
        userSelect: 'none',
        transition: 'background-color 0.2s ease',
      }}
      className="titlebar-draggable"
      onDoubleClick={handleMaximize}
    >
      {/* Left: App Identity */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }} className="titlebar-no-drag">
        {onToggleSidebar && (
          <button
            onClick={onToggleSidebar}
            className="btn-icon"
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '6px',
              color: isSidebarOpen ? 'var(--accent-cyan)' : 'var(--text-secondary)',
              backgroundColor: isSidebarOpen ? 'rgba(6, 182, 212, 0.12)' : 'transparent',
            }}
            title={isSidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
            aria-label="Toggle navigation sidebar"
          >
            <PanelLeft size={16} />
          </button>
        )}
        <img
          src="./note.jpg"
          alt="Aura Notes App Icon"
          style={{
            width: '24px',
            height: '24px',
            borderRadius: '6px',
            objectFit: 'cover',
            boxShadow: '0 2px 6px rgba(0, 0, 0, 0.2)',
          }}
        />
        <span style={{ fontSize: '13px', fontWeight: 600, letterSpacing: '0.02em', color: 'var(--text-primary)' }}>
          Aura Notes
        </span>
        <span
          style={{
            fontSize: '11px',
            padding: '1px 6px',
            borderRadius: '9999px',
            backgroundColor: 'rgba(255, 255, 255, 0.08)',
            color: 'var(--text-secondary)',
            fontWeight: 500,
            letterSpacing: '0.03em',
            fontFamily: 'monospace',
          }}
          title={`Version ${appVersion}`}
        >
          v{appVersion}
        </span>
      </div>

      {/* Right: Quick Pin, Theme Switcher, Settings & Window Controls */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }} className="titlebar-no-drag">
        {/* Quick Always On Top Pin Button */}
        {onToggleAlwaysOnTop && (
          <button
            onClick={onToggleAlwaysOnTop}
            className="btn-icon"
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '6px',
              color: isAlwaysOnTop ? 'var(--accent-cyan)' : 'var(--text-tertiary)',
              backgroundColor: isAlwaysOnTop ? 'rgba(6, 182, 212, 0.15)' : 'transparent',
              border: isAlwaysOnTop ? '1px solid rgba(6, 182, 212, 0.35)' : '1px solid transparent',
              transition: 'all 0.18s ease',
            }}
            title={isAlwaysOnTop ? 'Always on Top: Active (Click to unpin)' : 'Pin window on top of all screens'}
            aria-label="Toggle Always on Top"
          >
            <Pin size={14} style={{ transform: isAlwaysOnTop ? 'rotate(45deg)' : 'none', transition: 'transform 0.2s ease' }} />
          </button>
        )}

        {/* Quick Screen Protection Shield Button */}
        {onOpenScreenProtectionSettings && (
          <button
            onClick={onOpenScreenProtectionSettings}
            className="btn-icon"
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '6px',
              color: isContentProtectionActive ? 'var(--accent-emerald, #10b981)' : 'var(--text-tertiary)',
              backgroundColor: isContentProtectionActive ? 'rgba(16, 185, 129, 0.15)' : 'transparent',
              border: isContentProtectionActive ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid transparent',
              transition: 'all 0.18s ease',
            }}
            title={
              isContentProtectionActive
                ? 'Screen Protection Active: Hidden in Zoom, Teams, Zoho screen shares (Click to configure)'
                : 'Screen Protection Inactive: Visible in screen shares (Click to configure)'
            }
            aria-label="Screen Share Privacy Shield"
          >
            <Shield size={14} />
          </button>
        )}

        {/* Light or Dark Mode Switcher */}
        <div
          onClick={handleToggle}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleToggle();
            }
          }}
          title={currentTheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          aria-label={currentTheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          style={{
            display: 'flex',
            alignItems: 'center',
            backgroundColor: currentTheme === 'dark' ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.06)',
            borderRadius: '20px',
            padding: '2px 3px',
            border: '1px solid var(--border-subtle)',
            cursor: 'pointer',
            transition: 'all 0.2s ease',
            gap: '2px',
          }}
        >
          {/* Light button indicator */}
          <div
            onClick={(e) => {
              if (currentTheme !== 'light') {
                e.stopPropagation();
                handleToggle();
              }
            }}
            style={{
              padding: '3px 7px',
              borderRadius: '14px',
              backgroundColor: currentTheme === 'light' ? 'var(--accent-amber)' : 'transparent',
              color: currentTheme === 'light' ? '#ffffff' : 'var(--text-secondary)',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              fontSize: '11px',
              fontWeight: 600,
              boxShadow: currentTheme === 'light' ? '0 1px 6px rgba(217, 119, 6, 0.35)' : 'none',
              transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
            }}
          >
            <Sun size={12} />
            {currentTheme === 'light' && <span>Light</span>}
          </div>

          {/* Dark button indicator */}
          <div
            onClick={(e) => {
              if (currentTheme !== 'dark') {
                e.stopPropagation();
                handleToggle();
              }
            }}
            style={{
              padding: '3px 7px',
              borderRadius: '14px',
              backgroundColor: currentTheme === 'dark' ? 'var(--accent-violet)' : 'transparent',
              color: currentTheme === 'dark' ? '#ffffff' : 'var(--text-secondary)',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              fontSize: '11px',
              fontWeight: 600,
              boxShadow: currentTheme === 'dark' ? '0 1px 6px rgba(139, 92, 246, 0.35)' : 'none',
              transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
            }}
          >
            <Moon size={12} />
            {currentTheme === 'dark' && <span>Dark</span>}
          </div>
        </div>

                {/* Quick Workspaces & Schema Button */}
        {onOpenSchemaSettings && (
          <button
            onClick={onOpenSchemaSettings}
            className="btn-icon"
            style={{
              padding: '2px 8px',
              height: '26px',
              borderRadius: '6px',
              color: '#818cf8',
              backgroundColor: 'rgba(99, 102, 241, 0.12)',
              border: '1px solid rgba(99, 102, 241, 0.3)',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '11px',
              fontWeight: 500,
            }}
            title="Workspaces & Database Schema Visualizer"
            aria-label="Open Workspaces & Database Schema Visualizer"
          >
            <Database size={13} />
            <span>{activeTenantName || 'Workspaces'}</span>
          </button>
        )}
        {/* Settings Button */}
        {onOpenSettings && (
          <button
            onClick={onOpenSettings}
            className="btn-icon"
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '6px',
              color: 'var(--text-secondary)',
            }}
            title="Application Settings: Stacking, Opacity & Shortcuts (Ctrl+,)"
            aria-label="Open Application Settings"
          >
            <Settings size={15} />
          </button>
        )}

        {/* Window Controls (Electron) */}
        {isElectron && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              marginLeft: '4px',
              borderLeft: '1px solid var(--border-subtle)',
              paddingLeft: '8px',
            }}
          >
            <button
              onClick={handleMinimize}
              className="btn-icon"
              style={{ width: '28px', height: '28px' }}
              title="Minimize"
            >
              <Minus size={14} />
            </button>
            <button
              onClick={handleMaximize}
              className="btn-icon"
              style={{ width: '28px', height: '28px' }}
              title="Maximize"
            >
              <Square size={12} />
            </button>
            <button
              onClick={handleClose}
              className="btn-icon"
              style={{ width: '28px', height: '28px' }}
              title="Close"
            >
              <X size={14} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
