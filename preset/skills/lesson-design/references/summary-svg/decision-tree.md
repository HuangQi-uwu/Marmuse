# 顶层拆解 / 策略决策树（一目标拆三支 + 底部边界条）

```markdown
::: svg
alt: 证明条件命题 P → Q 拆为直接证明、逆否证明与反证法三条骨架，底部标明情形混杂时先分类讨论再对各支套用骨架。
caption: 按结论与假设的结构选定三条证明骨架之一；遇到分支情形时先用分类讨论拆分，再逐支落入骨架。
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 330">
  <defs>
    <marker id="tr-arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto">
      <path d="M 1.5 1.5 L 8.5 5 L 1.5 8.5" fill="none" stroke="#71717a" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
    </marker>
  </defs>
  <g font-family="'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', system-ui, sans-serif">
    <path d="M 360 80 V 106" fill="none" stroke="#71717a" stroke-width="1.4"/>
    <path d="M 360 106 H 134 Q 124 106 124 116 V 134" fill="none" stroke="#71717a" stroke-width="1.4" marker-end="url(#tr-arr)"/>
    <line x1="360" y1="106" x2="360" y2="134" stroke="#71717a" stroke-width="1.4" marker-end="url(#tr-arr)"/>
    <path d="M 360 106 H 586 Q 596 106 596 116 V 134" fill="none" stroke="#71717a" stroke-width="1.4" marker-end="url(#tr-arr)"/>

    <rect x="210" y="18" width="300" height="62" rx="6" fill="#eef8f6" stroke="#0f766e" stroke-width="1.5"/>
    <rect x="210" y="18" width="4" height="62" rx="2" fill="#0f766e"/>
    <text x="228" y="39" font-size="12" font-weight="600" fill="#0f766e">核心目标</text>
    <text x="228" y="65" font-size="17.5" font-weight="700" fill="#134e4a">证明条件命题 P → Q</text>

    <rect x="20" y="140" width="208" height="106" rx="6" fill="#ffffff" stroke="#a1a1aa" stroke-width="1.25"/>
    <text x="36" y="162" font-size="12" fill="#71717a">01 · 顺推</text>
    <text x="36" y="187" font-size="17" font-weight="600" fill="#18181b">直接证明</text>
    <text x="36" y="212" font-size="14.5" fill="#18181b">设 P 成立，推得 Q</text>
    <text x="36" y="234" font-size="14.5" fill="#71717a">正面推导自然时用</text>

    <rect x="256" y="140" width="208" height="106" rx="6" fill="#ffffff" stroke="#a1a1aa" stroke-width="1.25"/>
    <text x="272" y="162" font-size="12" fill="#0f766e">02 · 等价转写</text>
    <text x="272" y="187" font-size="17" font-weight="600" fill="#18181b">逆否证明</text>
    <text x="272" y="212" font-size="14.5" fill="#18181b">设 ¬Q 成立，推得 ¬P</text>
    <text x="272" y="234" font-size="14.5" fill="#71717a">结论否定更易展开</text>

    <rect x="492" y="140" width="208" height="106" rx="6" fill="#fafaf9" stroke="#a8a29e" stroke-width="1.25" stroke-dasharray="5 3.5"/>
    <text x="508" y="162" font-size="12" fill="#9a3412">03 · 归谬</text>
    <text x="508" y="187" font-size="17" font-weight="600" fill="#18181b">反证法</text>
    <text x="508" y="212" font-size="14.5" fill="#18181b">设 P ∧ ¬Q，导矛盾</text>
    <text x="508" y="234" font-size="14.5" fill="#71717a">正面无从下手时用</text>

    <rect x="20" y="270" width="680" height="42" rx="6" fill="#fafaf9" stroke="#a8a29e" stroke-width="1.2" stroke-dasharray="5 3.5"/>
    <text x="360" y="296" text-anchor="middle" font-size="14.5" fill="#292524">前置拆分：情形混杂时先分类讨论（穷尽无遗漏），各支再分别套用上方骨架</text>
  </g>
</svg>
:::
```
