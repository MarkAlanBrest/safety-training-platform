import type { createCanvasClient } from "@/lib/canvas/client";
import type { CanvasAlert, CanvasAlertItem, CanvasEnrollment, CanvasUser } from "@/lib/canvas/types";
import type { CourseAlertConfigInput } from "@/lib/course-alerts/config";
import { getStudentDisplayName } from "@/lib/canvas/home-embed-messages";
import {
  DEFAULT_ALERT_MESSAGES,
  formatAssignmentList,
  renderAlertIntro,
  renderAlertTemplate,
} from "@/lib/course-alerts/messages";

type CanvasClient = ReturnType<typeof createCanvasClient>;

const ANNOUNCEMENT_DAYS = 7;

function hoursUntil(dateString: string | null | undefined) {
  if (!dateString) return null;
  const due = new Date(dateString).getTime();
  if (Number.isNaN(due)) return null;
  return (due - Date.now()) / (1000 * 60 * 60);
}

function isWithinMissingWindow(dueAt: string | null, missingWorkDays: number) {
  if (!dueAt) return true;
  const due = new Date(dueAt).getTime();
  if (Number.isNaN(due)) return true;
  const cutoff = Date.now() - missingWorkDays * 24 * 60 * 60 * 1000;
  return due >= cutoff;
}

function findEnrollment(enrollments: CanvasEnrollment[], courseId: number) {
  return enrollments.find((enrollment) => enrollment.course_id === courseId) || null;
}

function daysSince(dateString: string | null | undefined) {
  if (!dateString) return null;
  const time = new Date(dateString).getTime();
  if (Number.isNaN(time)) return null;
  return (Date.now() - time) / (1000 * 60 * 60 * 24);
}

function assignmentUrl(
  client: CanvasClient,
  courseId: number,
  assignment: { id: number; html_url?: string | null },
) {
  return assignment.html_url || `${client.baseUrl}/courses/${courseId}/assignments/${assignment.id}`;
}

function assignmentPercent(score: number, pointsPossible: number | null | undefined) {
  if (!pointsPossible || pointsPossible <= 0) return score === 0 ? 0 : null;
  return (score / pointsPossible) * 100;
}

