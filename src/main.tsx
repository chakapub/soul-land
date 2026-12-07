import './interceptor.ts';
import React, { ErrorInfo, ReactNode, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

class ErrorBoundary extends React.Component<Props, State> {
  props: Props;
  state: State = {
    hasError: false,
    error: null,
  };

  constructor(props: Props) {
    super(props);
    this.props = props;
  }

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('[Chakrapub ErrorBoundary] Caught exception:', error, errorInfo);
  }

  private handleReload = () => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistrations().then((registrations) => {
        registrations.forEach((r) => r.unregister());
        window.location.reload();
      }).catch(() => {
        window.location.reload();
      });
    } else {
      window.location.reload();
    }
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div style={{
          minHeight: '100vh',
          backgroundColor: '#09090b',
          color: '#ffffff',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          fontFamily: "'Kantumruy Pro', system-ui, sans-serif",
          textAlign: 'center'
        }}>
          <div style={{
            width: '64px',
            height: '64px',
            borderRadius: '50%',
            backgroundColor: 'rgba(239, 68, 68, 0.15)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: '20px',
            border: '1px solid rgba(239, 68, 68, 0.3)'
          }}>
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10"></circle>
              <line x1="12" y1="8" x2="12" y2="12"></line>
              <line x1="12" y1="16" x2="12.01" y2="16"></line>
            </svg>
          </div>
          <h2 style={{ fontSize: '22px', fontWeight: 'bold', marginBottom: '10px', color: '#f87171' }}>
            មានបញ្ហាក្នុងការផ្ទុកទិន្នន័យ (Connection / Loading Issue)
          </h2>
          <p style={{ color: '#a1a1aa', fontSize: '15px', marginBottom: '24px', maxWidth: '420px', lineHeight: '1.6' }}>
            សូមអភ័យទោស កម្មវិធីបានជួបប្រទះការរំខានបណ្តោះអាសន្ន។ សូមចុចប៊ូតុងខាងក្រោមដើម្បីរៀបចំឡើងវិញ។
          </p>
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: 'center' }}>
            <button
              onClick={() => {
                // Clear any series / episode query params that might cause reloading into the same error
                window.location.href = window.location.origin + window.location.pathname;
              }}
              style={{
                backgroundColor: '#dc2626',
                color: '#ffffff',
                border: 'none',
                padding: '12px 24px',
                borderRadius: '10px',
                fontSize: '15px',
                fontWeight: '600',
                cursor: 'pointer',
                boxShadow: '0 4px 14px rgba(220, 38, 38, 0.4)',
                transition: 'all 0.2s ease'
              }}
            >
              ត្រឡប់ទៅទំព័រដើម (Back to Home)
            </button>
            <button
              onClick={this.handleReload}
              style={{
                backgroundColor: '#27272a',
                color: '#ffffff',
                border: '1px solid #3f3f46',
                padding: '12px 24px',
                borderRadius: '10px',
                fontSize: '15px',
                fontWeight: '600',
                cursor: 'pointer',
                transition: 'all 0.2s ease'
              }}
            >
              ផ្ទុកទំព័រឡើងវិញ (Reload)
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

// Global unhandled script error / chunk load error recovery
window.addEventListener('error', (event) => {
  if (event.message && (event.message.includes('Loading chunk') || event.message.includes('Importing module'))) {
    console.warn('[Chakrapub] Detected chunk loading error, recovering...', event.error);
    if (!sessionStorage.getItem('chunk_reload_retry')) {
      sessionStorage.setItem('chunk_reload_retry', 'true');
      window.location.reload();
    }
  }
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);

