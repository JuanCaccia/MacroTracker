export interface ToastMessage {
  id: number
  text: string
  tone: 'success' | 'error' | 'info'
}

let nextToastId = 1

export function useToast() {
  const toasts = useState<ToastMessage[]>('macrotracker-toasts', () => [])

  function dismiss(id: number) {
    toasts.value = toasts.value.filter((item) => item.id !== id)
  }

  function show(text: string, tone: ToastMessage['tone'] = 'info', durationMs = 3200) {
    const id = nextToastId++
    toasts.value = [...toasts.value, { id, text, tone }]
    if (import.meta.client) {
      setTimeout(() => dismiss(id), durationMs)
    }
  }

  return {
    toasts,
    dismiss,
    success: (text: string) => show(text, 'success'),
    error: (text: string) => show(text, 'error', 4800),
    info: (text: string) => show(text, 'info')
  }
}
