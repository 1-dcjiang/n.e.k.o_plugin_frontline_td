import { Component, type ErrorInfo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './ErrorBoundary.module.css';
import { ActionButton, TacticalPanel } from './kit/index';

export interface ErrorBoundaryProps {
  children: ReactNode;
  onRestart?: (() => void) | undefined;
}

interface ErrorBoundaryState {
  error: Error | null;
}

function ErrorFallback({ error, onRestart }: { error: Error; onRestart: () => void }) {
  const { t } = useTranslation();
  return (
    <div className={styles['backdrop']} role="alert">
      <TacticalPanel
        tone="danger"
        title={t('hud.crash_title')}
        className={styles['card']}
        bodyClassName={styles['body']}
      >
        <p className={styles['hint']}>{t('hud.crash_hint')}</p>
        {error.message.length > 0 && <pre className={styles['message']}>{error.message}</pre>}
        <div className={styles['actions']}>
          <ActionButton variant="danger" size="md" onClick={onRestart}>
            {t('end.restart')}
          </ActionButton>
        </div>
      </TacticalPanel>
    </div>
  );
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('UI ErrorBoundary caught an error:', error, info.componentStack);
  }

  private readonly handleRestart = (): void => {
    this.setState({ error: null });
    if (this.props.onRestart !== undefined) {
      this.props.onRestart();
      return;
    }
    window.location.reload();
  };

  override render(): ReactNode {
    if (this.state.error !== null) {
      return <ErrorFallback error={this.state.error} onRestart={this.handleRestart} />;
    }
    return this.props.children;
  }
}
