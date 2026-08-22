/**
 * Tutor feature API — seed a published page activity a student can open,
 * and turn org AI on so the Tutor button can render.
 */
import { req } from '../../core/client'
import type { Org } from '../../core/client'
import { API_URL } from '../../core/instance'

export { login, getOrg } from '../../core/client'
export type { Org } from '../../core/client'

export interface SeededLesson {
  org: Org
  courseId: number
  courseUuid: string
  chapterId: number
  activityId: number
  activityUuid: string
}

async function createCourse(token: string, orgId: number, name: string): Promise<any> {
  const fd = new FormData()
  fd.set('name', name)
  fd.set('description', 'Seeded by tutor E2E')
  fd.set('public', 'true')
  fd.set('about', 'Seeded by tutor E2E')
  fd.set('learnings', '[]')
  fd.set('tags', '')
  const res = await fetch(`${API_URL}/courses/?org_id=${orgId}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: fd,
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`createCourse -> ${res.status}: ${text}`)
  return JSON.parse(text)
}

export async function enableOrgAI(token: string, orgId: number): Promise<void> {
  await req('PUT', `/orgs/${orgId}/config/ai?ai_enabled=true`, token)
}

export async function seedPublishedLesson(
  adminToken: string,
  org: Org,
  courseName: string,
  activityName: string,
): Promise<SeededLesson> {
  await enableOrgAI(adminToken, org.id)

  const course = await createCourse(adminToken, org.id, courseName)
  const chapter = await req<any>('POST', '/chapters/', adminToken, {
    name: 'Chapter 1',
    description: '',
    org_id: org.id,
    course_id: course.id,
  })
  const activity = await req<any>(
    'POST',
    `/activities/?coursechapter_id=${chapter.id}&org_id=${org.id}`,
    adminToken,
    {
      name: activityName,
      activity_type: 'TYPE_DYNAMIC',
      activity_sub_type: 'SUBTYPE_DYNAMIC_PAGE',
      chapter_id: chapter.id,
      published: true,
      content: {},
    },
  )
  await req('PUT', `/courses/${course.course_uuid}`, adminToken, {
    public: true,
    published: true,
  }).catch(() => {
    /* publish shape varies; published activity is what the student needs */
  })

  return {
    org,
    courseId: course.id,
    courseUuid: course.course_uuid,
    chapterId: chapter.id,
    activityId: activity.id,
    activityUuid: activity.activity_uuid,
  }
}
