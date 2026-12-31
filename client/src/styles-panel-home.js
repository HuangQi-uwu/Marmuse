export const PANEL_HOME_CSS = `/* ── 顶栏与面包屑 ───────────────────────────────────────────────────────── */
.mm-topbar {
  position: relative; z-index: 5;
  display: grid; grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "crumbs tools";
  grid-auto-rows: minmax(var(--mm-topbar-row), auto); align-items: center;
  column-gap: 10px; row-gap: var(--mm-space-sm); flex: none;
  padding: 8px 16px; border-bottom: 1px solid var(--mm-line); background: var(--mm-panel);
}
.mm-topbar > .mm-crumbs { grid-area: crumbs; min-width: 0; overflow: hidden; }
.mm-topbar__tools { grid-area: tools; justify-self: end; display: flex; align-items: center; gap: var(--mm-space-md); flex-wrap: nowrap; min-width: 0; max-width: 100%; }
.mm-crumbs { display: flex; align-items: center; gap: var(--mm-space-xs); min-width: 0; overflow: hidden; }
.mm-crumbs__sep { flex: none; color: var(--mm-text-4); opacity: .7; }
.mm-crumb {
  display: block; flex: 0 1 auto; min-width: 0;
  border: 0; background: transparent; color: var(--mm-text-3); font: inherit; font-size: var(--mm-fs-body);
  padding: 3px 8px; border-radius: var(--mm-radius-button); cursor: pointer; max-width: 32em;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  transition: background var(--mm-motion), color var(--mm-motion);
}
.mm-crumb:hover { background: var(--mm-hover); color: var(--mm-text); }
.mm-crumb[aria-current="page"] { color: var(--mm-text); font-weight: 600; }

/* ── 精装书封（3:4 立体比例、书脊折痕与纸页侧厚）────────────────────────── */
.mm-book {
  position: relative;
  aspect-ratio: 3 / 4.25;
  width: 100%;
  border-radius: 3px 8px 8px 3px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  text-align: left;
  transform-origin: center bottom;
  transition: transform 240ms cubic-bezier(.22, 1, .36, 1), box-shadow 240ms cubic-bezier(.22, 1, .36, 1);
  box-shadow:
    -1px 0 0 rgb(255 255 255 / 18%) inset,
    2px 0 0 rgb(0 0 0 / 8%),
    4px 0 0 var(--mm-paper),
    5px 0 0 rgb(0 0 0 / 10%),
    0 14px 28px -10px rgb(0 0 0 / 28%),
    0 4px 10px -4px rgb(0 0 0 / 16%);
}
.mm-root[data-reader-theme="dark"] .mm-book {
  box-shadow:
    -1px 0 0 rgb(255 255 255 / 12%) inset,
    2px 0 0 rgb(0 0 0 / 42%),
    4px 0 0 color-mix(in srgb, var(--mm-ink) 18%, var(--mm-paper)),
    5px 0 0 rgb(0 0 0 / 52%),
    0 18px 36px -10px rgb(0 0 0 / 72%),
    0 6px 14px -4px rgb(0 0 0 / 45%);
}
.mm-book::before {
  content: "";
  position: absolute; inset: 0; pointer-events: none; z-index: 3;
  background: linear-gradient(90deg, rgb(0 0 0 / 24%) 0%, rgb(255 255 255 / 22%) 2.5%, rgb(0 0 0 / 14%) 5.2%, rgb(255 255 255 / 14%) 6.5%, transparent 11%, transparent 94%, rgb(0 0 0 / 10%) 100%);
}
.mm-book::after {
  content: "";
  position: absolute; inset: 0; pointer-events: none; z-index: 2;
  background-image:
    repeating-linear-gradient(0deg, rgb(255 255 255 / 2.4%) 0px, rgb(255 255 255 / 2.4%) 1px, transparent 1px, transparent 3px),
    repeating-linear-gradient(90deg, rgb(0 0 0 / 2.6%) 0px, rgb(0 0 0 / 2.6%) 1px, transparent 1px, transparent 3px),
    linear-gradient(135deg, rgb(255 255 255 / 11%) 0%, transparent 45%, rgb(0 0 0 / 8%) 100%);
}
.mm-desk__book:hover .mm-book--clickable,
.mm-course:hover .mm-book--clickable {
  transform: translateY(-8px) rotateY(-4deg);
  box-shadow:
    -1px 0 0 rgb(255 255 255 / 22%) inset,
    3px 0 0 rgb(0 0 0 / 10%),
    6px 0 0 var(--mm-paper),
    7px 0 0 rgb(0 0 0 / 12%),
    10px 24px 36px -12px rgb(0 0 0 / 34%),
    0 8px 16px -6px rgb(0 0 0 / 18%);
}
.mm-book__ribbon {
  position: absolute; top: 0; right: 16px; z-index: 4;
  width: 16px; height: 28px;
  background: color-mix(in srgb, var(--mm-error) 76%, var(--mm-brand));
  clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 78%, 0 100%);
  box-shadow: 0 3px 8px rgb(0 0 0 / 24%);
}
.mm-book__motif { width: 100%; height: 100%; display: block; }
.mm-book__motif--wide { width: 68%; height: 32px; opacity: .85; }
.mm-book__motif--swiss { width: 82%; height: 100%; opacity: .72; }
.mm-book__tri-top { height: 17%; flex: none; }
.mm-book__tri-band {
  flex: 1; display: flex; flex-direction: column; justify-content: center;
  padding: 14px 14px 16px 20px; border-top: 2px solid transparent; border-bottom: 2px solid transparent;
}
.mm-book--small .mm-book__tri-band { padding: 8px 10px 8px 14px; }
.mm-book__tri-foot { height: 24%; flex: none; display: flex; align-items: center; justify-content: center; padding: 0 18px; }
.mm-book__swiss-top { position: relative; flex: 1; padding: 20px 14px 12px 22px; }
.mm-book--small .mm-book__swiss-top { padding: 12px 10px 8px 14px; }
.mm-book__swiss-line { position: absolute; top: 0; bottom: 0; left: 22%; width: 1px; opacity: .24; }
.mm-book__swiss-text { position: relative; z-index: 1; padding-left: 8px; }
.mm-book__swiss-bot { height: 34%; flex: none; display: flex; align-items: center; justify-content: center; padding: 12px 14px; }
.mm-book__frame {
  flex: 1; margin: 14px 12px 14px 18px; padding: 12px;
  border: 1px solid transparent;
  display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center;
}
.mm-book--small .mm-book__frame { margin: 9px 8px 9px 13px; padding: 8px; }
.mm-book__oxford-motif { width: 64px; height: 34px; margin-top: 10px; opacity: .78; }
.mm-book--small .mm-book__oxford-motif { width: 42px; height: 22px; margin-top: 6px; }
.mm-book__head { padding: 20px 14px 0 20px; }
.mm-book--small .mm-book__head { padding: 12px 10px 0 14px; }
.mm-book__bottom { height: 43%; overflow: hidden; margin-top: auto; }
.mm-book__geo { width: 100%; height: 100%; display: block; }
.mm-book__obi {
  margin-bottom: 12%; padding: 11px 14px 12px 20px; border-top: 1.5px solid transparent;
  box-shadow: 0 -6px 14px -8px rgb(0 0 0 / 22%), 0 6px 12px -8px rgb(0 0 0 / 18%);
}
.mm-book--small .mm-book__obi { padding: 7px 10px 7px 14px; }
.mm-book__obi-blank { display: block; height: 12px; }
.mm-book__noir-body { flex: 1; display: flex; flex-direction: column; justify-content: space-between; padding: 18px 16px 16px 22px; }
.mm-book--small .mm-book__noir-body { padding: 12px 10px 12px 14px; }
.mm-book__noir-rail { flex: 1; display: flex; flex-direction: column; justify-content: center; padding-left: 12px; border-left: 1.5px solid transparent; }
.mm-book__corner-motif { width: 72px; height: 38px; align-self: flex-end; opacity: .72; margin-top: 8px; }
.mm-book--small .mm-book__corner-motif { width: 46px; height: 24px; margin-top: 4px; }
.mm-book__cambridge {
  flex: 1; display: flex; flex-direction: column; justify-content: space-between; align-items: center; text-align: center;
  padding: 20px 16px 20px 22px;
}
.mm-book--small .mm-book__cambridge { padding: 12px 10px 12px 14px; }
.mm-book__cambridge-mid { margin: auto 0; padding: 6px 2px; }
.mm-book__cambridge-motif { width: 88px; height: 42px; margin-bottom: 6px; opacity: .76; }
.mm-book--small .mm-book__cambridge-motif { width: 54px; height: 26px; margin-bottom: 4px; }
.mm-book__bar { display: block; width: 100%; height: 1px; opacity: .52; }
.mm-book__bauhaus-top { flex: 1; padding: 20px 22% 10px 20px; }
.mm-book--small .mm-book__bauhaus-top { padding: 12px 14% 8px 14px; }
.mm-book__bauhaus-bot { height: 34%; flex: none; display: grid; grid-template-columns: 5fr 4fr 3fr; }
.mm-book__bauhaus-a, .mm-book__bauhaus-b { display: block; }
.mm-book__bauhaus-c { display: flex; align-items: center; justify-content: center; }
.mm-book__bauhaus-c > i { display: block; width: 14px; height: 14px; border-radius: 50%; }
.mm-book__split-row { flex: 1; display: flex; min-height: 0; }
.mm-book__pillar { width: 15%; flex: none; display: block; }
.mm-book__half-spine { width: 26%; flex: none; display: block; border-right: 2px solid transparent; }
.mm-book__pillar-body { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: space-between; padding: 18px 14px 14px; }
.mm-book--small .mm-book__pillar-body { padding: 12px 10px 10px; }
.mm-book--blueprint {
  background-image:
    linear-gradient(rgb(255 255 255 / 5.5%) 1px, transparent 1px),
    linear-gradient(90deg, rgb(255 255 255 / 5.5%) 1px, transparent 1px);
  background-size: 18px 18px;
}
.mm-book__blueprint { flex: 1; display: flex; flex-direction: column; justify-content: space-between; padding: 20px 16px 16px 22px; }
.mm-book--small .mm-book__blueprint { padding: 12px 10px 10px 14px; }
.mm-book__blueprint-motif { height: 58px; width: 100%; margin-top: auto; opacity: .84; }
.mm-book--small .mm-book__blueprint-motif { height: 34px; }
.mm-book__deboss-motif { height: 42%; padding: 0 12px 14px 18px; display: flex; align-items: flex-end; opacity: .34; }
.mm-book--small .mm-book__deboss-motif { height: 36%; padding: 0 8px 10px 12px; }
.mm-book--photo { padding: 0; }
.mm-book__photo {
  position: absolute; inset: 0; width: 100%; height: 100%;
  object-fit: cover; display: block; user-select: none; pointer-events: none;
}
.mm-book__titlewrap { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.mm-book--small .mm-book__titlewrap { gap: 3px; }
.mm-book__title {
  font-family: var(--mm-serif); font-size: var(--mm-fs-book-shelf); line-height: var(--mm-lh-book-shelf);
  font-weight: 700; letter-spacing: -.01em; color: inherit; overflow-wrap: anywhere;
}
.mm-book__title--short { font-size: var(--mm-fs-book-short); line-height: var(--mm-lh-book-short); }
.mm-book__title--long { font-size: var(--mm-fs-lead); line-height: var(--mm-lh-lead); }
.mm-book--small .mm-book__title { font-size: 14px; line-height: 1.3; }
.mm-book--small .mm-book__title--short { font-size: 15px; line-height: 1.25; }
.mm-book--small .mm-book__title--long { font-size: 12.5px; line-height: 1.32; }
.mm-book__subtitle {
  font-family: var(--mm-serif); font-size: 13px; line-height: 1.45; font-weight: 450;
  color: inherit; opacity: .78; overflow-wrap: anywhere;
  display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;
}
.mm-book--small .mm-book__subtitle { font-size: 11px; line-height: 1.35; -webkit-line-clamp: 2; }
.mm-book__rule { display: block; width: 26px; height: 1px; margin: 10px 0; opacity: .82; }

/* ── 主页（书房工作台）与通用块 ─────────────────────────────────────────── */
.mm-wrap--home, .mm-wrap--subject { max-width: 1020px; }
.mm-block { margin: 0 0 38px; }
.mm-block__title { display: flex; align-items: center; gap: var(--mm-space-md); margin: 0 0 10px; font-family: var(--mm-serif); font-size: var(--mm-fs-h2); letter-spacing: -.01em; line-height: var(--mm-lh-h2); }
.mm-block__hint { margin: -4px 0 10px; color: var(--mm-text-4); font-size: var(--mm-fs-body); line-height: var(--mm-lh-body); }
.mm-hero { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; margin: 6px 0 32px; }
.mm-hero__eyebrow { margin: 0 0 4px; font-size: 13.5px; letter-spacing: .05em; color: var(--mm-text-4); }
.mm-hero__title { margin: 0; font-family: var(--mm-serif); font-size: var(--mm-fs-h2); font-weight: 700; letter-spacing: -.01em; line-height: var(--mm-lh-h2); }
.mm-hero__sub { margin: 0; color: var(--mm-text-3); font-size: 13.5px; }
.mm-progressbar { height: 3px; border-radius: 99px; background: var(--mm-line-strong); overflow: hidden; }
.mm-progressbar > i { display: block; height: 100%; border-radius: inherit; background: var(--mm-brand); transition: width var(--mm-motion); }
.mm-prose { font-size: var(--mm-fs-body); }
.mm-vh { position: absolute; top: 0; left: 0; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap; }

/* ── 案头主视觉（正在阅读 / 从这里开始）──────────────────────────────────── */
.mm-desk { margin-bottom: 52px; }
.mm-desk__grid {
  display: grid; grid-template-columns: minmax(175px, 215px) minmax(0, 1fr);
  gap: 44px; align-items: center;
  perspective: 1100px;
}
.mm-desk__book {
  display: block; width: 100%; padding: 0; border: 0; background: transparent; cursor: pointer;
}
.mm-desk__body { display: flex; flex-direction: column; min-width: 0; }
.mm-continue { color: inherit; font: inherit; text-align: left; }
.mm-continue__top { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; font-size: 13px; color: var(--mm-text-3); }
.mm-desk__state { color: var(--mm-text-3); }
.mm-desk__sep { color: var(--mm-text-4); }
.mm-continue__subject { color: var(--mm-text-3); }
.mm-desk__lesson { color: var(--mm-text-3); }
.mm-continue__title {
  display: flex; align-items: baseline; gap: 10px; margin: 0 0 14px;
  font-family: var(--mm-serif); font-size: var(--mm-fs-h1); line-height: var(--mm-lh-h1); font-weight: 700; letter-spacing: -.02em;
}
.mm-continue__title .mm-node__no { display: none; }
.mm-continue__goal {
  margin: 0 0 22px; max-width: 58ch;
  font-family: var(--mm-serif); font-size: var(--mm-fs-body); line-height: 1.85; color: var(--mm-text-2);
}
.mm-continue__note { margin: -12px 0 20px; padding-left: 10px; border-left: 2px solid var(--mm-line-strong); color: var(--mm-text-4); font-size: 13.5px; }
.mm-continue__bar { display: flex; flex-direction: column; gap: 8px; max-width: 440px; width: 100%; margin-bottom: 24px; }
.mm-desk__progress-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.mm-desk__progress-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mm-desk__progress-pct { flex: none; font-family: var(--mm-mono); }
.mm-continue__bar .mm-progressbar { width: 100%; }
.mm-desk__actions { display: flex; align-items: center; flex-wrap: wrap; gap: 20px; }
.mm-desk__cta {
  display: inline-flex; align-items: center; justify-content: center;
  padding: 9px 24px; border: 0; border-radius: 99px;
  background: var(--mm-text); color: var(--mm-paper);
  font: inherit; font-size: 13.5px; font-weight: 550; cursor: pointer;
  transition: opacity var(--mm-motion), transform var(--mm-motion);
}
.mm-desk__cta:hover { opacity: .88; }
.mm-desk__cta:active { transform: scale(.98); }
.mm-continue__go { color: inherit; }
.mm-desk__outline {
  border: 0; background: transparent; padding: 6px 2px;
  color: var(--mm-text-2); font: inherit; font-size: 13.5px; cursor: pointer;
  transition: color var(--mm-motion);
}
.mm-desk__outline:hover { color: var(--mm-brand); }

/* ── 书架陈列 ───────────────────────────────────────────────────────────── */
.mm-shelf__head {
  display: flex; align-items: baseline; justify-content: space-between; gap: 12px;
  margin-bottom: 26px; padding-bottom: 8px; border-bottom: 1px solid var(--mm-line);
}
.mm-shelf__head .mm-block__title { margin: 0; }
.mm-shelf__hint { font-size: 13px; color: var(--mm-text-3); }
.mm-courses {
  display: grid; grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 34px 30px; perspective: 1100px;
}
.mm-courses--folded { margin-top: 18px; }
.mm-course {
  display: flex; flex-direction: column; align-items: stretch; gap: 0; width: 100%; padding: 0;
  border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer;
  min-width: 0;
}
.mm-course__cover { display: flex; flex-direction: column; width: 100%; }
.mm-course__ledge {
  display: block; height: 10px; margin: 12px -6px 0; border-radius: 2px;
  background: linear-gradient(180deg, color-mix(in srgb, var(--mm-ink) 7%, var(--mm-paper)) 0%, color-mix(in srgb, var(--mm-ink) 2.5%, var(--mm-paper)) 100%);
  border-top: 1px solid var(--mm-line);
  box-shadow: 0 10px 18px -10px rgb(0 0 0 / 22%);
}
.mm-root[data-reader-theme="dark"] .mm-course__ledge {
  background: linear-gradient(180deg, rgb(255 255 255 / 6%) 0%, rgb(0 0 0 / 24%) 100%);
  box-shadow: 0 12px 22px -10px rgb(0 0 0 / 62%);
}
.mm-course__main { display: flex; flex-direction: column; gap: 3px; padding-top: 12px; min-width: 0; }
.mm-course__name {
  font-size: 14px; font-weight: 600; line-height: 1.4; color: var(--mm-text);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.mm-course[data-active="true"] .mm-course__name { color: var(--mm-brand); }
.mm-course:hover .mm-course__name { text-decoration: underline; text-underline-offset: 3px; }
.mm-course__side { display: flex; align-items: center; gap: 8px; }
.mm-course__progress { font-size: 13px; color: var(--mm-text-3); }
.mm-course__progress--planning { display: inline-flex; align-items: center; gap: 6px; color: var(--mm-text-learning); }
.mm-course__name--add { color: var(--mm-text-3); }
.mm-book-slot-add {
  position: relative;
  aspect-ratio: 3 / 4.25;
  width: 100%;
  border-radius: 3px 8px 8px 3px;
  border: 1.5px dashed var(--mm-line-strong);
  background: linear-gradient(160deg, var(--mm-raise) 0%, transparent 100%);
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
  color: var(--mm-text-3);
  transition: transform 240ms cubic-bezier(.22, 1, .36, 1), border-color 200ms, background 200ms, box-shadow 240ms cubic-bezier(.22, 1, .36, 1);
}
.mm-book-slot-add::before {
  content: ""; position: absolute; top: 8px; bottom: 8px; left: 11px;
  width: 1px; background: var(--mm-line);
}
.mm-book-slot-add__plus {
  width: 36px; height: 36px; border-radius: 50%;
  border: 1px solid var(--mm-line-strong); background: var(--mm-paper);
  display: inline-flex; align-items: center; justify-content: center;
  font-size: var(--mm-fs-lead); line-height: 1; color: inherit;
  transition: transform 200ms, background 200ms, border-color 200ms, color 200ms;
}
.mm-book-slot-add__text { font-family: var(--mm-serif); font-size: 14px; font-weight: 600; color: var(--mm-text-2); }
.mm-course--add:hover .mm-book-slot-add {
  transform: translateY(-7px);
  border-style: solid;
  border-color: var(--mm-brand);
  background: color-mix(in srgb, var(--mm-brand) 8%, var(--mm-paper));
  box-shadow: 0 16px 28px -12px rgb(0 0 0 / 18%);
}
.mm-course--add:hover .mm-book-slot-add__plus {
  background: var(--mm-brand); border-color: var(--mm-brand); color: var(--mm-paper);
  transform: scale(1.06);
}
.mm-course--add:hover .mm-book-slot-add__text { color: var(--mm-brand); }
.mm-empty-study { max-width: 560px; margin: 28px auto 0; text-align: center; display: flex; flex-direction: column; align-items: center; }
.mm-empty-study__book { width: 168px; margin-bottom: 24px; }
.mm-empty-study__title { margin: 0 0 10px; font-family: var(--mm-serif); font-size: var(--mm-fs-h2); line-height: var(--mm-lh-h2); font-weight: 700; color: inherit; }
.mm-empty-study__desc { margin: 0 0 24px; color: var(--mm-text-3); font-size: var(--mm-fs-body); line-height: var(--mm-lh-body); }
.mm-empty-study__path { margin-top: 16px; overflow-wrap: anywhere; }

/* ── 空白课扉页（Document-as-Form）与筹备态建纲 ─────────────────────────── */
.mm-blank-course {
  display: grid; grid-template-columns: minmax(185px, 224px) minmax(0, 1fr);
  gap: 48px; align-items: start; padding-top: 12px;
}
.mm-blank-course__aside { display: flex; flex-direction: column; gap: 14px; perspective: 1100px; }
.mm-blank-book {
  background: var(--mm-raise); color: inherit;
  border: 1px solid var(--mm-line-strong);
}
.mm-blank-book__inner {
  position: relative; z-index: 1; flex: 1;
  display: flex; flex-direction: column; justify-content: center;
  padding: 24px 18px 24px 26px;
}
.mm-blank-book__title {
  font-family: var(--mm-serif); font-size: var(--mm-fs-hero); line-height: var(--mm-lh-hero);
  font-weight: 700; color: inherit; overflow-wrap: anywhere;
}
.mm-blank-book__title--empty { opacity: .45; font-weight: 500; }
.mm-blank-book__rule { display: block; width: 28px; height: 1px; margin-top: 12px; background: var(--mm-line-strong); }
.mm-cover-swatches__hint { margin: 0; text-align: center; font-size: 12.5px; line-height: 1.5; color: var(--mm-text-4); }
.mm-blank-course__form { display: flex; flex-direction: column; gap: 20px; min-width: 0; }
.mm-blank-goal { display: block; box-sizing: border-box; width: 100%; padding: 10px 12px; font: inherit; line-height: 1.6; color: inherit; background: var(--mm-paper); border: 1px solid var(--mm-line); border-radius: 8px; resize: vertical; }
.mm-blank-goal:focus { outline: 1px solid var(--mm-brand); }
.mm-outline-confirm { display: flex; align-items: center; flex-wrap: wrap; justify-content: space-between; gap: 8px; padding: 8px 12px; font-size: 13px; background: var(--mm-pane); color: var(--mm-text-2); }
.mm-blank-title {
  width: 100%; border: 0; border-bottom: 1.5px solid var(--mm-line-strong);
  background: transparent; color: inherit;
  font-family: var(--mm-serif); font-size: var(--mm-fs-h1); line-height: var(--mm-lh-h1); font-weight: 700;
  padding: 4px 0 10px; outline: none;
  transition: border-color var(--mm-motion);
}
.mm-blank-title::placeholder { color: var(--mm-text-4); font-weight: 500; }
.mm-blank-title:focus { border-bottom-color: var(--mm-brand); }
.mm-blank-field { display: flex; flex-direction: column; gap: 10px; }
.mm-blank-field__head { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
.mm-blank-field__head label, .mm-blank-field__label { font-size: 13.5px; font-weight: 600; color: var(--mm-text-2); }
.mm-plan-modes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.mm-plan-mode {
  display: flex; flex-direction: column; align-items: flex-start; gap: 6px;
  padding: 14px 16px; text-align: left; cursor: pointer; font: inherit;
  border-radius: var(--mm-radius-card);
  border: 1px solid var(--mm-line-strong);
  background: var(--mm-panel); color: inherit;
  transition: border-color var(--mm-motion), background var(--mm-motion), box-shadow var(--mm-motion);
}
.mm-plan-mode:hover { border-color: var(--mm-brand); background: var(--mm-raise); }
.mm-plan-mode[aria-checked="true"] {
  border-color: var(--mm-brand);
  background: color-mix(in srgb, var(--mm-brand) 7%, var(--mm-panel));
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--mm-brand) 45%, transparent);
}
.mm-plan-mode__head { display: flex; align-items: center; gap: 8px; width: 100%; }
.mm-plan-mode__title { font-size: var(--mm-fs-body); font-weight: 650; color: var(--mm-text); }
.mm-plan-mode__tag {
  font-size: 12px; padding: 1px 7px; border-radius: 99px;
  background: color-mix(in srgb, var(--mm-brand) 14%, var(--mm-panel));
  color: var(--mm-brand);
}
.mm-plan-mode__desc { font-size: 13px; line-height: 1.55; color: var(--mm-text-3); }
.mm-dropzone {
  border: 1.5px dashed var(--mm-line-strong); border-radius: var(--mm-radius-control);
  background: var(--mm-raise); padding: 12px 14px;
  display: flex; flex-direction: column; gap: 10px;
  transition: border-color var(--mm-motion), background var(--mm-motion);
}
.mm-dropzone--ref { margin: 12px 0 14px; }
.mm-dropzone--active, .mm-dropzone:hover {
  border-color: var(--mm-brand);
  background: color-mix(in srgb, var(--mm-brand) 6%, var(--mm-panel));
}
.mm-dropzone__trigger {
  border: 0; background: transparent; padding: 2px 0; text-align: left; cursor: pointer;
  font: inherit; font-size: 13.5px; color: var(--mm-text-2);
}
.mm-dropzone__trigger:hover:enabled { color: var(--mm-brand); }
.mm-dropzone__trigger:disabled { opacity: .5; cursor: not-allowed; }
.mm-fileitems { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 8px; }
.mm-fileitem {
  display: flex; flex-direction: column; gap: 6px;
  padding: 8px 10px; border-radius: var(--mm-radius-control);
  border: 1px solid var(--mm-line); background: var(--mm-panel);
}
.mm-fileitem__head { display: flex; align-items: center; gap: 8px; min-width: 0; }
.mm-fileitem__name {
  flex: 1; min-width: 0; font-size: 13px; font-weight: 550; color: var(--mm-text);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.mm-fileitem__note { font-size: 13px; padding: 5px 9px; }
.mm-filechip__remove {
  border: 0; background: transparent; padding: 0 3px; cursor: pointer;
  color: var(--mm-text-3); font: inherit; font-size: 14px; line-height: 1;
}
.mm-filechip__remove:hover { color: var(--mm-text-error); }
.mm-adv-fold { font-size: 13px; color: var(--mm-text-3); }
.mm-adv-fold summary { cursor: pointer; color: var(--mm-text-4); user-select: none; }
.mm-adv-fold summary:hover { color: var(--mm-text-2); }
.mm-adv-fold__body {
  margin-top: 10px; padding: 12px 14px; border-radius: var(--mm-radius-control);
  border: 1px solid var(--mm-line); background: var(--mm-raise);
  display: flex; flex-direction: column; gap: 8px;
}
.mm-slug-input { max-width: 340px; font-family: var(--mm-mono); }
.mm-blank-course__foot { display: flex; align-items: center; flex-wrap: wrap; gap: 16px; padding-top: 4px; }
.mm-blank-course__foot .mm-desk__cta:disabled { opacity: .42; cursor: not-allowed; }
.mm-ready-banner {
  display: flex; align-items: center; justify-content: space-between; gap: 14px;
  padding: 12px 16px; margin-bottom: 18px;
  border-radius: var(--mm-radius-control);
  border: 1px solid color-mix(in srgb, var(--mm-brand) 36%, var(--mm-line));
  background: color-mix(in srgb, var(--mm-brand) 8%, var(--mm-panel));
}
.mm-ready-banner__text { font-size: var(--mm-fs-body); line-height: var(--mm-lh-body); color: var(--mm-text); }
.mm-ready-banner__text strong { color: var(--mm-brand); }
.mm-planning-empty {
  padding: 48px 24px; text-align: center;
  border: 1px dashed var(--mm-line-strong); border-radius: var(--mm-radius-panel);
  background: var(--mm-raise);
}
.mm-planning-empty__title { margin: 0 0 8px; font-family: var(--mm-serif); font-size: var(--mm-fs-lead); line-height: var(--mm-lh-lead); font-weight: 700; color: inherit; }
.mm-planning-empty__desc { margin: 0 0 18px; color: var(--mm-text-3); font-size: var(--mm-fs-body); line-height: var(--mm-lh-body); }
.mm-supplement--planning .mm-asksession { min-height: 440px; height: calc(100vh - 340px); max-height: 74vh; }
.mm-donefold { margin-top: 28px; border-top: 1px solid var(--mm-line); padding-top: 10px; }
.mm-donefold .mm-fold__head { color: var(--mm-text-3); }

/* ── 科目大纲页 · 扉页头、续读条与参考资料 ─────────────────────────────── */
.mm-resume { display: flex; align-items: center; gap: 12px; margin: 14px 0 0; min-width: 0; }
.mm-resume > button {
  flex: none; padding: 7px 18px; border-radius: 99px;
  background: var(--mm-text); color: var(--mm-paper); border-color: transparent; font-weight: 550;
}
.mm-resume > button:enabled:hover { opacity: .88; background: var(--mm-text); }
.mm-resume > span { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: var(--mm-text-2); }
.mm-subhead {
  display: flex; align-items: center; gap: 28px;
  margin: 4px 0 24px; padding-bottom: 24px; border-bottom: 1px solid var(--mm-line);
}
.mm-subhead__cover { width: 122px; flex: none; perspective: 900px; }
.mm-subhead__body { flex: 1; min-width: 0; }
.mm-subhead__head { display: flex; align-items: baseline; flex-wrap: wrap; gap: 10px; margin-bottom: 6px; }
.mm-subhead__title { margin: 0; font-family: var(--mm-serif); font-size: var(--mm-fs-h1); letter-spacing: -.02em; line-height: var(--mm-lh-h1); }
.mm-subhead__goal { margin: 4px 0 16px; max-width: 64ch; color: var(--mm-text-2); font-size: var(--mm-fs-body); line-height: var(--mm-lh-body); }
.mm-subhead__stats { display: flex; flex-direction: column; gap: 10px; max-width: 460px; }
.mm-subhead__counts { display: flex; flex-wrap: wrap; gap: var(--mm-space-md); }
.mm-reflist { margin: 10px 0 0; padding: 0; list-style: none; }
.mm-refitem { display: flex; flex-direction: column; gap: 8px; padding: 10px 2px; border-bottom: 1px solid var(--mm-line); font-size: var(--mm-fs-body); }
.mm-refitem:last-child { border-bottom: 0; }
.mm-refitem__row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 10px; }
.mm-refitem__main { flex: 1 1 220px; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.mm-refitem__open { border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; padding: 2px 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mm-refitem__open:not([disabled]):hover { color: var(--mm-brand); text-decoration: underline; text-underline-offset: 3px; }
.mm-refitem__open[disabled] { cursor: default; color: var(--mm-text-2); }
.mm-refitem__note { font-size: 13px; line-height: 1.5; color: var(--mm-text-3); overflow-wrap: anywhere; }
.mm-refitem__ops { display: inline-flex; align-items: center; gap: 4px; flex: none; }
.mm-refitem__edit { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.mm-refitem__input { flex: 1 1 240px; min-width: 0; }
.mm-addform { display: flex; flex-direction: column; gap: var(--mm-space-md); margin: 12px 0; padding: 14px; border: 1px solid var(--mm-line-strong); border-radius: var(--mm-radius-panel); background: var(--mm-raise); }
.mm-reader { margin-top: 12px; border: 1px solid var(--mm-line); border-radius: var(--mm-radius-panel); overflow: hidden; }
.mm-reader__head { display: flex; align-items: center; gap: var(--mm-space-md); padding: 9px 14px; border-bottom: 1px solid var(--mm-line); background: var(--mm-fill); font-size: var(--mm-fs-body); }
.mm-reader__body { margin: 0; padding: 14px; max-height: 46vh; overflow: auto; font-family: var(--mm-mono); font-size: var(--mm-fs-code); line-height: var(--mm-lh-code); white-space: pre-wrap; }
.mm-reader__rich { padding: 14px 18px 18px; max-height: 56vh; overflow: auto; overflow-wrap: anywhere; }
.mm-reader__imgwrap { padding: 14px; max-height: 56vh; overflow: auto; text-align: center; background: var(--mm-panel); }
.mm-reader__img { max-width: 100%; max-height: 50vh; border-radius: var(--mm-radius-control); }
.mm-resources { margin-top: 18px; border: 1px solid var(--mm-line); border-radius: var(--mm-radius-panel); background: var(--mm-panel); overflow: hidden; }
.mm-resources__head { display: flex; align-items: center; gap: var(--mm-space-md); padding: 9px 14px; border-bottom: 1px solid var(--mm-line); background: var(--mm-raise); font-size: 14px; }
.mm-resources__head b { font-weight: 600; color: var(--mm-text); }
.mm-resources__body { padding: 12px 16px 16px; overflow-wrap: anywhere; }
.mm-resources__body h1, .mm-resources__body h2 { margin: 14px 0 6px; font-size: var(--mm-fs-lead); line-height: var(--mm-lh-lead); }
.mm-resources__body h1:first-child, .mm-resources__body h2:first-child { margin-top: 0; }
.mm-resources__body h3 { margin: 12px 0 4px; font-size: var(--mm-fs-body); line-height: var(--mm-lh-body); color: var(--mm-text-2); }
.mm-resources__body p { margin: 6px 0; color: var(--mm-text-2); }
.mm-resources__body ul, .mm-resources__body ol { margin: 6px 0 10px; padding-left: 1.4em; }
.mm-resources__body li { margin: 4px 0; }
.mm-resources__body a { color: var(--mm-text-link); text-underline-offset: 3px; }
.mm-resources__body code { font-family: var(--mm-mono); font-size: .88em; padding: .1em .35em; border-radius: 4px; background: var(--mm-fill); }

`;
