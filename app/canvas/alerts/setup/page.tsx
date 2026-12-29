import type { Metadata } from "next";
import { CourseAlertsSetupForm } from "@/components/canvas/CourseAlertsSetupForm";
import "../../course-alerts.css";

export const metadata: Metadata = {
  title: "Course Alert Setup",
  description: "Turn on student alerts for your Canvas course.",
};

type Props = {
  searchParams: Promise<{
    course?: string;
    courseId?: string;
    mode?: string;
  }>;
};

export default async function CourseAlertsSetupPage({ searchParams }: Props) {
  const params = await searchParams;
  const courseId = (params.course || params.courseId || "").trim();
  return (
    <main className="course-alerts-page course-alerts-page-setup">
      <CourseAlertsSetupForm courseId={courseId} importMode={params.mode === "import"} />
    </main>
  );
}
