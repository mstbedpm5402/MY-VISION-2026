import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class FirestoreErrorBoundary extends React.Component<
  { children?: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children?: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected application error occurred.',
    };
  }

  render() {
    if (this.state.hasError) {
      let friendly = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message) as {
          error?: string;
          operationType?: string;
          path?: string;
        };
        if (parsed?.error) {
          friendly = `Database access error (${parsed.operationType || 'read'} ${parsed.path || ''}): ${parsed.error}`;
        }
      } catch {
        // plain error string
      }

      return (
        <div
          role="alert"
          style={{
            margin: '12px auto',
            maxWidth: 960,
            padding: '12px 16px',
            borderRadius: 10,
            border: '1px solid #f59e0b',
            background: '#fffbeb',
            color: '#78350f',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <span>{friendly}</span>
          <button
            type="button"
            className="btn ghost sm"
            onClick={() => this.setState({ hasError: false, message: '' })}
          >
            Dismiss
          </button>
        </div>
      );
    }
    return this.props.children ?? null;
  }
}

export default function App() {
  return <FirestoreErrorBoundary />;
}
