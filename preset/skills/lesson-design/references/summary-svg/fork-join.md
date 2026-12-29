# 分叉汇聚 / 双路线图（一源分两路再汇合）

```markdown
::: svg
alt: 命题公式分真值表与等价变形两条路线：真值表既可判定重言式与反例，也可逐行比较得逻辑等价；等价变形通过保真代换同样得逻辑等价。
caption: 从同一命题公式出发，真值表靠穷举赋值，等价变形靠保真代换，两条路线汇合于逻辑等价。
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 272">
  <defs>
    <marker id="ac-arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto">
      <path d="M 1.5 1.5 L 8.5 5 L 1.5 8.5" fill="none" stroke="#71717a" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
    </marker>
    <marker id="ac-teal" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto">
      <path d="M 1.5 1.5 L 8.5 5 L 1.5 8.5" fill="none" stroke="#0f766e" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
    </marker>
  </defs>
  <g font-family="'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', system-ui, sans-serif">
    <path d="M 164 136 H 190 Q 200 136 200 126 V 73 Q 200 63 210 63 H 282" fill="none" stroke="#71717a" stroke-width="1.4" marker-end="url(#ac-arr)"/>
    <path d="M 190 136 Q 200 136 200 146 V 199 Q 200 209 210 209 H 282" fill="none" stroke="#71717a" stroke-width="1.4" marker-end="url(#ac-arr)"/>
    <line x1="444" y1="54" x2="538" y2="54" stroke="#71717a" stroke-width="1.4" marker-end="url(#ac-arr)"/>
    <path d="M 444 82 H 474 Q 484 82 484 92 V 182 Q 484 192 494 192 H 538" fill="none" stroke="#0f766e" stroke-width="1.6" marker-end="url(#ac-teal)"/>
    <line x1="444" y1="222" x2="538" y2="222" stroke="#0f766e" stroke-width="1.6" marker-end="url(#ac-teal)"/>

    <rect x="20" y="98" width="144" height="76" rx="6" fill="#ffffff" stroke="#a1a1aa" stroke-width="1.25"/>
    <text x="34" y="118" font-size="12" fill="#71717a">01 · 起点</text>
    <text x="34" y="142" font-size="17" font-weight="600" fill="#18181b">命题公式</text>
    <text x="34" y="164" font-size="14.5" fill="#52525b">自然语言符号化</text>

    <rect x="288" y="26" width="156" height="74" rx="6" fill="#ffffff" stroke="#a1a1aa" stroke-width="1.25"/>
    <text x="302" y="46" font-size="12" fill="#71717a">02 · 语义路</text>
    <text x="302" y="70" font-size="17" font-weight="600" fill="#18181b">真值表</text>
    <text x="302" y="91" font-size="14.5" fill="#52525b">穷举全部赋值</text>

    <rect x="288" y="172" width="156" height="74" rx="6" fill="#ffffff" stroke="#a1a1aa" stroke-width="1.25"/>
    <text x="302" y="192" font-size="12" fill="#71717a">02 · 语法路</text>
    <text x="302" y="216" font-size="17" font-weight="600" fill="#18181b">等价变形</text>
    <text x="302" y="237" font-size="14.5" fill="#52525b">按律保真代换</text>

    <rect x="544" y="22" width="156" height="66" rx="6" fill="#fafaf9" stroke="#a8a29e" stroke-width="1.25" stroke-dasharray="5 3.5"/>
    <text x="558" y="49" font-size="16.5" font-weight="600" fill="#292524">重言式 / 反例</text>
    <text x="558" y="73" font-size="14.5" fill="#57534e">全真或定位反例</text>

    <rect x="544" y="166" width="156" height="80" rx="6" fill="#eef8f6" stroke="#0f766e" stroke-width="1.5"/>
    <rect x="544" y="166" width="4" height="80" rx="2" fill="#0f766e"/>
    <text x="560" y="187" font-size="12" font-weight="600" fill="#0f766e">核心结论</text>
    <text x="560" y="212" font-size="17.5" font-weight="700" fill="#134e4a">逻辑等价</text>
    <text x="560" y="234" font-size="14.5" fill="#115e59">任意赋值同值</text>

    <text x="242" y="53" text-anchor="middle" font-size="14.5" fill="#52525b">语义路</text>
    <text x="242" y="199" text-anchor="middle" font-size="14.5" fill="#52525b">语法路</text>
    <text x="491" y="44" text-anchor="middle" font-size="14.5" fill="#52525b">单式判定</text>
    <text x="494" y="140" text-anchor="start" font-size="14.5" font-weight="500" fill="#0f766e">逐行同值</text>
    <text x="491" y="212" text-anchor="middle" font-size="14.5" font-weight="500" fill="#0f766e">保真代换</text>
  </g>
</svg>
:::
```
