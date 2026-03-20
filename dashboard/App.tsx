import { useState, useEffect, useCallback } from 'react';
import { createRoot } from 'react-dom/client';
import { motion, AnimatePresence } from 'motion/react';
import { Calligraph } from 'calligraph';

interface IntegrationDef {
  id: string;
  slug: string;
  displayName: string;
  specUrl: string;
  baseUrl: string;
  authUrl: string;
  tokenUrl: string;
  scopes: string[];
  defaultHeaders: Record<string, string>;
  authHeaderStyle: string;
  authType: string;
  enabled: boolean;
  hasCredentials: boolean;
  hasConnector: boolean;
  setupMethod: string;
  setupPortalUrl: string;
  setupPortalLabel: string;
  setupSteps: string[];
  setupManifest: Record<string, any>;
  createdAt: string;
}

interface SetupGuide {
  slug: string;
  displayName: string;
  setupMethod: string;
  setupPortalUrl: string;
  setupPortalLabel: string;
  setupSteps: string[];
  setupManifest: Record<string, any>;
  hasCredentials: boolean;
}

interface ServiceInfo {
  id: string;
  service: string;
  toolCount: number;
  status: string;
  indexingStatus: string;
  createdAt: string;
}

interface LogEntry {
  id: string;
  toolId: string;
  service: string;
  statusCode: number;
  responseMs: number;
  error?: string;
  createdAt: string;
}

const spring = { type: 'spring' as const, stiffness: 400, damping: 30 };
const springGentle = { type: 'spring' as const, stiffness: 300, damping: 28 };

const STATUS_STYLES: Record<string, { color: string; bg: string; border: string }> = {
  PENDING:      { color: 'var(--yellow-11)', bg: 'var(--yellow-bg)', border: '1px solid rgba(202, 164, 78, 0.12)' },
  INDEXED:      { color: 'var(--green-11)',  bg: 'var(--green-bg)',  border: '1px solid rgba(75, 153, 96, 0.12)' },
  INDEX_FAILED: { color: 'var(--red-11)',    bg: 'var(--red-bg)',    border: '1px solid rgba(229, 114, 106, 0.12)' },
};
const STATUS_DEFAULT = { color: 'var(--gray-9)', bg: 'var(--gray-a3)', border: '1px solid var(--gray-a4)' };

function StatusBadge({ status }: { status: string }) {
  const s = STATUS_STYLES[status] || STATUS_DEFAULT;
  return (
    <span style={{
      color: s.color,
      background: s.bg,
      border: s.border,
      borderRadius: 'var(--radius-sm)',
      padding: '2px 8px',
      fontSize: 11,
      fontFamily: 'var(--font-mono)',
      fontWeight: 500,
      letterSpacing: '0.02em',
      textTransform: 'lowercase',
    }}>
      <Calligraph animation="snappy">{status.toLowerCase().replace('_', ' ')}</Calligraph>
    </span>
  );
}

function ServiceCard({ def, connection, onConnect, onRevoke, onEdit, onSetup, onRefresh }: {
  def: IntegrationDef;
  connection?: ServiceInfo;
  onConnect: (slug: string) => void;
  onRevoke: (slug: string) => void;
  onEdit: (def: IntegrationDef) => void;
  onSetup: (slug: string) => void;
  onRefresh: (slug: string) => void;
}) {
  const connected = connection && connection.status === 'ACTIVE';
  const appSlug = (def.setupManifest as any)?.appSlug as string | undefined;
  const needsInstall = def.slug === 'github' && def.hasCredentials && appSlug && !connected;
  const subtitle = connected
    ? `${connection!.toolCount} tools indexed`
    : needsInstall ? 'install app on repos, then connect'
    : def.enabled ? (def.hasCredentials ? 'ready to connect' : 'missing credentials') : 'disabled';

  const connectorLabel = def.hasConnector ? 'connector' : 'generic';
  const authLabel = def.authType || 'oauth2';

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={springGentle}
      whileHover={{ y: -2 }}
      style={{
        background: 'var(--gray-3)',
        boxShadow: 'var(--shadow-card)',
        borderRadius: 'var(--radius-lg)',
        padding: 'var(--space-5)',
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-3)',
        transition: 'box-shadow var(--transition-medium)',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{
          fontFamily: 'var(--font-mono)',
          fontWeight: 600,
          fontSize: '0.9375rem',
          color: 'var(--gray-12)',
        }}>
          {def.displayName}
        </span>
        {connected && <StatusBadge status={connection!.indexingStatus} />}
      </div>
      <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
        <span style={{
          fontSize: 10,
          fontFamily: 'var(--font-mono)',
          fontWeight: 500,
          color: def.hasConnector ? 'var(--accent)' : 'var(--gray-8)',
          background: def.hasConnector ? 'rgba(200, 164, 110, 0.08)' : 'var(--gray-a3)',
          border: def.hasConnector ? '1px solid rgba(200, 164, 110, 0.15)' : '1px solid var(--gray-a4)',
          borderRadius: 'var(--radius-sm)',
          padding: '1px 6px',
          letterSpacing: '0.03em',
          textTransform: 'uppercase',
        }}>
          {connectorLabel}
        </span>
        <span style={{
          fontSize: 10,
          fontFamily: 'var(--font-mono)',
          fontWeight: 500,
          color: 'var(--gray-8)',
          background: 'var(--gray-a3)',
          border: '1px solid var(--gray-a4)',
          borderRadius: 'var(--radius-sm)',
          padding: '1px 6px',
          letterSpacing: '0.03em',
          textTransform: 'uppercase',
        }}>
          {authLabel}
        </span>
      </div>
      <div style={{ color: 'var(--gray-9)', fontSize: 13, lineHeight: 1.5 }}>
        <Calligraph animation="smooth">{subtitle}</Calligraph>
      </div>
      <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', marginTop: 'auto' }}>
        {!connected && def.enabled && !def.hasCredentials && def.setupMethod && (
          <Button variant="primary" onClick={() => onSetup(def.slug)}>setup</Button>
        )}
        {needsInstall && (
          <Button variant="primary" onClick={() => window.open(`https://github.com/apps/${appSlug}/installations/new`, '_blank')}>install on repos</Button>
        )}
        {!connected && def.enabled && def.hasCredentials && (
          <Button variant="primary" onClick={() => onConnect(def.slug)}>connect</Button>
        )}
        {connected && appSlug && (
          <Button variant="ghost" onClick={() => window.open(`https://github.com/apps/${appSlug}/installations/new`, '_blank')}>install on repos</Button>
        )}
        {connected && (
          <Button variant="primary" onClick={() => onConnect(def.slug)}>reconnect</Button>
        )}
        {connected && (
          <Button variant="ghost" onClick={() => onRefresh(def.slug)}>refresh tools</Button>
        )}
        {connected && (
          <Button variant="danger" onClick={() => onRevoke(def.slug)}>revoke</Button>
        )}
        <Button variant="ghost" onClick={() => onEdit(def)}>edit</Button>
      </div>
    </motion.div>
  );
}

