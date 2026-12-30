import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import './styles.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60_000,
      gcTime: 30 * 60_000,
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      retry: (failureCount, error) => {
        if (failureCount >= 1) return false;
        const err = error as { status?: number; code?: string };
        const status = Number(err?.status || 0);
        if (status >= 400 && status < 500) return false;
        if (err?.code === 'ERP_API_OUTDATED' || err?.code === 'UNAUTHENTICATED') return false;
        return true;
      },
    },
  },
});

const CHUNK_RELOAD_KEY = 'mahalaxmi-erp-chunk-reload';

function triggerOneShotReload() {
  try {
    if (window.sessionStorage.getItem(CHUNK_RELOAD_KEY) === '1') return false;
    window.sessionStorage.setItem(CHUNK_RELOAD_KEY, '1');
  } catch { /* proceed with reload */ }
  window.location.reload();
  return true;
}

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  triggerOneShotReload();
});

window.setTimeout(() => {
  try { window.sessionStorage.removeItem(CHUNK_RELOAD_KEY); } catch { /* ignore */ }
}, 10_000);

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; isChunkError: boolean }
> {
  state = { hasError: false, isChunkError: false };

  static getDerivedStateFromError(error: Error) {
    const message = String(error?.message || '');
    const isChunkError = /dynamically imported module|Loading chunk|MIME type/i.test(message);
    return { hasError: true, isChunkError };
  }

  componentDidCatch() {
    if (this.state.isChunkError) {
      triggerOneShotReload();
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="loading-screen">
          <div className="loading-card" style={{ textAlign: 'center' }}>
            <h2 style={{ margin: '0 0 8px', color: '#092d60' }}>New ERP Update Ready</h2>
            <p style={{ margin: '0 0 14px', fontSize: 13, color: '#5a6e85' }}>
              A newer version was deployed. Tap reload to continue smoothly.
            </p>
            <button
              type="button"
              className="button primary"
              onClick={() => {
                try { window.sessionStorage.removeItem(CHUNK_RELOAD_KEY); } catch { /* ignore */ }
                window.location.reload();
              }}
            >
              Reload ERP
            </button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </AppErrorBoundary>
  </React.StrictMode>,
);
