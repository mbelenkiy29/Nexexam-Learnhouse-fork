'use client'

import { useLHSession } from '@components/Contexts/LHSessionContext'
import useGetAIFeatures from '../../../Hooks/useGetAIFeatures'
import { Video } from 'lucide-react'
import Image from 'next/image'
import learnhouseAI_icon from 'public/learnhouse_ai_simple.png'
import React, { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import AITutorCall from './AITutorCall'

type AITutorAskProps = {
  activity: any
}

function AITutorAsk({ activity }: AITutorAskProps) {
  const { t } = useTranslation()
  const isAIEnabled = useGetAIFeatures({ feature: 'activity_ask' })
  const [isAvailable, setIsAvailable] = React.useState(false)
  const [isCallOpen, setIsCallOpen] = React.useState(false)
  const session = useLHSession() as any
  const accessToken = session?.data?.tokens?.access_token

  useEffect(() => {
    if (isAIEnabled) setIsAvailable(true)
  }, [isAIEnabled])

  if (!isAvailable || !accessToken) return null

  return (
    <>
      <button
        type="button"
        data-testid="tutor-open"
        onClick={() => setIsCallOpen(true)}
        style={{
          background:
            'conic-gradient(from 210deg at 50% 50%, rgb(12, 74, 110) 8deg, rgba(20, 0, 52, 0.95) 90deg, rgba(56, 189, 248, 0.88) 260deg)',
        }}
        className="rounded-full px-5 drop-shadow-md flex items-center space-x-1.5 p-2.5 text-sm text-white hover:cursor-pointer transition delay-150 duration-300 ease-in-out hover:scale-105"
      >
        <i>
          <Image
            className="outline outline-1 outline-neutral-200/20 rounded-md"
            width={20}
            src={learnhouseAI_icon}
            alt=""
          />
        </i>
        <Video size={14} />
        <i className="not-italic text-xs font-bold">{t('ai.tutor')}</i>
      </button>
      {isCallOpen && (
        <AITutorCall
          activity={activity}
          accessToken={accessToken}
          onClose={() => setIsCallOpen(false)}
        />
      )}
    </>
  )
}

export default AITutorAsk
