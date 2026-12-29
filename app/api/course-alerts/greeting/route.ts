export const runtime = "nodejs";

import { getCanvasStudentSession } from "@/lib/canvas/session";
import { getStudentDisplayName } from "@/lib/canvas/home-embed-messages";

export async function GET(request: Request) {
  const session = getCanvasStudentSession(request);

  if (session?.name) {
    return Response.json({
      studentName: getStudentDisplayName(session.name),
      source: "session",
    });
  }

  return Response.json({
    studentName: "Student",
    source: "default",
  });
}
