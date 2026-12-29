# 并排对照 / 易混边界（双向等价 vs 单向蕴含）

```markdown
::: svg
alt: 左栏展示量词否定的两条双向等价变形，右栏展示量词换序仅由统一见证单向推出逐点见证、逆向一般不成立。
caption: 左栏否定穿过量词可逆互换，右栏异类量词换序只有强推弱一条单向箭头。
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 314">
  <defs>
    <marker id="ct-teal" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M 1.5 1.5 L 8.5 5 L 1.5 8.5" fill="none" stroke="#0f766e" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
    </marker>
    <marker id="ct-warn" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto">
      <path d="M 1.5 1.5 L 8.5 5 L 1.5 8.5" fill="none" stroke="#b45309" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
    </marker>
  </defs>
  <g font-family="'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', system-ui, sans-serif">
    <rect x="20" y="18" width="330" height="278" rx="8" fill="#fafaf9" stroke="#d4d4d8" stroke-width="1.15"/>
    <rect x="370" y="18" width="330" height="278" rx="8" fill="#fafaf9" stroke="#d4d4d8" stroke-width="1.15"/>

    <text x="38" y="42" font-size="12" font-weight="600" fill="#0f766e">01 · 可逆变形</text>
    <text x="38" y="66" font-size="17" font-weight="600" fill="#18181b">量词否定（双向等价）</text>
    <line x1="38" y1="78" x2="332" y2="78" stroke="#e4e4e7" stroke-width="1"/>

    <rect x="38" y="96" width="110" height="56" rx="6" fill="#ffffff" stroke="#a1a1aa" stroke-width="1.2"/>
    <text x="93" y="130" text-anchor="middle" font-size="16.5" font-weight="600" fill="#18181b">¬∀x P(x)</text>
    <line x1="154" y1="124" x2="216" y2="124" stroke="#0f766e" stroke-width="1.6" marker-start="url(#ct-teal)" marker-end="url(#ct-teal)"/>
    <text x="185" y="114" text-anchor="middle" font-size="14.5" fill="#0f766e">翻全称</text>
    <rect x="222" y="96" width="110" height="56" rx="6" fill="#eef8f6" stroke="#0f766e" stroke-width="1.35"/>
    <text x="277" y="130" text-anchor="middle" font-size="16.5" font-weight="600" fill="#134e4a">∃x ¬P(x)</text>

    <rect x="38" y="174" width="110" height="56" rx="6" fill="#ffffff" stroke="#a1a1aa" stroke-width="1.2"/>
    <text x="93" y="208" text-anchor="middle" font-size="16.5" font-weight="600" fill="#18181b">¬∃x P(x)</text>
    <line x1="154" y1="202" x2="216" y2="202" stroke="#0f766e" stroke-width="1.6" marker-start="url(#ct-teal)" marker-end="url(#ct-teal)"/>
    <text x="185" y="192" text-anchor="middle" font-size="14.5" fill="#0f766e">翻存在</text>
    <rect x="222" y="174" width="110" height="56" rx="6" fill="#eef8f6" stroke="#0f766e" stroke-width="1.35"/>
    <text x="277" y="208" text-anchor="middle" font-size="16.5" font-weight="600" fill="#134e4a">∀x ¬P(x)</text>

    <text x="38" y="276" font-size="14.5" fill="#52525b">规律：否定内推，全称与存在互换</text>

    <text x="388" y="42" font-size="12" font-weight="600" fill="#9a3412">02 · 易错边界</text>
    <text x="388" y="66" font-size="17" font-weight="600" fill="#18181b">量词换序（仅单向成立）</text>
    <line x1="388" y1="78" x2="682" y2="78" stroke="#e4e4e7" stroke-width="1"/>

    <rect x="394" y="94" width="282" height="58" rx="6" fill="#eef8f6" stroke="#0f766e" stroke-width="1.4"/>
    <rect x="394" y="94" width="4" height="58" rx="2" fill="#0f766e"/>
    <text x="537" y="120" text-anchor="middle" font-size="16.5" font-weight="600" fill="#134e4a">∃y ∀x P(x, y)</text>
    <text x="537" y="142" text-anchor="middle" font-size="14.5" fill="#115e59">统一见证 y（命题更强）</text>

    <line x1="482" y1="156" x2="482" y2="192" stroke="#0f766e" stroke-width="1.6" marker-end="url(#ct-teal)"/>
    <text x="470" y="180" text-anchor="end" font-size="14.5" font-weight="500" fill="#0f766e">恒成立</text>

    <line x1="578" y1="192" x2="578" y2="156" stroke="#b45309" stroke-width="1.6" stroke-dasharray="4.5 3" marker-end="url(#ct-warn)"/>
    <text x="590" y="180" text-anchor="start" font-size="14.5" font-weight="500" fill="#9a3412">逆向不保真</text>

    <rect x="394" y="198" width="282" height="58" rx="6" fill="#ffffff" stroke="#a8a29e" stroke-width="1.25" stroke-dasharray="5 3.5"/>
    <text x="535" y="224" text-anchor="middle" font-size="16.5" font-weight="600" fill="#18181b">∀x ∃y P(x, y)</text>
    <text x="535" y="246" text-anchor="middle" font-size="14.5" fill="#52525b">y 可随 x 变化（命题更弱）</text>

    <text x="388" y="276" font-size="14.5" fill="#9a3412">警示：调换异类量词可能改变真假</text>
  </g>
</svg>
:::
```
