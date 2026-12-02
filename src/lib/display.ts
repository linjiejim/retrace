// Retrace's own display formats: compact ages for single-line rows, full commit times, check
// durations, short hashes and paths. Dates, file sizes and numbers come from the kit's `lib/format.ts`.

import { formatDate, formatTime } from "./format"
import { lang } from "./i18n"

/** "35 分钟" / "35m", "2 小时" / "2h", "3 天" / "3d" … — short, for single-line rows. */
export function relativeTime(unixSeconds: number, now = Date.now()): string {
  const zh = lang() === "zh"
  const minutes = Math.max(0, Math.round((now / 1000 - unixSeconds) / 60))
  if (minutes < 1) return zh ? "刚刚" : "now"
  if (minutes < 60) return zh ? `${minutes} 分钟` : `${minutes}m`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return zh ? `${hours} 小时` : `${hours}h`
  const days = Math.round(hours / 24)
  if (days < 30) return zh ? `${days} 天` : `${days}d`
  const months = Math.round(days / 30)
  if (months < 12) return zh ? `${months} 个月` : `${months}mo`
  const years = Math.round(days / 365)
  return zh ? `${years} 年` : `${years}y`
}

/**
 * "3 天前" / "3d ago", "刚刚" / "just now": how old something is (a branch's last commit, a PR's
 * last update), months and years included. The kit's `formatRelative` is for feeds: after
 * yesterday it switches to a date.
 */
export function ago(unixSeconds: number, now = Date.now()): string {
  const zh = lang() === "zh"
  if (now / 1000 - unixSeconds < 60) return zh ? "刚刚" : "just now"
  return zh ? `${relativeTime(unixSeconds, now)}前` : `${relativeTime(unixSeconds, now)} ago`
}

/**
 * When a commit was made (or a PR event happened), in full: 「11月4日 09:12」 this year,
 * 「2025年11月4日 09:12」 / "Nov 4, 2025 09:12" before. The kit's `formatDate` drops the time for
 * other years; in a Git tool the time of a commit is data, so it stays.
 */
export function dateTime(unixSeconds: number, now = new Date()): string {
  const d = new Date(unixSeconds * 1000)
  if (d.getFullYear() === now.getFullYear()) return formatDate(d, { time: true, now })
  return `${formatDate(d, { now })} ${formatTime(d)}`
}

/** How long a check ran: "38s", "1m 38s", "1h 2m" (Chinese: "38 秒", "1 分 38 秒", "1 小时 2 分"). */
export function duration(seconds: number): string {
  const zh = lang() === "zh"
  const s = Math.max(0, Math.round(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (h) return zh ? `${h} 小时 ${m} 分` : `${h}h ${m}m`
  if (m) return zh ? `${m} 分 ${sec} 秒` : `${m}m ${sec}s`
  return zh ? `${sec} 秒` : `${sec}s`
}

export const shortHash = (hash: string) => hash.slice(0, 7)

/** "~/Code/foo" for paths under the home folder. */
export function tildify(path: string): string {
  const m = /^\/Users\/[^/]+(\/.*)?$/.exec(path)
  return m ? `~${m[1] ?? ""}` : path
}
