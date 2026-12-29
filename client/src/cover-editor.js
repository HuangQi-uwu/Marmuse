import { BookCover, COVER_PALETTE_LIST, COVER_TEMPLATE_LIST, resolveCover } from './book-cover.js';
import { READER_ROUTES } from './contract.js';
import { routeMessage } from './constants.js';
import { jsonPost, requestJson } from './http.js';
import { h, useEffect, useRef, useState } from './runtime.js';
import { segmentedControl, uiButton } from './ui-controls.js';
import { useModalDialog } from './ui-dialog.js';

const COVER_ENDPOINT = READER_ROUTES.courseCover.path;
const OUT_WIDTH = 720;
const OUT_HEIGHT = 1020; // 精确匹配 3 : 4.25 精装书封比例
const BOOK_ASPECT = OUT_WIDTH / OUT_HEIGHT;
const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/avif,image/bmp,image/gif';

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function isSvgFile(file) {
  const name = String(file?.name || '').toLowerCase();
  const type = String(file?.type || '').toLowerCase();
  return name.endsWith('.svg') || name.endsWith('.svgz') || type.includes('svg');
}

async function decodeStaticImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('decode-failed'));
      el.src = url;
    });
    const width = img.naturalWidth || img.width || 0;
    const height = img.naturalHeight || img.height || 0;
    if (width <= 0 || height <= 0) throw new Error('empty-image');
    let bitmap = null;
    if (typeof createImageBitmap === 'function') {
      try {
        bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      } catch {
        bitmap = null;
      }
    }
    return {
      url,
      img,
      bitmap,
      width: bitmap ? bitmap.width : width,
      height: bitmap ? bitmap.height : height,
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

/** 计算给定原图尺寸与缩放下，铺满 3:4.25 框时的最大可拖拽偏移（归一化为框尺寸比例）。 */
function cropMetrics(imgW, imgH, zoom) {
  const imgAspect = imgW / imgH;
  let coverW = 1;
  let coverH = 1;
  if (imgAspect > BOOK_ASPECT) {
    coverW = imgAspect / BOOK_ASPECT;
  } else {
    coverH = BOOK_ASPECT / imgAspect;
  }
  const scaledW = coverW * zoom;
  const scaledH = coverH * zoom;
  return {
    scaledW,
    scaledH,
    maxX: Math.max(0, (scaledW - 1) / 2),
    maxY: Math.max(0, (scaledH - 1) / 2),
  };
}

/** 经由 Canvas 逐像素重绘并导出干净静态位图（剥离 EXIF、GPS 与多态载荷，统一 720×1020）。 */
async function renderCroppedCoverBlob(decoded, zoom, pan) {
  const canvas = document.createElement('canvas');
  canvas.width = OUT_WIDTH;
  canvas.height = OUT_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('浏览器不支持画布裁切。');

  // 透明 PNG 垫干净纸白底，避免深浅主题下穿帮
  ctx.fillStyle = '#F4F1EA';
  ctx.fillRect(0, 0, OUT_WIDTH, OUT_HEIGHT);

  const { scaledW, scaledH, maxX, maxY } = cropMetrics(decoded.width, decoded.height, zoom);
  const cx = clamp(pan.x, -maxX, maxX);
  const cy = clamp(pan.y, -maxY, maxY);
  const drawW = scaledW * OUT_WIDTH;
  const drawH = scaledH * OUT_HEIGHT;
  const dx = (OUT_WIDTH - drawW) / 2 + cx * OUT_WIDTH;
  const dy = (OUT_HEIGHT - drawH) / 2 + cy * OUT_HEIGHT;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(decoded.bitmap || decoded.img, dx, dy, drawW, drawH);

  const toBlob = (type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));
  let blob = await toBlob('image/webp', 0.86);
  let ext = 'webp';
  if (!blob || blob.type !== 'image/webp') {
    blob = await toBlob('image/jpeg', 0.88);
    ext = 'jpg';
  }
  if (!blob) throw new Error('封面图片编码失败，请重试或换一张图片。');
  return { blob, filename: 'cover-custom.' + ext };
}

