import { describe, it, expect, mock } from 'bun:test';
import { buildWidgetMenuTemplate } from './widget-menu';

function build() {
  const actions = {
    openSettings: mock(() => {}),
    openStats: mock(() => {}),
    openHide: mock(() => {}),
    openInfo: mock(() => {}),
    quit: mock(() => {}),
  };
  const template = buildWidgetMenuTemplate({ hotkey: '⌘⇧R', version: '0.11.1', actions });
  return { actions, template };
}

describe('buildWidgetMenuTemplate', () => {
  it('ends with a separator followed by "Quit Nerd Dictum" (⌘Q)', () => {
    const { template } = build();
    const quit = template[template.length - 1];
    expect(template[template.length - 2].type).toBe('separator');
    expect(quit.label).toBe('Quit Nerd Dictum');
    expect(quit.accelerator).toBe('CommandOrControl+Q');
    expect(quit.registerAccelerator).toBe(false);
  });

  it('calls the quit action when Quit is clicked', () => {
    const { actions, template } = build();
    const quit = template.find(item => item.label === 'Quit Nerd Dictum')!;
    (quit.click as () => void)();
    expect(actions.quit).toHaveBeenCalledTimes(1);
    expect(actions.openSettings).not.toHaveBeenCalled();
  });

  it('keeps the existing items in order', () => {
    const { template } = build();
    const labels = template.filter(item => item.type !== 'separator').map(item => item.label);
    expect(labels).toEqual([
      'Record / stop: ⌘⇧R',
      'Settings…',
      'Statistics…',
      'Hide Widget…',
      'Help / About…',
      'Nerd Dictum v0.11.1',
      'Quit Nerd Dictum',
    ]);
  });

  it('shows "dev" instead of a version number in dev builds', () => {
    const template = buildWidgetMenuTemplate({
      hotkey: 'x',
      version: 'dev',
      actions: { openSettings() {}, openStats() {}, openHide() {}, openInfo() {}, quit() {} },
    });
    expect(template.some(item => item.label === 'Nerd Dictum dev')).toBe(true);
  });
});
