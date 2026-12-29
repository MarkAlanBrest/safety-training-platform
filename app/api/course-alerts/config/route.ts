export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { getCanvasStudentSession } from "@/lib/canvas/session";
import { embedStudentAlertsOnCourseHome } from "@/lib/canvas/course-home-embed-result";

/** Turns on the Home page alerts banner for one course. Nothing is stored: the banner lives in Canvas. */
export async function POST(request: Request) {
  try {
    const session = getCanvasStudentSession(request);
    if (!session) {
      return NextResponse.json({ error: "Open this setup page from Canvas." }, { status: 401 });
    }
    if (session.role !== "instructor") {
      return NextResponse.json({ error: "Only a course instructor can turn on alerts." }, { status: 403 });
    }

    const body = (await request.json().catch(() => ({}))) as { courseId?: string };
    const courseId = body.courseId?.trim() || session.courseId?.trim() || "";
    if (!courseId) {
      return NextResponse.json({ error: "Course id is required." }, { status: 400 });
    }
    if (session.courseId && courseId !== session.courseId) {
      return NextResponse.json({ error: "The course did not match this Canvas launch." }, { status: 403 });
    }

    const homeEmbed = await embedStudentAlertsOnCourseHome(courseId);
    return NextResponse.json({ homeEmbed });
  } catch (error) {
    console.error("Turning on course alerts failed", error);
    return NextResponse.json(
      { error: "Could not turn on alerts. Please try again or contact the site admin." },
      { status: 500 },
    );
  }
}