function Button({ variant, onClick, children, type }: {
  variant: 'primary' | 'danger' | 'ghost';
  onClick?: () => void;
  children: React.ReactNode;
  type?: 'button' | 'submit';
}) {
  const base: React.CSSProperties = {
    borderRadius: 'var(--radius-sm)',
    cursor: 'pointer',
    fontSize: 12,
    fontFamily: 'var(--font-mono)',
    fontWeight: 500,
    padding: '6px 14px',
    transition: 'all var(--transition-fast)',
    outline: 'none',
    letterSpacing: '0.01em',
  };

  const variants: Record<string, React.CSSProperties> = {
    primary: {
      background: 'linear-gradient(to bottom, rgba(200, 164, 110, 0.18), rgba(200, 164, 110, 0.10))',
      border: '1px solid var(--accent-border)',
      color: 'var(--accent)',
      boxShadow: 'var(--shadow-btn)',
    },
    danger: {
      background: 'transparent',
      border: '1px solid rgba(229, 114, 106, 0.2)',
      color: 'var(--red-11)',
    },
    ghost: {
      background: 'transparent',
      border: '1px solid var(--gray-a4)',
      color: 'var(--gray-9)',
    },
  };

  return (
    <motion.button
      type={type || 'button'}
      onClick={onClick}
      whileHover={{ scale: 1.03 }}
      whileTap={{ scale: 0.97 }}
      transition={spring}
      style={{ ...base, ...variants[variant] }}
    >
      {children}
    </motion.button>
  );
}

function LogRow({ log }: { log: LogEntry }) {
  const ok = log.statusCode >= 200 && log.statusCode < 300;
  const mono: React.CSSProperties = { fontFamily: 'var(--font-mono)' };
  return (
    <motion.tr
      initial={{ opacity: 0, x: -8 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 8 }}
      transition={{ ...springGentle, duration: 0.25 }}
      style={{ borderBottom: '1px solid var(--gray-a3)' }}
    >
      <td style={{ padding: '10px var(--space-4)', ...mono, fontSize: 12, color: 'var(--accent)' }}>{log.toolId}</td>
      <td style={{ padding: '10px var(--space-4)', fontSize: 12, color: 'var(--gray-10)' }}>{log.service}</td>
      <td style={{ padding: '10px var(--space-4)', fontSize: 12, color: ok ? 'var(--green-11)' : 'var(--red-11)', ...mono }}>
        {log.statusCode || 'err'}
      </td>
      <td style={{
        padding: '10px var(--space-4)',
        fontSize: 12,
        ...mono,
        color: 'var(--gray-9)',
        fontVariantNumeric: 'tabular-nums',
      }}>
        <Calligraph animation="snappy">{String(log.responseMs)}</Calligraph>
        <span style={{ color: 'var(--gray-7)', marginLeft: 1 }}>ms</span>
      </td>
      <td style={{ padding: '10px var(--space-4)', fontSize: 11, color: 'var(--gray-7)', fontVariantNumeric: 'tabular-nums' }}>
        {new Date(log.createdAt).toLocaleTimeString()}
      </td>
    </motion.tr>
  );
}

