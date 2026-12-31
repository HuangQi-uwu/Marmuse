// 仅在 Antigravity 构建中替换 localStorage。同步读取内存副本，按键保存到插件数据目录。
const values = new Map();
let save;
export async function loadPreferences(request) {
  const path = '/preferences';
  const entries = await (await request(path)).json();
  for (const [key, value] of entries) values.set(key, value);
  let pending = Promise.resolve();
  save = (key, value) => {
    pending = pending.then(() => request(path, { method: 'POST', body: JSON.stringify({ key, value }) }))
      .catch(() => console.warn('栖白未能保存阅读偏好。'));
  };
}
const storage = {
  getItem: key => values.get(key) ?? null,
  setItem(key, value) {
    if (values.get(key) === value) return;
    values.set(key, value);
    save(key, value);
  },
  removeItem(key) {
    if (values.delete(key)) save(key, null);
  },
};
export { storage as 'window.localStorage', storage as localStorage };
