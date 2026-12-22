import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Command,
  FileText,
  Building,
  Plus,
  Mic,
  ListTodo,
  Sun,
  Moon,
  Settings,
  Archive,
  Database,
  CornerDownLeft,
  X,
} from 'lucide-react';
import { Note } from '../types/note';
import { TenantInfo } from '../types/electron';

export interface CommandAction {
  id: string;
  label: string;
  description?: string;
  shortcut?: string;
  icon: React.ReactNode;
  onExecute: () => void;
}

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  notes: Note[];
  selectedNoteId: string | null;
  onSelectNote: (noteId: string) => void;
  activeTenant: { id: string; name: string } | null;
  onSwitchTenant: (tenantId: string) => Promise<void>;
  actions: CommandAction[];
  theme: 'dark' | 'light';
}

interface PaletteItem {
  id: string;
  group: 'Actions' | 'Workspaces' | 'Notes';
  title: string;
  subtitle?: string;
  badge?: string;
  shortcut?: string;
  icon: React.ReactNode;
  onSelect: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  onClose,
  notes,
  selectedNoteId,
  onSelectNote,
  activeTenant,
  onSwitchTenant,
  actions,
  theme,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [tenants, setTenants] = useState<TenantInfo[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setActiveIndex(0);

    if (window.api?.tenant?.listTenants) {
      window.api.tenant
        .listTenants()
        .then((list) => {
          if (Array.isArray(list)) setTenants(list);
        })
        .catch(() => {});
    }

    const timer = setTimeout(() => {
      inputRef.current?.focus();
    }, 0);
    return () => clearTimeout(timer);
  }, [isOpen]);

  const allItems = useMemo<PaletteItem[]>(() => {
    const items: PaletteItem[] = [];

    for (const action of actions) {
      items.push({
        id: `action-${action.id}`,
        group: 'Actions',
        title: action.label,
        subtitle: action.description,
        shortcut: action.shortcut,
        icon: action.icon,
        onSelect: () => {
          action.onExecute();
          onClose();
        },
      });
    }

    for (const tenant of tenants) {
      const isActive = activeTenant?.id === tenant.id;
      items.push({
        id: `tenant-${tenant.id}`,
        group: 'Workspaces',
        title: tenant.name,
        subtitle: `Role: ${tenant.role}`,
        badge: isActive ? 'Active' : 'Switch',
        icon: <Building size={14} style={{ color: isActive ? 'var(--accent-emerald)' : 'var(--accent-violet)' }} />,
        onSelect: () => {
          if (!isActive) {
            onSwitchTenant(tenant.id);
          }
          onClose();
        },
      });
    }

    for (const note of notes) {
      const isCurrent = note.id === selectedNoteId;
      items.push({
        id: `note-${note.id}`,
        group: 'Notes',
        title: note.title || 'Untitled Note',
        subtitle: `${note.category}${note.tags.length > 0 ? ` · #${note.tags.join(' #')}` : ''}`,
        badge: isCurrent ? 'Current' : undefined,
        icon: <FileText size={14} style={{ color: 'var(--accent-cyan)' }} />,
        onSelect: () => {
          onSelectNote(note.id);
          onClose();
        },
      });
    }

    return items;
  }, [actions, tenants, activeTenant, notes, selectedNoteId, onSelectNote, onSwitchTenant, onClose]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems;
    return allItems.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        (item.subtitle && item.subtitle.toLowerCase().includes(q)) ||
        item.group.toLowerCase().includes(q)
    );
  }, [allItems, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (filteredItems.length === 0 ? 0 : (prev + 1) % filteredItems.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          filteredItems.length === 0 ? 0 : (prev - 1 + filteredItems.length) % filteredItems.length
        );
      } else if (e.key === 'Enter') {
        const selected = filteredItems[activeIndex];
        if (selected) {
          e.preventDefault();
          selected.onSelect();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, filteredItems, activeIndex, onClose]);

  if (!isOpen) return null;

  return (
    <div
      data-testid="command-palette-overlay"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        backgroundColor: theme === 'dark' ? 'rgba(5, 8, 18, 0.7)' : 'rgba(15, 23, 42, 0.45)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        paddingTop: '12vh',
      }}
    >
      <div
        role="dialog"
        aria-label="Command Palette"
        data-testid="command-palette-modal"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '92%',
          maxWidth: '580px',
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border-subtle)',
          borderRadius: 'var(--radius-lg, 12px)',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.5)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Search Input Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '12px 16px',
            borderBottom: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-card)',
          }}
        >
          <Command size={16} style={{ color: 'var(--accent-cyan)', flexShrink: 0 }} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to note, switch workspace, or run command..."
            aria-label="Command Palette Search"
            data-testid="command-palette-input"
            style={{
              flex: 1,
              background: 'transparent',
              border: 'none',
              outline: 'none',
              color: 'var(--text-primary)',
              fontSize: '14px',
              fontFamily: 'var(--font-sans)',
            }}
          />
          <button
            onClick={onClose}
            className="btn-icon"
            style={{ width: '24px', height: '24px', color: 'var(--text-tertiary)' }}
            title="Close (Esc)"
            aria-label="Close Command Palette"
          >
            <X size={14} />
          </button>
        </div>

        {/* Results List */}
        <div
          style={{
            maxHeight: '360px',
            overflowY: 'auto',
            padding: '6px',
            display: 'flex',
            flexDirection: 'column',
            gap: '2px',
          }}
        >
          {filteredItems.length === 0 ? (
            <div
              style={{
                padding: '24px 16px',
                textAlign: 'center',
                color: 'var(--text-tertiary)',
                fontSize: '13px',
              }}
            >
              No matching notes, workspaces, or commands found.
            </div>
          ) : (
            filteredItems.map((item, idx) => {
              const isSelected = idx === activeIndex;
              const prevGroup = idx > 0 ? filteredItems[idx - 1].group : null;
              const showGroupHeader = item.group !== prevGroup;

              return (
                <React.Fragment key={item.id}>
                  {showGroupHeader && (
                    <div
                      style={{
                        padding: '6px 10px 3px 10px',
                        fontSize: '10px',
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: '0.06em',
                        color: 'var(--text-tertiary)',
                      }}
                    >
                      {item.group}
                    </div>
                  )}
                  <button
                    onClick={item.onSelect}
                    onMouseEnter={() => setActiveIndex(idx)}
                    data-testid={`palette-item-${item.id}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px',
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: 'var(--radius-sm, 6px)',
                      border: 'none',
                      textAlign: 'left',
                      cursor: 'pointer',
                      backgroundColor: isSelected ? 'rgba(6, 182, 212, 0.14)' : 'transparent',
                      color: 'var(--text-primary)',
                      transition: 'background-color 0.1s ease',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
                      <span style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>{item.icon}</span>
                      <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                        <span
                          style={{
                            fontSize: '13px',
                            fontWeight: 500,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {item.title}
                        </span>
                        {item.subtitle && (
                          <span
                            style={{
                              fontSize: '11px',
                              color: 'var(--text-tertiary)',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {item.subtitle}
                          </span>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                      {item.badge && (
                        <span
                          style={{
                            fontSize: '10px',
                            padding: '2px 6px',
                            borderRadius: '999px',
                            backgroundColor: 'rgba(16, 185, 129, 0.14)',
                            color: 'var(--accent-emerald)',
                            fontWeight: 600,
                          }}
                        >
                          {item.badge}
                        </span>
                      )}
                      {item.shortcut && (
                        <kbd
                          style={{
                            fontSize: '10px',
                            padding: '2px 6px',
                            borderRadius: '4px',
                            backgroundColor: 'var(--bg-input)',
                            border: '1px solid var(--border-subtle)',
                            fontFamily: 'var(--font-mono)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          {item.shortcut}
                        </kbd>
                      )}
                    </div>
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div
          style={{
            padding: '7px 14px',
            borderTop: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-titlebar)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '11px',
            color: 'var(--text-tertiary)',
          }}
        >
          <span>↑↓ to navigate · ↵ to select · Esc to close</span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <CornerDownLeft size={11} />
            <span>{filteredItems.length} items</span>
          </span>
        </div>
      </div>
    </div>
  );
};

export const buildCommandPaletteIcons = {
  Plus: <Plus size={14} style={{ color: 'var(--accent-cyan)' }} />,
  Mic: <Mic size={14} style={{ color: 'var(--accent-rose)' }} />,
  Meeting: <ListTodo size={14} style={{ color: 'var(--accent-cyan)' }} />,
  Sun: <Sun size={14} style={{ color: 'var(--accent-amber)' }} />,
  Moon: <Moon size={14} style={{ color: 'var(--accent-violet)' }} />,
  Settings: <Settings size={14} style={{ color: 'var(--text-secondary)' }} />,
  Backup: <Archive size={14} style={{ color: 'var(--accent-emerald)' }} />,
  Schema: <Database size={14} style={{ color: 'var(--accent-violet)' }} />,
};
