"use client";

import { useState } from "react";

type Props = {
  courseId: string;
  importMode: boolean;
};

/**
 * Course Alerts has no settings to save: alerts come straight from Canvas
 * (missing work, low grades, and the teacher's announcements). The teacher
 * only turns the Home page banner on or off.
 */
export function CourseAlertsSetupForm({ courseId, importMode }: Props) {
  const [loading, setLoading] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function handleTurnOn(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setSuccess("");
    try {
      const response = await fetch(importMode ? "/api/lti/deep-link/finish" : "/api/course-alerts/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ courseId }),
      });

      const contentType = response.headers.get("content-type") || "";
      if (response.ok && contentType.includes("text/html")) {
        const html = await response.text();
        document.open();
        document.write(html);
        document.close();
        return;
      }

      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not turn on alerts.");
      if (data.homeEmbed?.ok) {
        setSuccess(data.homeEmbed.note || "Alerts are on. Students in this class will see them on Home.");
      } else {
        throw new Error(data.homeEmbed?.reason || "Canvas Home could not be updated.");
      }
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Could not turn on alerts.");
    } finally {
      setLoading(false);
    }
  }

  async function handleRemoveEmbed() {
    setCleaning(true);
    setError("");
    setSuccess("");
    try {
      const response = await fetch("/api/course-alerts/remove-home-embed", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ courseId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not remove the Home page alerts.");
      setSuccess("Alerts were removed from this course's Home page.");
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : "Could not remove alerts.");
    } finally {
      setCleaning(false);
    }
  }

  if (!courseId) {
    return (
      <div className="course-alerts-shell">
        <h1>Student Alerts</h1>
        <p>Open this page from Canvas in the course you want to set up.</p>
      </div>
    );
  }

  return (
    <div className="course-alerts-shell course-alerts-setup">
      <h1>Student Alerts</h1>
      <p className="course-alerts-setup-lead">
        Turn this on and each student sees a banner at the top of this course&apos;s Home page with:
      </p>
      <ul className="course-alerts-setup-lead">
        <li>Your announcements from the last 7 days</li>
        <li>Missing assignments from the last 14 days</li>
        <li>Low assignment scores (below 60%) and an overall grade below 70%</li>
        <li>Assignments due in the next 6 hours</li>
        <li>A login reminder after 6 days without activity in the course</li>
      </ul>
      <p className="course-alerts-setup-lead">
        To send students a message, post a Canvas <strong>Announcement</strong> in this course. It
        shows in the banner automatically. Only this course changes.
      </p>

      <form className="course-alerts-setup-form" onSubmit={handleTurnOn}>
        {error ? <p className="course-alerts-error">{error}</p> : null}
        {success ? <p className="course-alerts-success">{success}</p> : null}

        <button type="submit" disabled={loading}>
          {loading ? "Turning on..." : importMode ? "Turn on and add to module" : "Turn on alerts for this course"}
        </button>

        <button
          type="button"
          className="course-alerts-remove-embed"
          disabled={cleaning}
          onClick={() => void handleRemoveEmbed()}
        >
          {cleaning ? "Removing..." : "Remove alerts from Home"}
        </button>
      </form>
    </div>
  );
}
