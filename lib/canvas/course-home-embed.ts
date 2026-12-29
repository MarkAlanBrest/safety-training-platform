import { getAppOrigin, getConfiguredLtiClientId, getLtiConfig } from "@/lib/canvas/config";
import { createCanvasAdminClient } from "@/lib/canvas/admin-client";
import {
  HOME_EMBED_BANNER_HEIGHT_PX,
  HOME_EMBED_VERSION,
} from "@/lib/canvas/home-embed-constants";

const EMBED_MARKER = 'data-student-alerts-embed="true"';

function escapeHtmlAttribute(value: string) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}

export function buildFrontPageEmbedHtml(canvasCourseId: string) {
  const { launchUrl } = getLtiConfig();
  const homeLaunchUrl = new URL(launchUrl);
  homeLaunchUrl.searchParams.set("placement", "home_embed");
  const retrieveParams = new URLSearchParams({
    borderless: "true",
    display: "borderless",
    placement: "course_navigation",
    url: homeLaunchUrl.toString(),
  });
  const embedUrl = `/courses/${encodeURIComponent(canvasCourseId)}/external_tools/retrieve?${retrieveParams.toString()}`;
  const height = HOME_EMBED_BANNER_HEIGHT_PX;

  return (
    `<div ${EMBED_MARKER} data-student-alerts-version="${HOME_EMBED_VERSION}" ` +
    `style="background:#fff;margin:0;padding:0;line-height:0;font-size:0;border:0;">` +
    `<iframe src="${escapeHtmlAttribute(embedUrl)}" ` +
    `width="100%" height="${height}" ` +
    `style="width:100%;height:${height}px;min-height:${height}px;border:0;outline:0;` +
    `box-shadow:none;display:block;overflow:hidden;background:#fff;" ` +
    `title="Alerts" loading="eager" scrolling="no" referrerpolicy="no-referrer"></iframe>` +
    `</div>`
  );
}

export async function setupCourseHomeStudentAlerts(canvasCourseId: string) {
  const client = createCanvasAdminClient();
  const access = await client.getCourseAccess(canvasCourseId);
  if (!access.ok) {
    return {
      ok: false as const,
      reason: access.reason,
    };
  }

  const { frontPageUrl, alreadyEmbedded } = await client.prependEmbedToFrontPage(
    canvasCourseId,
    buildFrontPageEmbedHtml(canvasCourseId),
  );

  if (frontPageUrl && (!alreadyEmbedded || access.defaultView !== "wiki")) {
    await client.setCourseHomeToFrontPage(canvasCourseId, frontPageUrl);
  }

  return {
    ok: true as const,
    mode: "front_page_embed" as const,
    note: "Settings saved for this course only. Students in this class will see Alerts at the top of Home.",
  };
}

export async function refreshHomeEmbedIfStale(canvasCourseId: string) {
  try {
    const client = createCanvasAdminClient();
    const access = await client.getCourseAccess(canvasCourseId);
    if (!access.ok) return { refreshed: false as const };

    const status = await client.getFrontPageEmbedStatus(canvasCourseId);
    const hasAuthenticatedEmbed = Boolean(
      status.frontPageBody?.includes("/external_tools/retrieve"),
    );
    if (
      status.hasStudentAlertsEmbed &&
      status.embedVersion === HOME_EMBED_VERSION &&
      hasAuthenticatedEmbed
    ) {
      return { refreshed: false as const };
    }

    await setupCourseHomeStudentAlerts(canvasCourseId);
    return { refreshed: true as const };
  } catch {
    return { refreshed: false as const };
  }
}

export async function removeCourseHomeStudentAlerts(canvasCourseId: string) {
  const client = createCanvasAdminClient();
  const access = await client.getCourseAccess(canvasCourseId);
  if (!access.ok) {
    return { ok: false as const, reason: access.reason };
  }

  await client.removeEmbedFromFrontPage(canvasCourseId);
  return { ok: true as const };
}

export async function installStudentAlertsToolSchoolWide() {
  return ensureStudentAlertsLtiApp();
}

