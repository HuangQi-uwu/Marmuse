// npm / DSH 入口：先初始化本包 TS 类型擦除钩子，再转出插件契约。
import './typescript-runtime.mjs';

const { inject, apply, Config } = await import('../hosts/dsh/server/dsh-plugin.ts');
export { inject, apply, Config };
