import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HttpClient } from "../../src/http/HttpClient.js";
import { SdkConfig } from "../../src/config/SdkConfig.js";
import { NotificationSettingsResource } from "../../src/resources/notificationSettings.js";
import { SuqoConfigError } from "../../src/errors/SuqoError.js";

const URL_ = "https://test-be.suqo.ai/api/v1/configurations/notifications/";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function settings(account: string | null = "usr_Ab12Cd34Ef56Gh78"): NotificationSettingsResource {
  const config = new SdkConfig({ apiKey: "su_test_key_abc123", ...(account ? { account } : {}) });
  return new NotificationSettingsResource(new HttpClient(config, { sleep: async () => {} }));
}

function lastCall(): { url: string; init: RequestInit } {
  const calls = vi.mocked(fetch).mock.calls;
  const [url, init] = calls[calls.length - 1]!;
  return { url: url as string, init: init as RequestInit };
}

const wire = { buyer_email_notifications_enabled: true, buyer_sms_notifications_enabled: false };

describe("NotificationSettingsResource", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("retrieve() GETs /configurations/notifications/ with the Suqo-Account header", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(wire));
    await settings().retrieve();
    expect(lastCall().url).toBe(URL_);
    expect((lastCall().init.headers as Record<string, string>)["Suqo-Account"]).toBe(
      "usr_Ab12Cd34Ef56Gh78",
    );
  });

  it("retrieve() maps the switches to camelCase", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(wire));
    await expect(settings().retrieve()).resolves.toEqual({
      buyerEmailNotificationsEnabled: true,
      buyerSmsNotificationsEnabled: false,
    });
  });

  it("update() PATCHes only the given switch, snake_case", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(wire));
    await settings().update({ buyerSmsNotificationsEnabled: false });
    expect(lastCall().init.method).toBe("PATCH");
    expect(JSON.parse(lastCall().init.body as string)).toEqual({
      buyer_sms_notifications_enabled: false,
    });
  });

  it("update() resolves the full settings", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(wire));
    await expect(settings().update({ buyerSmsNotificationsEnabled: false })).resolves.toEqual({
      buyerEmailNotificationsEnabled: true,
      buyerSmsNotificationsEnabled: false,
    });
  });

  it.each([
    ["retrieve", (s: NotificationSettingsResource) => s.retrieve()],
    [
      "update",
      (s: NotificationSettingsResource) => s.update({ buyerEmailNotificationsEnabled: false }),
    ],
  ] as const)(
    "%s() without an account throws SuqoConfigError before any request",
    async (_name, call) => {
      await expect(call(settings(null))).rejects.toBeInstanceOf(SuqoConfigError);
      expect(fetch).not.toHaveBeenCalled();
    },
  );
});
