/** Build-time facts about where the app is hosted. */

/** True in the GitHub Pages build (`npm run build:pages`): there is no server, so Go code cannot run. */
export const STATIC_SITE = import.meta.env.VITE_STATIC_SITE === 'true'

export const REPO_URL = 'https://github.com/twilighty-abhi/design-with-machines-lab'
export const INSTALL_URL = REPO_URL + '#quick-start'
export const ISSUES_URL = REPO_URL + '/issues/new/choose'
export const CONTRIBUTING_URL = REPO_URL + '/blob/main/CONTRIBUTING.md'

/** The maker, as shown in the footer (public profile details only). */
export const AUTHOR = {
  name: 'Abhiram N J',
  site: 'https://abhiramnj.com',
  github: 'https://github.com/twilighty-abhi',
  x: 'https://x.com/TwilightyAbhi',
  peerlist: 'https://peerlist.io/abhiramnj',
} as const

/** Prefixes an in-app path ("/lesson/x") with the base path the app is served from. <Link> does this itself. */
export const withBase = (path: string) => import.meta.env.BASE_URL.replace(/\/$/, '') + path
