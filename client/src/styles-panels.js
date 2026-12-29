import { PANEL_NAVIGATION_CSS } from './styles-panel-navigation.js';
import { PANEL_INSPECTOR_CSS } from './styles-panel-inspector.js';
import { PANEL_LAYOUT_CSS } from './styles-panel-layout.js';
import { PANEL_HOME_CSS } from './styles-panel-home.js';
import { PANEL_SESSION_CSS } from './styles-panel-session.js';

// 保持原有级联次序和片段之间的换行。
export const PANELS_CSS = `${PANEL_NAVIGATION_CSS}${PANEL_INSPECTOR_CSS}${PANEL_LAYOUT_CSS}${PANEL_HOME_CSS}${PANEL_SESSION_CSS}`;
