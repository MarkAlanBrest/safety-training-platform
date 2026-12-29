export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { buildCourseScopedAlerts } from "@/lib/canvas/course-alerts-feed";
import { createStudentCanvasClient, getCanvasStudentSession } from "@/lib/canvas/session";
import { DEFAULT_COURSE_ALERT_CONFIG } from "@/lib/course-alerts/config";

/** Everything here comes live from Canvas: no database. */
export async function GET(request: Request) {
  const session = getCanvasStudentSession(request);
  if (!session) {
    return NextResponse.json({ error: "Open this tool from Canvas." }, { status: 401 });
  }

  const url = new URL(request.url);
  const canvasCourseId =
    url.searchParams.get("courseId")?.trim() ||
    url.searchParams.get("course")?.trim() ||
    session.courseId?.trim() ||
    "";

  if (!canvasCourseId) {
    return NextResponse.json({ error: "Course id is required." }, { status: 400 });
  }
  if (session.courseId && canvasCourseId !== session.courseId) {
    return NextResponse.json({ error: "The course did not match this Canvas launch." }, { status: 403 });
  }

  const summary = await (async () => {
    try {
      const client = createStudentCanvasClient(session);
      const user = await client.getUser();
      return await buildCourseScopedAlerts(client, user, canvasCourseId, DEFAULT_COURSE_ALERT_CONFIG);
    } catch {
      return { user: null, alerts: [], fetchedAt: new Date().toISOString() };
    }
  })();

  return NextResponse.json({
    courseId: canvasCourseId,
    courseName: session.courseName,
    studentName: session.name,
    bannerMessage: null,
    alerts: summary.alerts,
    teacherMessages: [],
    fetchedAt: summary.fetchedAt,
  });
}
