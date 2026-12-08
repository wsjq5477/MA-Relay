const assert = require("node:assert/strict");
const { isDeepStrictEqual } = require("node:util");
const { expect } = require("../node_modules/@playwright/test");

async function checkAddMachineFocus(page, previewUrl, opener) {
  const origin = new URL(previewUrl).origin;
  const host = "focus-fixture.invalid";
  const username = "fixture-user";
  const secret = "__FIXTURE_SECRET__";
  const connectionId = "focus-fixture-draft";
  const draft = { host, port: 22, username, authKind: "password" };
  const challenge = {
    host, port: 22, challengeId: "focus-fixture-challenge",
    keyType: "ssh-ed25519",
    fingerprint: "SHA256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
  };
  const trustResult = { status: "awaiting_host_trust", trustChallenge: challenge };
  // This response represents an already verified host in the mock.
  const previewResult = { status: "ready", probe: {
    home: "/home/fixture-user", platform: "linux", arch: "x64",
    installNeeded: true, runtimeNeeded: true,
    installPath: "/home/fixture-user/.agentbridge", packageBytes: 1024,
  } };
  const pending = [];
  const unexpected = [];
  const pattern = "**/*";
  const mock = async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) {
      unexpected.push("Off-origin request");
      return route.abort();
    }
    if (url.pathname !== "/rpc" && request.method() === "GET") return route.fallback();
    if (url.pathname !== "/rpc" || request.method() !== "POST") {
      unexpected.push("Unexpected preview request");
      return route.abort();
    }
    const { method, params } = request.postDataJSON();
    if (method === "snapshot" || method === "preview.preferences") return route.fallback();

    const next = pending[0];
    if (!next || method !== next.method || !isDeepStrictEqual(params, next.params)) {
      unexpected.push(`Unexpected RPC or parameters for ${method}`);
      return route.abort();
    }
    pending.shift();
    return route.fulfill({ json: { ok: true, result: next.result } });
  };

  const dialog = page.getByRole("dialog", { name: "添加 Linux 机器", exact: true });
  const address = dialog.getByRole("textbox", { name: "服务器地址", exact: true });
  const password = dialog.getByLabel("SSH 登录密码", { exact: true });
  const close = dialog.getByRole("button", { name: "关闭机器接入", exact: true });
  const trustHeading = dialog.getByRole("heading", { name: "确认服务器身份", exact: true });
  const trust = dialog.getByRole("button", { name: "信任此主机并继续", exact: true });
  const previewHeading = dialog.getByRole("heading", { name: "SSH 登录成功", exact: true });

  function checkCalls() {
    assert.deepEqual(unexpected, []);
    assert.deepEqual(pending.map(step => step.method), []);
  }

  async function testConnection(result, heading) {
    await opener.press("Enter");
    await expect(address).toBeFocused();
    await address.fill(host);
    await dialog.getByRole("textbox", { name: "SSH 用户名", exact: true }).fill(username);
    await password.fill(secret);
    pending.push(
      { method: "machine.createSshDraft", params: draft, result: { connectionId } },
      { method: "credential.provide", params: { connectionId, secret, save: false }, result: {} },
      { method: "machine.testSsh", params: { connectionId }, result },
    );
    await dialog.getByRole("button", { name: "测试连接", exact: true }).press("Enter");
    await expect(heading).toBeFocused();
    await expect(heading).toHaveAttribute("tabindex", "-1");
    await expect(dialog.getByRole("button", { name: "测试连接", exact: true })).toHaveCount(0);
    checkCalls();
  }

  async function closeFromKeyboard(key) {
    pending.push({ method: "machine.disconnect", params: { connectionId }, result: {} });
    await page.keyboard.press(key);
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    checkCalls();
  }

  await page.route(pattern, mock);
  try {
    await testConnection(trustResult, trustHeading);
    await page.keyboard.press("Shift+Tab");
    await expect(close).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(trust).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(close).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("button", { name: "取消连接", exact: true })).toBeFocused();
    await closeFromKeyboard("Enter");

    await testConnection(previewResult, previewHeading);
    await page.keyboard.press("Tab");
    const cancelPreview = dialog.getByRole("button", { name: "取消", exact: true });
    await expect(cancelPreview).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("button", { name: "安装并连接", exact: true })).toBeFocused();
    checkCalls();
    await page.keyboard.press("Shift+Tab");
    await expect(cancelPreview).toBeFocused();
    await closeFromKeyboard("Enter");

    await testConnection(trustResult, trustHeading);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(trust).toBeFocused();
    checkCalls();
    pending.push(
      { method: "machine.trustHost", params: {
        connectionId, challengeId: challenge.challengeId, fingerprint: challenge.fingerprint,
      }, result: {} },
      { method: "machine.testSsh", params: { connectionId }, result: { status: "needs_credentials" } },
    );
    await page.keyboard.press("Enter");
    await expect(address).toBeFocused();
    await expect(dialog.getByRole("alert")).toHaveText("请输入登录凭据后重新测试连接。");
    await expect(password).toHaveValue("");
    checkCalls();
    await closeFromKeyboard("Escape");
  } finally {
    await page.unroute(pattern, mock);
  }
}

module.exports = { checkAddMachineFocus };
