# 顺序管线 + 回退核对（四阶段流程闭环）

```markdown
::: svg
alt: 从原始问题依次经过形式建模、等价化简到边界复核四步管线，底部虚线箭头标注出现反例或边界失效时回退修正建模假设。
caption: 主线四步从左向右推进，末步代回边界复核；一旦发现反例或越界，沿底线回退修正建模假设。
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 242">
  <defs>
    <marker id="pl-arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto">
      <path d="M 1.5 1.5 L 8.5 5 L 1.5 8.5" fill="none" stroke="#71717a" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
    </marker>
    <marker id="pl-warn" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto">
      <path d="M 1.5 1.5 L 8.5 5 L 1.5 8.5" fill="none" stroke="#b45309" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
    </marker>
  </defs>
  <g font-family="'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', system-ui, sans-serif">
    <line x1="160" y1="95" x2="194" y2="95" stroke="#71717a" stroke-width="1.45" marker-end="url(#pl-arr)"/>
    <line x1="340" y1="95" x2="374" y2="95" stroke="#71717a" stroke-width="1.45" marker-end="url(#pl-arr)"/>
    <line x1="520" y1="95" x2="554" y2="95" stroke="#71717a" stroke-width="1.45" marker-end="url(#pl-arr)"/>

    <line x1="178" y1="44" x2="178" y2="86" stroke="#d4d4d8" stroke-width="1.15"/>
    <line x1="358" y1="44" x2="358" y2="86" stroke="#d4d4d8" stroke-width="1.15"/>
    <line x1="538" y1="44" x2="538" y2="86" stroke="#d4d4d8" stroke-width="1.15"/>

    <path d="M 630 134 V 184 Q 630 194 620 194 H 280 Q 270 194 270 184 V 140" fill="none" stroke="#b45309" stroke-width="1.5" stroke-dasharray="5 3.5" marker-end="url(#pl-warn)"/>

    <rect x="20" y="56" width="140" height="78" rx="6" fill="#ffffff" stroke="#a1a1aa" stroke-width="1.25"/>
    <text x="34" y="77" font-size="12" fill="#71717a">01</text>
    <text x="34" y="101" font-size="17" font-weight="600" fill="#18181b">原始问题</text>
    <text x="34" y="123" font-size="14.5" fill="#52525b">提取已知约束</text>

    <rect x="200" y="56" width="140" height="78" rx="6" fill="#ffffff" stroke="#a1a1aa" stroke-width="1.25"/>
    <text x="214" y="77" font-size="12" fill="#71717a">02</text>
    <text x="214" y="101" font-size="17" font-weight="600" fill="#18181b">形式建模</text>
    <text x="214" y="123" font-size="14.5" fill="#52525b">定符号与结构</text>

    <rect x="380" y="56" width="140" height="78" rx="6" fill="#ffffff" stroke="#a1a1aa" stroke-width="1.25"/>
    <text x="394" y="77" font-size="12" fill="#71717a">03</text>
    <text x="394" y="101" font-size="17" font-weight="600" fill="#18181b">等价化简</text>
    <text x="394" y="123" font-size="14.5" fill="#52525b">保真推导求解</text>

    <rect x="560" y="56" width="140" height="78" rx="6" fill="#eef8f6" stroke="#0f766e" stroke-width="1.5"/>
    <rect x="560" y="56" width="4" height="78" rx="2" fill="#0f766e"/>
    <text x="576" y="77" font-size="12" font-weight="600" fill="#0f766e">04 · 收口</text>
    <text x="576" y="101" font-size="17" font-weight="700" fill="#134e4a">边界复核</text>
    <text x="576" y="123" font-size="14.5" fill="#115e59">代回验极端值</text>

    <text x="178" y="36" text-anchor="middle" font-size="14.5" fill="#52525b">抽象</text>
    <text x="358" y="36" text-anchor="middle" font-size="14.5" fill="#52525b">变换</text>
    <text x="538" y="36" text-anchor="middle" font-size="14.5" fill="#52525b">校验</text>

    <text x="450" y="218" text-anchor="middle" font-size="14.5" fill="#9a3412">若出现反例或边界失效，回退修正建模假设</text>
  </g>
</svg>
:::
```
