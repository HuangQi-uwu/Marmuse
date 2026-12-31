function modelOptions({ groups = [], current } = {}) {
  const choices = groups.flatMap(group => group.models.map(model => ({
    value: JSON.stringify([group.id, model.id]), name: model.name, provider: group.name,
  })));
  const options = [{ id: 'model', currentValue: current && JSON.stringify([current.provider, current.model]), options: choices }];
  const reasoning = groups.find(group => group.id === current?.provider)?.models.find(model => model.id === current.model)?.reasoning;
  if (reasoning?.efforts.length) {
    const levels = reasoning.efforts.map(level => ({ value: level.id, name: level.name }));
    if (reasoning.defaultEffort === undefined) levels.unshift({ value: '', name: '默认' });
    options.push({ id: 'thought_level', currentValue: current.reasoningEffort ?? reasoning.defaultEffort ?? '', options: levels });
  }
  return options;
}

export function dshQuestion(binding, services) {
  const { session } = binding;
  const id = binding.sessionId ?? session.sessionId;
  let directory, pressure;
  try { directory = services.modelDirectories?.directoryFor(id); } catch { /* 旧版宿主没有模型目录 */ }
  try { pressure = session.projections?.faceOf?.('contextPressure'); } catch { /* 可选投影 */ }
  const upload = services.fileUpload ?? services.conversation?.ctx?.fileUpload;
  return {
    controls() {
      const state = pressure?.getSnapshot();
      const used = state?.projectedTokens ?? state?.pressureTokens;
      const context = state?.contextWindow > 0 && Number.isFinite(used) ? { used, size: state.contextWindow } : null;
      return { options: modelOptions(directory?.store.getSnapshot()), context };
    },
    configure: directory && (async change => {
      if (!change) return directory.load();
      const { current } = directory.store.getSnapshot();
      const [provider, model] = change.id === 'model' ? JSON.parse(change.value) : [current.provider, current.model];
      const selection = { provider, model };
      if (change.id === 'thought_level' && change.value) selection.reasoningEffort = change.value;
      const result = await directory.select(selection);
      if (!result?.ok) throw new Error(result?.error?.message || '无法切换模型或思考档位。');
    }),
    observe(listener) {
      const off = directory?.store.subscribe(listener);
      const unwatch = pressure?.subscribe(listener);
      return () => { off?.(); unwatch?.(); };
    },
    attachments: !!upload,
    send: session.prompt && (async (text, files = []) => {
      if (session.getSnapshot()?.running) throw new Error('正在回答上一条问题，请稍后发送。');
      const content = [];
      for (const file of files) {
        const signal = new AbortController().signal;
        const result = /^image\/(png|jpeg|webp|gif)$/.test(file.type)
          ? await upload.uploadImage(id, file, file.type, file.name, signal, () => {})
          : await upload.upload(id, file, file.name, signal, () => {});
        if (!result.ok) throw new Error(result.error?.message || '附件上传失败。');
        content.push({ type: 'file', receiptId: result.value.receiptId });
      }
      if (text) content.push({ type: 'text', text });
      const result = await session.prompt(content, 'queue');
      if (result?.ok !== true) throw new Error(result?.error?.message || '未确认发送，请核对会话后重试。');
    }),
    stop: session.cancel && (async () => {
      const result = await session.cancel();
      if (result?.ok === false) throw new Error(result.error?.message || '停止失败。');
    }),
  };
}