export async function ensureStudentAlertsLtiApp() {
  const client = createCanvasAdminClient();
  const existingRegistration = await client.findStudentAlertsRegistration().catch(() => null);
  const existingKeyId = existingRegistration?.developer_key_id ?? existingRegistration?.developer_keyId;
  let clientId = existingKeyId != null ? String(existingKeyId) : "";
  if (!clientId) {
    const existing = await client.findStudentAlertsDeveloperKey().catch(() => null);
    clientId = existing?.id ? String(existing.id) : "";
  }
  let created = false;
  const accountErrors: string[] = [];

  if (!clientId) {
    try {
      const createdKey = await client.createStudentAlertsDeveloperKey();
      clientId = createdKey.clientId;
      created = true;
    } catch (error) {
      accountErrors.push(
        error instanceof Error ? error.message : "Could not recreate the Student Alerts LTI key.",
      );
      return {
        ok: false as const,
        created: false,
        clientId: null,
        accounts: 0,
        courses: 0,
        installed: 0,
        failed: [] as Array<{ id: number; name?: string; reason: string }>,
        usedFallback: false,
        note: accountErrors[0] || "The Canvas LTI key is missing and could not be recreated.",
        accountErrors,
        inspect: await client.inspectStudentAlertsLtiKey().catch(() => null),
      };
    }
  }
  await client.ensureDeveloperKeyEnabled(clientId).catch((error) => {
    accountErrors.push(error instanceof Error ? error.message : "Could not turn the LTI key on.");
  });

  const toolOptions = {
    searchName: "Student Alerts",
    clientId,
    launchHost: new URL(getAppOrigin()).hostname,
  };

  let accounts = 0;
  try {
    const accountTool = await client.unlockAndInstallStudentAlertsApp(clientId);
    if (accountTool) accounts = 1;
    else accountErrors.push("Canvas did not install Student Alerts on the account.");
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not install on the Canvas account.";
    accountErrors.push(message);
    if (!created && /404|does not exist/i.test(message)) {
      try {
        const createdKey = await client.createStudentAlertsDeveloperKey();
        clientId = createdKey.clientId;
        created = true;
        await client.ensureDeveloperKeyEnabled(clientId).catch(() => null);
        const retried = await client.unlockAndInstallStudentAlertsApp(clientId);
        if (retried) {
          accounts = 1;
        }
      } catch (retryError) {
        accountErrors.push(
          retryError instanceof Error ? retryError.message : "Could not recreate the LTI key after install failed.",
        );
      }
    }
  }
  await client.removeDuplicateAccountStudentAlertsTools(toolOptions).catch(() => null);

  return {
    ok: accounts > 0,
    created,
    clientId,
    accounts,
    courses: 0,
    installed: accounts,
    failed: [] as Array<{ id: number; name?: string; reason: string }>,
    usedFallback: false,
    note:
      accounts > 0
        ? created
          ? `Recreated the Student Alerts LTI key (${clientId}) and installed the app on the Canvas account.`
          : "Student Alerts is installed once on the Canvas account. Teachers can open Set Student Alerts from course Home."
        : accountErrors[0] ||
          "Could not install Student Alerts on the Canvas account. Use a Canvas admin API token.",
    accountErrors,
    inspect: await client.inspectStudentAlertsLtiKey(clientId).catch(() => null),
  };
}

export async function diagnoseStudentAlertsTool(canvasCourseId: string) {
  const origin = getAppOrigin();
  const client = createCanvasAdminClient();
  const clientId = await client.resolveStudentAlertsClientId(getConfiguredLtiClientId());

  const definitions = await client
    .listLinkSelectionLaunchDefinitions(canvasCourseId)
    .catch(() => [] as Array<{ name?: string }>);
  const inModulePicker = definitions.some((item) => {
    const name = (item.name || "").toLowerCase();
    return name.includes("alert") || name.includes("student");
  });

  const accountTools = await client.listAccountExternalTools("self").catch(() => []);
  const courseTool = await client
    .findCourseExternalTool(canvasCourseId, {
      searchName: "Student Alerts",
      clientId,
      launchHost: origin ? new URL(origin).hostname : undefined,
    })
    .catch(() => null);

  return {
    clientId: clientId || null,
    targetLinkUri: origin ? `${origin}/api/lti/launch` : null,
    jsonUrl: origin ? `${origin}/canvas-lti-key.json` : null,
    inModulePicker,
    modulePickerTools: definitions.map((item) => item.name).filter(Boolean),
    courseHasTool: Boolean(courseTool),
    accountHasTool: accountTools.some((tool) => {
      const name = (tool.name || "").toLowerCase();
      return Boolean(clientId && tool.client_id === clientId) || name.includes("alert");
    }),
  };
}
