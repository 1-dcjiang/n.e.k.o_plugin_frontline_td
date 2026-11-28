import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

const { ErrorBoundary } = await import('./ErrorBoundary');

describe('ErrorBoundary', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders children normally when no error has been caught', () => {
    const html = renderToStaticMarkup(
      <ErrorBoundary>
        <span>healthy-hud</span>
      </ErrorBoundary>,
    );
    expect(html).toContain('healthy-hud');
    expect(html).not.toContain('hud.crash_title');
  });

  it('renders tactical fallback markup from getDerivedStateFromError state', () => {
    const boundary = new ErrorBoundary({ children: <span>ok</span> });
    boundary.state = ErrorBoundary.getDerivedStateFromError(new Error('render exploded'));

    const html = renderToStaticMarkup(boundary.render() as ReactElement);
    expect(html).toContain('hud.crash_title');
    expect(html).toContain('hud.crash_hint');
    expect(html).toContain('render exploded');
    expect(html).toContain('end.restart');
  });

  it('logs caught errors via componentDidCatch', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const boundary = new ErrorBoundary({ children: null });
    const err = new Error('boom');
    boundary.componentDidCatch(err, { componentStack: '\n  at Broken' });

    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy.mock.calls[0]?.[1]).toBe(err);
  });

  it('resets error state and invokes onRestart when the fallback button restarts', () => {
    const onRestart = vi.fn();
    const boundary = new ErrorBoundary({ children: <span>recovered</span>, onRestart });
    boundary.state = ErrorBoundary.getDerivedStateFromError(new Error('crash'));
    const setStateSpy = vi.spyOn(boundary, 'setState').mockImplementation((next) => {
      if (typeof next === 'function') {
        boundary.state = { ...boundary.state, ...next(boundary.state, boundary.props) };
      } else if (next !== null) {
        boundary.state = { ...boundary.state, ...next };
      }
    });

    const fallbackEl = boundary.render() as ReactElement<{ onRestart: () => void }>;
    fallbackEl.props.onRestart();

    expect(setStateSpy).toHaveBeenCalledWith({ error: null });
    expect(boundary.state.error).toBeNull();
    expect(onRestart).toHaveBeenCalledTimes(1);
  });

  it('falls back to window.location.reload when onRestart is omitted', () => {
    const reload = vi.fn();
    vi.stubGlobal('window', { location: { reload } });
    const boundary = new ErrorBoundary({ children: null });
    boundary.state = ErrorBoundary.getDerivedStateFromError(new Error('crash'));
    vi.spyOn(boundary, 'setState').mockImplementation(() => undefined);

    const fallbackEl = boundary.render() as ReactElement<{ onRestart: () => void }>;
    fallbackEl.props.onRestart();

    expect(reload).toHaveBeenCalledTimes(1);
  });
});
