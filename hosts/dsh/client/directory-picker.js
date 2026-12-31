export function canPickDirectory(service) {
  return dpFindPicker(service) !== null;
}

export async function selectDirectory(service) {
  const picker = dpFindPicker(service);
  if (!picker) {
    return Promise.reject(new Error('no-directory-picker'));
  }
  return picker.target[picker.key]();
}

function dpFindPicker(service) {
  const bridge = globalThis.__DSH_DIRECTORY_PICKER__;
  if (bridge) {
    if (typeof bridge.pick === 'function') {
      return { target: bridge, key: 'pick' };
    }
  }
  if (service) {
    if (typeof service.pickDirectory === 'function') {
      return { target: service, key: 'pickDirectory' };
    }
  }
  return null;
}
