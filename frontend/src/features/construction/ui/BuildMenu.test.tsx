import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IntentContext, type IntentRouter } from '../../../client/intent';
import { loadContent } from '../../../content/index';
import type { HudContext } from '../../../ui/hud-panels';

vi.mock('zustand', async () => {
  const { createStore } = await import('zustand/vanilla');
  type Creator<T> = import('zustand/vanilla').StateCreator<T>;
  const createImpl = <T,>(createState: Creator<T>) => {
    const api = createStore<T>()(createState);
    const useBound = (selector?: (s: T) => unknown): unknown =>
      selector !== undefined ? selector(api.getState()) : api.getState();
    return Object.assign(useBound, api);
  };
  return {
    create: (<T,>(createState?: Creator<T>) =>
      createState !== undefined
        ? createImpl(createState)
        : (fn: Creator<T>) => createImpl(fn)) as unknown,
  };
});

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => {
      if (opts === undefined) {
        return key;
      }
      const parts = Object.entries(opts)
        .filter(([k]) => k !== 'defaultValue')
        .map(([k, v]) => `${k}=${String(v)}`);
      return parts.length > 0 ? `${key}:${parts.join(',')}` : key;
    },
  }),
}));

const { useInteractionStore } = await import('../../../client/interaction-store');
const { BuildMenuView, createBuildMenuPanel, scheduleBuildMenuThumbnails } =
  await import('./BuildMenu');

const noopRouter: IntentRouter = {
  dispatch: () => undefined,
  setCanvasHandler: () => undefined,
};

describe('scheduleBuildMenuThumbnails', () => {
  const db = loadContent();

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('defers thumbnail rendering to a macrotask and delivers the result once ready', () => {
    const expected = new Map([['frontline_td:turret', 'data:image/png;base64,x']]);
    const renderThumbnails = vi.fn(() => expected);
    const onReady = vi.fn();

    const cancel = scheduleBuildMenuThumbnails(renderThumbnails, db, onReady);
    expect(renderThumbnails).not.toHaveBeenCalled();
    expect(onReady).not.toHaveBeenCalled();

    vi.runAllTimers();
    expect(renderThumbnails).toHaveBeenCalledTimes(1);
    expect(renderThumbnails).toHaveBeenCalledWith(db);
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(onReady).toHaveBeenCalledWith(expected);

    cancel();
  });

  it('cancels pending thumbnail timer when leaving build mode or unmounting before timeout', () => {
    const renderThumbnails = vi.fn(() => new Map<string, string>());
    const onReady = vi.fn();

    const cancel = scheduleBuildMenuThumbnails(renderThumbnails, db, onReady);
    cancel();
    vi.runAllTimers();

    expect(renderThumbnails).not.toHaveBeenCalled();
    expect(onReady).not.toHaveBeenCalled();
  });

  it('does not invoke onReady if cancelled before callback finishes', () => {
    let cancel: () => void = () => undefined;
    const renderThumbnails = vi.fn(() => {
      cancel();
      return new Map([['frontline_td:turret', 'data:image/png;base64,x']]);
    });
    const onReady = vi.fn();

    cancel = scheduleBuildMenuThumbnails(renderThumbnails, db, onReady);
    vi.runAllTimers();

    expect(renderThumbnails).toHaveBeenCalledTimes(1);
    expect(onReady).not.toHaveBeenCalled();
  });
});

describe('BuildMenu markup', () => {
  const db = loadContent();
  const ctx = { db } as unknown as HudContext;
  const Panel = createBuildMenuPanel();

  beforeEach(() => {
    useInteractionStore.getState().reset();
  });

  afterEach(() => {
    useInteractionStore.getState().reset();
  });

  function renderPanel(): string {
    return renderToStaticMarkup(
      <IntentContext.Provider value={noopRouter}>
        <Panel ctx={ctx} />
      </IntentContext.Provider>,
    );
  }

  it('renders nothing outside build mode', () => {
    expect(useInteractionStore.getState().mode).toBe('command');
    expect(renderPanel()).toBe('');
  });

  it('renders categories, demolish button, and buildable structure cards in build mode', () => {
    useInteractionStore.getState().setMode('build');
    const html = renderPanel();

    expect(html).toContain('build.category.all');
    expect(html).toContain('build.category.military');
    expect(html).toContain('build.category.logistics');
    expect(html).toContain('build.category.production');
    expect(html).toContain('build.demolish_btn');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('structure.turret');
    expect(html).not.toContain('<img');
  });

  it('marks demolish button pressed when demolish tool is active and marks selected card when place is active', () => {
    useInteractionStore.getState().enterDemolish();
    const demolishHtml = renderPanel();
    expect(demolishHtml).toContain('build.demolish_btn');
    expect(demolishHtml).toContain('aria-pressed="true"');

    useInteractionStore.getState().enterPlace('frontline_td:turret');
    const placeHtml = renderPanel();
    expect(placeHtml).toContain('structure.turret');
    expect(placeHtml).toContain('aria-pressed="true"');
  });

  it('filters buildable cards by category and renders thumbnail images when populated', () => {
    const thumbs = new Map([['frontline_td:turret', 'data:image/png;base64,thumb']]);
    const html = renderToStaticMarkup(
      <BuildMenuView
        db={db}
        category="military"
        onCategoryChange={() => undefined}
        tool={{ kind: 'none' }}
        thumbs={thumbs}
        dispatch={() => undefined}
      />,
    );

    expect(html).toContain('structure.turret');
    expect(html).toContain('src="data:image/png;base64,thumb"');
    expect(html).not.toContain('structure.depot');
  });
});
