import { Page, expect } from '@playwright/test'
import { BASE_URL } from '../../../core/instance'

/**
 * Page object for the Zoom-style AI tutor meeting.
 * Selectors are data-testid based so copy changes do not break the suite.
 */
export class TutorCallPage {
  constructor(private readonly page: Page) {}

  async openActivity(bareCourseUuid: string, bareActivityUuid: string): Promise<void> {
    await this.page.goto(`${BASE_URL}/course/${bareCourseUuid}/activity/${bareActivityUuid}`)
    await this.page.waitForLoadState('domcontentloaded')
  }

  async tutorButtonVisible(timeout = 12_000): Promise<boolean> {
    return this.page
      .getByTestId('tutor-open')
      .isVisible({ timeout })
      .catch(() => false)
  }

  async openLobby(): Promise<void> {
    await this.page.getByTestId('tutor-open').click()
    await expect(this.page.getByTestId('tutor-lobby')).toBeVisible()
  }

  async join(): Promise<void> {
    await this.page.getByTestId('tutor-lobby-join').click()
    await expect(this.page.getByTestId('tutor-call')).toBeVisible()
  }

  async leave(): Promise<void> {
    await this.page.getByTestId('tutor-leave').click()
    await expect(this.page.getByTestId('tutor-call')).toHaveCount(0)
  }

  async openChat(): Promise<void> {
    if (await this.page.getByTestId('tutor-chat-panel').isVisible().catch(() => false)) {
      return
    }
    await this.page.getByTestId('tutor-chat').click()
    await expect(this.page.getByTestId('tutor-chat-panel')).toBeVisible()
  }

  async sendChat(message: string): Promise<void> {
    await this.openChat()
    await this.page.getByTestId('tutor-chat-input').fill(message)
    await this.page.getByTestId('tutor-chat-send').click()
  }

  async expectNoRecordControls(): Promise<void> {
    await expect(this.page.getByRole('button', { name: /record/i })).toHaveCount(0)
    await expect(this.page.getByTestId('tutor-record')).toHaveCount(0)
  }

  /**
   * Block real LLM/TTS so the meeting UI can be driven without a provider
   * and without writing audio to disk.
   */
  async mockTutorReplies(): Promise<void> {
    const sse = [
      'data: {"type":"start","aichat_uuid":"aichat_e2e"}',
      '',
      'data: {"type":"chunk","content":"Hello from your tutor."}',
      '',
      'data: {"type":"done","aichat_uuid":"aichat_e2e","activity_uuid":"activity_e2e"}',
      '',
      '',
    ].join('\n')

    const fulfillStream = async (route: { fulfill: (opts: Record<string, unknown>) => Promise<void> }) => {
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: sse,
      })
    }

    await this.page.route('**/ai/stream/start/activity_chat_session', fulfillStream)
    await this.page.route('**/ai/stream/send/activity_chat_message', fulfillStream)
    await this.page.route('**/ai/tutor/speak', async (route) => {
      await route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({ detail: 'TTS disabled in e2e' }),
      })
    })
  }

  /** Flag any MediaRecorder construction before app JS runs. */
  async forbidRecordingSoftware(): Promise<void> {
    await this.page.addInitScript(() => {
      const Original = window.MediaRecorder
      ;(window as unknown as { __lhMediaRecorderUsed?: boolean }).__lhMediaRecorderUsed = false
      if (!Original) return
      window.MediaRecorder = class extends Original {
        constructor(...args: ConstructorParameters<typeof MediaRecorder>) {
          ;(window as unknown as { __lhMediaRecorderUsed?: boolean }).__lhMediaRecorderUsed = true
          super(...args)
        }
      } as typeof MediaRecorder
    })
  }
}
