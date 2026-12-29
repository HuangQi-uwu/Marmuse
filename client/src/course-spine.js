const PALETTE_SPINE = {
  pine: 'pine', navy: 'navy', ivory: 'ivory', terracotta: 'terracotta',
  celadon: 'celadon', slate: 'slate', plum: 'plum', noir: 'noir', sand: 'sand',
};

export function spineAttr(cover) {
  const key = cover?.palette;
  return key && Object.hasOwn(PALETTE_SPINE, key) ? PALETTE_SPINE[key] : 'default';
}
