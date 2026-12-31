import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';

// 命令及参数固定。只把用户选中的目录返回给输入框，不读取目录内容或切换书库。
const dialog = `
Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$picker = [Windows.Forms.FolderBrowserDialog]::new()
$picker.RootFolder = [Environment+SpecialFolder]::Desktop
$owner = [Windows.Forms.Form]::new()
$owner.TopMost = $true
try {
  if ($picker.ShowDialog($owner) -eq 'OK') { [Console]::Write($picker.SelectedPath) }
} finally { $picker.Dispose(); $owner.Dispose() }
`;

export async function pickDirectory(signal, run = promisify(execFile), platform = process.platform) {
  let command, args;
  if (platform === 'win32') {
    command = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
    args = ['-NoProfile', '-NonInteractive', '-STA', '-Command', dialog];
  } else if (platform === 'darwin') {
    command = '/usr/bin/osascript';
    args = ['-e', 'try', '-e', 'POSIX path of (choose folder)', '-e', 'on error number -128', '-e', 'return ""', '-e', 'end try'];
  } else {
    command = 'zenity';
    args = ['--file-selection', '--directory'];
  }
  try {
    const { stdout } = await run(command, args, { windowsHide: true, signal, encoding: 'utf8' });
    return stdout.trim() || null;
  } catch (error) {
    if (command === 'zenity' && error.code === 1) return null;
    throw new Error('无法启动系统目录选择器，请粘贴绝对路径。');
  }
}