interface FormData {
  slug: string;
  displayName: string;
  specUrl: string;
  baseUrl: string;
  authUrl: string;
  tokenUrl: string;
  scopes: string;
  defaultHeaders: string;
  authHeaderStyle: string;
  authType: string;
  clientId: string;
  clientSecret: string;
  enabled: boolean;
  setupMethod: string;
  setupPortalUrl: string;
  setupPortalLabel: string;
  setupSteps: string;
  setupManifest: string;
}

const emptyForm: FormData = {
  slug: '', displayName: '', specUrl: '', baseUrl: '',
  authUrl: '', tokenUrl: '', scopes: '', defaultHeaders: '{}',
  authHeaderStyle: 'bearer', authType: 'oauth2', clientId: '', clientSecret: '', enabled: true,
  setupMethod: '', setupPortalUrl: '', setupPortalLabel: '', setupSteps: '[]', setupManifest: '{}',
};

function IntegrationForm({ initial, isEdit, onSave, onCancel }: {
  initial: FormData;
  isEdit: boolean;
  onSave: (data: FormData) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<FormData>(initial);
  const set = (key: keyof FormData) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm({ ...form, [key]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value });

  return (
    <motion.div
      initial={{ opacity: 0, y: -12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={springGentle}
      style={{
        background: 'var(--gray-3)',
        boxShadow: 'var(--shadow-card)',
        borderRadius: 'var(--radius-lg)',
        padding: 'var(--space-6)',
        marginBottom: 'var(--space-6)',
      }}
    >
      <h3 style={{
        fontFamily: 'var(--font-mono)',
        color: 'var(--gray-12)',
        marginBottom: 'var(--space-5)',
        fontSize: 14,
        fontWeight: 600,
      }}>
        {isEdit ? `edit: ${initial.slug}` : 'add integration'}
      </h3>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-4)' }}>
        <Field label="slug" value={form.slug} onChange={set('slug')} disabled={isEdit} />
        <Field label="display name" value={form.displayName} onChange={set('displayName')} />
        <Field label="spec url" value={form.specUrl} onChange={set('specUrl')} />
        <Field label="base url" value={form.baseUrl} onChange={set('baseUrl')} />
        <Field label="auth url" value={form.authUrl} onChange={set('authUrl')} />
        <Field label="token url" value={form.tokenUrl} onChange={set('tokenUrl')} />
        <Field label="scopes (comma-sep)" value={form.scopes} onChange={set('scopes')} />
        <div>
          <label style={{
            fontFamily: 'var(--font-mono)',
            fontSize: 11,
            fontWeight: 500,
            color: 'var(--gray-9)',
            display: 'block',
            marginBottom: 'var(--space-1)',
            letterSpacing: '0.03em',
            textTransform: 'uppercase',
          }}>auth style</label>
          <select value={form.authHeaderStyle} onChange={set('authHeaderStyle')} style={inputStyle}>
            <option value="bearer">bearer</option>
            <option value="raw">raw</option>
            <option value="basic">basic</option>
          </select>
        </div>
        <div>
          <label style={{
            fontFamily: 'var(--font-mono)',
            fontSize: 11,
            fontWeight: 500,
            color: 'var(--gray-9)',
            display: 'block',
            marginBottom: 'var(--space-1)',
            letterSpacing: '0.03em',
            textTransform: 'uppercase',
          }}>auth type</label>
          <select value={form.authType} onChange={set('authType')} style={inputStyle}>
            <option value="oauth2">oauth2</option>
            <option value="api_key">api_key</option>
            <option value="bearer_token">bearer_token</option>
          </select>
        </div>
        <Field label="client id" value={form.clientId} onChange={set('clientId')} placeholder={isEdit ? '(unchanged if empty)' : ''} />
        <Field label="client secret" value={form.clientSecret} onChange={set('clientSecret')} type="password" placeholder={isEdit ? '(unchanged if empty)' : ''} />
        <Field label="default headers (JSON)" value={form.defaultHeaders} onChange={set('defaultHeaders')} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', paddingTop: 'var(--space-5)' }}>
          <input type="checkbox" checked={form.enabled} onChange={set('enabled') as any} style={{ accentColor: 'var(--accent)' }} />
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--gray-11)' }}>enabled</span>
        </div>
      </div>
      <div style={{
        marginTop: 'var(--space-5)',
        paddingTop: 'var(--space-4)',
        borderTop: '1px solid var(--gray-a3)',
      }}>
        <h4 style={{
          fontFamily: 'var(--font-mono)',
          fontSize: 12,
          fontWeight: 600,
          color: 'var(--gray-9)',
          marginBottom: 'var(--space-4)',
          letterSpacing: '0.03em',
          textTransform: 'uppercase',
        }}>
          setup wizard
        </h4>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-4)' }}>
          <div>
            <label style={{
              fontFamily: 'var(--font-mono)',
              fontSize: 11,
              fontWeight: 500,
              color: 'var(--gray-9)',
              display: 'block',
              marginBottom: 'var(--space-1)',
              letterSpacing: '0.03em',
              textTransform: 'uppercase',
            }}>setup method</label>
            <select value={form.setupMethod} onChange={set('setupMethod')} style={inputStyle}>
              <option value="">none</option>
              <option value="manifest">manifest (automated)</option>
              <option value="manifest-link">manifest-link (semi-automated)</option>
              <option value="manual">manual (guided)</option>
            </select>
          </div>
          <Field label="portal url" value={form.setupPortalUrl} onChange={set('setupPortalUrl')} placeholder="https://..." />
          <Field label="portal label" value={form.setupPortalLabel} onChange={set('setupPortalLabel')} placeholder="Developer Portal" />
          <Field label="setup steps (JSON array)" value={form.setupSteps} onChange={set('setupSteps')} placeholder='["Step 1", "Step 2"]' />
          <div style={{ gridColumn: '1 / -1' }}>
            <Field label="setup manifest (JSON)" value={form.setupManifest} onChange={set('setupManifest')} placeholder="{}" />
          </div>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 'var(--space-2)', marginTop: 'var(--space-5)' }}>
        <Button variant="primary" onClick={() => onSave(form)}>save</Button>
        <Button variant="ghost" onClick={onCancel}>cancel</Button>
      </div>
    </motion.div>
  );
}

