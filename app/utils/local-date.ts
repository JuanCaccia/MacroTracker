import { addDays, parseCalendarDateParts } from '../../domain/date'
import type { CalendarDate } from '../../domain/types'

/**
 * Returns today's pure calendar date (YYYY-MM-DD) in the user's local device timezone.
 * Never uses toISOString() so late-night Argentina (UTC-3) logs stay on the real local day.
 */
export function getLocalTodayDate(): CalendarDate {
  const now = new Date()
  const year = String(now.getFullYear()).padStart(4, '0')
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const WEEKDAY_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
const MONTH_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

export function formatCalendarDateLabel(date: CalendarDate, today: CalendarDate): string {
  if (date === today) return 'Hoy'
  if (date === addDays(today, -1)) return 'Ayer'
  if (date === addDays(today, 1)) return 'Mañana'

  const { year, month, day } = parseCalendarDateParts(date)
  const utcDate = new Date(Date.UTC(year, month - 1, day))
  const weekday = WEEKDAY_SHORT[utcDate.getUTCDay()] ?? ''
  const monthLabel = MONTH_SHORT[month - 1] ?? ''
  return `${weekday} ${day} ${monthLabel}`
}

export function formatShortDayMonth(date: CalendarDate): string {
  const { month, day } = parseCalendarDateParts(date)
  return `${day}/${String(month).padStart(2, '0')}`
}
