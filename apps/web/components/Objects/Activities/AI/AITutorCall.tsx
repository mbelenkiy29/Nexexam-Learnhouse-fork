'use client'

/**
 * Zoom-style 1:1 AI tutor meeting.
 *
 * Recording is intentionally unsupported: no MediaRecorder, no record control,
 * and no cloud capture of camera/mic. Speech is live-only (STT + ephemeral TTS).
 */

import {
  sendActivityAIChatMessageStream,
  speakTutorReply,
  startActivityAIChatSessionStream,
  StreamCallbacks,
} from '@services/ai/ai'
import { zClass } from '@/lib/z-index'
import UserAvatar from '@components/Objects/UserAvatar'
import {
  LayoutGrid,
  MessageSquare,
  Mic,
  MicOff,
  Monitor,
  PhoneOff,
  Video,
  VideoOff,
} from 'lucide-react'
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

function formatElapsed(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

function AITutorCall({ activity, accessToken, onClose }: AITutorCallProps) {
  const { t, i18n } = useTranslation()
  const [phase, setPhase] = useState<'lobby' | 'in-call'>('lobby')
  const [view, setView] = useState<'speaker' | 'gallery'>('speaker')
  const [messages, setMessages] = useState<TutorMessage[]>([])
  const [streamingContent, setStreamingContent] = useState('')
  const [inputValue, setInputValue] = useState('')
  const [showChat, setShowChat] = useState(false)
  const [micMuted, setMicMuted] = useState(true)
  const [isListening, setIsListening] = useState(false)
  const [isThinking, setIsThinking] = useState(false)
  const [isSpeaking, setIsSpeaking] = useState(false)
  const [cameraOn, setCameraOn] = useState(true)
  const [cameraError, setCameraError] = useState('')
  const [statusError, setStatusError] = useState('')
  const [micSupported, setMicSupported] = useState(true)
  const [interimTranscript, setInterimTranscript] = useState('')
  const [elapsed, setElapsed] = useState(0)

  const lobbyVideoRef = useRef<HTMLVideoElement>(null)
  const selfVideoRef = useRef<HTMLVideoElement>(null)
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

  const attachStream = useCallback((node: HTMLVideoElement | null) => {
    if (node && streamRef.current) node.srcObject = streamRef.current
  }, [])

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
    if (lobbyVideoRef.current) lobbyVideoRef.current.srcObject = null
    if (selfVideoRef.current) selfVideoRef.current.srcObject = null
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
      attachStream(lobbyVideoRef.current)
      attachStream(selfVideoRef.current)
      setCameraError('')
      setCameraOn(true)
    } catch {
      setCameraError(t('ai.tutor_camera_denied'))
      setCameraOn(false)
    }
  }, [attachStream, t])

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
      setShowChat(true)
      setStatusError(t('ai.tutor_mic_unavailable'))
      return
    }
    stopRecognition()
    const recognition = new Ctor()
    recognition.lang = i18n.language || 'en-US'
    recognition.interimResults = true
    recognition.continuous = true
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
    setMicMuted((muted) => {
      const nextMuted = !muted
      if (nextMuted) stopRecognition()
      else if (phase === 'in-call') startListening()
      return nextMuted
    })
  }, [phase, startListening, stopRecognition])

  const toggleCamera = useCallback(async () => {
    if (cameraOn) {
      stopCamera()
      setCameraOn(false)
      return
    }
    await startCamera()
  }, [cameraOn, startCamera, stopCamera])

  const handleLeave = useCallback(() => {
    stopRecognition()
    stopSpeechPlayback()
    stopCamera()
    onClose()
  }, [onClose, stopCamera, stopRecognition, stopSpeechPlayback])

  const handleJoin = useCallback(() => {
    setPhase('in-call')
    setMessages([{ sender: 'ai', message: t('ai.tutor_greeting') }])
    if (!micMuted) startListening()
  }, [micMuted, startListening, t])

  useEffect(() => {
    if (!getSpeechRecognitionCtor()) {
      setMicSupported(false)
    }
    void startCamera()
    return () => {
      stopRecognition()
      stopSpeechPlayback()
      stopCamera()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (phase !== 'in-call') return
    const timer = window.setInterval(() => setElapsed((value) => value + 1), 1000)
    return () => window.clearInterval(timer)
  }, [phase])

  useEffect(() => {
    attachStream(lobbyVideoRef.current)
    attachStream(selfVideoRef.current)
  }, [attachStream, cameraOn, phase, view])

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, streamingContent, interimTranscript])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') handleLeave()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [handleLeave])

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

  const selfPreview = cameraOn ? (
    <video
      ref={phase === 'lobby' ? lobbyVideoRef : selfVideoRef}
      data-testid={phase === 'lobby' ? 'tutor-lobby-preview' : 'tutor-self-video'}
      autoPlay
      muted
      playsInline
      className="h-full w-full object-cover scale-x-[-1]"
    />
  ) : (
    <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-neutral-900 text-white/50">
      <UserAvatar use_with_session width={56} rounded="rounded-full" />
      <span className="text-[11px]">{cameraError || t('ai.tutor_you')}</span>
    </div>
  )

  const overlay = (
    <div
      className={`fixed inset-0 ${zClass.CRITICAL} flex bg-[#1a1a1a] text-white`}
      role="dialog"
      aria-modal="true"
      aria-label={t('ai.tutor_title')}
      data-testid={phase === 'lobby' ? 'tutor-lobby' : 'tutor-call'}
    >
      {phase === 'lobby' ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-6 px-6">
          <div className="text-center">
            <p className="text-2xl font-semibold">{t('ai.tutor_title')}</p>
            <p className="mt-1 text-sm text-white/55">{activityName}</p>
            <p className="mt-2 text-xs text-white/40">{t('ai.tutor_lobby_hint')}</p>
          </div>
          <div className="relative h-64 w-full max-w-xl overflow-hidden rounded-2xl bg-black ring-1 ring-white/10">
            {selfPreview}
            {micMuted && (
              <span
                data-testid="tutor-muted-badge"
                className="absolute bottom-3 start-3 rounded bg-black/70 px-2 py-1 text-[11px] font-medium"
              >
                {t('ai.tutor_you_are_muted')}
              </span>
            )}
          </div>
          <p data-testid="tutor-no-recording" className="text-xs text-white/45">
            {t('ai.tutor_no_recording')}
          </p>
          <div className="flex items-center gap-3">
            <ControlButton
              testId="tutor-lobby-mute"
              label={micMuted ? t('ai.tutor_unmute') : t('ai.tutor_mute')}
              onClick={toggleMic}
            >
              {micMuted ? <MicOff size={20} /> : <Mic size={20} />}
            </ControlButton>
            <ControlButton
              testId="tutor-lobby-video"
              label={cameraOn ? t('ai.tutor_camera_off') : t('ai.tutor_camera_on')}
              onClick={() => void toggleCamera()}
            >
              {cameraOn ? <Video size={20} /> : <VideoOff size={20} />}
            </ControlButton>
            <button
              type="button"
              data-testid="tutor-lobby-join"
              onClick={handleJoin}
              className="rounded-full bg-[#0e71eb] px-8 py-3 text-sm font-semibold text-white hover:bg-[#0c63ce]"
            >
              {t('ai.tutor_joining')}
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex min-h-0 flex-1 flex-col">
            <header className="flex items-center justify-between gap-3 px-5 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{t('ai.tutor_title')}</p>
                <p className="truncate text-xs text-white/45">{activityName}</p>
              </div>
              <div className="flex items-center gap-3 text-xs text-white/60">
                <span data-testid="tutor-timer">{formatElapsed(elapsed)}</span>
                <span data-testid="tutor-participant-count">2 {t('ai.tutor_participants')}</span>
                <span data-testid="tutor-no-recording" className="rounded bg-white/10 px-2 py-0.5 text-[11px] text-white/70">
                  {t('ai.tutor_no_recording')}
                </span>
              </div>
            </header>

            <div
              className={`relative min-h-0 flex-1 px-3 pb-3 ${
                view === 'gallery' ? 'grid grid-cols-1 gap-3 md:grid-cols-2' : ''
              }`}
              data-testid={view === 'gallery' ? 'tutor-gallery' : 'tutor-speaker'}
            >
              <div
                data-testid="tutor-remote-tile"
                className={`relative overflow-hidden rounded-xl bg-linear-to-br from-slate-900 via-indigo-950 to-slate-950 ring-1 ring-white/10 ${
                  view === 'speaker' ? 'h-full' : 'min-h-56'
                } ${isSpeaking ? 'ring-2 ring-[#0e71eb]' : ''}`}
              >
                <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
                  <div className="relative">
                    {(isSpeaking || isThinking) && (
                      <span className="absolute inset-0 -m-3 animate-ping rounded-full bg-[#0e71eb]/25" />
                    )}
                    <div className="relative rounded-full bg-white/10 p-2 ring-2 ring-white/20">
                      <UserAvatar predefined_avatar="ai" width={88} rounded="rounded-full" />
                    </div>
                  </div>
                  <p className="text-lg font-semibold">{t('ai.tutor_title')}</p>
                  <p className="text-sm text-white/55">{tutorStatus}</p>
                  {latestCaption && (
                    <p className="max-w-xl text-sm leading-relaxed text-white/80">{latestCaption}</p>
                  )}
                </div>
                <span className="absolute bottom-3 start-3 rounded bg-black/55 px-2 py-0.5 text-[11px] font-medium">
                  {t('ai.tutor_title')}
                </span>
              </div>

              <div
                data-testid="tutor-self-tile"
                className={
                  view === 'speaker'
                    ? 'absolute bottom-6 end-6 h-36 w-52 overflow-hidden rounded-xl bg-black ring-1 ring-white/20 shadow-xl'
                    : 'relative min-h-56 overflow-hidden rounded-xl bg-black ring-1 ring-white/10'
                }
              >
                {selfPreview}
                <span className="absolute bottom-2 start-2 rounded bg-black/55 px-1.5 py-0.5 text-[10px] font-medium">
                  {t('ai.tutor_you')}
                  {micMuted ? ` · ${t('ai.tutor_muted')}` : ''}
                </span>
              </div>
            </div>

            <div className="px-4 pb-4">
              {statusError && (
                <p className="mb-2 text-center text-xs text-rose-300">{statusError}</p>
              )}
              {interimTranscript && (
                <p className="mb-2 text-center text-xs text-sky-200">{interimTranscript}</p>
              )}
              {micMuted && (
                <p className="mb-2 text-center text-xs text-white/45">{t('ai.tutor_you_are_muted')}</p>
              )}
              <div className="flex items-center justify-center gap-3">
                <ControlButton
                  testId="tutor-mute"
                  label={micMuted ? t('ai.tutor_unmute') : t('ai.tutor_mute')}
                  disabled={!micSupported && !micMuted}
                  onClick={toggleMic}
                >
                  {micMuted ? <MicOff size={20} /> : <Mic size={20} />}
                </ControlButton>
                <ControlButton
                  testId="tutor-video"
                  label={cameraOn ? t('ai.tutor_camera_off') : t('ai.tutor_camera_on')}
                  onClick={() => void toggleCamera()}
                >
                  {cameraOn ? <Video size={20} /> : <VideoOff size={20} />}
                </ControlButton>
                <ControlButton
                  testId="tutor-view"
                  label={view === 'gallery' ? t('ai.tutor_speaker') : t('ai.tutor_gallery')}
                  active={view === 'gallery'}
                  onClick={() => setView((current) => (current === 'gallery' ? 'speaker' : 'gallery'))}
                >
                  {view === 'gallery' ? <Monitor size={20} /> : <LayoutGrid size={20} />}
                </ControlButton>
                <ControlButton
                  testId="tutor-chat"
                  label={t('ai.tutor_chat')}
                  active={showChat}
                  onClick={() => setShowChat((open) => !open)}
                >
                  <MessageSquare size={20} />
                </ControlButton>
                <button
                  type="button"
                  data-testid="tutor-leave"
                  onClick={handleLeave}
                  className="flex h-14 min-w-14 items-center justify-center rounded-full bg-[#de382b] px-4 text-white shadow-lg hover:bg-[#c42e23]"
                  aria-label={t('ai.tutor_leave')}
                >
                  <PhoneOff size={20} />
                </button>
              </div>
            </div>
          </div>

          {showChat && (
            <aside
              data-testid="tutor-chat-panel"
              className="flex w-80 shrink-0 flex-col border-s border-white/10 bg-[#141414]"
            >
              <div className="px-4 py-4 text-xs font-semibold uppercase tracking-wide text-white/40">
                {t('ai.tutor_chat')}
              </div>
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-3">
                {messages.map((item, index) => (
                  <div key={`${item.sender}-${index}`} className="text-sm">
                    <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-white/35">
                      {item.sender === 'ai' ? t('ai.tutor_title') : t('ai.tutor_you')}
                    </p>
                    <p className="leading-relaxed text-white/85">{item.message}</p>
                  </div>
                ))}
                {streamingContent && (
                  <div className="text-sm text-sky-100/90">{streamingContent}</div>
                )}
                <div ref={transcriptEndRef} />
              </div>
              <form
                className="flex gap-2 border-t border-white/10 p-3"
                onSubmit={(event) => {
                  event.preventDefault()
                  void sendMessage(inputValue)
                }}
              >
                <input
                  data-testid="tutor-chat-input"
                  value={inputValue}
                  disabled={isBusy}
                  onChange={(event) => setInputValue(event.target.value)}
                  placeholder={t('ai.tutor_placeholder')}
                  className="flex-1 rounded-md bg-white/10 px-3 py-2 text-sm outline-hidden ring-1 ring-white/10 placeholder:text-white/30 disabled:opacity-40"
                />
                <button
                  type="submit"
                  data-testid="tutor-chat-send"
                  disabled={isBusy || !inputValue.trim()}
                  className="rounded-md bg-[#0e71eb] px-3 py-2 text-xs font-semibold disabled:opacity-40"
                >
                  {t('ai.tutor_send')}
                </button>
              </form>
            </aside>
          )}
        </>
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
  testId,
}: {
  children: React.ReactNode
  onClick: () => void
  active?: boolean
  disabled?: boolean
  label: string
  testId: string
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={`flex h-12 w-12 items-center justify-center rounded-full transition disabled:opacity-40 ${
        active ? 'bg-white text-neutral-950' : 'bg-[#3d3d3d] text-white hover:bg-[#4a4a4a]'
      }`}
    >
      {children}
    </button>
  )
}

export default AITutorCall
