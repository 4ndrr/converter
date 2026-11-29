// System notifications (macOS Notification Center, etc.) for when a conversion finishes
// while the tab is in the background. In the foreground the in-app toast is enough.

export type Permission = NotificationPermission | 'unsupported'

const supported = () => typeof window !== 'undefined' && 'Notification' in window && window.isSecureContext

export function notifyPermission(): Permission {
  return supported() ? Notification.permission : 'unsupported'
}

/** Asks for permission once. Must be called from a click handler (before any await). */
export function requestNotifyPermission(): Promise<Permission> {
  if (!supported()) return Promise.resolve('unsupported')
  if (Notification.permission !== 'default') return Promise.resolve(Notification.permission)
  return Notification.requestPermission()
}

/** Shows a system notification, but only when the page isn't visible. */
export function notifyIfHidden(title: string, body: string, { error = false } = {}) {
  if (!supported() || Notification.permission !== 'granted' || !document.hidden) return
  const n = new Notification(title, {
    body,
    icon: `${import.meta.env.BASE_URL}favicon.svg`,
    tag: error ? 'converter-error' : 'converter-done', // replaces an older one instead of stacking
  })
  n.onclick = () => {
    window.focus()
    n.close()
  }
}
