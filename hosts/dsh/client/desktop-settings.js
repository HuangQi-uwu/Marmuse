import { activeStudyMain } from '../../../client/src/reader-focus.js';
// Windows 桌面版通过 native keyboard 直接调用命令，可能根本没有 DOM keydown。
// 只适配当前宿主的 settings.open，保留原生菜单、其他页面、其他绑定及卸载行为。
export function bindDesktopSettings(shortcuts) {
  if (shortcuts?.runtime !== 'desktop') return;
  const commands = shortcuts.registry?.commands;
  if (!commands?.get) return;
  let installed;
  let restore;
  const sync = () => {
    const command = commands.get('settings.open');
    if (command === installed) return;
    restore?.();
    installed = command;
    if (typeof command?.resolve !== 'function' || Object.isFrozen(command)) return;
    const original = command.resolve;
    function resolve(context) {
      const binding = shortcuts.catalog?.getSnapshot?.().find(row => row.id === 'settings.open')?.binding;
      if (context.source || context.modal || !binding || binding.code !== 'Comma' || binding.secondCode
          || binding.modifiers.length !== 1 || !['control', 'primary'].includes(binding.modifiers[0])) {
        return original.call(this, context);
      }
      const button = activeStudyMain()?.querySelector('[data-proto="open-settings"]');
      if (!button) return original.call(this, context);
      return { status: 'handled', run: () => button.click() };
    }
    command.resolve = resolve;
    restore = () => { if (command.resolve === resolve) command.resolve = original; };
  };
  sync();
  const off = shortcuts.catalog?.subscribe?.(sync);
  return () => { off?.(); restore?.(); };
}
