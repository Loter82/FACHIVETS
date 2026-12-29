/** Темний фон лише на нових екранах (дашборд, «Актуальне», борги); решта сторінок світла. */
export function isDarkRoute(pathname: string, dashboardStyle: 'new' | 'old'): boolean {
  if (pathname === '/today') return true;
  if (pathname === '/debts' || pathname.startsWith('/debts/')) return true;
  return pathname === '/' && dashboardStyle === 'new';
}
