/* Windows 的保留设备名：`CON`、`NUL`、`COM1`、`LPT1` 这些**主干**在 Win32 上无论带不带
   扩展名都建不出来（`CON.md` 也一样落到设备上），`WriteFile` 直接报错或写进设备。
   它们在 Linux/macOS 上完全合法，所以只有落盘名这一层要管：撞上就退兜底名，
   再靠 -2/-3 区分同名。 */
export const RESERVED_STEMS: ReadonlySet<string> = new Set([
  'con', 'prn', 'aux', 'nul', 'conin$', 'conout$',
  ...Array.from({ length: 9 }, (_, index) => `com${index + 1}`),
  ...Array.from({ length: 9 }, (_, index) => `lpt${index + 1}`),
]);