function Field({ label, value, onChange, disabled, type, placeholder }: {
  label: string; value: string; onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  disabled?: boolean; type?: string; placeholder?: string;
}) {
  return (
    <div>
      <label style={{
        fontFamily: 'var(--font-mono)',
        fontSize: 11,
        fontWeight: 500,
        color: 'var(--gray-9)',
        display: 'block',
        marginBottom: 'var(--space-1)',
        letterSpacing: '0.03em',
        textTransform: 'uppercase',
      }}>{label}</label>
      <input
        value={value}
        onChange={onChange}
        disabled={disabled}
        type={type || 'text'}
        placeholder={placeholder}
        style={inputStyle}
      />
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <motion.button
      whileHover={{ scale: 1.03 }}
      whileTap={{ scale: 0.97 }}
      transition={spring}
      onClick={() => { navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
      style={{
        background: 'var(--gray-a3)',
        border: '1px solid var(--gray-a4)',
        borderRadius: 'var(--radius-sm)',
        color: copied ? 'var(--green-11)' : 'var(--gray-9)',
        fontFamily: 'var(--font-mono)',
        fontSize: 11,
        padding: '4px 10px',
        cursor: 'pointer',
        transition: 'color var(--transition-fast)',
      }}
    >
      {copied ? 'copied' : 'copy'}
    </motion.button>
  );
}

function SetupWizard({ slug, onClose, onSaved }: {
  slug: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [guide, setGuide] = useState<SetupGuide | null>(null);
  const [redirectUri, setRedirectUri] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/setup/guides')
      .then((r) => r.json())
      .then((data: { guides: SetupGuide[]; redirectUri: string }) => {
        const match = data.guides.find((g) => g.slug === slug);
        setGuide(match || null);
        setRedirectUri(data.redirectUri);
      })
      .catch(() => setError('Failed to load setup guide'));
  }, [slug]);

  async function handleSaveCredentials() {
    if (!clientId || !clientSecret) { setError('Both Client ID and Client Secret are required'); return; }
    setSaving(true);
    setError('');
    try {
      const res = await fetch(`/api/integrations/${slug}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId, clientSecret }),
      });
      if (!res.ok) throw new Error('Save failed');
      onSaved();
      onClose();
    } catch {
      setError('Failed to save credentials');
    } finally {
      setSaving(false);
    }
  }

  if (!guide) {
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        style={overlayStyle}
        onClick={onClose}
      >
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 20 }}
          transition={springGentle}
          style={wizardCardStyle}
          onClick={(e) => e.stopPropagation()}
        >
          <p style={{ color: 'var(--gray-9)', fontSize: 13 }}>
            {error || 'Loading setup guide...'}
          </p>
          <div style={{ marginTop: 'var(--space-4)' }}>
            <Button variant="ghost" onClick={onClose}>close</Button>
          </div>
        </motion.div>
      </motion.div>
    );
  }

  const portalAlreadyOpened = guide.setupMethod === 'manifest-link' || guide.setupMethod === 'manual';
  const portalLabel = guide.setupPortalLabel || guide.displayName;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      style={overlayStyle}
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 20, scale: 0.97 }}
        transition={springGentle}
        style={wizardCardStyle}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-5)' }}>
          <h3 style={{
            fontFamily: 'var(--font-mono)',
            fontSize: 14,
            fontWeight: 600,
            color: 'var(--gray-12)',
          }}>
            setup {guide.displayName}
          </h3>
          <motion.button
            whileHover={{ scale: 1.1 }}
            whileTap={{ scale: 0.9 }}
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--gray-8)',
              cursor: 'pointer',
              fontSize: 18,
              lineHeight: 1,
              padding: '4px',
            }}
          >
            x
          </motion.button>
        </div>

        {/* Context banner -- the service page was already opened */}
        {portalAlreadyOpened && (
          <div style={{
            background: 'rgba(200, 164, 110, 0.06)',
            border: '1px solid rgba(200, 164, 110, 0.15)',
            borderRadius: 'var(--radius-sm)',
            padding: 'var(--space-3) var(--space-4)',
            marginBottom: 'var(--space-4)',
            fontSize: 12,
            color: 'var(--accent)',
            fontFamily: 'var(--font-mono)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}>
            <span>{portalLabel} opened in a new tab</span>
            <a
              href="#"
              onClick={(e) => {
                e.preventDefault();
                if (guide.setupMethod === 'manifest-link') {
                  const manifest = structuredClone(guide.setupManifest || {});
                  if (manifest.oauth_config?.redirect_urls) {
                    manifest.oauth_config.redirect_urls = manifest.oauth_config.redirect_urls.map((u: string) =>
                      u.replace('__BASE_URL__', window.location.origin),
                    );
                  }
                  window.open(`https://api.slack.com/apps?new_app=1&manifest_json=${encodeURIComponent(JSON.stringify(manifest))}`, '_blank');
                } else if (guide.setupPortalUrl) {
                  window.open(guide.setupPortalUrl, '_blank');
                }
              }}
              style={{
                color: 'var(--accent)',
                fontSize: 11,
                fontFamily: 'var(--font-mono)',
                textDecoration: 'underline',
                textUnderlineOffset: 2,
                cursor: 'pointer',
              }}
            >
              reopen
            </a>
          </div>
        )}

        {/* Steps */}
        <div style={{ marginBottom: 'var(--space-5)' }}>
          {(guide.setupSteps as string[]).map((step, i) => (
            <div key={i} style={{
              display: 'flex',
              gap: 'var(--space-3)',
              marginBottom: 'var(--space-3)',
              alignItems: 'flex-start',
            }}>
              <span style={{
                fontFamily: 'var(--font-mono)',
                fontSize: 11,
                fontWeight: 600,
                color: 'var(--accent)',
                background: 'rgba(200, 164, 110, 0.08)',
                border: '1px solid rgba(200, 164, 110, 0.15)',
                borderRadius: 'var(--radius-sm)',
                padding: '1px 6px',
                minWidth: 22,
                textAlign: 'center',
                flexShrink: 0,
              }}>
                {i + 1}
              </span>
              <span style={{
                fontSize: 13,
                color: 'var(--gray-11)',
                lineHeight: 1.5,
              }}>
                {step}
              </span>
            </div>
          ))}
        </div>

        {/* Redirect URI */}
        <div style={{
          background: 'var(--gray-2)',
          border: '1px solid var(--gray-a4)',
          borderRadius: 'var(--radius-sm)',
          padding: 'var(--space-3)',
          marginBottom: 'var(--space-4)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 'var(--space-2)',
        }}>
          <div>
            <div style={{
              fontFamily: 'var(--font-mono)',
              fontSize: 10,
              fontWeight: 500,
              color: 'var(--gray-8)',
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              marginBottom: 2,
            }}>
              redirect uri
            </div>
            <div style={{
              fontFamily: 'var(--font-mono)',
              fontSize: 12,
              color: 'var(--gray-11)',
              wordBreak: 'break-all',
            }}>
              {redirectUri}
            </div>
          </div>
          <CopyButton text={redirectUri} />
        </div>

        {/* Credential fields */}
        <div style={{ display: 'grid', gap: 'var(--space-3)', marginBottom: 'var(--space-4)' }}>
          <Field label="client id" value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="Paste Client ID" />
          <Field label="client secret" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} type="password" placeholder="Paste Client Secret" />
        </div>

        {error && (
          <div style={{
            color: 'var(--red-11)',
            fontSize: 12,
            fontFamily: 'var(--font-mono)',
            marginBottom: 'var(--space-3)',
          }}>
            {error}
          </div>
        )}

        <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
          <Button variant="primary" onClick={handleSaveCredentials}>
            {saving ? 'saving...' : 'save credentials'}
          </Button>
          <Button variant="ghost" onClick={onClose}>cancel</Button>
        </div>
      </motion.div>
    </motion.div>
  );
}

