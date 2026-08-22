/**
 * Recording software is not allowed on tutor meetings: no Record control,
 * no MediaRecorder capture, and Playwright video is off.
 */
import { test, expect } from '../../../core/fixtures'
import { setupTutorLesson, TutorScenario } from '../scenario'
import { TutorCallPage } from '../pages/call'
import { STUDENT_STATE } from '../../../core/sharedAuth'

test.use({ storageState: STUDENT_STATE, video: 'off' })

let s: TutorScenario

test.beforeAll(async () => {
  s = await setupTutorLesson('norecord')
})

test('tutor meeting has no recording controls or MediaRecorder', async ({ page }, testInfo) => {
  expect(testInfo.project.use.video).toBe('off')

  const tutor = new TutorCallPage(page)
  await tutor.forbidRecordingSoftware()
  await tutor.openActivity(s.bareCourseUuid, s.bareActivityUuid)

  if (!(await tutor.tutorButtonVisible())) {
    test.skip(true, 'AI Tutor is not available on this instance image yet')
  }

  await tutor.openLobby()
  await expect(page.getByTestId('tutor-no-recording')).toBeVisible()
  await tutor.expectNoRecordControls()

  await tutor.join()
  await tutor.expectNoRecordControls()
  await expect(page.getByTestId('tutor-no-recording')).toBeVisible()
  await expect(page.getByText(/not recorded/i)).toBeVisible()

  const recorderUsed = await page.evaluate(() => {
    return Boolean((window as unknown as { __lhMediaRecorderUsed?: boolean }).__lhMediaRecorderUsed)
  })
  expect(recorderUsed).toBe(false)

  await tutor.leave()
})
