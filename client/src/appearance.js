import { h, useEffect, useMemo } from './runtime.js';
import { segmentedControl } from './ui-controls.js';
import { READER_PALETTES, usePaletteChoice, savePaletteChoice, PAPER_TEXTURES, byPaperId, usePaperTexture, savePaperTexture } from './appearance-store.js';
import { mountPaperCache, bakePaperTile } from './paper-texture.js';

export function ReaderSurface({ children, rootRef, ...props }) {
  useEffect(mountPaperCache, []);
  const { tone, colors } = usePaletteChoice();
  const paper = usePaperTexture();
  const tile = useMemo(() => bakePaperTile(paper.id, tone), [paper, tone]);
  const style = {};
  ['paper', 'pane', 'accent', 'ink', 'highlight'].forEach((key, i) => {
    style['--mm-' + key] = colors[i];
  });
  if (tile) {
    style['--mm-paper-img'] = `url("${tile.url}")`;
    style['--mm-paper-size'] = `${tile.size}px ${tile.size}px`;
  }
  return h('div.mm-root', {
    ...props,
    ref: rootRef,
    style,
    'data-reader-theme': tone,
    'data-paper-texture': paper.id,
  }, children);
}

export function PaletteGrid() {
  const choice = usePaletteChoice();
  return h('div.mm-palettes', null,
    h('div.mm-settings__card', null, h('strong', null, '配色'), h('span.mm-palettes__hint', null, choice.name)),
    h('div.mm-palettes__grid', { role: 'group', 'aria-label': '阅读配色' },
      READER_PALETTES.map(palette => {
        const { id, name, tone, colors } = palette;
        const selected = choice.id === id;
        const label = tone === 'light' ? '浅色' : '深色';
        return h('button.mm-palette', { type: 'button', key: id, 'aria-pressed': selected,
          'aria-label': name + '，' + label, title: name,
          onClick: () => savePaletteChoice(palette) },
          h('span.mm-palette__strip', { 'aria-hidden': true },
            colors.map((color, i) => h('span', { key: i, style: { background: color } }))),
          h('span.mm-palette__name', null, name),
          selected ? h('span.mm-palette__check', { 'aria-hidden': true }, '✓') : null);
      })));
}

export function PaperTexturePicker() {
  const texture = usePaperTexture();
  return h('div.mm-settings__card', null,
    h('strong', null, '纸张质感'),
    segmentedControl({
      className: 'mm-settings__choices',
      label: '纸张质感',
      choices: PAPER_TEXTURES.map(item => [item.id, item.name]),
      selected: texture.id,
      onPick: id => savePaperTexture(byPaperId(id) || PAPER_TEXTURES[0]),
      plain: true,
    }),
    h('p.mm-settings__desc', null, texture.desc));
}
