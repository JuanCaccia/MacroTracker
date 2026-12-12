<script setup lang="ts">
const emit = defineEmits<{
  detected: [barcode: string]
}>()

const videoRef = ref<HTMLVideoElement | null>(null)
const manualCode = ref('')
const cameraActive = ref(false)
const cameraError = ref<string | null>(null)
const detectorSupported = ref(false)

let stream: MediaStream | null = null
let scanTimer: ReturnType<typeof setInterval> | null = null

interface BarcodeDetectorInstance {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>
}

type BarcodeDetectorConstructor = new (options?: {
  formats?: string[]
}) => BarcodeDetectorInstance

function getBarcodeDetectorCtor(): BarcodeDetectorConstructor | null {
  if (!import.meta.client) return null
  const candidate = (window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor })
    .BarcodeDetector
  return typeof candidate === 'function' ? candidate : null
}

function stopCamera() {
  if (scanTimer) {
    clearInterval(scanTimer)
    scanTimer = null
  }
  if (stream) {
    for (const track of stream.getTracks()) {
      track.stop()
    }
    stream = null
  }
  if (videoRef.value) {
    videoRef.value.srcObject = null
  }
  cameraActive.value = false
}

async function startCamera() {
  cameraError.value = null
  const Ctor = getBarcodeDetectorCtor()
  if (!Ctor) {
    cameraError.value =
      'Este navegador no soporta escaneo nativo con cámara. Ingresá el código manualmente abajo.'
    return
  }

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false
    })

    if (!videoRef.value) {
      stopCamera()
      return
    }

    videoRef.value.srcObject = stream
    await videoRef.value.play()
    cameraActive.value = true

    const detector = new Ctor({
      formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128']
    })

    scanTimer = setInterval(async () => {
      if (!videoRef.value || videoRef.value.readyState < 2) return
      try {
        const codes = await detector.detect(videoRef.value)
        const raw = codes[0]?.rawValue?.replace(/[\s-]/g, '')
        if (raw && /^[0-9]{8,14}$/.test(raw)) {
          stopCamera()
          emit('detected', raw)
        }
      } catch {
        // Ignore single frame detection failures while camera focuses
      }
    }, 350)
  } catch (error) {
    stopCamera()
    cameraError.value =
      error instanceof Error
        ? `No se pudo abrir la cámara: ${error.message}`
        : 'No se pudo acceder a la cámara.'
  }
}

function submitManual() {
  const cleaned = manualCode.value.replace(/[\s-]/g, '')
  if (!/^[0-9]{8,14}$/.test(cleaned)) {
    cameraError.value = 'Ingresá un código de barras válido de 8 a 14 dígitos (ej. 779...).'
    return
  }
  cameraError.value = null
  stopCamera()
  emit('detected', cleaned)
}

onMounted(() => {
  detectorSupported.value = getBarcodeDetectorCtor() !== null
})

onBeforeUnmount(() => {
  stopCamera()
})
</script>

<template>
  <div class="flex flex-col gap-4">
    <div class="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950">
      <div v-show="cameraActive" class="relative aspect-video w-full bg-black">
        <video
          ref="videoRef"
          playsinline
          muted
          class="h-full w-full object-cover"
        />
        <div
          class="pointer-events-none absolute inset-6 rounded-lg border border-emerald-400/70"
        />
      </div>

      <div v-if="!cameraActive" class="flex flex-col items-center gap-3 px-4 py-7 text-center">
        <svg
          class="h-8 w-8 text-zinc-500"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
        >
          <path stroke-linecap="round" d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2" />
          <path stroke-linecap="round" d="M8 8v8M11 8v8M14 8v8M16 8v8" />
        </svg>
        <p class="max-w-xs text-xs text-zinc-400">
          Escaneá productos envasados (incluye códigos de Argentina <span class="tabular-nums text-zinc-200">779...</span>) para buscarlos y cachearlos automáticamente.
        </p>
        <button
          v-if="detectorSupported"
          type="button"
          class="min-h-10 rounded-lg bg-emerald-500 px-4 text-sm font-medium text-zinc-950 transition hover:bg-emerald-400"
          @click="startCamera"
        >
          Activar cámara
        </button>
      </div>

      <div v-else class="flex justify-end border-t border-zinc-800 px-3 py-2">
        <button
          type="button"
          class="rounded-md px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
          @click="stopCamera"
        >
          Detener cámara
        </button>
      </div>
    </div>

    <p v-if="cameraError" class="text-xs text-amber-300">
      {{ cameraError }}
    </p>

    <form class="flex gap-2" @submit.prevent="submitManual">
      <input
        v-model="manualCode"
        type="text"
        inputmode="numeric"
        placeholder="Código manual (ej. 7790742351109)"
        class="min-h-11 flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm tabular-nums text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
      >
      <button
        type="submit"
        class="min-h-11 rounded-lg border border-zinc-700 bg-zinc-800 px-4 text-sm font-medium text-zinc-100 transition hover:bg-zinc-700"
      >
        Buscar
      </button>
    </form>
  </div>
</template>