export async function buildCourseScopedAlerts(
  client: CanvasClient,
  user: CanvasUser,
  canvasCourseId: string,
  config: CourseAlertConfigInput,
) {
  const courseId = Number(canvasCourseId);
  if (!Number.isFinite(courseId)) {
    return { user, alerts: [] as CanvasAlert[], fetchedAt: new Date().toISOString() };
  }

  const studentName = getStudentDisplayName(user.short_name || user.name);
  const announcementsSince = new Date(Date.now() - ANNOUNCEMENT_DAYS * 24 * 60 * 60 * 1000);
  const [enrollments, missing, assignments, teachers, announcements] = await Promise.all([
    client.getStudentEnrollments(),
    client.getMissingSubmissions().catch(() => []),
    client.getCourseAssignments(courseId).catch(() => []),
    client.getCourseTeachers(courseId).catch(() => []),
    client.getRecentAnnouncements(courseId, announcementsSince).catch(() => []),
  ]);

  const enrollment = findEnrollment(enrollments, courseId);
  const courseName = enrollment?.course?.name || `Course ${courseId}`;
  const teacherName =
    formatAssignmentList(
      teachers.map((teacher) => teacher.display_name || teacher.short_name || teacher.name).filter(Boolean),
    ) || "your instructor";
  const alerts: CanvasAlert[] = [];
  const templateVarsBase = {
    name: studentName,
    teacher: teacherName,
    instructor: teacherName,
    days: config.missingWorkDays,
    threshold: config.lowGradeThreshold,
    score: "",
    assignments: "",
  };

  // "Your teacher sent a message": recent Canvas announcements in this course.
  if (announcements.length) {
    const recent = announcements.slice(0, 3);
    alerts.push({
      id: `announcement-${courseId}-${recent[0].id}`,
      severity: "warning",
      title: "New message from your teacher",
      message:
        recent.length === 1
          ? `${studentName}, ${teacherName} posted an announcement:`
          : `${studentName}, ${teacherName} posted ${recent.length} announcements:`,
      courseName,
      courseId,
      dueAt: null,
      link: `${client.baseUrl}/courses/${courseId}/announcements`,
      kind: "announcement",
      items: recent.map((announcement) => ({
        name: announcement.title || "Announcement",
        url: announcement.html_url || `${client.baseUrl}/courses/${courseId}/discussion_topics/${announcement.id}`,
      })),
    });
  }

  const lowGradeAssignmentIds = new Set<number>();
  if (config.showAssignmentLowGrades) {
    const lowItems: CanvasAlertItem[] = [];
    for (const assignment of assignments) {
      if (assignment.published === false) continue;
      const submission = assignment.submission;
      if (!submission || submission.excused) continue;
      if (submission.score === null || submission.score === undefined) continue;

      const percent = assignmentPercent(submission.score, assignment.points_possible);
      const isZero = submission.score === 0;
      const isLowPercent = percent !== null && percent < config.assignmentLowGradePercent;
      if (!isZero && !isLowPercent) continue;

      lowGradeAssignmentIds.add(assignment.id);
      lowItems.push({
        name: assignment.name,
        url: assignmentUrl(client, courseId, assignment),
      });
    }

    if (lowItems.length) {
      const names = lowItems.map((item) => item.name);
      alerts.push({
        id: `assignment-low-${courseId}`,
        severity: "critical",
        title: "Low assignment grades",
        message: renderAlertIntro(
          config.assignmentLowGradeMessage,
          DEFAULT_ALERT_MESSAGES.assignmentLowGrade,
          { ...templateVarsBase, assignments: formatAssignmentList(names) },
        ),
        courseName,
        courseId,
        dueAt: null,
        link: `${client.baseUrl}/courses/${courseId}/grades`,
        kind: "assignment_low_grade",
        items: lowItems,
      });
    }
  }

  if (config.showMissing) {
    const missingItems: CanvasAlertItem[] = [];
    for (const assignment of missing) {
      if (assignment.course_id !== courseId) continue;
      if (lowGradeAssignmentIds.has(assignment.id)) continue;
      if (!isWithinMissingWindow(assignment.due_at, config.missingWorkDays)) continue;
      missingItems.push({
        name: assignment.name,
        url: assignmentUrl(client, courseId, assignment),
      });
    }

    if (missingItems.length) {
      const names = missingItems.map((item) => item.name);
      alerts.push({
        id: `missing-${courseId}`,
        severity: "critical",
        title: "Missing assignments",
        message: renderAlertIntro(config.missingMessage, DEFAULT_ALERT_MESSAGES.missing, {
          ...templateVarsBase,
          days: config.missingWorkDays,
          assignments: formatAssignmentList(names),
        }),
        courseName,
        courseId,
        dueAt: null,
        link: `${client.baseUrl}/courses/${courseId}/grades`,
        kind: "missing",
        items: missingItems,
      });
    }
  }

  if (config.showDueSoon) {
    const dueSoonItems: CanvasAlertItem[] = [];
    for (const assignment of assignments) {
      if (assignment.published === false) continue;
      const hours = hoursUntil(assignment.due_at);
      if (hours === null || hours < 0 || hours > config.dueSoonHours) continue;
      const submission = assignment.submission;
      if (submission?.submitted_at || submission?.workflow_state === "submitted") continue;
      if (lowGradeAssignmentIds.has(assignment.id)) continue;
      dueSoonItems.push({
        name: assignment.name,
        url: assignmentUrl(client, courseId, assignment),
      });
    }

    if (dueSoonItems.length) {
      const names = dueSoonItems.map((item) => item.name);
      alerts.push({
        id: `due-soon-${courseId}`,
        severity: "warning",
        title: "Assignments due soon",
        message: renderAlertIntro(config.dueSoonMessage, DEFAULT_ALERT_MESSAGES.dueSoon, {
          ...templateVarsBase,
          hours: config.dueSoonHours,
          days: config.dueSoonHours,
          assignments: formatAssignmentList(names),
        }),
        courseName,
        courseId,
        dueAt: null,
        link: `${client.baseUrl}/courses/${courseId}`,
        kind: "due_soon",
        items: dueSoonItems,
      });
    }
  }

  // A student with nothing graded yet has no real grade. Canvas's final_score counts
  // ungraded work as 0, so only trust current_score and require at least one graded item.
  const hasGradedWork = assignments.some(
    (assignment) =>
      assignment.submission &&
      !assignment.submission.excused &&
      assignment.submission.score !== null &&
      assignment.submission.score !== undefined,
  );

  if (config.showLowGrades && enrollment && hasGradedWork) {
    const score =
      enrollment.grades?.current_score ??
      enrollment.computed_current_score ??
      null;

    if (score !== null && score < config.lowGradeThreshold) {
      const grade = enrollment.grades?.current_grade || enrollment.grades?.final_grade || null;
      alerts.push({
        id: `grade-${courseId}`,
        severity: score < 60 ? "critical" : "warning",
        title: "Overall grade",
        message: renderAlertTemplate(
          config.overallLowGradeMessage,
          DEFAULT_ALERT_MESSAGES.overallLowGrade,
          {
            ...templateVarsBase,
            threshold: config.lowGradeThreshold,
            score: score.toFixed(1),
          },
        ),
        courseName,
        courseId,
        dueAt: null,
        link: `${client.baseUrl}/courses/${courseId}/grades`,
        kind: "low_grade",
        score,
        grade,
        items: [
          {
            name: "View grades",
            url: `${client.baseUrl}/courses/${courseId}/grades`,
          },
        ],
      });
    }
  }

  if (config.showLoginInactivity) {
    const lastActivity = enrollment?.last_activity_at || user.last_login || null;
    const inactiveDays = daysSince(lastActivity);
    if (inactiveDays !== null && inactiveDays >= config.loginInactivityDays) {
      alerts.push({
        id: `login-${courseId}`,
        severity: "warning",
        title: "Login reminder",
        message: renderAlertTemplate(
          config.loginInactivityMessage,
          DEFAULT_ALERT_MESSAGES.loginInactivity,
          {
            ...templateVarsBase,
            days: config.loginInactivityDays,
          },
        ),
        courseName,
        courseId,
        dueAt: null,
        link: `${client.baseUrl}/courses/${courseId}`,
        kind: "login",
      });
    }
  }

  return {
    user,
    alerts,
    fetchedAt: new Date().toISOString(),
  };
}
