import * as api from './api'
import { ADMIN_EMAIL, ADMIN_PASSWORD } from '../../core/instance'

export interface TutorScenario {
  adminToken: string
  org: api.Org
  seeded: api.SeededLesson
  bareCourseUuid: string
  bareActivityUuid: string
}

let cachedAdminToken: string | null = null

async function adminToken(): Promise<string> {
  if (!cachedAdminToken) {
    cachedAdminToken = await api.login(ADMIN_EMAIL, ADMIN_PASSWORD)
  }
  return cachedAdminToken
}

export async function setupTutorLesson(label: string): Promise<TutorScenario> {
  const token = await adminToken()
  const org = await api.getOrg()
  const seeded = await api.seedPublishedLesson(
    token,
    org,
    `E2E Tutor ${label}`,
    'Photosynthesis',
  )
  return {
    adminToken: token,
    org,
    seeded,
    bareCourseUuid: seeded.courseUuid.replace(/^course_/, ''),
    bareActivityUuid: seeded.activityUuid.replace(/^activity_/, ''),
  }
}