export function CoverEditorDialog({ subject, workspace, onClose, onSaved }) {
  const dialog = useModalDialog(true);
  const backdropDown = useRef(false);
  const fileInputRef = useRef(null);
  const cropBoxRef = useRef(null);
  const dragState = useRef(null);

  const resolved = resolveCover(subject);
  const [tab, setTab] = useState(() => resolved.mode);
  const [template, setTemplate] = useState(() => resolved.template);
  const [palette, setPalette] = useState(() => resolved.paletteKey);
  const [motifMode, setMotifMode] = useState(() => resolved.motifMode);

  const [picked, setPicked] = useState(null); // { url, img, bitmap, width, height, fileName, warn }
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [draggingFile, setDraggingFile] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => () => {
    if (picked?.bitmap?.close) picked.bitmap.close();
    if (picked?.url) URL.revokeObjectURL(picked.url);
  }, [picked]);

  async function handleSelectFile(fileList) {
    const file = Array.from(fileList || [])[0];
    if (!file) return;
    setError('');
    if (isSvgFile(file)) {
      setError('出于安全考虑，自选封面不支持 SVG 矢量文件，请选择 PNG、JPG 或 WebP 静态照片。');
      return;
    }
    if (file.size <= 0) {
      setError('所选文件为空，请重新选择图片。');
      return;
    }
    if (file.size > 30 * 1024 * 1024) {
      setError('原图超过 30 MB，请先适当压缩后再导入。');
      return;
    }
    try {
      const decoded = await decodeStaticImage(file);
      const warns = [];
      if (decoded.width < 240 || decoded.height < 320) {
        warns.push('原图分辨率偏低（' + decoded.width + '×' + decoded.height + '），放大到精装书封可能偏模糊。');
      }
      if (String(file.type).toLowerCase() === 'image/gif' || /\.gif$/i.test(file.name)) {
        warns.push('动图将自动取首帧保存为静态封面。');
      }
      setPicked({ ...decoded, fileName: file.name, warn: warns.join(' ') });
      setZoom(1);
      setPan({ x: 0, y: 0 });
      setTab('image');
    } catch {
      setError('无法读取这张图片：可能是不支持的 HEIC/RAW 格式或文件已损坏，请转为 JPG、PNG 或 WebP 后重试。');
    }
  }

  function updateZoom(nextZoom) {
    const z = clamp(Number(nextZoom) || 1, 1, 3);
    setZoom(z);
    if (picked) {
      const m = cropMetrics(picked.width, picked.height, z);
      setPan((prev) => ({ x: clamp(prev.x, -m.maxX, m.maxX), y: clamp(prev.y, -m.maxY, m.maxY) }));
    }
  }

  function onCropPointerDown(e) {
    if (!picked || busy) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const rect = cropBoxRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    dragState.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      baseX: pan.x,
      baseY: pan.y,
      boxW: rect.width,
      boxH: rect.height,
    };
  }

  function onCropPointerMove(e) {
    const d = dragState.current;
    if (!d || !picked) return;
    const m = cropMetrics(picked.width, picked.height, zoom);
    const nextX = clamp(d.baseX + (e.clientX - d.startX) / d.boxW, -m.maxX, m.maxX);
    const nextY = clamp(d.baseY + (e.clientY - d.startY) / d.boxH, -m.maxY, m.maxY);
    setPan({ x: nextX, y: nextY });
  }

  function onCropPointerUp(e) {
    if (dragState.current?.pointerId === e.pointerId) {
      dragState.current = null;
    }
  }

  async function save() {
    if (busy || !workspace || !subject?.slug) return;
    setBusy(true);
    setError('');
    try {
      if (tab === 'preset') {
        const { response, body } = await requestJson(COVER_ENDPOINT, jsonPost({
          workspace,
          subject: subject.slug,
          action: 'preset',
          template,
          palette,
          motifMode,
        }));
        if (!response.ok || !body?.ok) throw new Error(routeMessage(body) || '保存封面设置失败。');
        onSaved?.(body.cover);
        return;
      }

      if (!picked) {
        onClose?.();
        return;
      }
      const { blob, filename } = await renderCroppedCoverBlob(picked, zoom, pan);
      const form = new FormData();
      form.append('workspace', workspace);
      form.append('subject', subject.slug);
      form.append('template', template);
      form.append('palette', palette);
      form.append('file', blob, filename);
      const { response, body } = await requestJson(COVER_ENDPOINT, {
        method: 'POST',
        headers: { accept: 'application/json' },
        body: form,
      });
      if (!response.ok || !body?.ok) throw new Error(routeMessage(body) || '上传封面图片失败。');
      onSaved?.(body.cover);
    } catch (reason) {
      setError(reason?.message || '保存封面失败。');
      setBusy(false);
    }
  }

  async function resetToAuto() {
    if (busy || !workspace || !subject?.slug) return;
    setBusy(true);
    setError('');
    try {
      const { response, body } = await requestJson(COVER_ENDPOINT, jsonPost({
        workspace,
        subject: subject.slug,
        action: 'reset',
      }));
      if (!response.ok || !body?.ok) throw new Error(routeMessage(body) || '恢复默认封面失败。');
      onSaved?.(null);
    } catch (reason) {
      setError(reason?.message || '恢复默认封面失败。');
      setBusy(false);
    }
  }

  const previewSubject = {
    ...subject,
    cover: {
      ...(subject.cover || {}),
      mode: tab === 'image' && resolved.mode === 'image' && !picked ? 'image' : 'preset',
      template,
      palette,
      motifMode,
    },
  };

  const cropImgStyle = picked ? (() => {
    const m = cropMetrics(picked.width, picked.height, zoom);
    return {
      width: (m.scaledW * 100).toFixed(3) + '%',
      height: (m.scaledH * 100).toFixed(3) + '%',
      left: (50 + pan.x * 100).toFixed(3) + '%',
      top: (50 + pan.y * 100).toFixed(3) + '%',
    };
  })() : null;

  const canSave = !busy && (tab === 'preset' || !!picked);

  return h('dialog.mm-del-dialog.mm-ce-dialog', {
    ref: dialog,
    'aria-label': '自定义封面',
    onCancel: (e) => { e.preventDefault(); if (!busy) onClose?.(); },
    onPointerDown: (e) => { backdropDown.current = e.target === dialog.current; },
    onClick: (e) => {
      const hitBackdrop = backdropDown.current && e.target === dialog.current;
      backdropDown.current = false;
      if (hitBackdrop && !busy) onClose?.();
    },
  },
    h('div.mm-del-dialog__box', null,
      h('div.mm-ce-head', null,
        h('div', null,
          h('h2.mm-del-dialog__title', null, '自定义封面'),
          h('p.mm-del-dialog__desc', null, tab === 'image'
            ? '自选图片封面保持纯净画幅，不叠加课名文字；拖动与缩放以对准 3:4.25 精装书封构图。'
            : '挑选版式与人文色板，组合封面会自动排印书名与副标题层级，不影响内置学习总控。')),
        segmentedControl({
          className: 'mm-settings__choices',
          label: '封面模式',
          plain: true,
          choices: [['preset', '排版组合'], ['image', '自选图片']],
          selected: tab,
          onPick: (next) => { setTab(next); setError(''); },
        })),

      h('div.mm-ce-layout', null,
        h('div.mm-ce-stage', null,
          tab === 'image' && picked
            ? h('div.mm-ce-cropwrap', null,
              h('div.mm-book.mm-book--hero.mm-book--photo.mm-ce-cropbox', {
                ref: cropBoxRef,
                onPointerDown: onCropPointerDown,
                onPointerMove: onCropPointerMove,
                onPointerUp: onCropPointerUp,
                onPointerCancel: onCropPointerUp,
              },
                h('img.mm-ce-cropimg', {
                  src: picked.url,
                  alt: '',
                  draggable: false,
                  style: cropImgStyle,
                })),
              h('span.mm-ce-stage__hint', null, '拖动图片调整构图，书脊折痕与侧影为实际成书参考'))
            : h('div.mm-ce-previewwrap', null,
              h(BookCover, { subject: previewSubject, size: 'hero', clickable: false }),
              h('span.mm-ce-stage__hint', null, tab === 'image'
                ? (resolved.mode === 'image' ? '当前正在使用自选图片封面' : '选择本地照片后可在此实时裁切')
                : '实时成书预览'))),

        h('div.mm-ce-controls', null,
          tab === 'preset'
            ? [
              h('div.mm-ce-section', { key: 'pal' },
                h('div.mm-ce-label', null, '配色方案'),
                h('div.mm-ce-palettes', null,
                  COVER_PALETTE_LIST.map((item) => h('button.mm-ce-swatch', {
                    key: item.id,
                    type: 'button',
                    'aria-pressed': palette === item.id,
                    disabled: busy,
                    title: item.label,
                    onClick: () => setPalette(item.id),
                  },
                    h('span.mm-ce-swatch__dot', { style: { background: item.bg, borderColor: item.accent } }),
                    h('span.mm-ce-swatch__name', null, item.label))))),
              h('div.mm-ce-section', { key: 'tpl' },
                h('div.mm-ce-label', null, '书封版式'),
                h('div.mm-ce-templates', null,
                  COVER_TEMPLATE_LIST.map((item) => h('button.mm-ce-tpl', {
                    key: item.id,
                    type: 'button',
                    'aria-pressed': template === item.id,
                    disabled: busy,
                    onClick: () => setTemplate(item.id),
                  }, item.label)))),
              h('label.mm-pkg-check.mm-ce-motif', { key: 'motif' },
                h('input', {
                  type: 'checkbox',
                  checked: motifMode !== 'none',
                  disabled: busy || template === 'princeton' || template === 'bauhaus' || template === 'iwanami',
                  onChange: (e) => setMotifMode(e.target.checked ? 'auto' : 'none'),
                }),
                h('span', null,
                  h('strong', null, '显示学科线稿徽记'),
                  h('span.mm-pkg-check__hint', null,
                    template === 'princeton' || template === 'bauhaus' || template === 'iwanami'
                      ? '当前版式自带几何/腰封构图，无独立线稿位。'
                      : '线稿与本课程绑定，切换其他版式保持一致；取消勾选可获纯文字书封。'))),
            ]
            : [
              h('input', {
                key: 'file-input',
                ref: fileInputRef,
                type: 'file',
                accept: IMAGE_ACCEPT,
                hidden: true,
                'aria-label': '选择封面图片',
                onChange: (e) => {
                  void handleSelectFile(e.target.files);
                  e.target.value = '';
                },
              }),
              h('div', {
                key: 'drop',
                className: draggingFile ? 'mm-pkg-drop mm-pkg-drop--active' : 'mm-pkg-drop',
                onDragOver: (e) => { e.preventDefault(); if (!busy) setDraggingFile(true); },
                onDragLeave: () => setDraggingFile(false),
                onDrop: (e) => {
                  e.preventDefault();
                  setDraggingFile(false);
                  if (!busy) void handleSelectFile(e.dataTransfer?.files);
                },
              },
                h('button.mm-pkg-drop__btn', {
                  type: 'button',
                  disabled: busy,
                  onClick: () => fileInputRef.current?.click(),
                },
                  h('span', null, picked ? '更换图片（当前：' + picked.fileName + '）' : (resolved.mode === 'image' ? '点击更换或拖入新图片' : '点击选择或拖入本地照片')),
                  h('span.mm-pkg-drop__sub', null, '支持 JPG / PNG / WebP，自动裁切重绘并清除 EXIF，不含文字叠加'))),
              picked ? h('div.mm-ce-zoom', { key: 'zoom' },
                h('div.mm-ce-zoom__head', null,
                  h('span.mm-ce-label', null, '缩放与构图'),
                  h('span.mm-num.mm-meta', null, Math.round(zoom * 100) + '%')),
                h('div.mm-ce-zoom__row', null,
                  h('input.mm-ce-slider', {
                    type: 'range',
                    min: '1',
                    max: '3',
                    step: '0.02',
                    value: String(zoom),
                    disabled: busy,
                    'aria-label': '缩放比例',
                    onChange: (e) => updateZoom(e.target.value),
                  }),
                  uiButton({
                    variant: 'ghost',
                    disabled: busy || (zoom === 1 && pan.x === 0 && pan.y === 0),
                    onClick: () => { setZoom(1); setPan({ x: 0, y: 0 }); },
                  }, '重置'))) : null,
              picked?.warn ? h('p.mm-ce-warn', { key: 'warn', role: 'status' }, picked.warn) : null,
            ])),

      error ? h('p.mm-profile-banner.mm-profile-banner--error', { role: 'alert' }, error) : null,

      h('div.mm-del-dialog__foot', null,
        h('div', null,
          subject.cover?.custom
            ? uiButton({ variant: 'ghost', disabled: busy, onClick: resetToAuto }, '恢复默认封面')
            : null),
        h('div.mm-del-dialog__ops', null,
          uiButton({ disabled: busy, onClick: onClose }, '取消'),
          uiButton({ variant: 'primary', busy, disabled: !canSave, onClick: save },
            busy ? '正在保存…' : (tab === 'image' ? '保存图片封面' : '保存封面'))))));
}
