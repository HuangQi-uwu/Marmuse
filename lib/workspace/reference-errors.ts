import { errorBody } from '../core/envelope.ts';
import type { RouteErrorEnvelope } from '../core/envelope.ts';

/** 清单里的一条参考资料。形状就是 payload 里那一个对象，别在这里另起一套叫法。 */
export interface ReferenceEntry {
  path: string;
  name: string;
  title: string;
  ext: string;
  bytes: number;
  source: 'learner' | 'agent';
  added_at: string;
  note?: string;
}


/** 拒绝写入：保留旧调用方依赖的 status 与错误信封。reference/version 是冲突时顺手带回去的当前清单。
 *  形状就是阅读端路由的唯一错误信封（`lib/routes/http.ts`）：`error` 是 `{ code, message }`。 */
export interface ReferenceRefusal extends RouteErrorEnvelope {
  status: number;
  reference?: ReferenceEntry[];
  version?: string;
}

export function refusal(status: number, error: string, message: string): ReferenceRefusal {
  return { status, ...errorBody(error, message) };
}
