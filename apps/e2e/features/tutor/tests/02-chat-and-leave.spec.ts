/**
 * In-meeting chat (Zoom-style side panel) without depending on a live LLM.
 */
import { test, expect } from '../../../core/fixtures'
import { setupTutorLesson, TutorScenario } from '../scenario'
import { TutorCallPage } from '../pages/call'
import { STUDENT_STATE } from '../../../core/sharedAuth'

test.use({ storageState: STUDENT_STATE, video: 'off' })

let s: TutorScenario

test.beforeAll(async () => {
  s = await setupTutorLesson('chat')
})

test('student can send an in-meeting chat message and then leave', async ({ page }) => {
  const tutor = new TutorCallPage(page)
  await tutor.mockTutorReplies()
  await tutor.openActivity(s.bareCourseUuid, s.bareActivityUuid)

  if (!(await tutor.tutorButtonVisible())) {
    test.skip(true, 'AI Tutor is not available on this instance image yet')
  }

  await tutor.openLobby()
  await tutor.join()

  await tutor.sendChat('What is photosynthesis?')

  await expect(page.getByTestId('tutor-chat-panel')).toContainText('What is photosynthesis?')
  await expect(page.getByTestId('tutor-chat-panel')).toContainText('Hello from your tutor.', {
    timeout: 15_000,
  })

  await tutor.leave()
  await expect(page.getByTestId('tutor-open')).toBeVisible()
})
