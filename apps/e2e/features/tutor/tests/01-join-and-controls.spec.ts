/**
 * Zoom-style join: lobby preview → Join → in-meeting mute/video/view/leave.
 * Video capture is disabled for this project (see playwright.config.ts).
 */
import { test, expect } from '../../../core/fixtures'
import { setupTutorLesson, TutorScenario } from '../scenario'
import { TutorCallPage } from '../pages/call'
import { STUDENT_STATE } from '../../../core/sharedAuth'

test.use({ storageState: STUDENT_STATE, video: 'off' })

let s: TutorScenario

test.beforeAll(async () => {
  s = await setupTutorLesson('join')
})

test('student joins a tutor meeting from the lobby and uses Zoom-style controls', async ({
  page,
}) => {
  const tutor = new TutorCallPage(page)
  await tutor.openActivity(s.bareCourseUuid, s.bareActivityUuid)

  if (!(await tutor.tutorButtonVisible())) {
    test.skip(true, 'AI Tutor is not available on this instance image yet')
  }

  await tutor.openLobby()
  await expect(page.getByTestId('tutor-no-recording')).toBeVisible()
  await expect(page.getByTestId('tutor-lobby-join')).toBeVisible()
  await expect(page.getByTestId('tutor-lobby-mute')).toBeVisible()
  await expect(page.getByTestId('tutor-lobby-video')).toBeVisible()
  await expect(page.getByTestId('tutor-muted-badge')).toBeVisible()

  await page.getByTestId('tutor-lobby-mute').click()
  await expect(page.getByTestId('tutor-muted-badge')).toHaveCount(0)
  await page.getByTestId('tutor-lobby-mute').click()
  await expect(page.getByTestId('tutor-muted-badge')).toBeVisible()

  await tutor.join()
  await expect(page.getByTestId('tutor-remote-tile')).toBeVisible()
  await expect(page.getByTestId('tutor-self-tile')).toBeVisible()
  await expect(page.getByTestId('tutor-mute')).toBeVisible()
  await expect(page.getByTestId('tutor-video')).toBeVisible()
  await expect(page.getByTestId('tutor-leave')).toBeVisible()
  await expect(page.getByTestId('tutor-participant-count')).toContainText('2')
  await expect(page.getByTestId('tutor-timer')).toHaveText(/\d{2}:\d{2}/)
  await expect(page.getByTestId('tutor-no-recording')).toBeVisible()
  await expect(page.getByTestId('tutor-chat-panel')).toHaveCount(0)

  await page.getByTestId('tutor-view').click()
  await expect(page.getByTestId('tutor-gallery')).toBeVisible()
  await page.getByTestId('tutor-view').click()
  await expect(page.getByTestId('tutor-speaker')).toBeVisible()

  await page.getByTestId('tutor-video').click()
  await page.getByTestId('tutor-mute').click()

  await tutor.leave()
  await expect(page.getByTestId('tutor-open')).toBeVisible()
})
