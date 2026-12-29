# 循环等价 / 闭环状态图（三节点圆角正交闭环）

```markdown
::: svg
alt: 在证明全称命题的共同目标下，普通归纳、强归纳与良序原理按顺时针箭头两两互推构成等价闭环。
caption: 沿顺时针三步转化，普通归纳、强归纳与良序原理形成闭合等价环。
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 338">
  <defs>
    <marker id="cy-arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto">
      <path d="M 1.5 1.5 L 8.5 5 L 1.5 8.5" fill="none" stroke="#71717a" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
    </marker>
    <marker id="cy-teal" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto">
      <path d="M 1.5 1.5 L 8.5 5 L 1.5 8.5" fill="none" stroke="#0f766e" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
    </marker>
  </defs>
  <g font-family="'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', system-ui, sans-serif">
    <line x1="228" y1="129" x2="486" y2="129" stroke="#0f766e" stroke-width="1.6" marker-end="url(#cy-teal)"/>
    <path d="M 588 166 V 271 Q 588 281 578 281 H 462" fill="none" stroke="#71717a" stroke-width="1.45" marker-end="url(#cy-arr)"/>
    <path d="M 264 281 H 142 Q 132 281 132 271 V 172" fill="none" stroke="#71717a" stroke-width="1.45" marker-end="url(#cy-arr)"/>

    <rect x="190" y="16" width="340" height="42" rx="6" fill="#fafaf9" stroke="#d4d4d8" stroke-width="1.15"/>
    <text x="360" y="42" text-anchor="middle" font-size="15.5" font-weight="600" fill="#18181b">共同目标：证明 ∀n ≥ n₀，P(n)</text>

    <rect x="36" y="92" width="192" height="74" rx="6" fill="#ffffff" stroke="#a1a1aa" stroke-width="1.25"/>
    <text x="52" y="112" font-size="12" fill="#71717a">01 · 基础形式</text>
    <text x="52" y="136" font-size="17" font-weight="600" fill="#18181b">普通归纳</text>
    <text x="52" y="157" font-size="14.5" fill="#52525b">仅假定 P(k)</text>

    <rect x="492" y="92" width="192" height="74" rx="6" fill="#eef8f6" stroke="#0f766e" stroke-width="1.5"/>
    <rect x="492" y="92" width="4" height="74" rx="2" fill="#0f766e"/>
    <text x="508" y="112" font-size="12" font-weight="600" fill="#0f766e">02 · 常用强式</text>
    <text x="508" y="136" font-size="17" font-weight="700" fill="#134e4a">强归纳</text>
    <text x="508" y="157" font-size="14.5" fill="#115e59">假定全部 P(n₀..k)</text>

    <rect x="264" y="244" width="192" height="74" rx="6" fill="#ffffff" stroke="#a1a1aa" stroke-width="1.25"/>
    <text x="280" y="264" font-size="12" fill="#71717a">03 · 极小反例</text>
    <text x="280" y="288" font-size="17" font-weight="600" fill="#18181b">良序原理</text>
    <text x="280" y="309" font-size="14.5" fill="#52525b">非空子集有最小元</text>

    <text x="360" y="118" text-anchor="middle" font-size="14.5" font-weight="500" fill="#0f766e">改写为累积命题</text>
    <text x="576" y="224" text-anchor="end" font-size="14.5" fill="#52525b">反设无最小元</text>
    <text x="144" y="224" text-anchor="start" font-size="14.5" fill="#52525b">取最小反例</text>

    <rect x="300" y="182" width="120" height="28" rx="14" fill="#eef8f6"/>
    <text x="360" y="201" text-anchor="middle" font-size="14.5" font-weight="600" fill="#0f766e">三者逻辑等价</text>
  </g>
</svg>
:::
```
