/** Build-time facts about where the app is hosted. */

/** True in the GitHub Pages build (`npm run build:pages`): there is no server, so Go code cannot run. */
export const STATIC_SITE = import.meta.env.VITE_STATIC_SITE === 'true'

export const REPO_URL = 'https://github.com/twilighty-abhi/design-with-machines-lab'
export const INSTALL_URL = REPO_URL + '#quick-start'

/** Prefixes an in-app path ("/lesson/x") with the base path the app is served from. <Link> does this itself. */
export const withBase = (path: string) => import.meta.env.BASE_URL.replace(/\/$/, '') + path