const overlayStyle: React.CSSProperties = {
  position: 'fixed',
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  background: 'rgba(0, 0, 0, 0.6)',
  backdropFilter: 'blur(4px)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 1000,
  padding: 'var(--space-5)',
};

const wizardCardStyle: React.CSSProperties = {
  background: 'var(--gray-3)',
  boxShadow: '0 24px 48px rgba(0,0,0,0.3)',
  borderRadius: 'var(--radius-lg)',
  padding: 'var(--space-6)',
  width: '100%',
  maxWidth: 480,
  maxHeight: '85vh',
  overflowY: 'auto',
};

function App() {
  const [integrations, setIntegrations] = useState<IntegrationDef[]>([]);
  const [services, setServices] = useState<ServiceInfo[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editTarget, setEditTarget] = useState<IntegrationDef | null>(null);
  const [setupSlug, setSetupSlug] = useState<string | null>(null);
  const [setupNotice, setSetupNotice] = useState<{ slug: string; status: string } | null>(null);
  const [pendingService, setPendingService] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('connected');
  });
  const [dashboardReady, setDashboardReady] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const fetchDashboard = useCallback(async () => {
    try {
      const res = await fetch('/api/dashboard');
      if (!res.ok) {
        if (res.status === 401) {
          window.location.href = '/login';
          return null;
        }
        setFetchError(`Could not load dashboard (HTTP ${res.status})`);
        setDashboardReady(true);
        return null;
      }
      const data = await res.json() as {
        userId: string;
        integrations: IntegrationDef[];
        services: ServiceInfo[];
        logs: LogEntry[];
      };
      setFetchError(null);
      setIntegrations(data.integrations);
      setServices(data.services);
      setLogs(data.logs);
      setDashboardReady(true);
      return data;
    } catch {
      setFetchError('Network error — is the mini-rube server running?');
      setDashboardReady(true);
      return null;
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const setupService = params.get('setup');
    const setupStatus = params.get('status');
    if (setupService && setupStatus) {
      setSetupNotice({ slug: setupService, status: setupStatus });
    }
    if (setupService || params.get('connected')) {
      window.history.replaceState({}, '', '/');
    }
  }, []);

  useEffect(() => {
    fetchDashboard();
    const ms = pendingService ? 2000 : 15000;
    const interval = setInterval(async () => {
      const data = await fetchDashboard();
      if (pendingService && data) {
        const svc = data.services.find((s: ServiceInfo) => s.service === pendingService);
        if (svc && svc.indexingStatus !== 'PENDING') {
          setPendingService(null);
        }
      }
    }, ms);
    return () => clearInterval(interval);
  }, [fetchDashboard, pendingService]);

  function handleConnect(slug: string) {
    window.location.href = `/auth/${slug}`;
  }

  async function handleSetup(slug: string) {
    const def = integrations.find((d) => d.slug === slug);
    if (!def) return;

    if (def.setupMethod === 'manifest') {
      try {
        const res = await fetch('/api/setup/github/manifest', { method: 'POST' });
        const data = (await res.json()) as { manifestUrl: string; manifest: any };
        const form = document.createElement('form');
        form.method = 'POST';
        form.action = data.manifestUrl;
        form.target = '_self';
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = 'manifest';
        input.value = JSON.stringify(data.manifest);
        form.appendChild(input);
        document.body.appendChild(form);
        form.submit();
      } catch {
        setSetupNotice({ slug, status: 'error' });
      }
      return;
    }

    if (def.setupMethod === 'manifest-link') {
      const manifest = structuredClone(def.setupManifest || {});
      if (manifest.oauth_config?.redirect_urls) {
        manifest.oauth_config.redirect_urls = manifest.oauth_config.redirect_urls.map((u: string) =>
          u.replace('__BASE_URL__', window.location.origin),
        );
      }
      const url = `https://api.slack.com/apps?new_app=1&manifest_json=${encodeURIComponent(JSON.stringify(manifest))}`;
      window.open(url, '_blank');
      setSetupSlug(slug);
      return;
    }

    if (def.setupMethod === 'manual' && def.setupPortalUrl) {
      window.open(def.setupPortalUrl, '_blank');
    }
    setSetupSlug(slug);
  }

  async function handleRefresh(slug: string) {
    await fetch('/api/refresh-tools', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ service: slug }),
    });
    fetchDashboard();
  }

  async function handleRevoke(slug: string) {
    if (!confirm(`Revoke ${slug}?`)) return;
    await fetch('/api/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ service: slug }),
    });
    fetchDashboard();
  }

  function handleEdit(def: IntegrationDef) {
    setEditTarget(def);
    setShowForm(true);
  }

  async function handleSave(form: FormData) {
    const isEdit = !!editTarget;
    const body: any = {
      slug: form.slug,
      displayName: form.displayName,
      specUrl: form.specUrl,
      baseUrl: form.baseUrl,
      authUrl: form.authUrl,
      tokenUrl: form.tokenUrl,
      scopes: form.scopes ? form.scopes.split(',').map((s) => s.trim()).filter(Boolean) : [],
      authHeaderStyle: form.authHeaderStyle,
      authType: form.authType,
      enabled: form.enabled,
    };

    try {
      body.defaultHeaders = JSON.parse(form.defaultHeaders);
    } catch {
      body.defaultHeaders = {};
    }

    if (form.clientId) body.clientId = form.clientId;
    if (form.clientSecret) body.clientSecret = form.clientSecret;

    body.setupMethod = form.setupMethod;
    body.setupPortalUrl = form.setupPortalUrl;
    body.setupPortalLabel = form.setupPortalLabel;
    try { body.setupSteps = JSON.parse(form.setupSteps); } catch { body.setupSteps = []; }
    try { body.setupManifest = JSON.parse(form.setupManifest); } catch { body.setupManifest = {}; }

    if (isEdit) {
      await fetch(`/api/integrations/${editTarget!.slug}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    } else {
      await fetch('/api/integrations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    }

    setShowForm(false);
    setEditTarget(null);
    fetchDashboard();
  }

  const serviceMap = Object.fromEntries(services.map((s) => [s.service, s])) as Record<string, ServiceInfo>;
  const connectedCount = services.filter((s) => s.status === 'ACTIVE').length;

  if (!dashboardReady && !fetchError) {
    return (
      <div style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 'var(--space-3)',
        color: 'var(--gray-9)',
        fontSize: 14,
        fontFamily: 'var(--font-mono)',
      }}>
        <span>Loading dashboard…</span>
      </div>
    );
  }

  if (fetchError) {
    return (
      <div style={{
        maxWidth: 420,
        margin: 'var(--space-8) auto',
        padding: 'var(--space-6)',
        textAlign: 'center',
        background: 'var(--gray-3)',
        borderRadius: 'var(--radius-lg)',
        boxShadow: 'var(--shadow-card)',
        border: '1px solid var(--gray-a4)',
      }}>
        <p style={{
          color: 'var(--red-11)',
          fontFamily: 'var(--font-mono)',
          fontSize: 13,
          lineHeight: 1.5,
          marginBottom: 'var(--space-5)',
        }}>
          {fetchError}
        </p>
        <Button
          variant="primary"
          onClick={() => {
            setFetchError(null);
            setDashboardReady(false);
            void fetchDashboard();
          }}
        >
          retry
        </Button>
      </div>
    );
  }

  const formInitial: FormData = editTarget
    ? {
        slug: editTarget.slug,
        displayName: editTarget.displayName,
        specUrl: editTarget.specUrl,
        baseUrl: editTarget.baseUrl,
        authUrl: editTarget.authUrl,
        tokenUrl: editTarget.tokenUrl,
        scopes: editTarget.scopes.join(', '),
        defaultHeaders: JSON.stringify(editTarget.defaultHeaders, null, 2),
        authHeaderStyle: editTarget.authHeaderStyle,
        authType: editTarget.authType || 'oauth2',
        clientId: '',
        clientSecret: '',
        enabled: editTarget.enabled,
        setupMethod: editTarget.setupMethod || '',
        setupPortalUrl: editTarget.setupPortalUrl || '',
        setupPortalLabel: editTarget.setupPortalLabel || '',
        setupSteps: JSON.stringify(editTarget.setupSteps || [], null, 2),
        setupManifest: JSON.stringify(editTarget.setupManifest || {}, null, 2),
      }
    : emptyForm;

  return (
    <div style={{ maxWidth: 960, margin: '0 auto', padding: 'var(--space-7) var(--space-5)' }}>
      {/* Header */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-4)',
        marginBottom: 'var(--space-7)',
      }}>
        <h1 style={{
          fontFamily: 'var(--font-mono)',
          fontSize: '1.375rem',
          fontWeight: 600,
          color: 'var(--gray-12)',
          letterSpacing: '-0.02em',
        }}>
          <span style={{ color: 'var(--accent)' }}>mini</span>
          <span style={{ color: 'var(--gray-6)' }}>-</span>
          <span>rube</span>
        </h1>

        <span style={{
          background: 'var(--gray-a3)',
          border: '1px solid var(--gray-a4)',
          borderRadius: 'var(--radius-sm)',
          padding: '3px 10px',
          fontSize: 12,
          fontFamily: 'var(--font-mono)',
          fontWeight: 500,
          color: 'var(--gray-9)',
          fontVariantNumeric: 'tabular-nums',
        }}>
          <Calligraph animation="snappy">{String(connectedCount)}</Calligraph>
          <span style={{ color: 'var(--gray-7)' }}>/</span>
          <Calligraph animation="snappy">{String(integrations.length)}</Calligraph>
          <span style={{ marginLeft: 4 }}>connected</span>
        </span>

        <div style={{ marginLeft: 'auto' }}>
          <Button
            variant="ghost"
            onClick={() => { setEditTarget(null); setShowForm(!showForm); }}
          >
            {showForm ? 'cancel' : '+ add integration'}
          </Button>
        </div>
      </div>

      {/* Setup success/error notice */}
      <AnimatePresence>
        {setupNotice && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={springGentle}
            style={{
              background: setupNotice.status === 'success' ? 'var(--green-bg)' : 'var(--red-bg)',
              border: `1px solid ${setupNotice.status === 'success' ? 'rgba(75, 153, 96, 0.2)' : 'rgba(229, 114, 106, 0.2)'}`,
              borderRadius: 'var(--radius-sm)',
              padding: 'var(--space-3) var(--space-4)',
              marginBottom: 'var(--space-4)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <span style={{
              fontSize: 13,
              fontFamily: 'var(--font-mono)',
              color: setupNotice.status === 'success' ? 'var(--green-11)' : 'var(--red-11)',
            }}>
              {setupNotice.status === 'success'
                ? `${setupNotice.slug} setup complete — credentials saved`
                : `${setupNotice.slug} setup failed`}
            </span>
            <motion.button
              whileHover={{ scale: 1.1 }}
              whileTap={{ scale: 0.9 }}
              onClick={() => setSetupNotice(null)}
              style={{
                background: 'none',
                border: 'none',
                color: setupNotice.status === 'success' ? 'var(--green-11)' : 'var(--red-11)',
                cursor: 'pointer',
                fontSize: 14,
                padding: '2px 6px',
              }}
            >
              x
            </motion.button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Form */}
      <AnimatePresence mode="wait">
        {showForm && (
          <IntegrationForm
            key={editTarget?.slug || 'new'}
            initial={formInitial}
            isEdit={!!editTarget}
            onSave={handleSave}
            onCancel={() => { setShowForm(false); setEditTarget(null); }}
          />
        )}
      </AnimatePresence>

      {/* Service Cards */}
      {integrations.length === 0 ? (
        <div style={{
          background: 'var(--gray-3)',
          boxShadow: 'var(--shadow-card)',
          borderRadius: 'var(--radius-lg)',
          padding: 'var(--space-7)',
          marginBottom: 'var(--space-7)',
          border: '1px solid var(--gray-a4)',
          textAlign: 'center',
        }}>
          <p style={{
            color: 'var(--gray-11)',
            fontSize: 14,
            lineHeight: 1.6,
            marginBottom: 'var(--space-4)',
            maxWidth: 520,
            marginLeft: 'auto',
            marginRight: 'auto',
          }}>
            No integrations are defined yet. Add one with the button above, or restart the server after a fresh database migration — built-in GitHub, Linear, Notion, and Slack definitions are inserted automatically when the table is empty.
          </p>
          <p style={{
            color: 'var(--gray-8)',
            fontFamily: 'var(--font-mono)',
            fontSize: 12,
            lineHeight: 1.5,
            marginBottom: 'var(--space-5)',
          }}>
            To load OAuth client IDs from your environment, run <span style={{ color: 'var(--accent)' }}>bun run db:seed</span>.
          </p>
          <Button variant="primary" onClick={() => { setEditTarget(null); setShowForm(true); }}>
            + add integration
          </Button>
        </div>
      ) : (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
          gap: 'var(--space-4)',
          marginBottom: 'var(--space-7)',
        }}>
          {integrations.map((def) => (
            <ServiceCard
              key={def.slug}
              def={def}
              connection={serviceMap[def.slug]}
              onConnect={handleConnect}
              onRevoke={handleRevoke}
              onEdit={handleEdit}
              onSetup={handleSetup}
              onRefresh={handleRefresh}
            />
          ))}
        </div>
      )}

      {/* Execution Log */}
      <div style={{
        background: 'var(--gray-3)',
        boxShadow: 'var(--shadow-card)',
        borderRadius: 'var(--radius-lg)',
        overflow: 'hidden',
      }}>
        <div style={{
          padding: 'var(--space-4) var(--space-5)',
          borderBottom: '1px solid var(--gray-a3)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}>
          <span style={{
            fontSize: 13,
            fontFamily: 'var(--font-mono)',
            fontWeight: 500,
            color: 'var(--gray-9)',
            letterSpacing: '0.02em',
          }}>
            execution log
          </span>
          {logs.length > 0 && (
            <span style={{
              fontSize: 11,
              fontFamily: 'var(--font-mono)',
              color: 'var(--gray-7)',
              fontVariantNumeric: 'tabular-nums',
            }}>
              <Calligraph animation="snappy">{String(logs.length)}</Calligraph>
              <span style={{ marginLeft: 4 }}>entries</span>
            </span>
          )}
        </div>

        {logs.length === 0 ? (
          <div style={{
            padding: 'var(--space-7)',
            textAlign: 'center',
            color: 'var(--gray-7)',
            fontSize: 13,
          }}>
            no executions yet
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--gray-a3)' }}>
                  {['tool', 'service', 'status', 'time', 'at'].map((h) => (
                    <th key={h} style={{
                      padding: '8px var(--space-4)',
                      textAlign: 'left',
                      fontSize: 11,
                      fontWeight: 500,
                      color: 'var(--gray-7)',
                      fontFamily: 'var(--font-mono)',
                      letterSpacing: '0.04em',
                      textTransform: 'uppercase',
                    }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <AnimatePresence initial={false}>
                  {logs.slice(0, 20).map((log) => (
                    <LogRow key={log.id} log={log} />
                  ))}
                </AnimatePresence>
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Setup Wizard Modal */}
      <AnimatePresence>
        {setupSlug && (
          <SetupWizard
            key={setupSlug}
            slug={setupSlug}
            onClose={() => setSetupSlug(null)}
            onSaved={() => { fetchDashboard(); setSetupSlug(null); }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  background: 'var(--gray-2)',
  border: '1px solid var(--gray-a4)',
  borderRadius: 'var(--radius-sm)',
  color: 'var(--gray-11)',
  fontFamily: 'var(--font-mono)',
  fontSize: 12,
  padding: '8px 12px',
  width: '100%',
  outline: 'none',
  transition: 'border-color var(--transition-fast)',
};

const root = document.getElementById('root')!;
createRoot(root).render(<App />);
