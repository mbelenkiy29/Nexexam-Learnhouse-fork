'use client'

import {
  sendActivityAIChatMessageStream,
  speakTutorReply,
  startActivityAIChatSessionStream,
  StreamCallbacks,
} from '@services/ai/ai'
import { zClass } from '@/lib/z-index'
import UserAvatar from '@components/Objects/UserAvatar'
import {
  Keyboard,
  Mic,
  MicOff,
  PhoneOff,
  Video,
  VideoOff,
  Captions,
} from 'lucide-react'
import Image from 'next/image'
import learnhouseAI_icon from 'public/learnhouse_ai_simple.png'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'

type TutorMessage = {
  sender: 'ai' | 'user'
  message: string
}

type AITutorCallProps = {
  activity: any
  accessToken: string
  onClose: () => void
}

type SpeechRecognitionLike = {
  lang: string
  interimResults: boolean
  continuous: boolean
  onresult: ((event: any) => void) | null
  onerror: ((event: any) => void) | null
  onend: (() => void) | null
  start: () => void
  abort: () => void
  stop: () => void
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null
  const win = window as any
  return win.SpeechRecognition || win.webkitSpeechRecognition || null
}

function AITutorCall({ activity, accessToken, onClose }: AITutorCallProps) {
  const { t, i18n } = useTranslation()
  const [messages, setMessages] = useState<TutorMessage[]>([
    { sender: 'ai', message: t('ai.tutor_greeting') },
  ])
  const [streamingContent, setStreamingContent] = useState('')
  const [inputValue, setInputValue] = useState('')
  const [showKeyboard, setShowKeyboard] = useState(false)
  const [showTranscript, setShowTranscript] = useState(true)
  const [isListening, setIsListening] = useState(false)
  const [isThinking, setIsThinking] = useState(false)
  const [isSpeaking, setIsSpeaking] = useState(false)
  const [cameraOn, setCameraOn] = useState(true)
  const [cameraError, setCameraError] = useState('')
  const [statusError, setStatusError] = useState('')
  const [micSupported, setMicSupported] = useState(true)
  const [interimTranscript, setInterimTranscript] = useState('')

  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const audioUrlRef = useRef<string | null>(null)
  const assembledRef = useRef('')
  const chatUuidRef = useRef<string | null>(null)
  const busyRef = useRef(false)
  const transcriptEndRef = useRef<HTMLDivElement>(null)
  const sendMessageRef = useRef<(text: string) => Promise<void>>(async () => {})

  const activityUuid: string = activity?.activity_uuid || ''
  const activityName: string = activity?.name || ''
  const isBusy = isThinking || isSpeaking

  const stopSpeechPlayback = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause()
      audioRef.current.src = ''
      audioRef.current = null
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current)
      audioUrlRef.current = null
    }
    setIsSpeaking(false)
  }, [])

  const stopRecognition = useCallback(() => {
    const recognition = recognitionRef.current
    if (recognition) {
      recognition.onresult = null
      recognition.onerror = null
      recognition.onend = null
      try {
        recognition.abort()
      } catch {
        // already stopped
      }
      recognitionRef.current = null
    }
    setIsListening(false)
    setInterimTranscript('')
  }, [])

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
  }, [])

  const startCamera = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(t('ai.tutor_camera_denied'))
      setCameraOn(false)
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false,
      })
      streamRef.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
      }
      setCameraError('')
      setCameraOn(true)
    } catch {
      setCameraError(t('ai.tutor_camera_denied'))
      setCameraOn(false)
    }
  }, [t])

  const playSpeech = useCallback(
    async (text: string) => {
      stopSpeechPlayback()
      const spoken = text.trim()
      if (!spoken) return
      setIsSpeaking(true)
      try {
        const blob = await speakTutorReply(spoken, activityUuid, accessToken)
        if (!blob) {
          setIsSpeaking(false)
          return
        }
        const url = URL.createObjectURL(blob)
        audioUrlRef.current = url
        const audio = new Audio(url)
        audioRef.current = audio
        audio.onended = () => {
          stopSpeechPlayback()
        }
        audio.onerror = () => {
          stopSpeechPlayback()
        }
        await audio.play()
      } catch {
        // Captions stay visible; speech is optional.
        stopSpeechPlayback()
      }
    },
    [accessToken, activityUuid, stopSpeechPlayback]
  )

  const sendMessage = useCallback(
    async (raw: string) => {
      const message = raw.trim()
      if (!message || busyRef.current || !activityUuid) return
      busyRef.current = true
      stopRecognition()
      stopSpeechPlayback()
      setStatusError('')
      setInputValue('')
      setMessages((prev) => [...prev, { sender: 'user', message }])
      setIsThinking(true)
      assembledRef.current = ''
      setStreamingContent('')

      const callbacks: StreamCallbacks = {
        onStart: (data) => {
          chatUuidRef.current = data.aichat_uuid
        },
        onChunk: (chunk) => {
          assembledRef.current += chunk
          setStreamingContent(assembledRef.current)
        },
        onComplete: async () => {
          const reply = assembledRef.current.trim()
          setStreamingContent('')
          setIsThinking(false)
          if (reply) {
            setMessages((prev) => [...prev, { sender: 'ai', message: reply }])
            await playSpeech(reply)
          }
          busyRef.current = false
        },
        onError: (error) => {
          setIsThinking(false)
          setStreamingContent('')
          setStatusError(
            typeof error === 'string' && error.trim() ? error : t('ai.tutor_error')
          )
          busyRef.current = false
        },
      }

      if (chatUuidRef.current) {
        await sendActivityAIChatMessageStream(
          message,
          chatUuidRef.current,
          activityUuid,
          accessToken,
          callbacks,
          'tutor'
        )
      } else {
        await startActivityAIChatSessionStream(
          message,
          activityUuid,
          accessToken,
          callbacks,
          'tutor'
        )
      }
    },
    [accessToken, activityUuid, playSpeech, stopRecognition, stopSpeechPlayback, t]
  )

  sendMessageRef.current = sendMessage

  const startListening = useCallback(() => {
    if (busyRef.current) return
    const Ctor = getSpeechRecognitionCtor()
    if (!Ctor) {
      setMicSupported(false)
      setShowKeyboard(true)
      setStatusError(t('ai.tutor_mic_unavailable'))
      return
    }
    stopRecognition()
    const recognition = new Ctor()
    recognition.lang = i18n.language || 'en-US'
    recognition.interimResults = true
    recognition.continuous = false
    recognition.onresult = (event: any) => {
      let interim = ''
      let finalText = ''
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const piece = event.results[i][0]?.transcript || ''
        if (event.results[i].isFinal) finalText += piece
        else interim += piece
      }
      setInterimTranscript(interim)
      if (finalText.trim()) {
        setInterimTranscript('')
        void sendMessageRef.current(finalText)
      }
    }
    recognition.onerror = () => {
      setStatusError(t('ai.tutor_speech_failed'))
      setIsListening(false)
    }
    recognition.onend = () => {
      setIsListening(false)
      setInterimTranscript('')
    }
    recognitionRef.current = recognition
    try {
      recognition.start()
      setIsListening(true)
      setStatusError('')
    } catch {
      setStatusError(t('ai.tutor_speech_failed'))
      setIsListening(false)
    }
  }, [i18n.language, stopRecognition, t])

  const toggleMic = useCallback(() => {
    if (isListening) stopRecognition()
    else startListening()
  }, [isListening, startListening, stopRecognition])

  const toggleCamera = useCallback(async () => {
    if (cameraOn) {
      stopCamera()
      setCameraOn(false)
      return
    }
    await startCamera()
  }, [cameraOn, startCamera, stopCamera])

  const handleEndCall = useCallback(() => {
    stopRecognition()
    stopSpeechPlayback()
    stopCamera()
    onClose()
  }, [onClose, stopCamera, stopRecognition, stopSpeechPlayback])

  useEffect(() => {
    if (!getSpeechRecognitionCtor()) {
      setMicSupported(false)
      setShowKeyboard(true)
    }
    void startCamera()
    return () => {
      stopRecognition()
      stopSpeechPlayback()
      stopCamera()
    }
    // Mount/unmount only — startCamera is stable enough for first paint.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, streamingContent, interimTranscript])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') handleEndCall()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [handleEndCall])

  const tutorStatus = isListening
    ? t('ai.tutor_listening')
    : isThinking
      ? t('ai.tutor_thinking')
      : isSpeaking
        ? t('ai.tutor_speaking')
        : t('ai.tutor_start_hint')

  const latestCaption =
    streamingContent ||
    [...messages].reverse().find((item) => item.sender === 'ai')?.message ||
    ''

  const overlay = (
    <div
      className={`fixed inset-0 ${zClass.CRITICAL} flex bg-neutral-950 text-white`}
      role="dialog"
      aria-modal="true"
      aria-label={t('ai.tutor_title')}
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-3 px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <Image
              className="rounded-md outline outline-1 outline-white/20"
              width={28}
              src={learnhouseAI_icon}
              alt=""
            />
            <div className="min-w-0">
              <p className="text-sm font-semibold">{t('ai.tutor_title')}</p>
              <p className="truncate text-xs text-white/50">{activityName}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowTranscript((open) => !open)}
            className="hidden items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium hover:bg-white/15 sm:flex"
          >
            <Captions size={14} />
            {t('ai.tutor_transcript')}
          </button>
        </header>

        <div className="relative min-h-0 flex-1 px-4 pb-4">
          <div
            className={`flex h-full items-center justify-center overflow-hidden rounded-3xl bg-linear-to-br from-slate-900 via-indigo-950 to-cyan-950 ring-1 ring-white/10 ${
              isSpeaking ? 'shadow-[0_0_80px_rgba(56,189,248,0.25)]' : ''
            }`}
          >
            <div className="flex flex-col items-center gap-4 px-6 text-center">
              <div className="relative">
                {(isSpeaking || isThinking) && (
                  <span className="absolute inset-0 -m-3 animate-ping rounded-full bg-cyan-400/20" />
                )}
                <div className="relative rounded-full bg-white/10 p-2 ring-2 ring-cyan-300/40">
                  <UserAvatar predefined_avatar="ai" width={96} rounded="rounded-full" />
                </div>
              </div>
              <div>
                <p className="text-lg font-semibold">{t('ai.tutor_title')}</p>
                <p className="mt-1 text-sm text-white/60">{tutorStatus}</p>
              </div>
              {latestCaption && (
                <p className="max-w-xl text-sm leading-relaxed text-white/80">
                  {latestCaption}
                </p>
              )}
            </div>
          </div>

          <div className="absolute bottom-6 end-6 h-36 w-52 overflow-hidden rounded-2xl bg-black/60 ring-1 ring-white/20 shadow-xl">
            {cameraOn ? (
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                className="h-full w-full object-cover scale-x-[-1]"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-white/50">
                <UserAvatar use_with_session width={48} rounded="rounded-full" />
                <span className="text-[11px]">{cameraError || t('ai.tutor_you')}</span>
              </div>
            )}
            <span className="absolute bottom-2 start-2 rounded bg-black/50 px-1.5 py-0.5 text-[10px] font-medium">
              {t('ai.tutor_you')}
            </span>
          </div>
        </div>

        <div className="px-5 pb-5">
          {statusError && (
            <p className="mb-3 text-center text-xs text-rose-300">{statusError}</p>
          )}
          {interimTranscript && (
            <p className="mb-3 text-center text-xs text-cyan-200">{interimTranscript}</p>
          )}
          {showKeyboard && (
            <form
              className="mb-3 flex gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                void sendMessage(inputValue)
              }}
            >
              <input
                value={inputValue}
                disabled={isBusy}
                onChange={(event) => setInputValue(event.target.value)}
                placeholder={t('ai.tutor_placeholder')}
                className="flex-1 rounded-full bg-white/10 px-4 py-2 text-sm outline-hidden ring-1 ring-white/15 placeholder:text-white/30 disabled:opacity-40"
              />
              <button
                type="submit"
                disabled={isBusy || !inputValue.trim()}
                className="rounded-full bg-cyan-500 px-4 py-2 text-xs font-semibold text-neutral-950 disabled:opacity-40"
              >
                {t('ai.tutor')}
              </button>
            </form>
          )}
          <div className="flex items-center justify-center gap-3">
            <ControlButton
              label={isListening ? t('ai.tutor_unmute') : t('ai.tutor_mute')}
              active={isListening}
              disabled={!micSupported || isBusy}
              onClick={toggleMic}
            >
              {isListening ? <Mic size={20} /> : <MicOff size={20} />}
            </ControlButton>
            <ControlButton
              label={cameraOn ? t('ai.tutor_camera_off') : t('ai.tutor_camera_on')}
              onClick={() => void toggleCamera()}
            >
              {cameraOn ? <Video size={20} /> : <VideoOff size={20} />}
            </ControlButton>
            <ControlButton
              label={t('ai.tutor_keyboard')}
              active={showKeyboard}
              onClick={() => setShowKeyboard((open) => !open)}
            >
              <Keyboard size={20} />
            </ControlButton>
            <button
              type="button"
              onClick={handleEndCall}
              className="flex h-14 w-14 items-center justify-center rounded-full bg-rose-500 text-white shadow-lg transition hover:bg-rose-400"
              aria-label={t('ai.tutor_end')}
            >
              <PhoneOff size={20} />
            </button>
          </div>
        </div>
      </div>

      {showTranscript && (
        <aside className="hidden w-80 shrink-0 flex-col border-s border-white/10 bg-black/40 md:flex">
          <div className="px-4 py-4 text-xs font-semibold uppercase tracking-wide text-white/40">
            {t('ai.tutor_transcript')}
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-4">
            {messages.map((item, index) => (
              <div key={`${item.sender}-${index}`} className="text-sm">
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-white/35">
                  {item.sender === 'ai' ? t('ai.tutor_title') : t('ai.tutor_you')}
                </p>
                <p className="leading-relaxed text-white/85">{item.message}</p>
              </div>
            ))}
            {streamingContent && (
              <div className="text-sm text-cyan-100/90">{streamingContent}</div>
            )}
            <div ref={transcriptEndRef} />
          </div>
        </aside>
      )}
    </div>
  )

  if (typeof document === 'undefined') return null
  return createPortal(overlay, document.body)
}

function ControlButton({
  children,
  onClick,
  active,
  disabled,
  label,
}: {
  children: React.ReactNode
  onClick: () => void
  active?: boolean
  disabled?: boolean
  label: string
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={`flex h-12 w-12 items-center justify-center rounded-full transition disabled:opacity-40 ${
        active ? 'bg-cyan-500 text-neutral-950' : 'bg-white/10 text-white hover:bg-white/15'
      }`}
    >
      {children}
    </button>
  )
}

export default AITutorCall
