/**
 * Lot 33 : les lignes datées rangées par jour (heure de Paris), pour lire un
 * journal sans relire la date à chaque ligne. L'ordre reçu est gardé. Pur.
 */
const DAY_KEY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' })
const DAY_LABEL = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
})
const DAY_LABEL_YEAR = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

export interface DayGroup<T> {
  day: string
  label: string
  items: T[]
}

/** « Aujourd’hui », « Hier », « lundi 28 décembre », « 3 mars 2025 » (autre année). */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const date = new Date(iso)
  const day = DAY_KEY.format(date)
  const today = DAY_KEY.format(now)
  if (day === today) return 'Aujourd’hui'
  // La veille se lit sur le calendrier : un jour de changement d'heure n'a pas 24 h.
  const eve = new Date(`${today}T12:00:00Z`)
  eve.setUTCDate(eve.getUTCDate() - 1)
  if (day === eve.toISOString().slice(0, 10)) return 'Hier'
  return day.slice(0, 4) === today.slice(0, 4)
    ? DAY_LABEL.format(date)
    : DAY_LABEL_YEAR.format(date)
}

export function groupByDay<T extends { createdAt: string }>(
  items: readonly T[],
  now: Date = new Date()
): DayGroup<T>[] {
  const groups = new Map<string, DayGroup<T>>()
  for (const item of items) {
    const day = DAY_KEY.format(new Date(item.createdAt))
    const group = groups.get(day)
    if (group) group.items.push(item)
    else
      groups.set(day, {
        day,
        label: dayLabel(item.createdAt, now),
        items: [item],
      })
  }
  return [...groups.values()]
}
