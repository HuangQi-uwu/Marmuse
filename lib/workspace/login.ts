import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { createServer, type Server } from 'node:net';
import path from 'node:path';
import { checkLibraryProtocol, completeLibraryProtocol } from './library-protocol.ts';
import { RevisionError } from './revision-error.ts';

// 操作系统独占本机端点，不开 TCP 端口、不接收指令。别名和目录联接指向同一文件标识。
function endpoint(workspace: string) {
  const { dev, ino } = statSync(path.join(workspace, '.learning'), { bigint: true });
  const id = createHash('sha256').update(dev + ':' + ino).digest('hex').slice(0, 32);
  if (process.platform === 'win32') return '\\\\.\\pipe\\marmuse-' + id;
  if (process.platform === 'linux') return '\0marmuse-' + id;
  return '/tmp/marmuse-' + id + '.sock';
}

function claim(key: string) {
  return new Promise<Server>((resolve, reject) => {
    const server = createServer(socket => socket.destroy());
    server.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE') reject(new RevisionError(409, 'workspace-locked',
        '书库已在另一端打开。请在原端「设置 → 书库」退出后重新进入，或选择其他书库。'));
      else reject(error);
    });
    server.listen({ path: key, exclusive: true }, () => resolve(server.unref()));
  });
}

const busy = () => new RevisionError(409, 'operation-id-conflict', '书库仍有任务在执行，请完成后再退出或切换。');

export class LibraryLogin {
  private held?: { key: string; server: Server };
  private pending?: Promise<void>;
  private jobs = 0;
  private paused = '';
  private conflict = '';
  private disposed = false;

  owns(workspace: string) {
    return !!this.held && !!workspace && this.held.key === endpoint(workspace);
  }

  blocked(workspace: string) {
    return this.conflict === workspace && !!workspace;
  }

  async enter(workspace: string, explicit = false) {
    if (this.pending) {
      await this.pending;
      if (!this.owns(workspace)) throw busy();
    }
    if (this.disposed || (this.paused && !explicit)) {
      throw new RevisionError(409, 'workspace-locked', this.paused || '书库连接已关闭。');
    }
    if (this.owns(workspace)) return;
    try { await this.switchTo(workspace, async () => {}); }
    catch (error) {
      if (error instanceof RevisionError && error.code === 'workspace-locked') {
        this.conflict = workspace;
        if (!this.held) this.paused = error.message;
      }
      throw error;
    }
  }

  // 先取得新书库，再保存配置。任一步失败都不释放原书库。
  async switchTo(workspace: string, save: () => Promise<void>) {
    this.checkIdle();
    const key = endpoint(workspace);
    const previous = this.held;
    const change = async () => {
      const next = previous?.key === key ? previous : { key, server: await claim(key) };
      try {
        if (this.disposed) throw busy();
        const metadata = checkLibraryProtocol(workspace);
        await save();
        if (this.disposed) throw busy();
        this.held = next;
        this.paused = this.conflict = '';
        if (previous !== next) previous?.server.close();
        completeLibraryProtocol(workspace, metadata);
      } catch (error) {
        if (next !== previous) next.server.close();
        throw error;
      }
    };
    this.pending = change();
    try { await this.pending; } finally { this.pending = undefined; }
  }

  // 回档替换的是整个 .learning。新目录可见之前必须持有它的物理锁。
  async replaceTree(workspace: string, staging: string, commit: () => void) {
    const previous = this.held;
    if (!previous || !this.owns(workspace) || this.jobs !== 1) throw busy();
    const key = endpoint(staging);
    const server = await claim(key);
    try {
      if (this.disposed || this.jobs !== 1 || this.held !== previous || !this.owns(workspace)) throw busy();
      commit();
      this.held = { key, server };
      previous.server.close();
    } catch (error) {
      server.close();
      throw error;
    }
  }

  checkIdle() {
    if (this.jobs || this.pending || this.disposed) throw busy();
  }

  leave() {
    this.checkIdle();
    this.conflict = '';
    this.paused = '已退出当前书库。可重新进入，或在设置中选择其他书库。';
    this.release();
  }

  private release() {
    this.held?.server.close();
    this.held = undefined;
  }

  dispose() {
    this.disposed = true;
    if (!this.jobs) this.release();
  }

  async use<T>(workspace: string, operation: () => T | Promise<T>) {
    await this.enter(workspace);
    if (this.pending || !this.owns(workspace)) throw busy();
    return this.track(operation);
  }

  async track<T>(operation: () => T | Promise<T>) {
    this.jobs++;
    try { return await operation(); }
    finally {
      this.jobs--;
      if (this.disposed && !this.jobs) this.release();
    }
  }
}
