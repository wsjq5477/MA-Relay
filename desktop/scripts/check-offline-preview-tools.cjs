const assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
const {expect}=require("../node_modules/@playwright/test");

async function settingsFixture(browser,url,run) {
 const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 const origin=new URL(url).origin, writes=[], errors=[];
 try{
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());if(u.origin!==origin){writes.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method}=req.postDataJSON();
   if(["snapshot","preview.preferences","graphPending","graphLayout","preview.settings","browser.status"].includes(method))return route.continue();
   writes.push(method);return route.abort();
  });
  await page.goto(url);
  await page.locator(".sidebar").getByRole("button",{name:"设置",exact:true}).press("Enter");
  await run(page);
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}

async function checkAcpBundlePeek(browser,url){
 await settingsFixture(browser,url,async page=>{
  const value={schemaVersion:1,kind:"agentbridge.acp-source",manifest:{schemaVersion:1,id:"fixture.acp",version:"1.2.3",adapter:"acp",name:"私有名字",description:"SECRET-DESCRIPTION"},
   files:{"adapter.cjs":"SECRET-EMBEDDED-SOURCE","launch.example.json":"SECRET-PATH","README.md":"private note","smoke.cjs":"private smoke"}};
  await page.getByText("预览 ACP 源码包",{exact:true}).press("Enter");
  const box=page.getByRole("region",{name:"ACP 源码包离线预览",exact:true});
  const picker=box.locator('input[aria-label="选择 ACP 源码包"]');
  const go=box.getByRole("button",{name:"预览源码包",exact:true});
  const view=async raw=>{await picker.setInputFiles({name:"SECRET-FILENAME.json",mimeType:"application/json",buffer:Buffer.from(raw)});await go.press("Enter");};
  const valid=JSON.stringify(value,null,2);
  const checklist = box.getByRole("list", {name:"源码包核对清单",exact:true});
  const items = checklist.getByRole("listitem");
  await view(valid);
  await expect(box).toContainText("仅显示包内声明，来源未验证");
  await expect(box).toContainText("fixture.acp");
  await expect(items).toHaveText([
    "adapter.cjs · 22 字节 · 核对适配器会启动什么程序、访问哪些资源。",
    "launch.example.json · 11 字节 · 核对启动命令、参数和环境变量，确认示例里没有真实凭据。",
    "README.md · 12 字节 · 核对依赖和使用说明是否适合你的环境。",
    "smoke.cjs · 13 字节 · 核对自检脚本会检查什么，以及是否会修改文件。",
  ]);
  await expect(box).not.toContainText(/SECRET-|私有名字|private note|private smoke/);
  await view(JSON.stringify({...value,files:{...value.files,"README.md":"中🙂","adapter.cjs":"","smoke.cjs":" \t\n"}},null,2));
  await expect(items).toHaveText([
    "adapter.cjs · 0 字节（缺少内容） · 请向提供方索取完整文件。",
    "launch.example.json · 11 字节 · 核对启动命令、参数和环境变量，确认示例里没有真实凭据。",
    "README.md · 7 字节 · 核对依赖和使用说明是否适合你的环境。",
    "smoke.cjs · 3 字节（缺少内容） · 请向提供方索取完整文件。",
  ]);
  await expect(box).not.toContainText("中🙂");
  await picker.setInputFiles([]);
  await expect(checklist).toHaveCount(0);
  await expect(go).toBeDisabled();
  const duplicate=valid.replace('"schemaVersion": 1,','"schemaVersion": 1,\n  "schemaVersion": 1,');
  await view(duplicate);await expect(box).toContainText("格式或文件清单");
  await expect(checklist).toHaveCount(0);
  await view(JSON.stringify({...value,files:{...value.files,"../unsafe.sh":"x"}},null,2));
  await expect(box).toContainText("格式或文件清单");
  const status = box.getByRole("group", {
    name: "选择 ACP 源码包", exact: true,
  }).getByRole("status");
  for (const [bundle, message] of [
    [{...value, schemaVersion: 2}, "源码包格式版本不受支持。请向提供方索取 schemaVersion 为 1 的 ACP 源码包。"],
    [{...value, manifest: {...value.manifest, schemaVersion: 3}}, "清单格式版本不受支持。请向提供方索取 manifest.schemaVersion 为 1 的 ACP 源码包。"],
    [{...value, manifest: {...value.manifest, adapter: "SECRET-ADAPTER"}}, "清单声明的适配器类型不受支持。请向提供方索取 ACP 源码包。"],
  ]) {
    await view(JSON.stringify(bundle, null, 2));
    await expect(status).toHaveText(message);
    await expect(checklist).toHaveCount(0);
    await expect(box).not.toContainText(/SECRET-|fixture\.acp/);
  }
  await view(valid);
  await expect(checklist).toHaveCount(1);
  const partner=box.locator('input[aria-label="选择对比 ACP 源码包"]');
  const compare=box.getByRole("button",{name:"预览对比包",exact:true});
  const difference=box.getByRole("status",{name:"文件内容比较",exact:true});
  const rollbackWarning = box.getByText("对比包声明的版本更低。若非有意回退，请重新选择对比包。", { exact: true });
  const first = box.getByRole("group", {name:"选择 ACP 源码包", exact:true});
  const second = box.getByRole("group", {name:"选择对比 ACP 源码包", exact:true});
  const revealFingerprint = slot => slot.getByRole("button", {name:"显示文件 SHA-256", exact:true});
  const fingerprint = slot => slot.getByRole("textbox", {name:"文件 SHA-256", exact:true});
  const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
  const chooseSecond = raw => partner.setInputFiles({
    name: "synthetic-second.json",
    mimeType: "application/json",
    buffer: Buffer.from(raw),
  });
  async function useSecond(bundle) {
    await chooseSecond(JSON.stringify(bundle, null, 2));
    await compare.press("Enter");
  }
  const fileRows = box.getByRole("list", {name:"文件内容核对",exact:true})
    .getByRole("listitem");
  const differencesOnly = box.getByRole("checkbox", {name:"仅显示差异",exact:true});
  const review = box.getByRole("combobox", {name:"待核对项",exact:true});
  const copy = box.getByRole("button", {name:"复制文件比较摘要",exact:true});
  const copied = box.getByText("已复制摘要。", {exact:true});
  const identityToggle = box.getByText("核对交付包", {exact:true});
  const identity = box.getByRole("list", {name:"交付包核对结果",exact:true});
  const labels = identity.getByRole("listitem");
  const rawSame = "所选包原始字节 SHA-256 一致";
  const rawDifferent = "所选包原始字节 SHA-256 不同";
  const rawUnknown = "所选包原始字节 SHA-256 比较未知";
  const sameVersion = "声明版本相同";
  const differentVersion = "声明版本不同";
  async function expectIdentity(raw, version) {
    await expect(identity).toBeHidden();
    await identityToggle.press("Enter");
    await expect(labels).toHaveText(await differencesOnly.isChecked() ? [raw, version] : [raw, version, "声明名称相同", "声明描述相同"]);
    assert.ok(await box.evaluate(element => element.scrollWidth <= element.clientWidth + 1));
  }
  const clipboardWrites = () => page.evaluate(() => window.acpComparisonCopies);
  const copiedSummaries = [];
  const allFilesMatch = "adapter.cjs match\nlaunch.example.json match\nREADME.md match\nsmoke.cjs match";
  const copyFooter = "仅比较所选包的原始字节、清单声明和文件内容。来源与安装状态须另行核验。";
  async function expectCopy(expected, key = "Enter") {
    assert.deepEqual(await clipboardWrites(), copiedSummaries);
    await copy.press(key);
    await expect(copied).toBeVisible();
    copiedSummaries.push(expected.includes("declared-name ") ? expected : expected.replace(/(declared-version [^\n]+\n)/, "$1declared-name match\ndeclared-description match\n"));
    assert.deepEqual(await clipboardWrites(), copiedSummaries);
  }
  await page.evaluate(() => {
    window.acpComparisonCopies = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async text => { window.acpComparisonCopies.push(text); } },
    });
  });
  await expect(differencesOnly).toHaveCount(0);
  await expect(copy).toHaveCount(0);
  await view(JSON.stringify({...value,manifest:{...value.manifest,description:undefined}}, null, 2));
  await useSecond({...value,manifest:{...value.manifest,name:"SECRET-CHANGED-DECLARATION",description:""}});
  await expect(difference).toHaveText("声明版本相同。声明名称不同。声明描述不同。四个声明文件的内容一致。");
  await expect(rollbackWarning).toHaveCount(0);
  await differencesOnly.press("Space");
  await expect(difference).toHaveText("声明名称不同。声明描述不同。");
  await identityToggle.press("Enter");
  await expect(labels).toHaveText([rawDifferent,sameVersion,"声明名称不同","声明描述不同"]);
  await expect(box).not.toContainText(/SECRET-|私有名字/);
  await expectCopy(["package-bytes differ","declared-version match","declared-name differ","declared-description differ",allFilesMatch,copyFooter].join("\n"));
  await differencesOnly.press("Space");
  await view(valid);
  const wrapped = Buffer.from(`\ufeff${valid.replace(/\n/g, "\r\n")}\r\n`, "utf8");
  const originalDigest = sha256(Buffer.from(valid, "utf8"));
  const wrappedDigest = sha256(wrapped);
  assert.notEqual(originalDigest, wrappedDigest);
  await chooseSecond(wrapped);
  await compare.press("Enter");
  await expect(difference).toHaveText("声明版本相同。四个声明文件的内容一致。");
  await expect(review.getByRole("option")).toHaveText(["交付包 · 原始字节 SHA-256 · 不同"]);
  await expectIdentity(rawDifferent, sameVersion);
  await expectCopy(`package-bytes differ\ndeclared-version match\n${allFilesMatch}\n${copyFooter}`);
  await expect(fingerprint(box)).toHaveCount(0);
  await revealFingerprint(first).press("Enter");
  await expect(fingerprint(first)).toHaveValue(originalDigest);
  await expect(fingerprint(first)).toHaveJSProperty("readOnly", true);
  await page.keyboard.press("Tab");
  await expect(fingerprint(first)).toBeFocused();
  assert.equal(await fingerprint(first).evaluate(input =>
    input.value.slice(input.selectionStart, input.selectionEnd),
  ), originalDigest);
  await expect(fingerprint(second)).toHaveCount(0);
  await revealFingerprint(second).press("Enter");
  await expect(fingerprint(second)).toHaveValue(wrappedDigest);
  await chooseSecond(duplicate);
  await expect(identityToggle).toHaveCount(0);
  await expect(fingerprint(second)).toHaveCount(0);
  await compare.press("Enter");
  await expect(second.getByRole("status")).toContainText("格式或文件清单");
  await expect(revealFingerprint(second)).toHaveCount(0);
  await expect(fingerprint(first)).toHaveValue(originalDigest);
  await useSecond({...value,files:{...value.files,"README.md":"other change","smoke.cjs":" \t\n"}});
  await expect(difference).toHaveText("声明版本相同。文件内容有差异：README.md、smoke.cjs。");
  await expectIdentity(rawDifferent, sameVersion);
  await expect(checklist).toHaveCount(2);
  await expect(fingerprint(second)).toHaveCount(0);
  await differencesOnly.press("Space");
  await expect(differencesOnly).toBeChecked();
  await expect(checklist).toHaveCount(0);
  await expect(revealFingerprint(box)).toHaveCount(0);
  await expect(fingerprint(box)).toHaveCount(0);
  await expect(box.getByText("fixture.acp", {exact:true})).toHaveCount(0);
  await expect(difference).toHaveText("文件内容有差异：README.md、smoke.cjs。");
  await expect(fileRows).toHaveText([
    "README.md · 内容有差异 · 原包 12 字节 → 对比包 12 字节",
    "smoke.cjs · 内容有差异 · 原包 13 字节 → 对比包 3 字节（缺少内容）",
  ]);
  await expect(box).not.toContainText(/other change|private note|private smoke|SECRET-|[a-z0-9]{64}/);
  await expectCopy([
    "package-bytes differ", "declared-version match",
    "adapter.cjs match", "launch.example.json match", "README.md differ", "smoke.cjs differ",
    copyFooter,
  ].join("\n"), "Space");

  await useSecond({...value,manifest:{...value.manifest,version:"1.2.4"}});
  await expect(difference).toHaveText("声明版本 1.2.3 → 1.2.4。");
  await expectIdentity(rawDifferent, differentVersion);
  await expect(copied).toHaveCount(0);
  await expect(fileRows).toHaveCount(0);
  await expectCopy(`package-bytes differ\ndeclared-version differ\n${allFilesMatch}\n${copyFooter}`);

  await review.selectOption("package:declared-version");
  const versionJump = box.getByRole("button", { name: "定位 交付包 · 声明版本 · 不同", exact: true });
  await versionJump.press("Enter");
  await expect(labels.filter({ hasText: differentVersion })).toBeFocused();
  await chooseSecond(JSON.stringify({ ...value, files: { ...value.files, "README.md": "other change" } }, null, 2));
  await expect(review).toHaveCount(0);
  await expect(versionJump).toHaveCount(0);
  await expect(compare).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(difference).toHaveText("文件内容有差异：README.md。");
  await expect(compare).toBeFocused();
  await expect(differencesOnly).toBeChecked();
  await expect(review).toHaveValue("package:bytes");
  assert.deepEqual(await review.evaluate(select => Array.from(select.options, option => option.value)),
    ["package:bytes", "file:README.md"]);
  await expect(box.locator('[id$="-package:declared-version"]')).toHaveCount(0);

  await go.focus();
  await chooseSecond(valid);
  await expect(go).toBeFocused();
  await compare.press("Enter");
  await expect(difference).toHaveText("声明版本、名称、描述和四个文件内容一致。");
  await expect(review).toHaveCount(0);
  await expectIdentity(rawSame, sameVersion);
  await expectCopy(`package-bytes match\ndeclared-version match\n${allFilesMatch}\n${copyFooter}`);
  await expect(fileRows).toHaveCount(0);
  await expect(checklist).toHaveCount(0);
  await differencesOnly.press("Space");
  await expect(checklist).toHaveCount(2);
  await expect(revealFingerprint(box)).toHaveCount(2);
  await expect(fingerprint(box)).toHaveCount(0);
  await expect(difference).toHaveText("声明版本相同。四个声明文件的内容一致。");
  await expect(rollbackWarning).toHaveCount(0);

  const withVersion = version => ({ ...value, manifest: { ...value.manifest, version } });
  for (const [before, after, warns] of [
    ["1.10.0", "1.9.0", true],
    ["1.9.0", "1.10.0", false],
    ["9007199254740993.0.0", "9007199254740992.0.0", true],
    ["2.0.0", "1.9.9-rc.1", false],
    ["2.0.0-rc.1", "1.9.9", false],
    ["2.0.0", "1.9.9", true],
  ]) {
    await view(JSON.stringify(withVersion(before), null, 2));
    await useSecond(withVersion(after));
    await expect(difference).toHaveText("声明版本不同。四个声明文件的内容一致。");
    if (warns) await expect(rollbackWarning).toBeVisible();
    else await expect(rollbackWarning).toHaveCount(0);
  }
  await differencesOnly.press("Space");
  await expect(difference).toHaveText("声明版本 2.0.0 → 1.9.9。");
  await expect(rollbackWarning).toBeVisible();
  await differencesOnly.press("Space");

  await first.getByRole("button", { name: "清空源码包", exact: true }).press("Enter");
  await expect(rollbackWarning).toHaveCount(0);
  await view(JSON.stringify(withVersion("2.0.0"), null, 2));
  await expect(rollbackWarning).toBeVisible();
  await second.getByRole("button", { name: "清空对比包", exact: true }).press("Enter");
  await expect(rollbackWarning).toHaveCount(0);

  await view(valid);
  await useSecond({ ...value, manifest: { ...value.manifest, id: "fixture.other", version: "1.2.2" } });
  await expect(difference).toContainText("插件标识不同");
  await expect(rollbackWarning).toHaveCount(0);
  await expect(fileRows).toHaveCount(0);
  await expect(differencesOnly).toHaveCount(0);
  await expect(review).toHaveCount(0);
  await expect(copy).toHaveCount(0);
  await box.getByRole("button",{name:"清空对比包",exact:true}).press("Enter");
  await expect(difference).toHaveCount(0);
  await expect(copy).toHaveCount(0);
  const pendingVersion = {
    ...value,
    manifest: { ...value.manifest, version: "1.2.4" },
  };
  const replacement = {
    ...value,
    manifest: { ...value.manifest, version: "1.2.5" },
    files: { ...value.files, "smoke.cjs": "replacement fixture text" },
  };
  const replacementSummary = "声明版本不同。文件内容有差异：smoke.cjs。";

  async function holdSecond() {
    await page.evaluate(() => {
      const subtle = crypto.subtle;
      const digest = subtle.digest.bind(subtle);
      const digests = [];
      let release;
      const gate = new Promise(resolve => { release = resolve; });

      subtle.digest = (algorithm, bytes) => {
        const result = digest(algorithm, bytes);
        if (algorithm !== "SHA-256") return result;

        const held = Promise.all([result, gate]).then(([hash]) => hash);
        digests.push(held);
        if (digests.length === 5) delete subtle.digest;
        return held;
      };
      window.acpComparisonGate = { digests, release };
    });
    await useSecond(withVersion("1.2.2"));
    await expect.poll(() => page.evaluate(
      () => window.acpComparisonGate.digests.length,
    )).toBe(5);
    await expect(second.getByRole("status")).toHaveText("正在读取源码包。");
    await expect(copy).toHaveCount(0);
    await expect(review).toHaveCount(0);
    await expect(identityToggle).toHaveCount(0);
  }

  const releaseSecond = () => page.evaluate(async () => {
    const { digests, release } = window.acpComparisonGate;
    release();
    await Promise.all(digests);
    await new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
    delete window.acpComparisonGate;
  });

  await holdSecond();
  await useSecond(replacement);
  await expect(difference).toHaveText(replacementSummary);
  await expectIdentity(rawDifferent, differentVersion);
  const replacementDigest = sha256(Buffer.from(JSON.stringify(replacement, null, 2), "utf8"));
  await expect(fingerprint(second)).toHaveCount(0);
  await revealFingerprint(second).press("Enter");
  await expect(fingerprint(second)).toHaveValue(replacementDigest);
  await releaseSecond();
  await expect(fingerprint(second)).toHaveValue(replacementDigest);
  await expect(difference).toHaveText(replacementSummary);
  await expect(rollbackWarning).toHaveCount(0);
  await expect(labels).toHaveText([rawDifferent, differentVersion, "声明名称相同", "声明描述相同"]);
  await expect(fileRows.last()).toHaveText(
    "smoke.cjs · 内容有差异 · 原包 13 字节 → 对比包 24 字节",
  );
  await expect(second.getByText("1.2.5", { exact: true })).toBeVisible();

  await holdSecond();
  await chooseSecond(JSON.stringify(replacement, null, 2));
  await expect(second.getByRole("status")).toHaveText("已选择源码包。");
  await releaseSecond();
  await expect(second.getByRole("status")).toHaveText("已选择源码包。");
  await expect(revealFingerprint(second)).toHaveCount(0);
  await expect(difference).toHaveCount(0);
  await expect(identityToggle).toHaveCount(0);
  await expect(compare).toBeEnabled();

  await holdSecond();
  const sidebar = page.locator(".sidebar");
  const settings = sidebar.getByRole("button", { name: "设置", exact: true });
  const otherView = sidebar.getByRole("button", {name:"接入配置",exact:true});

  await otherView.press("Enter");
  await expect(page.locator(
    'input[aria-label="选择对比 ACP 源码包"]',
  )).toHaveCount(0);
  await settings.press("Enter");
  await page.getByText("预览 ACP 源码包", { exact: true }).press("Enter");
  await view(valid);
  await useSecond(replacement);
  await expect(difference).toHaveText(replacementSummary);
  await releaseSecond();
  await expect(difference).toHaveText(replacementSummary);
  await expect(second.getByText("1.2.5", { exact: true })).toBeVisible();
  await revealFingerprint(second).press("Enter");
  await expect(fingerprint(second)).toHaveValue(replacementDigest);
  await page.evaluate(() => {
    const subtle = crypto.subtle;
    const digest = subtle.digest.bind(subtle);
    subtle.digest = (algorithm, bytes) => bytes instanceof ArrayBuffer
      ? Promise.reject(new Error("Raw digest unavailable")) : digest(algorithm, bytes);
  });
  await useSecond(value);
  await expect(difference).toHaveText("声明版本相同。四个声明文件的内容一致。");
  await expectIdentity(rawUnknown, sameVersion);
  await expectCopy(`package-bytes unknown\ndeclared-version match\n${allFilesMatch}\n${copyFooter}`);
  await page.evaluate(() => { delete crypto.subtle.digest; });

  await page.evaluate(entry => {
    const subtle = crypto.subtle;
    const digest = subtle.digest.bind(subtle);
    subtle.digest = (algorithm, bytes) =>
      bytes instanceof ArrayBuffer || new TextDecoder().decode(bytes) === entry
        ? Promise.reject(new Error("Fixture digest unavailable")) : digest(algorithm, bytes);
  }, JSON.stringify(value.files["launch.example.json"]));
  const incompleteFiles = { ...value.files, "smoke.cjs": "" };
  await view(JSON.stringify({ ...value, files: incompleteFiles }, null, 2));
  await useSecond({ ...pendingVersion, files: { ...incompleteFiles, "README.md": "PRIVATE-PARTIAL" } });
  await expect(difference).toHaveText(
    "声明版本不同。文件内容有差异：README.md。文件内容比较未知：launch.example.json。",
  );
  await expectIdentity(rawUnknown, differentVersion);
  const unknownRow = "launch.example.json · 比较未知 · 原包 11 字节 → 对比包 11 字节";
  const differentRow = "README.md · 内容有差异 · 原包 12 字节 → 对比包 15 字节";
  await expect(fileRows).toHaveText([
    "adapter.cjs · 内容一致 · 原包 22 字节 → 对比包 22 字节",
    unknownRow,
    differentRow,
    "smoke.cjs · 内容一致 · 原包 0 字节（缺少内容） → 对比包 0 字节（缺少内容）",
  ]);
  await differencesOnly.press("Space");
  await expect(fileRows).toHaveText([unknownRow, differentRow]);
  await expect(box.getByText("至少一个声明文件缺少内容，请向提供方索取完整文件。", {exact:true})).toBeVisible();
  await expect(box).not.toContainText(/SECRET-|PRIVATE-PARTIAL|private note|[a-f0-9]{64}/);
  await expect(revealFingerprint(box)).toHaveCount(0);
  await expectCopy([
    "package-bytes unknown", "declared-version differ",
    "adapter.cjs match", "launch.example.json unknown", "README.md differ", "smoke.cjs match",
    copyFooter,
  ].join("\n"));

  // The declared display name collides with a changed filename. Both digest failures report 比较未知.
  await useSecond({
    ...pendingVersion,
    manifest: { ...pendingVersion.manifest, name: "README.md", description: "PRIVATE-COLLISION" },
    files: { ...incompleteFiles, "README.md": "PRIVATE-PARTIAL" },
  });
  const targets = [
    ["package:bytes", "交付包 · 原始字节 SHA-256 · 比较未知", labels.filter({ hasText: rawUnknown })],
    ["package:declared-version", "交付包 · 声明版本 · 不同", labels.filter({ hasText: differentVersion })],
    ["package:declared-name", "交付包 · 声明名称 · 不同", labels.filter({ hasText: "声明名称不同" })],
    ["package:declared-description", "交付包 · 声明描述 · 不同", labels.filter({ hasText: "声明描述不同" })],
    ["file:launch.example.json", "文件 · launch.example.json · 比较未知", fileRows.filter({ hasText: unknownRow })],
    ["file:README.md", "文件 · README.md · 不同", fileRows.filter({ hasText: differentRow })],
  ];
  const options = review.getByRole("option");
  await expect(options).toHaveText(targets.map(([, label]) => label));
  await expect(review).toHaveValue("package:bytes");
  await expect(identity).toBeHidden();
  const prefix = await review.getAttribute("id");
  for (let i = targets.length - 1; i >= 0; i--) {
    const [value, label, row] = targets[i];
    await expect(options.nth(i)).toHaveJSProperty("label", label);
    await expect(options.nth(i)).toHaveAccessibleName(label);
    await differencesOnly.press("Tab");
    await expect(review).toBeFocused();
    await page.keyboard.press(i === targets.length - 1 ? "End" : "ArrowUp");
    await expect(review).toHaveValue(value);
    await expect(review).toBeFocused();
    await page.keyboard.press("Tab");
    const jump = box.getByRole("button", { name: `定位 ${label}`, exact: true });
    await expect(jump).toBeFocused();
    await expect(jump).toHaveAttribute("aria-controls", `${prefix}-${value}`);
    await page.keyboard.press(i % 2 ? "Enter" : "Space");
    await expect(row).toBeVisible();
    await expect(row).toBeFocused();
    await expect(row).toHaveAttribute("id", `${prefix}-${value}`);
    await expect(row).toHaveAccessibleName(label);
    if (value.startsWith("file:")) await expect(identity).toBeHidden();
  }
  await expect(differencesOnly).toBeChecked();
  assert.deepEqual(await clipboardWrites(), copiedSummaries);
  assert.doesNotMatch(await box.evaluate(element => element.outerHTML), /SECRET-|PRIVATE-|私有名字|private note|[a-f0-9]{64}/);
  await review.press("End");
  await differencesOnly.press("Space");
  await expect(review).toHaveValue("file:README.md");
  await page.evaluate(() => { delete crypto.subtle.digest; });

  await page.evaluate(()=>Object.defineProperty(crypto,"subtle",{configurable:true,value:undefined}));
  await useSecond(pendingVersion);
  await expect(difference).toHaveText(
    "声明版本不同。文件内容比较未知：adapter.cjs、launch.example.json、README.md、smoke.cjs。",
  );
  await expect(review).toHaveValue("package:bytes");
  await expectIdentity(rawUnknown, differentVersion);
  await expect(second).toContainText("仅显示包内声明");
  await expect(revealFingerprint(second)).toHaveCount(0);
  await expect(fingerprint(second)).toHaveCount(0);
  await expectCopy([
    "package-bytes unknown", "declared-version differ",
    "adapter.cjs unknown", "launch.example.json unknown", "README.md unknown", "smoke.cjs unknown",
    copyFooter,
  ].join("\n"));
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => { throw new Error("Clipboard unavailable"); };
  });
  await copy.press("Enter");
  await expect(box.getByText("无法写入剪贴板。", {exact:true})).toBeVisible();
  await expect(copied).toHaveCount(0);
  assert.deepEqual(await clipboardWrites(), copiedSummaries);
  assert.ok(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
 });
}

async function checkWorkflowRecipePreview(browser,url){
 await settingsFixture(browser,url,async page=>{
  const value={schemaVersion:1,id:"release-flow",version:"1.0.0",name:"SECRET-FLOW",
    inputs:[{id:"mode",name:"SECRET-INPUT",choices:["alpha","beta"]},{id:"notes",name:"SECRET-NOTES"}],
    roles:[{id:"runner",name:"SECRET-ROLE",binding:"team"},{id:"unused",name:"SECRET-UNUSED",binding:"invoker"}],
    steps:[
      {id:"build",role:"runner",name:"SECRET-BUILD",prompt:"SECRET-PROMPT",output:"artifact"},
      {id:"check",role:"runner",name:"SECRET-CHECK",prompt:"SECRET-PROMPT",output:"artifact-check",artifactSource:"build"},
      {id:"report",role:"runner",name:"SECRET-REPORT",prompt:"SECRET-PROMPT",when:{input:"mode",equals:"alpha"},checkedArtifact:"check",artifactRoot:"C:/SECRET-PATH"},
    ]};
  await page.getByText("预览工作流定义",{exact:true}).press("Enter");
  const box=page.getByRole("region",{name:"工作流离线预览",exact:true});
  const exampleButton = page.getByRole("button", {name:"查看内置文本工作流示例（含提示词）", exact:true});
  const example = page.getByRole("region", {name:"内置文本工作流示例", exact:true});
  const exampleJson = example.getByRole("textbox", {name:"示例 JSON（只读）", exact:true});
  const returnToDraft = example.getByRole("button", {name:"返回草稿", exact:true});
  const draftStart = page.getByRole("region", {name:"工作流草稿", exact:true});
  const draftSummary = draftStart.getByText("编写两步工作流草稿", {exact:true});
  await page.keyboard.press("Tab");
  await expect(exampleButton).toBeFocused();
  await expect(exampleButton).toHaveAttribute("aria-expanded", "false");
  await expect(example).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(exampleButton).toHaveAttribute("aria-expanded", "true");
  await expect(example).toContainText("此处只显示内置示例的 JSON 和步骤提示词，不读取草稿，不创建或运行工作流。");
  await page.keyboard.press("Tab");
  await expect(exampleJson).toBeFocused();
  await expect(exampleJson).toHaveJSProperty("readOnly", true);
  const starterJson = await exampleJson.inputValue();
  const starter = JSON.parse(starterJson);
  assert.equal(starter.schemaVersion, 1);
  assert.ok(starter.steps.some(step => typeof step.prompt === "string" && step.prompt.trim()));
  await expect(box.getByRole("status")).toHaveCount(0);
  await page.keyboard.press("Tab");
  await expect(returnToDraft).toBeFocused();
  await page.keyboard.press("Space");
  await expect(example).toHaveCount(0);
  await expect(exampleButton).toHaveAttribute("aria-expanded", "false");
  await expect(draftStart).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(draftSummary).toBeFocused();
  await page.keyboard.press("Enter");
  const editor = draftStart.getByRole("region", {name:"离线工作流草稿", exact:true});
  await editor.getByRole("checkbox", {name:"自定义第一步提示词", exact:true}).press("Space");
  const prompt = editor.getByRole("textbox", {name:"第一步提示词", exact:true});
  await prompt.fill("PRIVATE-DRAFT-PROMPT");
  await exampleButton.press("Space");
  await expect(exampleJson).toHaveValue(starterJson);
  await returnToDraft.press("Enter");
  await expect(example).toHaveCount(0);
  await expect(draftStart).toBeFocused();
  await expect(prompt).toHaveValue("PRIVATE-DRAFT-PROMPT");
  await draftSummary.press("Space");

  const input=box.getByRole("textbox",{name:"旧版 JSON",exact:true});
  const next=box.getByRole("textbox",{name:"新版 JSON",exact:true});
  const paste = async (raw, target = input) => {
    const side = target === input ? "旧版" : "新版";
    await target.fill(raw);
    await box.getByRole("button", {name:`预览${side} JSON`,exact:true}).press("Enter");
  };
  const valid=JSON.stringify(value);
  await paste(valid);
  await expect(box.getByRole("status")).toContainText("结构已预览");
  await expect(box).toContainText("2 项选择");
  await expect(box).toContainText("产物与 SHA-256");
  await expect(box).toContainText("核对前序产物");
  const requirementBox = side => box.getByRole("region",{name:side+"复现要求",exact:true});
  const expectedRequirements = [
    "输入 · 输入 1（2 项选择）、输入 2（自由文本）",
    "产物交接 · 产物引用 1 处、核对结果引用 1 处",
    "分支条件 · 第 3 步在输入 1 选择选项 1 时符合条件",
  ];
  await expect(requirementBox("旧版").getByRole("listitem")).toHaveText(expectedRequirements);
  const dataflow=box.getByRole("region",{name:"工作流数据流清单",exact:true});
  const oldFlow=dataflow.getByRole("region",{name:"旧版数据流",exact:true});
  await expect(oldFlow.getByRole("listitem")).toHaveText(["第 1 步 → 第 2 步 · 产物引用","第 2 步 → 第 3 步 · 核对结果引用"]);
  await expect(dataflow).toContainText("未核验产物或核对结果");
  await expect(dataflow).not.toContainText(/SECRET-|release-flow/);
  await expect(box).not.toContainText(/SECRET-|alpha|beta/);
  await expect(input).toHaveValue("");

  const summaryToggle = box.getByText("工作流兼容性摘要", {exact:true});
  const summaryText = box.getByRole("textbox", {name:"摘要（只读）", exact:true});
  const copySummary = box.getByRole("button", {name:"复制摘要", exact:true});
  const sourceSummary = [
    "工作流兼容性摘要",
    "仅统计定义声明。实际角色、产物目录和可运行性未核验。",
    "",
    "旧版",
    "步骤 3 · 条件 1 · 事前审查 0 · 独占输入 0",
    "角色声明 · 调用方 1 · 小队 1",
    "输入声明 · 自由文本 1 · 选择 1（共 2 项）",
    "产物声明 · 产物与 SHA-256 1 · 核对前序产物 1",
    "产物交接 · 产物引用 1 · 核对结果引用 1 · 声明产物根目录 1",
  ].join("\n");
  await page.evaluate(() => {
    window.workflowCompatibilityCopies = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {writeText: async text => { window.workflowCompatibilityCopies.push(text); }},
    });
  });
  await summaryToggle.press("Enter");
  await expect(summaryText).toHaveValue(sourceSummary);
  await expect(summaryText).toHaveJSProperty("readOnly", true);
  await paste(JSON.stringify({
    ...value,
    steps: value.steps.map((step, index) => ({
      ...step, artifactRoot: undefined, reviewBefore: index === 0 ? true : undefined,
    })),
  }), next);
  const comparedSummary = [
    sourceSummary,
    "",
    "新版",
    "步骤 3 · 条件 1 · 事前审查 1 · 独占输入 0",
    "角色声明 · 调用方 1 · 小队 1",
    "输入声明 · 自由文本 1 · 选择 1（共 2 项）",
    "产物声明 · 产物与 SHA-256 1 · 核对前序产物 1",
    "产物交接 · 产物引用 1 · 核对结果引用 1 · 声明产物根目录 0",
  ].join("\n");
  await expect(summaryText).toHaveValue(comparedSummary);
  assert.deepEqual(await page.evaluate(() => window.workflowCompatibilityCopies), []);
  await summaryToggle.focus();
  await page.keyboard.press("Tab");
  await expect(summaryText).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(copySummary).toBeFocused();
  await page.keyboard.press("Space");
  await expect(box.getByText("已复制摘要。", {exact:true})).toBeVisible();
  assert.deepEqual(await page.evaluate(() => window.workflowCompatibilityCopies), [comparedSummary]);
  assert.ok(await box.evaluate(e => e.scrollWidth <= e.clientWidth + 1));
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => { throw new Error("Clipboard unavailable"); };
  });
  await copySummary.press("Enter");
  const copyFailure = box.getByText("无法写入剪贴板。可在文本框内手动复制。", {exact:true});
  await expect(copyFailure).toBeVisible();
  await expect(summaryText).toHaveValue(comparedSummary);
  await paste("not-json", next);
  await expect(summaryText).toHaveValue(sourceSummary);
  await expect(copyFailure).toHaveCount(0);
  await summaryToggle.press("Space");

  const portableInputFixture = exclusiveInput => JSON.stringify({
    ...value,
    steps: value.steps.map((step, index) => index === 2 ? { ...step, exclusiveInput } : step),
  });
  const oldRequirements = requirementBox("旧版").getByRole("listitem");
  const newRequirements = requirementBox("新版").getByRole("listitem");
  await paste(portableInputFixture("notes"));
  await paste(portableInputFixture("mode"), next);
  await expect(oldRequirements).toHaveText([
    ...expectedRequirements,
    "独占输入 · 第 3 步引用输入 2（有条件）",
  ]);
  await expect(newRequirements).toHaveText([
    ...expectedRequirements,
    "独占输入 · 第 3 步引用输入 1（有条件）",
  ]);
  await expect(box).not.toContainText(/SECRET-|\b(?:mode|notes|alpha|beta)\b/);
  await paste(portableInputFixture("missing-input"), next);
  await expect(requirementBox("新版")).toHaveCount(0);
  await expect(box).not.toContainText("missing-input");
  await paste(valid);
  await expect(oldRequirements).toHaveText(expectedRequirements);

  const catalogPane = box.getByRole("group", { name: "新版", exact: true });
  const catalogSummary = catalogPane.getByText("查看产物声明步骤", { exact: true });
  const catalog = catalogPane.getByRole("list", { name: "新版产物声明步骤", exact: true });
  const otherCatalog = box.getByRole("list", { name: "旧版产物声明步骤", exact: true });
  await paste(JSON.stringify({
    ...value,
    steps: [...value.steps, {
      ...value.steps[0], id: "second-build", when: { input: "mode", equals: "beta" },
    }],
  }), next);
  await expect(catalog).toBeHidden();
  await catalogSummary.press("Enter");
  await expect(catalogSummary).toBeFocused();
  await expect(catalog.getByRole("listitem")).toHaveText([
    "第 1 步 · 产物与 SHA-256",
    "第 2 步 · 核对前序产物",
    "第 4 步 · 产物与 SHA-256（有条件）",
  ]);
  await expect(otherCatalog).toBeHidden();
  await expect(box).not.toContainText(/SECRET-|second-build|release-flow|alpha|beta/);
  await catalogSummary.press("Space");
  await expect(catalog).toBeHidden();
  await catalogSummary.press("Space");
  await expect(catalog).toBeVisible();
  await paste(valid, next);
  await expect(catalog).toBeHidden();
  await catalogSummary.press("Enter");
  await expect(catalog.getByRole("listitem")).toHaveText([
    "第 1 步 · 产物与 SHA-256",
    "第 2 步 · 核对前序产物",
  ]);
  await catalogPane.getByRole("button", { name: "清空新版", exact: true }).press("Enter");
  await expect(catalogSummary).toHaveCount(0);

  await box.getByText("核对工作流角色",{exact:true}).press("Enter");
  const roles=box.getByRole("region",{name:"旧版角色绑定清单",exact:true});
  await expect(roles).toContainText("角色 1 · 小队 · 无条件 2 步 · 有条件 1 步");
  await expect(roles).toContainText("角色 2（调用方）未被步骤引用");
  await expect(roles).not.toContainText(/SECRET-/);
  await box.getByText("预演条件分支",{exact:true}).press("Enter");
  const oldOnly=box.getByRole("region",{name:"旧版条件预演",exact:true});
  const oldPicker=oldOnly.getByRole("combobox",{name:"输入 1"});
  await expect(oldOnly).toContainText("第 3 步 · 待定");
  await oldPicker.selectOption("2");await expect(oldOnly).toContainText("第 3 步 · 条件未满足");
  await oldPicker.selectOption("1");await expect(oldOnly).toContainText("第 3 步 · 条件符合");
  await expect(oldOnly).not.toContainText(/alpha|beta|SECRET-/);
  await paste(valid.replace('"schemaVersion":1','"schemaVersion":1,"schemaVersion":1'));
  await expect(box.getByRole("status")).toContainText("JSON 格式或定义结构无效");
  await expect(box).not.toContainText("2 项选择");
  await expect(requirementBox("旧版")).toHaveCount(0);
  await paste(JSON.stringify({...value,steps:[...value.steps,{...value.steps[0],id:"new",role:"no-such-role"}]}));
  await expect(box.getByRole("status")).toContainText("工作流引用的依赖不可用");
  await expect(box).not.toContainText("no-such-role");
  await paste(JSON.stringify({...value,schemaVersion:2}));
  await expect(box.getByRole("status")).toContainText("工作流版本或定义用法不受支持");
  await paste(JSON.stringify(value,null,2));
  await expect(box.getByRole("status")).toContainText("结构已预览");
  const old=box.getByRole("group",{name:"旧版",exact:true});
  const newer=box.getByRole("group",{name:"新版",exact:true});
  const difference=box.getByRole("status",{name:"结构差异",exact:true});
  await paste(JSON.stringify({...value,steps:value.steps.map((row,index)=>index===0?{...row,reviewBefore:true}:row)}),next);
  await expect(difference).toContainText("1 个步骤位置有差异");
  await expect(box.getByRole("list",{name:"步骤位置差异"})).toContainText("第 1 步 事前审查（无 → 有）");
  await expect(box).not.toContainText(/SECRET-|alpha|beta/);
  await expect(next).toHaveValue("");
  const producers={...value,steps:[
    value.steps[0],
    {...value.steps[0],id:"second-source",name:"SECRET-SECOND"},
    value.steps[1],
    value.steps[2],
  ]};
  await paste(JSON.stringify(producers),input);
  await paste(JSON.stringify({...producers,steps:[producers.steps[1],producers.steps[0],...producers.steps.slice(2)]}),next);
  await expect(difference).toContainText("1 个步骤位置有差异");
  await expect(box.getByRole("list",{name:"步骤位置差异"})).toContainText("第 3 步 产物引用（第 1 步 → 第 2 步）");
  await expect(box).not.toContainText(/SECRET-|alpha|beta/);
  await paste(valid,input);
  const wrongRole={...value,roles:[...value.roles,{id:"other",name:"SECRET-OTHER",binding:"team"}],
    steps:value.steps.map((row,i)=>i===2?{...row,role:"other"}:row)};
  await paste(JSON.stringify(wrongRole),next);
  await expect(dataflow.getByRole("region",{name:"新版数据流",exact:true})).toHaveCount(0);
  await expect(oldFlow.getByRole("listitem")).toHaveCount(2);
  const file=newer.locator("input[type=file]");
  const chooseFile=bytes=>file.setInputFiles({name:"PRIVATE-FILENAME.json",mimeType:"application/json",buffer:Buffer.from(bytes)});
  await chooseFile(valid);
  await expect(requirementBox("新版").getByRole("listitem")).toHaveText(expectedRequirements);
  await expect(newer.getByRole("status")).toContainText("结构已预览");
  await expect(difference).toContainText("所比较的步骤结构一致");
  await expect(newer).not.toContainText("PRIVATE-FILENAME");
  await chooseFile(JSON.stringify({...value,schemaVersion:2}));
  await expect(newer.getByRole("status")).toContainText("工作流版本或定义用法不受支持");
  await chooseFile(Buffer.from([0xff]));
  await expect(newer.getByRole("status")).toContainText("JSON 格式或定义结构无效");
  await chooseFile(JSON.stringify(wrongRole));
  await expect(newer.getByRole("status")).toContainText("工作流版本或定义用法不受支持");
  await expect(newer).not.toContainText(/SECRET-|PRIVATE-FILENAME/);
  await chooseFile(valid.padEnd(65537));
  await expect(newer.getByRole("status")).toContainText("超过 64 KiB");
  await expect(difference).toHaveCount(0);
  await expect(old.getByRole("status")).toContainText("结构已预览");
  await paste("not-json",next);
  await expect(newer.getByRole("status")).toContainText("无法预览");
  await expect(difference).toHaveCount(0);
  await expect(old.getByRole("status")).toContainText("结构已预览");
  await paste(JSON.stringify({...value,steps:value.steps.map(row=>({...row,prompt:"SECRET-CHANGED-PROMPT"}))}),next);
  await expect(difference).toContainText("所比较的步骤结构一致");
  const fictionalStep = (id, output) => ({
    id, output, name: "虚构步骤", role: "author", prompt: "整理虚构材料。",
  });
  const draft = {
    schemaVersion: 1,
    id: "fictional-artifact-draft",
    version: "1.0.0",
    name: "虚构材料核对",
    inputs: [],
    roles: [{ id: "author", name: "示例编写者", binding: "invoker" }],
    steps: [
      fictionalStep("first", "artifact"),
      fictionalStep("second", "artifact"),
      { ...fictionalStep("first-check", "artifact-check"), artifactSource: "first" },
      { ...fictionalStep("second-check", "artifact-check"), artifactSource: "second" },
      { ...fictionalStep("summary", "text"), checkedArtifact: "first-check" },
    ],
  };
  const changedSteps = box.getByRole("list", { name: "步骤位置差异", exact: true });
  const draftJson = JSON.stringify(draft);

  await paste(draftJson);
  await paste(draftJson, next);
  await expect(difference).toHaveText("所比较的步骤结构一致。");
  await expect(changedSteps).toHaveCount(0);

  const refStatus = box.getByRole("status", { name: "产物交接比较", exact: true });
  const refChanges = box.getByRole("list", { name: "产物交接差异", exact: true });
  const refRows = refChanges.getByRole("listitem");
  const [producerA, producerB, checkA, checkB, reportStep] = draft.steps;
  await paste(JSON.stringify({ ...draft, steps: [
    { ...producerA, name: "PRIVATE-RENAME" }, producerB, checkA, checkB, reportStep,
  ] }), next);
  await expect(refStatus).toHaveText("产物交接的步骤标识和位置一致。");
  await expect(refChanges).toHaveCount(0);

  await paste(JSON.stringify({ ...draft, steps: [
    { ...producerA, id: "fixture-replacement" }, producerB,
    { ...checkA, artifactSource: "fixture-replacement" }, checkB, reportStep,
  ] }), next);
  await expect(difference).toHaveText("所比较的步骤结构一致。");
  await expect(refRows).toHaveText([
    "产物引用 · 来源步骤标识不同 · 旧版第 1 步 → 第 3 步 · 新版第 1 步 → 第 3 步",
  ]);
  assert.doesNotMatch(await box.evaluate(element => element.outerHTML), /fixture-replacement|fictional-artifact-draft/);

  // Swap both pairs while preserving every positional edge.
  await paste(JSON.stringify({ ...draft, steps: [
    producerB, producerA, checkB, checkA, { ...reportStep, checkedArtifact: checkB.id },
  ] }), next);
  await expect(difference).toHaveText("所比较的步骤结构一致。");
  await expect(changedSteps).toHaveCount(0);
  await expect(refRows).toHaveText([
    "产物引用 · 两端步骤标识未变，位置有变 · 旧版第 1 步 → 第 3 步 · 新版第 2 步 → 第 4 步",
    "产物引用 · 两端步骤标识未变，位置有变 · 旧版第 2 步 → 第 4 步 · 新版第 1 步 → 第 3 步",
    "核对结果引用 · 来源步骤标识不同 · 旧版第 3 步 → 第 5 步 · 新版第 3 步 → 第 5 步",
  ]);
  assert.doesNotMatch(await refChanges.evaluate(element => element.outerHTML), /first|second|summary|author|虚构/);
  await paste(JSON.stringify({ ...draft, id: "fixture-unrelated" }), next);
  await expect(refStatus).toHaveText("工作流定义标识不同，无法比较产物交接。");
  await expect(refChanges).toHaveCount(0);

  const rewired = draft.steps.map((step, index) => {
    if (index === 2) return { ...step, artifactSource: "second" };
    if (index === 4) return { ...step, checkedArtifact: "second-check" };
    return step;
  });
  await paste(JSON.stringify({ ...draft, steps: rewired }), next);
  await expect(difference).toHaveText("2 个步骤位置有差异。");
  await expect(changedSteps.getByRole("listitem")).toHaveText([
    "第 3 步 产物引用（第 1 步 → 第 2 步）",
    "第 5 步 核对结果引用（第 3 步 → 第 4 步）",
  ]);

  const removed = draft.steps.map((step, index) =>
    index === 4 ? { ...step, checkedArtifact: undefined } : step,
  );
  await paste(JSON.stringify({ ...draft, steps: removed }), next);
  await expect(difference).toHaveText("1 个步骤位置有差异。");
  await expect(changedSteps.getByRole("listitem")).toHaveText([
    "第 5 步 核对结果引用（第 3 步 → 未声明）",
  ]);
  const conditionInputs = [
    { id: "fixture-mode", name: "SECRET-MODE", choices: ["alpha", "beta"] },
    { id: "fixture-detail", name: "SECRET-DETAIL", choices: ["alpha", "beta"] },
  ];
  const conditionStep = {
    ...draft.steps[4],
    when: { input: "fixture-mode", equals: "alpha" },
  };
  const conditionRecipe = (step, inputs = conditionInputs) => JSON.stringify({
    ...draft,
    inputs,
    steps: [...draft.steps.slice(0, -1), step],
  });

  await paste(conditionRecipe(conditionStep), input);
  await old.getByText("预演条件分支", { exact: true }).press("Enter");
  await expect(oldOnly).toContainText("第 5 步 · 待定");
  await oldPicker.selectOption("1");
  await expect(oldOnly).toContainText("第 5 步 · 条件符合");

  await paste(conditionRecipe({
    ...conditionStep,
    when: { input: "fixture-mode", equals: "beta" },
  }), next);
  await expect(difference).toHaveText("1 个步骤位置有差异。");
  await expect(changedSteps.getByRole("listitem")).toHaveText([
    "第 5 步 条件引用（输入 1 的选项 1 → 输入 1 的选项 2）",
  ]);
  await newer.getByText("预演条件分支", { exact: true }).press("Enter");
  const newRehearsal = newer.getByRole("region", { name: "新版条件预演", exact: true });
  const newPicker = newRehearsal.getByRole("combobox", { name: "输入 1", exact: true });
  await expect(newRehearsal).toContainText("第 5 步 · 待定");
  await newPicker.selectOption("1");
  await expect(newRehearsal).toContainText("第 5 步 · 条件未满足");
  await newPicker.selectOption("2");
  await expect(newRehearsal).toContainText("第 5 步 · 条件符合");

  await paste(conditionRecipe(
    { ...conditionStep, checkedArtifact: "second-check" },
    [conditionInputs[1], conditionInputs[0]],
  ), next);
  await expect(difference).toHaveText("1 个步骤位置有差异。");
  await expect(changedSteps.getByRole("listitem")).toHaveText([
    "第 5 步 条件引用（输入 1 的选项 1 → 输入 2 的选项 1）、核对结果引用（第 3 步 → 第 4 步）",
  ]);
  await newer.getByText("预演条件分支", { exact: true }).press("Enter");
  await expect(newRehearsal.getByRole("combobox", { name: "输入 2", exact: true })).toHaveValue("");
  await expect(newRehearsal).toContainText("第 5 步 · 待定");
  await expect(oldPicker).toHaveValue("1");
  await expect(oldOnly).toContainText("第 5 步 · 条件符合");

  const scenarioToggle = box.getByText("比较分支情景", { exact: true });
  const scenario = box.getByRole("region", { name: "分支情景比较", exact: true });
  const scenarioRows = scenario.getByRole("list", { name: "分支位置比较", exact: true })
    .getByRole("listitem");
  const scenarioInput = scenario.getByRole("combobox", { name: "旧版输入 1 → 新版输入 2", exact: true });
  const scenarioDetail = scenario.getByRole("combobox", { name: "旧版输入 2 → 新版输入 1", exact: true });
  const modeRow = (oldStatus, newStatus, newOption = 1) =>
    `第 5 步 · 旧版 输入 1 的选项 1（${oldStatus}） · 新版 输入 2 的选项 ${newOption}（${newStatus}）`;
  const changesOnly = scenario.getByRole("checkbox", { name: "仅显示预测变化", exact: true });
  const predictionCounts = scenario.getByRole("status", { name: "分支预测统计", exact: true });
  const deltaToggle = scenario.getByText("查看分支情景摘要", { exact: true });
  const deltaText = scenario.getByRole("textbox", { name: "分支情景摘要（只读）", exact: true });
  const copyScenario = scenario.getByRole("button", { name: "复制分支情景摘要", exact: true });
  const countLine = (run, skip, unchanged, unknown, added = 0, removed = 0) =>
    `改为预计进入 ${run} · 改为预计跳过 ${skip} · 预测未变 ${unchanged} · ` +
    `预测待定 ${unknown} · 新增位置 ${added} · 移除位置 ${removed}`;
  await expect(scenario).toBeHidden();
  await scenarioToggle.press("Enter");
  await expect(scenario.getByRole("combobox")).toHaveCount(1);
  await expect(scenarioRows).toHaveCount(5);
  await expect(scenarioRows.nth(4)).toHaveText(modeRow("待定", "待定"));
  await expect(predictionCounts).toHaveText(countLine(0, 0, 4, 1));
  await expect(changesOnly).not.toBeChecked();
  await expect(deltaText).toHaveCount(0);
  await scenarioInput.selectOption("2");
  // Mapped inputs with a different ordinal still have the same requirement.
  await expect(scenarioRows.nth(4)).toHaveText(modeRow("条件未满足", "条件未满足"));
  await expect(predictionCounts).toHaveText(countLine(0, 0, 5, 0));
  await changesOnly.press("Space");
  await expect(scenarioRows).toHaveCount(0);
  await expect(predictionCounts).toHaveText(countLine(0, 0, 5, 0));
  await deltaToggle.press("Enter");
  await expect(deltaText).toHaveValue([
    "分支情景摘要",
    "按两版各自的步骤位置比较条件预测。未执行工作流。",
    "输入对齐 · 部分（仅核对分支输入）",
    "仅显示预测变化",
    `预测变化 0 · ${countLine(0, 0, 5, 0)}`,
    "旧版输入 1 → 新版输入 2 · 选项 2",
    "当前选择下没有可判定的预测变化。",
  ].join("\n"));
  await deltaToggle.press("Enter");
  await expect(copyScenario).toHaveCount(0);
  await expect(oldPicker).toHaveValue("1");
  await expect(newRehearsal.getByRole("combobox", { name: "输入 2", exact: true })).toHaveValue("");
  const clearScenario = scenario.getByRole("button", { name: "清空情景选择", exact: true });
  const undoClear = scenario.getByRole("button", { name: "撤销清空情景选择", exact: true });
  await expect(undoClear).toHaveCount(0);
  await clearScenario.press("Space");
  await expect(undoClear).toBeVisible();
  await expect(scenarioInput).toHaveValue("");
  await expect(changesOnly).toBeChecked();
  await expect(predictionCounts).toHaveText(countLine(0, 0, 4, 1));
  await changesOnly.press("Space");
  await expect(scenarioRows.nth(4)).toHaveText(modeRow("待定", "待定"));
  await scenarioInput.selectOption("1");
  await expect(undoClear).toHaveCount(0);

  const reordered = JSON.parse(conditionRecipe({
    ...conditionStep, when: { ...conditionStep.when, equals: "beta" },
  }, [conditionInputs[1], conditionInputs[0]]));
  const withExtra = {
    ...reordered, version: "2.0.0",
    steps: [
      ...reordered.steps.slice(0, 3),
      { ...reordered.steps[3], when: conditionStep.when },
      reordered.steps[4],
      { ...conditionStep, id: "scenario-extra", when: { input: "fixture-detail", equals: "beta" } },
    ],
  };
  await paste(JSON.stringify(withExtra), next);
  await expect(scenario.getByRole("combobox")).toHaveCount(2);
  await expect(scenarioInput).toHaveValue("");
  await expect(scenarioDetail).toHaveValue("");
  await expect(scenarioRows).toHaveCount(6);
  await expect(scenarioRows.nth(4)).toHaveText(modeRow("待定", "待定", 2));
  await expect(scenarioRows.nth(5)).toHaveText("第 6 步 · 新增位置 · 旧版 无此位置 · 新版 输入 1 的选项 2（待定）");
  await expect(predictionCounts).toHaveText(countLine(0, 0, 3, 2, 1));
  await scenarioInput.selectOption("1");
  await scenarioDetail.selectOption("2");
  const skippedFifth = `${modeRow("条件符合", "条件未满足", 2)} · 改为预计跳过`;
  await expect(scenarioRows.nth(3)).toHaveText(
    "第 4 步 · 旧版 无条件（条件符合） · 新版 输入 2 的选项 1（条件符合） · 记录的条件要求有变化",
  );
  await expect(scenarioRows.nth(4)).toHaveText(skippedFifth);
  await expect(scenarioRows.nth(5)).toHaveText("第 6 步 · 新增位置 · 旧版 无此位置 · 新版 输入 1 的选项 2（条件符合）");
  await expect(scenario).not.toContainText(/SECRET-|fictional-artifact-draft|fixture-|scenario-extra|alpha|beta|[a-f0-9]{64}/);

  const firstCounts = countLine(0, 1, 4, 0, 1);
  await expect(predictionCounts).toHaveText(firstCounts);
  await changesOnly.press("Space");
  await expect(scenarioRows).toHaveText([skippedFifth]);
  await page.evaluate(() => {
    window.workflowScenarioCopies = [];
    navigator.clipboard.write = async () => { window.workflowCompatibilityCopies.push("write"); };
    navigator.clipboard.writeText = async text => { window.workflowScenarioCopies.push(text); };
  });
  const deltaValue = (predicted, counts, mode, detail, rows) => [
    "分支情景摘要",
    "按两版各自的步骤位置比较条件预测。未执行工作流。",
    "输入对齐 · 完整",
    "仅显示预测变化",
    `预测变化 ${predicted} · ${counts}`,
    `旧版输入 1 → 新版输入 2 · ${mode}`,
    `旧版输入 2 → 新版输入 1 · ${detail}`,
    ...rows,
  ].join("\n");
  await deltaToggle.press("Enter");
  const initialDelta = deltaValue(1, firstCounts, "选项 1", "选项 2", [skippedFifth]);
  await expect(deltaText).toHaveValue(initialDelta);
  await expect(deltaText).toHaveJSProperty("readOnly", true);
  await page.keyboard.press("Tab");
  await expect(deltaText).toBeFocused();
  await deltaText.press("Control+a");
  assert.equal(await deltaText.evaluate(textarea =>
    textarea.value.slice(textarea.selectionStart, textarea.selectionEnd),
  ), initialDelta);
  await deltaText.press("x");
  await expect(deltaText).toHaveValue(initialDelta);

  const copiedScenario = scenario.getByText("已复制分支情景摘要。", { exact: true });
  const scenarioCopyFailure = scenario.getByText("无法写入剪贴板。请从只读文本框手动复制。", { exact: true });
  const scenarioCopies = () => page.evaluate(() => window.workflowScenarioCopies);
  assert.deepEqual(await scenarioCopies(), []);
  await copyScenario.press("Enter");
  await expect(copiedScenario).toBeVisible();
  assert.deepEqual(await scenarioCopies(), [initialDelta]);

  const holdScenarioCopy = async () => {
    await page.evaluate(() => {
      navigator.clipboard.writeText = text => new Promise((resolve, reject) => {
        window.workflowScenarioCopy = { text, resolve, reject };
      });
    });
    await copyScenario.press("Enter");
    await expect.poll(() => page.evaluate(() => window.workflowScenarioCopy?.text)).toBe(await deltaText.inputValue());
  };
  const finishScenarioCopy = fail => page.evaluate(async shouldFail => {
    const { resolve, reject } = window.workflowScenarioCopy;
    delete window.workflowScenarioCopy;
    if (shouldFail) reject(new Error("Fixture clipboard failure"));
    else resolve();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, fail);
  await holdScenarioCopy();
  await scenarioInput.selectOption("2");
  const changedRows = [
    "第 4 步 · 旧版 无条件（条件符合） · 新版 输入 2 的选项 1（条件未满足） · 改为预计跳过",
    `${modeRow("条件未满足", "条件符合", 2)} · 改为预计进入`,
  ];
  const secondCounts = countLine(1, 1, 3, 0, 1);
  await expect(scenarioRows).toHaveText(changedRows);
  await expect(predictionCounts).toHaveText(secondCounts);
  const currentDelta = deltaValue(2, secondCounts, "选项 2", "选项 2", changedRows);
  await expect(deltaText).toHaveValue(currentDelta);
  await finishScenarioCopy(true);
  await expect(scenarioCopyFailure).toHaveCount(0);
  await expect(copiedScenario).toHaveCount(0);
  await page.evaluate(() => { delete navigator.clipboard.writeText; });
  await copyScenario.press("Enter");
  await expect(scenarioCopyFailure).toBeVisible();
  assert.equal(await deltaText.inputValue(), currentDelta);

  await holdScenarioCopy();
  await scenarioToggle.press("Enter");
  await expect(scenario.locator("textarea[readonly]")).toHaveCount(0);
  await scenarioToggle.press("Enter");
  await expect(deltaText).toHaveValue(currentDelta);
  await finishScenarioCopy(false);
  await expect(copiedScenario).toHaveCount(0);
  await expect(scenarioCopyFailure).toHaveCount(0);

  await clearScenario.press("Space");
  const resetCounts = countLine(0, 0, 3, 2, 1);
  await expect(scenarioInput).toHaveValue("");
  await expect(scenarioDetail).toHaveValue("");
  await expect(changesOnly).toBeChecked();
  await expect(scenarioRows).toHaveCount(0);
  await expect(predictionCounts).toHaveText(resetCounts);
  await expect(deltaText).toHaveValue(deltaValue(0, resetCounts, "未选择", "未选择", [
    "当前选择下没有可判定的预测变化。",
  ]));
  await expect(oldPicker).toHaveValue("1");
  await expect(undoClear).toBeVisible();
  // Clearing an already empty scenario must retain the previous selections.
  await clearScenario.press("Enter");
  await page.keyboard.press("Tab");
  await expect(undoClear).toBeFocused();
  await page.keyboard.press("Space");
  await expect(clearScenario).toBeFocused();
  await expect(undoClear).toHaveCount(0);
  await expect(scenarioInput).toHaveValue("2");
  await expect(scenarioDetail).toHaveValue("2");
  await expect(changesOnly).toBeChecked();
  await expect(scenarioRows).toHaveText(changedRows);
  await expect(predictionCounts).toHaveText(secondCounts);
  await expect(deltaText).toHaveValue(currentDelta);
  await expect(oldPicker).toHaveValue("1");
  await clearScenario.press("Space");
  await expect(undoClear).toBeVisible();
  await expect(predictionCounts).toHaveText(resetCounts);
  await expect(input).toHaveValue("");
  await expect(next).toHaveValue("");
  assert.deepEqual(await page.evaluate(() => window.workflowCompatibilityCopies), [comparedSummary]);
  assert.deepEqual(await scenarioCopies(), [initialDelta]);

  await holdScenarioCopy();
  await paste(JSON.stringify({ ...reordered, steps: reordered.steps.slice(0, -1) }), next);
  await expect(scenarioRows.nth(4)).toHaveText("第 5 步 · 移除位置 · 旧版 输入 1 的选项 1（待定） · 新版 无此位置");
  await expect(scenarioDetail).toHaveCount(0);
  await expect(undoClear).toHaveCount(0);
  await expect(predictionCounts).toHaveText(countLine(0, 0, 4, 0, 0, 1));
  await expect(changesOnly).not.toBeChecked();
  await expect(deltaText).toHaveCount(0);
  await expect(copyScenario).toHaveCount(0);
  await deltaToggle.press("Enter");
  await expect(copyScenario).toBeVisible();
  await finishScenarioCopy(false);
  await expect(copiedScenario).toHaveCount(0);

  const expectRefusal = async message => {
    await expect(scenario.getByRole("status")).toHaveText(message);
    await expect(scenario.getByRole("combobox")).toHaveCount(0);
    await expect(scenarioRows).toHaveCount(0);
    await expect(changesOnly).toHaveCount(0);
    await expect(deltaToggle).toHaveCount(0);
    await expect(copyScenario).toHaveCount(0);
  };
  for (const choices of [["gamma", "beta"], ["beta", "alpha"]]) {
    await paste(JSON.stringify({
      ...reordered, inputs: [conditionInputs[1], { ...conditionInputs[0], choices }],
    }), next);
    await expectRefusal("至少一个分支输入的选项内容或顺序有变化，无法比较分支情景。");
  }
  await paste(conditionRecipe(
    { ...conditionStep, when: { ...conditionStep.when, input: "fixture-other-mode" } },
    [conditionInputs[1], { ...conditionInputs[0], id: "fixture-other-mode" }],
  ), next);
  await expectRefusal("至少一个分支输入仅在一版中声明，无法比较分支情景。");
  await paste(JSON.stringify({ ...reordered, id: "fixture-unrelated" }), next);
  await expectRefusal("工作流定义标识不同，无法比较分支情景。");

  await page.evaluate(() => {
    const subtle = crypto.subtle;
    const digest = subtle.digest.bind(subtle);
    subtle.digest = (algorithm, bytes) => digest(algorithm,
      new TextDecoder().decode(bytes) === '"fixture-detail"'
        ? new TextEncoder().encode('"fixture-mode"') : bytes,
    );
  });
  await paste(JSON.stringify(reordered), next);
  await expectRefusal("无法唯一对应分支输入，无法比较分支情景。");
  await page.evaluate(() => { delete crypto.subtle.digest; });
  await page.evaluate(() => Object.defineProperty(crypto, "subtle", { configurable: true, value: undefined }));
  await paste(JSON.stringify(reordered), next);
  await expectRefusal("当前环境无法核对分支输入。");
  await page.evaluate(() => { delete crypto.subtle; });
  await newer.getByRole("button", { name: "清空新版", exact: true }).press("Enter");
  await expect(scenarioToggle).toHaveCount(0);
  await expect(oldPicker).toHaveValue("1");

  await paste(conditionRecipe(
    { ...conditionStep, when: { input: "fixture-renamed", equals: "gamma" } },
    [{ id: "fixture-renamed", name: "SECRET-RENAMED", choices: ["gamma", "delta"] }, conditionInputs[1]],
  ), next);
  await expect(difference).toHaveText("所比较的步骤结构一致。");
  await expect(changedSteps).toHaveCount(0);
  await expect(box).not.toContainText(/SECRET-|fixture-|alpha|beta|gamma|delta/);

  await paste(JSON.stringify({
    ...draft,
    inputs: [
      conditionInputs[0],
      { id: "fixture-notes", name: "SECRET-NOTES" },
      conditionInputs[1],
      { id: "fixture-unused", name: "SECRET-UNUSED", choices: ["gamma", "delta"] },
    ],
    steps: [
      ...draft.steps.slice(0, -1),
      { ...conditionStep, when: { input: "fixture-detail", equals: "beta" } },
      { ...conditionStep, id: "first-branch" },
      { ...conditionStep, id: "second-branch", when: { input: "fixture-mode", equals: "beta" } },
    ],
  }), next);
  const coverageToggle = newer.getByText("核对选项覆盖", { exact: true });
  const coverage = newer.getByRole("region", { name: "新版选项覆盖", exact: true });
  const coverageRows = coverage.getByRole("listitem");
  const mixedCoverage = [
    "输入 1 · 已引用选项 1（1 步）、2（1 步）",
    "输入 3 · 已引用选项 2（1 步） · 未引用选项 1",
    "输入 4 · 未引用选项 1、2",
  ];
  await coverageToggle.press("Enter");
  await expect(coverageRows).toHaveText(mixedCoverage);
  await expect(coverage).not.toContainText(/SECRET-|fixture-|alpha|beta|gamma|delta/);
  await newer.getByText("预演条件分支", { exact: true }).press("Enter");
  const missingChoices = newRehearsal.locator("div[aria-live]");
  const branchSteps = newRehearsal.getByRole("listitem");
  const detailPicker = newRehearsal.getByRole("combobox", { name: "输入 3", exact: true });
  const allMissingChoices = "请选择输入 1（第 6、7 步）、输入 3（第 5 步）的选项。";
  await expect(missingChoices).toHaveText(allMissingChoices);
  await expect(branchSteps).toHaveText([
    "第 1 步 · 条件符合", "第 2 步 · 条件符合", "第 3 步 · 条件符合", "第 4 步 · 条件符合",
    "第 5 步 · 待定", "第 6 步 · 待定", "第 7 步 · 待定",
  ]);
  await newPicker.selectOption("1");
  await expect(missingChoices).toHaveText("请选择输入 3（第 5 步）的选项。");
  await expect(branchSteps.nth(4)).toHaveText("第 5 步 · 待定");
  await expect(branchSteps.nth(5)).toHaveText("第 6 步 · 条件符合");
  await expect(branchSteps.nth(6)).toHaveText("第 7 步 · 条件未满足");
  await detailPicker.selectOption("2");
  await expect(branchSteps.nth(4)).toHaveText("第 5 步 · 条件符合");
  await expect(missingChoices).toBeEmpty();
  await newPicker.selectOption("");
  await expect(missingChoices).toHaveText("请选择输入 1（第 6、7 步）的选项。");
  await expect(branchSteps.nth(4)).toHaveText("第 5 步 · 条件符合");
  await expect(branchSteps.nth(5)).toHaveText("第 6 步 · 待定");
  await expect(branchSteps.nth(6)).toHaveText("第 7 步 · 待定");
  await expect(oldPicker).toHaveValue("1");
  await expect(difference).toHaveText("3 个步骤位置有差异。");
  await expect(newRehearsal).not.toContainText(/SECRET-|fixture-|alpha|beta|gamma|delta/);

  const decisionsOnly = newRehearsal.getByRole("checkbox", { name: "仅显示分支决策", exact: true });
  const unusedPicker = newRehearsal.getByRole("combobox", { name: "输入 4", exact: true });
  await expect(decisionsOnly).not.toBeChecked();
  await unusedPicker.selectOption("2");
  await decisionsOnly.press("Space");
  await expect(decisionsOnly).toBeChecked();
  await expect(branchSteps).toHaveText([
    "第 5 步 · 条件符合", "第 6 步 · 待定", "第 7 步 · 待定",
  ]);
  await expect(detailPicker).toHaveValue("2");
  await expect(unusedPicker).toHaveValue("2");
  await newPicker.selectOption("2");
  await expect(branchSteps).toHaveText([
    "第 5 步 · 条件符合", "第 6 步 · 条件未满足", "第 7 步 · 条件符合",
  ]);
  const resetChoices = newRehearsal.getByRole("button", { name: "清空新版预演选择", exact: true });
  await unusedPicker.focus();
  await page.keyboard.press("Tab");
  await expect(resetChoices).toBeFocused();
  await page.keyboard.press("Space");
  await expect(resetChoices).toBeFocused();
  await expect(decisionsOnly).toBeChecked();
  await expect(newPicker).toHaveValue("");
  await expect(detailPicker).toHaveValue("");
  await expect(unusedPicker).toHaveValue("");
  await expect(missingChoices).toHaveText(allMissingChoices);
  await expect(branchSteps).toHaveText(["第 5 步 · 待定", "第 6 步 · 待定", "第 7 步 · 待定"]);
  await expect(coverageRows).toHaveText(mixedCoverage);
  await expect(oldPicker).toHaveValue("1");
  await expect(difference).toHaveText("3 个步骤位置有差异。");
  await newPicker.selectOption("2");
  await expect(oldOnly.getByRole("listitem")).toHaveCount(5);
  assert.ok(await newRehearsal.evaluate(element => element.scrollWidth <= element.clientWidth + 1));
  await decisionsOnly.press("Space");
  await expect(branchSteps).toHaveCount(7);
  await expect(newPicker).toHaveValue("2");

  await paste(JSON.stringify({
    ...draft,
    inputs: [conditionInputs[0]],
    roles: [...draft.roles, { id: "fixture-verifier", name: "SECRET-VERIFIER", binding: "team" }],
    steps: [
      { ...draft.steps[0], when: conditionStep.when, artifactRoot: "C:/SECRET-REHEARSAL-PATH" },
      { ...draft.steps[1], reviewBefore: true },
      { ...draft.steps[2], role: "fixture-verifier" },
      { ...fictionalStep("fixture-merge", "artifact"), role: "fixture-verifier",
        artifactSource: "second", checkedArtifact: "first-check" },
      { ...fictionalStep("fixture-recheck", "artifact-check"), role: "fixture-verifier",
        artifactSource: "fixture-merge", checkedArtifact: "first-check" },
      { ...draft.steps[4], role: "fixture-verifier",
        artifactSource: "fixture-merge", checkedArtifact: "fixture-recheck" },
      { ...conditionStep, id: "fixture-gated", role: "fixture-verifier", checkedArtifact: "fixture-recheck" },
    ],
  }), next);
  await newer.getByText("预演条件分支", { exact: true }).press("Enter");
  const continuity = newer.getByRole("list", { name: "新版产物交接预演", exact: true }).getByRole("listitem");
  const blocked = newer.getByRole("list", { name: "新版交接受阻步骤", exact: true });
  const matches = "来源符合预演条件";
  const blockedSteps = blocked.getByRole("listitem");
  const blockedSource = "来源暂缓（前序交接受阻）";
  const continuityLines = (source, check) => [
    `第 1 步 → 第 3 步 · 产物引用 · ${source}`,
    "第 2 步 → 第 4 步 · 产物引用 · 来源暂缓（需事前审查）",
    `第 3 步 → 第 4 步 · 核对结果引用 · ${check}`,
    `第 3 步 → 第 5 步 · 核对结果引用 · ${check}`,
    `第 4 步 → 第 5 步 · 产物引用 · ${blockedSource}`,
    `第 4 步 → 第 6 步 · 产物引用 · ${blockedSource}`,
    `第 5 步 → 第 6 步 · 核对结果引用 · ${blockedSource}`,
    `第 5 步 → 第 7 步 · 核对结果引用 · ${blockedSource}`,
  ];
  const expectContinuity = (source, check) => expect(continuity).toHaveText(continuityLines(source, check));
  const trace = (position, sources, origins) =>
    `第 ${position} 步 · 前序交接受阻 · 直接受阻来源 ${sources} · 已知起因 ${origins}`;
  const failed = "第 1 步（条件未满足）";
  const review = "第 2 步（待事前审查）";
  const both = `${failed}、${review}`;
  const reviewOnly = [
    trace(4, "第 2 步", review),
    trace(5, "第 4 步", review),
    trace(6, "第 4 步、第 5 步", review),
  ];
  const pending = reviewOnly.map(line => `${line} · 另有来源待定（第 1 步）`);
  const receipt = newer.getByLabel("预演回执（只读）", { exact: true });
  const showReceipt = newer.getByRole("button", { name: "显示预演回执", exact: true });
  const receiptValue = (option, decision, traces, source, check) => [
    "新版预演回执",
    "仅按定义预演，未执行工作流。",
    `输入 1 · ${option}`,
    `第 1 步 · ${decision}`,
    `第 7 步 · ${decision}`,
    ...traces,
    ...continuityLines(source, check),
  ].join("\n");
  await page.evaluate(() => {
    for (const method of ["write", "writeText"]) {
      navigator.clipboard[method] = async () => { window.workflowCompatibilityCopies.push(method); };
    }
  });
  await expect(receipt).toHaveCount(0);
  await expectContinuity("来源待定", "来源待定");
  await expect(blockedSteps).toHaveText(pending);
  const mixedReceiver = newer.getByRole("region", { name: "新版接收步骤要求", exact: true });
  await mixedReceiver.getByRole("combobox", { name: "按接收步骤核对", exact: true }).selectOption("6");
  const mergedReference = mixedReceiver.getByRole("listitem").first();
  await expect(mergedReference).toContainText("产物引用 · 第 4 步 · 前序交接受阻");
  await expect(mergedReference).toContainText("第 2 步 · 待事前审查");
  await expect(mergedReference).toContainText("第 1 步需要输入 1 选择选项 1，当前未选择");
  await decisionsOnly.press("Space");
  await expect(branchSteps).toHaveText(["第 1 步 · 待定", "第 7 步 · 待定"]);
  await expect(blockedSteps).toHaveText(pending);
  await newPicker.selectOption("2");
  await expectContinuity("来源因条件跳过", blockedSource);
  await expect(branchSteps).toHaveText(["第 1 步 · 条件未满足", "第 7 步 · 条件未满足"]);
  const skipped = [
    trace(3, "第 1 步", failed),
    trace(4, "第 2 步、第 3 步", both),
    trace(5, "第 3 步、第 4 步", both),
    trace(6, "第 4 步、第 5 步", both),
  ];
  await expect(blockedSteps).toHaveText(skipped);
  await expect(receipt).toHaveCount(0);
  await showReceipt.press("Enter");
  const skippedReceipt = receiptValue("选项 2", "条件未满足", skipped, "来源因条件跳过", blockedSource);
  await expect(receipt).toHaveValue(skippedReceipt);
  await expect(receipt).toHaveJSProperty("readOnly", true);
  await page.keyboard.press("Tab");
  await expect(receipt).toBeFocused();
  await receipt.press("Control+a");
  assert.equal(await receipt.evaluate(textarea =>
    textarea.value.slice(textarea.selectionStart, textarea.selectionEnd),
  ), skippedReceipt);
  await expect(old.getByLabel("预演回执（只读）", { exact: true })).toHaveCount(0);
  assert.equal(page.viewportSize().width, 390);
  assert.ok(await box.evaluate(element => element.scrollWidth <= element.clientWidth + 1));
  await newPicker.selectOption("1");
  await expectContinuity(matches, matches);
  const matched = [...reviewOnly, trace(7, "第 5 步", review)];
  await expect(blockedSteps).toHaveText(matched);
  await expect(receipt).toHaveValue(receiptValue("选项 1", "条件符合", matched, matches, matches));
  await expect(coverageRows).toHaveText(["输入 1 · 已引用选项 1（2 步） · 未引用选项 2"]);
  await resetChoices.press("Space");
  await expect(newPicker).toHaveValue("");
  await expectContinuity("来源待定", "来源待定");
  await expect(blockedSteps).toHaveText(pending);
  await expect(receipt).toHaveValue(receiptValue(
    "未选择", "待定", pending, "来源待定", "来源待定",
  ));
  await expect(newer).not.toContainText(/SECRET-|fictional-artifact-draft|fixture-|alpha|beta|first-check|second-check|虚构步骤|整理虚构材料/);

  await paste(draftJson, next);
  await expect(coverageToggle).toHaveCount(0);
  await newer.getByText("预演产物交接", { exact: true }).press("Enter");
  await expect(receipt).toHaveCount(0);
  const draftHandoffs = [
    `第 1 步 → 第 3 步 · 产物引用 · ${matches}`,
    `第 2 步 → 第 4 步 · 产物引用 · ${matches}`,
    `第 3 步 → 第 5 步 · 核对结果引用 · ${matches}`,
  ];
  await expect(continuity).toHaveText(draftHandoffs);
  await expect(blocked).toHaveCount(0);
  await showReceipt.press("Enter");
  await expect(receipt).toHaveValue([
    "新版预演回执", "仅按定义预演，未执行工作流。", ...draftHandoffs,
  ].join("\n"));
  assert.deepEqual(await page.evaluate(() => window.workflowCompatibilityCopies), [comparedSummary]);

  const choices = Array.from({ length: 32 }, (_, index) => `private-option-${index + 1}`);
  await paste(JSON.stringify({
    ...draft, inputs: [{ ...conditionInputs[0], choices }],
    steps: [{ ...draft.steps[0], exclusiveInput: conditionInputs[0].id }, ...draft.steps.slice(1)],
  }), next);
  await expect(newer.getByText("预演条件分支", { exact: true })).toHaveCount(0);
  await coverageToggle.press("Enter");
  await expect(coverageRows).toHaveText([
    `输入 1 · 未引用选项 ${choices.map((_, index) => index + 1).join("、")}`,
  ]);
  assert.equal(page.viewportSize().width, 390);
  assert.ok(await coverage.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    return bounds.left >= 0 && bounds.right <= document.documentElement.clientWidth + 1
      && element.scrollWidth <= element.clientWidth + 1;
  }));

  await box.getByRole("button",{name:"清空新版",exact:true}).press("Enter");
  await expect(coverageToggle).toHaveCount(0);
  await box.getByRole("button",{name:"清空旧版",exact:true}).press("Enter");
  await expect(box.getByRole("status")).toHaveCount(0);
  const submitProbe = "offline-starter-submit-proof";
  await page.evaluate(id=>{
    const form=document.createElement("form");
    form.id=id; form.hidden=true; form.dataset.submissions="0";
    form.addEventListener("submit",event=>{event.preventDefault(); form.dataset.submissions=String(Number(form.dataset.submissions)+1);});
    document.body.append(form);
  },submitProbe);
  const activate=async (group,name,key)=>{
    const button=group.getByRole("button",{name,exact:true});
    await button.evaluate((element,id)=>element.setAttribute("form",id),submitProbe);
    if(key) await button.press(key); else await button.click();
    await expect(page.locator("#"+submitProbe)).toHaveAttribute("data-submissions","0");
  };
  await old.getByText("旧版离线入门示例",{exact:true}).press("Enter");
  await expect(box.getByRole("status")).toHaveCount(0);
  await activate(old,"预览 文本 示例","Enter");
  await expect(old.getByRole("status")).toContainText("结构已预览");
  await expect(newer.getByRole("status")).toHaveCount(0);
  await old.getByText("预演条件分支",{exact:true}).press("Enter");
  await oldPicker.selectOption("1");
  await expect(oldOnly).toContainText("第 2 步 · 条件未满足");
  await oldPicker.selectOption("2");
  await expect(oldOnly).toContainText("第 2 步 · 条件符合");
  await paste(valid,next);
  await newer.getByText("新版离线入门示例",{exact:true}).click();
  const newFlow=dataflow.getByRole("region",{name:"新版数据流",exact:true});
  await expect(newFlow.getByRole("listitem")).toHaveCount(2);
  await expect(newer.getByText("查看示例 JSON",{exact:true})).toHaveCount(0);
  await activate(newer,"用 Git 提交 示例替换新版预览");
  await expect(newer.locator("dd").last()).toHaveText("Git 提交");
  await newer.getByText("查看示例 JSON",{exact:true}).press("Enter");
  await expect(newer.locator("pre")).toBeVisible();
  await expect(newer.locator("pre")).toContainText('"reviewBefore": true');
  assert.ok(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  await activate(newer,"用 产物与 SHA-256 示例替换新版预览","Space");
  await expect(newer.locator("dd").last()).toHaveText("产物与 SHA-256");
  await activate(newer,"用 核对前序产物 示例替换新版预览");
  await expect(newFlow.getByRole("listitem")).toHaveText(["第 1 步 → 第 2 步 · 产物引用","第 2 步 → 第 3 步 · 核对结果引用"]);
  await expect(oldPicker).toHaveValue("2");
  await expect(input).toHaveValue("");
  await expect(next).toHaveValue("");
  await paste(valid,next);
  await expect(newer.getByText("查看示例 JSON",{exact:true})).toHaveCount(0);
  await expect(newer).not.toContainText(/SECRET-|alpha|beta/);
  await expect(page.locator("#"+submitProbe)).toHaveAttribute("data-submissions","0");
  assert.ok(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1));

  const choiceStatus = box.getByRole("status", { name: "选项列表比较", exact: true });
  const choiceChanges = box.getByRole("list", { name: "选项列表差异", exact: true });
  const choiceInput = (id, choices) => ({ id: `fixture-${id}`, name: "SECRET-CHOICES", choices });
  const choiceRecipe = JSON.parse(conditionRecipe(conditionStep, [
    ...conditionInputs, choiceInput("retired", ["private-old"]),
  ]));
  await paste(JSON.stringify(choiceRecipe));
  await paste(conditionRecipe(conditionStep, [
    choiceInput("detail", [" alpha ", "beta"]),
    choiceInput("mode", ["alpha", "gamma"]),
    choiceInput("added", ["private-new"]),
  ]), next);
  await expect(choiceStatus).toHaveText("3 个输入的选项列表有差异。");
  await expect(choiceChanges.getByRole("listitem")).toHaveText([
    "选项列表有变化 · 输入 1（2 项） → 输入 2（2 项）",
    "移除选项列表 · 输入 3（1 项） → 未声明",
    "新增选项列表 · 未声明 → 输入 3（1 项）",
  ]);
  await expect(box).not.toContainText(/SECRET-|fictional-artifact-draft|fixture-|alpha|beta|gamma|private-(old|new)/);

  await paste(JSON.stringify({ ...choiceRecipe, version: "2.0.0" }), next);
  await expect(choiceStatus).toHaveText("选项列表一致。");
  await expect(choiceChanges).toHaveCount(0);

  const [mode, detail, ...otherInputs] = choiceRecipe.inputs;
  await paste(JSON.stringify({
    ...choiceRecipe,
    inputs: [mode, { ...detail, choices: [...detail.choices].reverse() }, ...otherInputs],
  }), next);
  await expect(difference).toHaveText("所比较的步骤结构一致。");
  await expect(choiceStatus).toHaveText("1 个输入的选项列表有差异。");
  await expect(choiceChanges.getByRole("listitem")).toHaveText([
    "选项列表有变化 · 输入 2（2 项） → 输入 2（2 项）",
  ]);
  await expect(box).not.toContainText(/SECRET-|fictional-artifact-draft|fixture-|alpha|beta|private-old/);

  await paste(JSON.stringify({ ...choiceRecipe, id: "fixture-unrelated" }), next);
  await expect(choiceStatus).toHaveText("工作流定义标识不同，无法比较选项列表。");
  await expect(choiceChanges).toHaveCount(0);

  await paste(JSON.stringify({
    ...choiceRecipe, inputs: [{ ...choiceRecipe.inputs[0], default: "alpha" }, ...choiceRecipe.inputs.slice(1)],
  }), next);
  await expect(newer.getByRole("status")).toHaveText("新版无法预览：工作流版本或定义用法不受支持。");
  await expect(choiceStatus).toHaveCount(0);
  await page.evaluate(() => Object.defineProperty(crypto, "subtle", { configurable: true, value: undefined }));
  await paste(JSON.stringify(choiceRecipe), next);
  await expect(choiceStatus).toHaveText("无法比较选项列表。");
  await expect(choiceChanges).toHaveCount(0);

  const roleStatus = box.getByRole("status", { name: "步骤角色比较", exact: true });
  const roleChanges = box.getByRole("list", { name: "步骤角色差异", exact: true });
  const roleStep = (id, role) => ({
    id: `role-diff-${id}`, role, name: "SECRET-STEP", prompt: "SECRET-PROMPT", output: "text",
  });
  const roleRecipe = {
    ...draft, id: "role-diff-recipe", name: "SECRET-RECIPE",
    roles: [
      { id: "role-diff-author", name: "SECRET-AUTHOR", binding: "invoker" },
      { id: "role-diff-reviewer", name: "SECRET-REVIEWER", binding: "invoker" },
      { id: "role-diff-runner", name: "SECRET-RUNNER", binding: "team" },
    ],
    steps: [
      roleStep("assigned", "role-diff-author"),
      roleStep("retired", "role-diff-author"),
      roleStep("rebound", "role-diff-runner"),
    ],
  };
  const [assigned, retired, rebound] = roleRecipe.steps;
  const [author, reviewer, runner] = roleRecipe.roles;
  await paste(JSON.stringify(roleRecipe));
  await paste(JSON.stringify({
    ...roleRecipe, version: "2.0.0",
    roles: [runner, author, reviewer].map(role => ({ ...role, name: "SECRET-RENAMED" })),
    steps: [rebound, assigned, retired],
  }), next);
  await expect(roleStatus).toHaveText("未发现匹配步骤的角色差异。");
  await expect(roleChanges).toHaveCount(0);

  const changedRoles = {
    ...roleRecipe, version: "2.0.0",
    roles: [{ ...runner, binding: "invoker" }, author, reviewer],
    steps: [
      rebound,
      roleStep("added", reviewer.id),
      { ...assigned, role: reviewer.id },
    ],
  };
  await paste(JSON.stringify(changedRoles), next);
  await expect(roleStatus).toHaveText("2 个步骤的角色有差异。");
  await expect(roleChanges.getByRole("listitem")).toHaveText([
    "旧版第 1 步 → 新版第 3 步 · 角色改派 · 旧版角色 1（调用方） → 新版角色 3（调用方）",
    "旧版第 3 步 → 新版第 1 步 · 同一角色的绑定变化 · 旧版角色 3（小队） → 新版角色 1（调用方）",
  ]);
  await expect(box).not.toContainText(/SECRET-|role-diff-/);

  await paste(JSON.stringify({ ...changedRoles, id: "role-diff-unrelated" }), next);
  await expect(roleStatus).toHaveText("工作流定义标识不同，无法比较步骤角色。");
  await expect(roleChanges).toHaveCount(0);
  await paste("not-json", next);
  await expect(roleStatus).toHaveCount(0);
  await expect(roleChanges).toHaveCount(0);

  const handoffRecipe = {
    ...roleRecipe,
    inputs: [conditionInputs[0]],
    roles: [author, reviewer],
    steps: [
      { ...roleStep("source", author.id), output: "artifact", when: conditionStep.when,
        artifactRoot: "E:/SECRET-HANDOFF-PATH" },
      { ...roleStep("verify", reviewer.id), output: "artifact-check", artifactSource: "role-diff-source" },
      { ...roleStep("receive", reviewer.id), checkedArtifact: "role-diff-verify" },
      { ...roleStep("gate", author.id), output: "artifact", reviewBefore: true },
      { ...roleStep("blocked", reviewer.id), artifactSource: "role-diff-gate" },
    ],
  };
  const checklist = side => box.getByRole("region", { name: `${side}角色交接清单`, exact: true });
  const oldChecklist = checklist("旧版");
  const newChecklist = checklist("新版");
  const rolePicker = oldChecklist.getByRole("combobox", { name: "核对角色", exact: true });
  const confirmation = region => region.getByRole("checkbox", { name: "已人工核对清单（本次预演）", exact: true });
  const oldConfirmation = confirmation(oldChecklist);
  const newConfirmation = confirmation(newChecklist);
  const roleRows = oldChecklist.getByRole("list", { name: "角色步骤", exact: true }).getByRole("listitem");
  const oldToggle = old.getByText("预演条件分支", { exact: true });
  await paste(JSON.stringify(handoffRecipe));
  await paste(JSON.stringify(handoffRecipe), next);
  await oldToggle.press("Enter");
  await expect(oldToggle).toBeFocused();
  await newer.getByText("预演条件分支", { exact: true }).press("Space");
  await expect(rolePicker.getByRole("option")).toHaveText(["角色 1（调用方）", "角色 2（调用方）"]);
  await expect(roleRows).toHaveCount(2);
  await expect(roleRows.first()).toContainText("第 1 步 · 待定");
  await expect(roleRows.first()).toContainText("产物引用 · 发送至角色 2 第 2 步");
  await expect(roleRows.last()).toContainText("第 4 步 · 待事前审查");
  await rolePicker.selectOption("2");
  await expect(roleRows).toHaveCount(3);
  await expect(roleRows.first()).toContainText("第 2 步 · 待定");
  await expect(roleRows.first()).toContainText("待选输入 1");
  await expect(roleRows.first()).toContainText("产物引用 · 接收自角色 1 第 1 步");
  await expect(roleRows.nth(1)).toContainText("核对结果引用 · 接收自角色 2 第 2 步");
  await expect(roleRows.last()).toContainText("第 5 步 · 前序交接受阻");
  await expect(roleRows.last()).toContainText("已知起因 第 4 步（待事前审查）");
  const readySteps = roleRows.getByText(/第 \d+ 步 · 预演就绪/);
  await expect(readySteps).toHaveCount(0);
  await rolePicker.focus();
  await page.keyboard.press("Tab");
  await expect(oldConfirmation).toBeFocused();
  await page.keyboard.press("Space");
  await expect(oldConfirmation).toBeChecked();
  await expect(readySteps).toHaveCount(0);

  await newPicker.selectOption("1");
  await newConfirmation.press("Space");
  await expect(oldConfirmation).toBeChecked();
  await oldPicker.selectOption("2");
  await expect(oldConfirmation).not.toBeChecked();
  await expect(roleRows.first()).toContainText("已知起因 第 1 步（条件未满足）");
  await expect(roleRows.first()).toContainText("对方步骤条件未满足，跳过");
  await expect(readySteps).toHaveCount(0);
  await oldPicker.selectOption("1");
  await expect(readySteps).toHaveText(["第 2 步 · 预演就绪", "第 3 步 · 预演就绪"]);
  await oldConfirmation.press("Space");
  await rolePicker.selectOption("1");
  await expect(oldConfirmation).not.toBeChecked();
  await oldConfirmation.press("Space");
  await oldOnly.getByRole("button", { name: "清空旧版预演选择", exact: true }).press("Enter");
  await expect(oldConfirmation).not.toBeChecked();
  await expect(roleRows.first()).toContainText("第 1 步 · 待定");
  await oldConfirmation.press("Space");
  await oldToggle.press("Space");
  await expect(oldChecklist).toHaveCount(0);
  await oldToggle.press("Enter");
  await expect(oldConfirmation).not.toBeChecked();
  await oldConfirmation.press("Space");
  await paste(JSON.stringify({ ...handoffRecipe, version: "2.0.0" }));
  await oldToggle.press("Enter");
  await expect(oldConfirmation).not.toBeChecked();
  await expect(newConfirmation).toBeChecked();
  await expect(newPicker).toHaveValue("1");

  await oldConfirmation.press("Space");
  const inspectionToggle = page.getByText("预览工作流定义", { exact: true });
  await inspectionToggle.press("Enter");
  await expect(box.locator('section[aria-label$="角色交接清单"]')).toHaveCount(0);
  await inspectionToggle.press("Enter");
  await expect(oldConfirmation).not.toBeChecked();
  await expect(newConfirmation).not.toBeChecked();
  await expect(input).toHaveValue("");
  await expect(next).toHaveValue("");
  assert.doesNotMatch(await box.evaluate(element => element.outerHTML), /SECRET-|role-diff-|fixture-mode|\balpha\b|\bbeta\b/);
 });
 await settingsFixture(browser, url, async page => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByText("预览工作流定义", { exact: true }).press("Enter");
  const box = page.getByRole("region", { name: "工作流离线预览", exact: true });
  const pane = side => box.getByRole("group", { name: side, exact: true });
  const requirements = side => pane(side).getByRole("region", { name: `${side}接收步骤要求`, exact: true });
  const receiver = side => requirements(side).getByRole("combobox", { name: "按接收步骤核对", exact: true });
  const branch = side => pane(side).getByRole("region", { name: `${side}条件预演`, exact: true });
  const input = (side, number) => branch(side).getByRole("combobox", { name: `输入 ${number}`, exact: true });
  const button = (scope, name) => scope.getByRole("button", { name, exact: true });
  const openBranch = side => pane(side).getByText("预演条件分支", { exact: true }).press("Enter");

  const step = (id, role, output) => ({ id, role, output, name: "PRIVATE-STEP", prompt: "PRIVATE-PROMPT" });
  const recipe = {
    schemaVersion: 1, id: "receiver-fixture", version: "1", name: "PRIVATE-WORKFLOW",
    inputs: [
      { id: "producer-choice", name: "PRIVATE-INPUT", choices: ["private-a", "private-b"] },
      { id: "receiver-choice", name: "PRIVATE-INPUT", choices: ["private-c", "private-d"] },
    ],
    roles: [
      { id: "producer-role", name: "PRIVATE-ROLE", binding: "invoker" },
      { id: "receiver-role", name: "PRIVATE-ROLE", binding: "team" },
    ],
    steps: [
      { ...step("fixture-source", "producer-role", "artifact"), artifactRoot: "E:/PRIVATE-PATH",
        when: { input: "producer-choice", equals: "private-b" } },
      { ...step("fixture-check", "receiver-role", "artifact-check"), artifactSource: "fixture-source" },
      { ...step("fixture-review", "producer-role", "artifact"), reviewBefore: true },
      { ...step("fixture-receive", "receiver-role", "text"), artifactSource: "fixture-review",
        checkedArtifact: "fixture-check", when: { input: "receiver-choice", equals: "private-c" } },
    ],
  };
  async function paste(side, value) {
    await pane(side).getByRole("textbox", { name: `${side} JSON`, exact: true }).fill(JSON.stringify(value));
    await button(pane(side), `预览${side} JSON`).press("Enter");
    await openBranch(side);
  }
  await page.evaluate(() => {
    window.receiverClipboardWrites = [];
    const record = async () => { window.receiverClipboardWrites.push(true); };
    Object.defineProperty(navigator, "clipboard", { value: { write: record, writeText: record } });
  });
  await paste("旧版", recipe);
  await paste("新版", recipe);
  const old = requirements("旧版");
  const rows = old.getByRole("list", { name: "接收引用", exact: true }).getByRole("listitem");
  const upstream = input("旧版", 1);
  const gate = input("旧版", 2);
  const check = rows.first();
  const artifact = rows.last();
  const review = "产物引用 · 第 3 步 · 待事前审查";
  const checkLine = status => `核对结果引用 · 第 2 步 · ${status}`;
  const rolePlan = side => pane(side).getByRole("list", { name: `${side}分支角色预演`, exact: true });
  const oldRoles = rolePlan("旧版").getByRole("listitem");
  const producerRole = (ready, outcome) =>
    `角色 1（调用方） · 预演就绪 ${ready}/2 步 · 无条件 1 步 · 第 1 步需输入 1 的选项 2（${outcome}）`;
  const receiverRole = (ready, outcome) =>
    `角色 2（小队） · 预演就绪 ${ready}/2 步 · 无条件 1 步 · 第 4 步需输入 2 的选项 1（${outcome}）`;
  const pendingRoles = [producerRole(0, "待定"), receiverRole(0, "待定")];
  await expect(oldRoles).toHaveText(pendingRoles);
  await receiver("新版").selectOption("4");
  await input("新版", 1).selectOption("1");
  await expect(receiver("旧版").getByRole("option")).toHaveText(["第 2 步 · 角色 2", "第 4 步 · 角色 2"]);
  await receiver("旧版").selectOption("4");
  await expect(old).toContainText("第 4 步需要输入 2 选择选项 1，当前未选择");
  await expect(rows).toHaveCount(0);
  await expect(old.getByRole("button")).toHaveText(["定位输入 2"]);
  await button(old, "定位输入 2").press("Enter");
  await expect(gate).toBeFocused();
  await expect(gate).toHaveValue("");
  await upstream.selectOption("1");
  await gate.selectOption("2");
  await expect(oldRoles).toHaveText([producerRole(0, "条件未满足"), receiverRole(0, "条件未满足")]);
  await expect(old).toContainText("第 4 步 · 条件未满足，跳过");
  await expect(rows).toHaveCount(0);
  await expect(old.getByRole("button")).toHaveCount(0);

  await upstream.selectOption("");
  await gate.selectOption("1");
  await branch("旧版").getByRole("checkbox", { name: "仅显示分支决策", exact: true }).press("Space");
  await expect(rows).toHaveCount(2);
  await expect(check).toContainText(checkLine("待定"));
  await expect(check).toContainText("第 1 步需要输入 1 选择选项 2，当前未选择");
  await expect(artifact).toHaveText(review);
  await button(old, "定位输入 1").press("Space");
  await expect(upstream).toBeFocused();
  await expect(upstream).toHaveValue("");
  await expect(gate).toHaveValue("1");
  await expect(input("新版", 1)).toHaveValue("1");
  await upstream.selectOption("1");
  await expect(check).toContainText(checkLine("前序交接受阻"));
  await expect(check).toContainText("第 1 步需要输入 1 选择选项 2，当前为选项 1");
  await expect(artifact).toHaveText(review);
  await button(old, "定位输入 1").press("Enter");
  await expect(upstream).toBeFocused();
  await expect(upstream).toHaveValue("1");
  assert.doesNotMatch(await old.evaluate(element => element.outerHTML),
    /PRIVATE-|private-[a-d]|fixture-|receiver-fixture|(?:producer|receiver)-(?:choice|role)/);
  assert.ok(await old.evaluate(element => element.scrollWidth <= element.clientWidth + 1));
  await upstream.selectOption("2");
  await expect(rows).toHaveText([checkLine("符合预演条件"), review]);
  await expect(old.getByRole("button")).toHaveCount(0);
  await expect(receiver("旧版")).toHaveValue("4");
  await expect(oldRoles).toHaveText([
    producerRole(1, "条件符合，预演就绪"), receiverRole(1, "条件符合，前序交接受阻"),
  ]);
  await expect(rolePlan("新版").getByRole("listitem")).toHaveText([
    producerRole(0, "条件未满足"), receiverRole(0, "待定"),
  ]);
  assert.ok(await rolePlan("旧版").evaluate(element => element.scrollWidth <= element.clientWidth + 1));
  assert.doesNotMatch(await rolePlan("旧版").evaluate(element => element.outerHTML),
    /PRIVATE-|private-[a-d]|fixture-|receiver-fixture|(?:producer|receiver)-(?:choice|role)/);
  await button(branch("旧版"), "清空旧版预演选择").press("Space");
  await expect(oldRoles).toHaveText(pendingRoles);

  await paste("旧版", { ...recipe, steps: [...recipe.steps.slice(0, 3), { ...recipe.steps[3], reviewBefore: true }] });
  await expect(receiver("旧版")).toHaveValue("2");
  await receiver("旧版").selectOption("4");
  await upstream.selectOption("2");
  await gate.selectOption("1");
  await expect(old).toContainText("第 4 步 · 待事前审查");
  await expect(rows).toHaveText([checkLine("符合预演条件"), review]);
  await paste("旧版", { ...recipe, steps: recipe.steps.map((step, index) =>
    index === 2 ? { ...step, reviewBefore: undefined } : step) });
  await receiver("旧版").selectOption("4");
  await upstream.selectOption("2");
  await gate.selectOption("1");
  await expect(rows).toHaveText([checkLine("符合预演条件"), "产物引用 · 第 3 步 · 符合预演条件"]);
  await expect(old.getByRole("button")).toHaveCount(0);
  await box.getByText("比较分支情景", { exact: true }).press("Enter");
  const sharedScenario = box.getByRole("region", { name: "分支情景比较", exact: true });
  const sharedA = sharedScenario.getByRole("combobox", { name: "旧版输入 1 → 新版输入 1", exact: true });
  const sharedB = sharedScenario.getByRole("combobox", { name: "旧版输入 2 → 新版输入 2", exact: true });
  const compared = sharedScenario.getByRole("region", { name: "接收要求变化", exact: true });
  const changedOnly = compared.getByRole("checkbox", { name: "仅显示要求变化", exact: true });
  const fourth = compared.getByRole("list", { name: "接收要求比较", exact: true }).locator(":scope > li")
    .filter({ hasText: "旧版第 4 步 → 新版第 4 步" });
  await expect(fourth).toContainText("待定 → 待定");
  await sharedA.selectOption("2");
  await sharedB.selectOption("1");
  await changedOnly.press("Space");
  await expect(fourth).toBeVisible();
  await expect(fourth).toContainText("新增要求 · 新版 第 3 步待事前审查");
  await expect(fourth).toContainText("前序交接受阻");
  await expect(sharedScenario.getByRole("checkbox", { name: "仅显示预测变化", exact: true })).not.toBeChecked();
  await expect(compared).not.toContainText(/PRIVATE-|private-[a-d]|fixture-|producer-choice/);
  assert.ok(await compared.evaluate(element => element.scrollWidth <= element.clientWidth + 1));
  await button(pane("旧版"), "清空旧版").press("Enter");
  await expect(old).toHaveCount(0);
  await expect(receiver("新版")).toHaveValue("4");
  await expect(input("新版", 1)).toHaveValue("1");
  const starters = pane("旧版").getByText("旧版离线入门示例", { exact: true });
  await starters.press("Enter");
  await button(pane("旧版"), "预览 文本 示例").press("Enter");
  await openBranch("旧版");
  await expect(old).toHaveCount(0);
  await button(pane("旧版"), "用 核对前序产物 示例替换旧版预览").press("Enter");
  await pane("旧版").getByText("预演产物交接", { exact: true }).press("Enter");
  await expect(receiver("旧版").getByRole("option")).toHaveText(["第 2 步 · 角色 1", "第 3 步 · 角色 1"]);

  const conflictTitle = old.getByText("此交接的条件无法同时满足", { exact: true });
  await expect(conflictTitle).toHaveCount(0);
  await pane("旧版").getByText("查看示例 JSON", { exact: true }).press("Enter");
  const starter = JSON.parse(await pane("旧版").locator("pre").innerText());
  const [source, verify, summary] = starter.steps;
  const first = { input: "producer-choice", equals: "private-a" };
  const second = { ...first, equals: "private-b" };
  const producer = { ...source, when: first };
  const consumer = { ...summary, when: second };
  async function loadSteps(steps, position = "3") {
    await paste("旧版", { ...starter, inputs: recipe.inputs, steps });
    await receiver("旧版").selectOption(position);
  }

  const explanation = "输入 1：第 1 步需要选项 1，第 3 步需要选项 2。";
  const conflictLine = old.getByText(explanation, { exact: true });
  await loadSteps([producer, verify, consumer]);
  for (const [selection, state] of [
    ["", "第 3 步 · 待定"],
    ["1", "第 3 步 · 条件未满足，跳过"],
    ["2", checkLine("前序交接受阻")],
  ]) {
    await upstream.selectOption(selection);
    await expect(old).toContainText(state);
    await expect(conflictTitle).toBeVisible();
    await expect(conflictLine).toBeVisible();
  }
  await expect(old.getByText("更改预演选择无法解决，请核对工作流定义。", { exact: true })).toBeVisible();
  await button(old.locator("p").filter({ hasText: explanation }), "定位输入 1").press("Space");
  await expect(upstream).toBeFocused();
  await expect(upstream).toHaveValue("2");
  await expect(gate).toHaveValue("");
  await expect(receiver("旧版")).toHaveValue("3");
  await expect(input("新版", 1)).toHaveValue("1");
  assert.doesNotMatch(await old.evaluate(element => element.outerHTML),
    /PRIVATE-|private-[a-d]|producer-choice|receiver-choice|collect|verify|summarize/);
  assert.ok(await old.evaluate(element => element.scrollWidth <= element.clientWidth + 1));

  await loadSteps([producer, { ...verify, reviewBefore: true }, { ...consumer, artifactSource: source.id }]);
  await upstream.selectOption("2");
  await expect(conflictLine).toBeVisible();
  await expect(rows.last()).toHaveText(checkLine("待事前审查"));

  const index = old.getByRole("list", { name: "条件冲突的接收步骤", exact: true });
  const items = index.getByRole("listitem");
  const picker = receiver("旧版");
  const other = { input: "receiver-choice", equals: "private-c" };
  await loadSteps([
    producer,
    { ...verify, when: other },
    { ...consumer, output: "artifact", artifactSource: source.id },
    { ...summary, id: "fixture-compatible", when: first },
    { ...summary, id: "fixture-final", artifactSource: consumer.id,
      when: { ...other, equals: "private-d" } },
  ], "2");
  const expectedIndex = ["第 3 步（输入 1）", "第 5 步（输入 1、2）"];
  await expect(items).toHaveText(expectedIndex);
  await expect(index.getByRole("button")).toHaveCount(0);
  await expect(picker.getByRole("option")).toHaveText([
    "第 2 步 · 角色 1", "第 3 步 · 角色 1 · 条件冲突",
    "第 4 步 · 角色 1", "第 5 步 · 角色 1 · 条件冲突",
  ]);
  await expect(conflictTitle).toHaveCount(0);
  await upstream.selectOption("1");
  await gate.selectOption("1");
  await picker.press("End");
  await expect(picker).toBeFocused();
  await expect(picker).toHaveValue("5");
  await expect(old.locator("p > span")).toHaveText([
    explanation,
    "输入 2：第 2 步需要选项 1，第 5 步需要选项 2。",
  ]);
  await expect(items).toHaveText(expectedIndex);
  await expect(old.getByRole("button")).toHaveText(["定位输入 1", "定位输入 2"]);
  await page.keyboard.press("Tab");
  await expect(button(old, "定位输入 1")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(upstream).toBeFocused();
  await expect(upstream).toHaveValue("1");
  await expect(gate).toHaveValue("1");
  await expect(receiver("新版")).toHaveValue("4");
  await expect(input("新版", 1)).toHaveValue("1");
  assert.equal(page.viewportSize().width, 390);
  assert.ok(await old.evaluate(element => element.scrollWidth <= element.clientWidth + 1));
  assert.doesNotMatch(await old.evaluate(element => element.outerHTML),
    /PRIVATE-|private-[a-d]|producer-choice|receiver-choice|fixture-|collect|verify|summarize/);

  await picker.press("ArrowUp");
  await expect(picker).toHaveValue("4");
  await expect(conflictTitle).toHaveCount(0);
  await picker.press("ArrowUp");
  await expect(picker).toHaveValue("3");
  await expect(old.locator("p > span")).toHaveText([explanation]);

  await loadSteps([producer, verify, { ...consumer, when: first }]);
  await expect(conflictTitle).toHaveCount(0);
  await expect(index).toHaveCount(0);
  await loadSteps([producer, verify, { ...consumer, when: { input: "receiver-choice", equals: "private-d" } }]);
  await expect(conflictTitle).toHaveCount(0);
  await expect(index).toHaveCount(0);
  await loadSteps([
    { ...source, id: "fixture-unrelated", when: second },
    producer, verify, { ...consumer, when: first },
  ], "4");
  await expect(conflictTitle).toHaveCount(0);
  await expect(index).toHaveCount(0);

  assert.deepEqual(await page.evaluate(() => window.receiverClipboardWrites), []);
 });
}
async function checkWorkflowFilePreview(browser,url) {
 await settingsFixture(browser,url,async page=>{
  await page.evaluate(()=>{
    const original=File.prototype.arrayBuffer;
    File.prototype.arrayBuffer=function(){
      if(this.name!=="OLD-PENDING.json")return original.call(this);
      let release;
      const gate = new Promise(resolve => { release = resolve; });
      const read = gate.then(() => original.call(this));
      window.workflowPreviewFileGate = { release, read };
      return read;
    };
  });
  const valid={schemaVersion:1,id:"file-fixture",name:"PRIVATE-WORKFLOW中",version:"1",
    inputs:[],roles:[{id:"runner",name:"PRIVATE-ROLE",binding:"team"}],
    steps:[{id:"run",name:"PRIVATE-STEP",role:"runner",prompt:"PRIVATE-PROMPT",output:"text"}]};
  const json = JSON.stringify(valid);
  const atLimit = json + " ".repeat(64 * 1024 - Buffer.byteLength(json));
  const box=page.getByRole("region",{name:"工作流离线预览",exact:true});
  await page.getByText("预览工作流定义",{exact:true}).press("Enter");
  const old=box.getByRole("group",{name:"旧版",exact:true}), next=box.getByRole("group",{name:"新版",exact:true});
  const input=old.getByRole("textbox",{name:"旧版 JSON",exact:true});
  const preview = old.getByRole("button", {name:"预览旧版 JSON",exact:true});
  const oldStatus = old.getByRole("status");
  const nextStatus = next.getByRole("status");
  const diff=box.getByRole("status",{name:"结构差异",exact:true});
  await old.locator("input[type=file]").setInputFiles({name:"OLD-PENDING.json",mimeType:"application/json",buffer:Buffer.from("invalid delayed")});
  await expect(oldStatus).toHaveText("正在读取旧版。");
  await next.locator("input[type=file]").setInputFiles({name:"NEW-PRIVATE.json",mimeType:"application/json",buffer:Buffer.from(atLimit)});
  await expect(nextStatus).toHaveText("新版结构已预览，未验证可运行性。");
  await input.fill(atLimit);
  await expect(input).toHaveValue(atLimit);
  await expect(oldStatus).toHaveText("正在读取旧版。");
  await expect(diff).toHaveCount(0);
  await input.press("Tab");
  await expect(preview).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(diff).toContainText("所比较的步骤结构一致");
  await expect(input).toHaveValue("");
  await page.evaluate(async () => {
    const { release, read } = window.workflowPreviewFileGate;
    release();
    await read;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    delete window.workflowPreviewFileGate;
  });
  await expect(diff).toContainText("所比较的步骤结构一致");
  await expect(oldStatus).toHaveText("旧版结构已预览，未验证可运行性。");
  await expect(box).not.toContainText(/PRIVATE-|OLD-PENDING|invalid delayed/);

  const tooDeep = `${json.slice(0, -1)},"extra":${"[".repeat(16)}0${"]".repeat(16)}}`;
  for (const [source, message] of [
    ["invalid pasted", "旧版无法预览：JSON 格式或定义结构无效。"],
    [`${atLimit} `, "旧版 JSON 超过 64 KiB。"],
    [tooDeep, "旧版无法预览：JSON 格式或定义结构无效。"],
  ]) {
    await input.fill(source);
    await preview.press("Space");
    await expect(oldStatus).toHaveText(message);
    await expect(old.locator("dl")).toHaveCount(0);
    await expect(diff).toHaveCount(0);
    await expect(nextStatus).toHaveText("新版结构已预览，未验证可运行性。");
    await expect(next.locator("dd").last()).toHaveText("文本");
    await expect(input).toHaveValue("");
  }
 });
}
async function checkWorkflowDraftPanePreview(browser, url) {
 await settingsFixture(browser, url, async page => {
  assert.equal(page.viewportSize().width, 390);
  await page.getByText("预览工作流定义", {exact:true}).press("Enter");
  await page.getByText("编写两步工作流草稿", {exact:true}).press("Enter");
  const preview = page.getByRole("region", {name:"工作流离线预览", exact:true});
  const draft = page.getByRole("region", {name:"离线工作流草稿", exact:true});
  const pane = side => preview.getByRole("group", {name:side, exact:true});
  const button = (side, name) => pane(side).getByRole("button", {name, exact:true});
  const routeDraft = side => button(side, `预览草稿到${side}`).press("Enter");
  const textbox = name => draft.getByRole("textbox", {name, exact:true});

  await textbox("负责人角色名称").fill("虚构负责人");
  await textbox("第一步名称").fill("整理条目");
  await textbox("第二步名称").fill("核对条目");
  async function build(name, handoff) {
   await textbox("工作流名称").fill(name);
   await draft.getByRole("checkbox", {name:"第二步核对第一步的产物", exact:true}).setChecked(handoff);
   await expect(button("旧版", "预览草稿到旧版")).toHaveCount(0);
   await expect(button("新版", "预览草稿到新版")).toHaveCount(0);
   await draft.getByRole("button", {name:"查看草稿 JSON", exact:true}).press("Enter");
   assert.equal(JSON.parse(await textbox("草稿 JSON（只读）").inputValue()).name, name);
  }
  async function expectDraftIn(side, handoff) {
   await expect(pane(side).getByRole("status")).toHaveText(`${side}结构已预览，未验证可运行性。`);
   await expect(pane(side).locator("dd").first()).toHaveText("2");
   const outputs = pane(side).locator("dd").last();
   if (handoff) await expect(outputs).toContainText("核对前序产物");
   else await expect(outputs).toHaveText("文本");
   await expect(pane(side).getByRole("textbox", {name:`${side} JSON`, exact:true})).toHaveValue("");
  }

  await build("旧版虚构摘要", false);
  await routeDraft("旧版");
  await expectDraftIn("旧版", false);
  await expect(pane("新版").getByRole("status")).toHaveCount(0);
  await build("新版虚构核对", true);
  await routeDraft("新版");
  await expectDraftIn("新版", true);

  await routeDraft("旧版");
  await expect(button("旧版", "替换旧版")).toBeVisible();
  await expect(button("新版", "替换新版")).toHaveCount(0);
  await expectDraftIn("旧版", false);
  await button("旧版", "取消替换旧版").press("Enter");
  await expect(button("旧版", "替换旧版")).toHaveCount(0);
  await expectDraftIn("旧版", false);
  await expectDraftIn("新版", true);
  await routeDraft("旧版");
  await button("旧版", "替换旧版").press("Enter");
  await expectDraftIn("旧版", true);

  const staleRecipe = {
   schemaVersion:1, id:"stale-fixture", name:"延迟文件用例", version:"1.0.0",
   inputs:[], roles:[{id:"author", name:"虚构编写者", binding:"team"}],
   steps:[{id:"write", name:"摘要", role:"author", prompt:"概括条目。", output:"text"}],
  };
  for (const [side, other, handoff] of [["旧版", "新版", false], ["新版", "旧版", true]]) {
   await build(`${side}延迟读取用例`, handoff);
   await page.evaluate(() => {
    const original = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = function () {
     if (this.name !== "stale-draft-preview.json") return original.call(this);
     File.prototype.arrayBuffer = original;
     let release;
     const gate = new Promise(resolve => { release = resolve; });
     const read = gate.then(() => original.call(this));
     window.workflowDraftFileGate = {release, read};
     return read;
    };
   });
   await pane(side).locator("input[type=file]").setInputFiles({
    name:"stale-draft-preview.json", mimeType:"application/json",
    buffer:Buffer.from(JSON.stringify(staleRecipe)),
   });
   await expect.poll(() => page.evaluate(() => Boolean(window.workflowDraftFileGate))).toBe(true);
   await expect(pane(side).getByRole("status")).toHaveText(`正在读取${side}。`);
   await routeDraft(side);
   await expect(pane(side).getByRole("status")).toHaveText(`正在读取${side}。`);
   await button(side, `替换${side}`).press("Enter");
   await expectDraftIn(side, handoff);
   await page.evaluate(async () => {
    const {release, read} = window.workflowDraftFileGate;
    release();
    await read;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    delete window.workflowDraftFileGate;
   });
   await expectDraftIn(side, handoff);
   await expectDraftIn(other, !handoff);
  }

  for (const side of ["旧版", "新版"]) {
   await button(side, `清空${side}`).press("Enter");
  }
  const condition = draft.getByRole("combobox", {name:"第二步条件", exact:true});
  const json = textbox("草稿 JSON（只读）");
  const show = draft.getByRole("button", {name:"查看草稿 JSON", exact:true});
  const choices = ["材料齐全", "材料待补充"];
  for (const [side, withHandoff, option] of [["旧版", false, 0], ["新版", true, 1]]) {
   await expect(condition).toHaveValue("");
   await build("材料判定用例", withHandoff);
   const baseline = await json.inputValue();
   const recipe = JSON.parse(baseline);
   const [first, second] = recipe.steps;
   assert.deepEqual(recipe.inputs, []);
   assert.equal(Object.hasOwn(second, "when"), false);
   await condition.selectOption(choices[option]);
   await expect(json).toHaveCount(0);
   await show.press("Enter");
   await expect(json).toHaveValue(JSON.stringify({
    ...recipe,
    inputs: [{id:"follow-up-decision", name:"调用时的材料判定", choices}],
    steps: [first, {...second, when:{input:"follow-up-decision", equals:choices[option]}}],
   }, null, 2));

   await routeDraft(side);
   await expectDraftIn(side, withHandoff);
   await pane(side).getByText("预演条件分支", {exact:true}).press("Enter");
   const branch = pane(side).getByRole("region", {name:`${side}条件预演`, exact:true});
   const picker = branch.getByRole("combobox", {name:"输入 1", exact:true});
   await expect(branch).toContainText("第 2 步 · 待定");
   await picker.selectOption(String(2 - option));
   await expect(branch).toContainText("第 2 步 · 条件未满足");
   await picker.selectOption(String(option + 1));
   await expect(branch).toContainText("第 2 步 · 条件符合");

   const edge = preview.getByRole("region", {name:`${side}数据流`, exact:true})
    .getByText("第 1 步 → 第 2 步 · 产物引用", {exact:true});
   await expect(edge).toHaveCount(withHandoff ? 1 : 0);

   await condition.selectOption("");
   await expect(json).toHaveCount(0);
   await show.press("Enter");
   await expect(json).toHaveValue(baseline);
  }

  assert.ok(await preview.evaluate(element => element.scrollWidth <= element.clientWidth + 1));
 });
}

async function checkWorkflowDraftBuilder(browser, url) {
 await settingsFixture(browser, url, async page => {
  assert.equal(page.viewportSize().width, 390);
  await page.getByText("预览工作流定义", {exact:true}).press("Enter");
  const preview = page.getByRole("region", {name:"工作流离线预览", exact:true});
  const compared = {
   schemaVersion: 1, id: "comparison-fixture", name: "对比用例", version: "1",
   inputs: [], roles: [{id:"author", name:"编写者", binding:"invoker"}],
   steps: [{id:"write", name:"写摘要", role:"author", prompt:"概括条目。", output:"text"}],
  };
  async function loadComparedFile(side, recipe) {
   const pane = preview.getByRole("group", {name:side, exact:true});
   await pane.locator("input[type=file]").setInputFiles({
    name: `${side}.json`, mimeType:"application/json", buffer:Buffer.from(JSON.stringify(recipe)),
   });
   await expect(pane.getByRole("status")).toContainText("结构已预览");
  }
  await loadComparedFile("旧版", compared);
  await loadComparedFile("新版", {
   ...compared, steps: [{...compared.steps[0], reviewBefore:true}],
  });
  const changes = preview.getByRole("list", {name:"步骤位置差异", exact:true});
  await expect(changes.getByRole("listitem")).toHaveText("第 1 步 事前审查（无 → 有）");
  const beforeComparison = await changes.innerText();

  await page.getByText("编写两步工作流草稿", {exact:true}).press("Enter");
  const draft = page.getByRole("region", {name:"离线工作流草稿", exact:true});
  const textbox = name => draft.getByRole("textbox", {name, exact:true});
  const output = textbox("草稿 JSON（只读）");
  const show = draft.getByRole("button", {name:"查看草稿 JSON", exact:true});
  const status = draft.getByRole("status");
  const workflow = textbox("工作流名称");
  const second = textbox("第二步名称");
  const workflowName = '交接 "稿" <b>🧪</b>';
  const secondName = "核".repeat(160);
  const issues = draft.getByRole("list", {name:"草稿待处理项", exact:true});
  const groups = issues.locator(":scope > li");
  const review = draft.getByRole("list", {name:"草稿交接核对", exact:true});
  const readiness = review.getByRole("listitem");
  const currentDraft = "当前草稿 · 两步共用负责人角色。";
  const exportedDraft = "草稿 JSON · 两步共用负责人角色。";
  const missingHandoff = "缺少产物交接 · 两步仅输出文本。需要交接时，可启用产物核对。";
  const declaredHandoff = "已声明产物交接 · 第 2 步引用第 1 步的产物进行核对。";
  const binding = draft.getByRole("combobox", {name:"负责人角色绑定", exact:true});
  const invokerNote = "沿用调用方 · 由发起调用的 Agent 承担负责人角色。";
  const teamNote = "待绑定小队成员 · 接手小队须先指定负责人，才能运行工作流。";
  await expect(binding).toHaveAccessibleDescription(invokerNote);
  await expect(readiness).toHaveText([currentDraft, invokerNote, missingHandoff]);
  await expect(show).toBeDisabled();
  await expect(status).toHaveText("");
  await expect(groups).toHaveCount(3);
  await expect(groups.nth(0).getByText("工作流设置", {exact:true})).toBeVisible();
  await expect(groups.nth(0).getByRole("button")).toHaveText(["填写工作流名称", "填写负责人角色名称"]);
  await expect(groups.nth(1).getByText("第 1 步", {exact:true})).toBeVisible();
  await expect(groups.nth(1).getByRole("button")).toHaveText(["填写第一步名称"]);
  const secondGroup = groups.nth(2);
  await expect(secondGroup.getByText("第 2 步", {exact:true})).toBeVisible();
  const secondPromptToggle = draft.getByRole("checkbox", {name:"自定义第二步提示词", exact:true});
  await secondPromptToggle.press("Space");
  await expect(secondGroup.getByRole("button")).toHaveText([
   "填写第二步名称", "填写第二步提示词（非空白，最多 4096 个字符）",
  ]);
  await secondGroup.getByRole("button", {name:"填写第二步名称", exact:true}).press("Enter");
  await expect(second).toBeFocused();
  await secondGroup.getByRole("button", {name:"填写第二步提示词（非空白，最多 4096 个字符）", exact:true}).press("Space");
  await expect(textbox("第二步提示词")).toBeFocused();
  await secondPromptToggle.press("Space");
  await expect(secondGroup.getByRole("button")).toHaveText(["填写第二步名称"]);
  await expect(output).toHaveCount(0);
  await textbox("负责人角色名称").fill(" 材料负责人 ");
  await textbox("第一步名称").fill("整理材料");
  await second.fill(secondName);
  await workflow.fill("   ");
  await expect(show).toBeDisabled();
  await expect(groups).toHaveCount(1);
  await expect(issues.getByRole("button")).toHaveText(["填写工作流名称"]);
  await workflow.fill(workflowName);
  await expect(show).toBeEnabled();
  await expect(issues).toHaveCount(0);
  await expect(status).toHaveText("");
  await expect(output).toHaveCount(0);

  await show.press("Enter");
  await expect(output).toHaveJSProperty("readOnly", true);
  await page.keyboard.press("Tab");
  await expect(output).toBeFocused();
  const textDraft = {
   schemaVersion: 1, id: "workflow-draft", name: workflowName, version: "1.0.0",
   inputs: [], roles: [{id:"owner", name:"材料负责人", binding:"invoker"}],
   steps: [
    {id:"prepare", name:"整理材料", role:"owner", prompt:"整理已有材料的要点。", output:"text"},
    {id:"follow-up", name:secondName, role:"owner", prompt:"概括已整理的要点。", output:"text"},
   ],
  };
  await expect(output).toHaveValue(JSON.stringify(textDraft, null, 2));
  await expect(readiness).toHaveText([exportedDraft, invokerNote, missingHandoff]);
  await expect(draft.locator("b")).toHaveCount(0);

  await binding.selectOption("team");
  await expect(binding).toHaveAccessibleDescription(teamNote);
  await expect(readiness).toHaveText([currentDraft, teamNote, missingHandoff]);
  await expect(output).toHaveCount(0);
  await show.press("Enter");
  const teamRoles = [{...textDraft.roles[0], binding:"team"}];
  assert.deepEqual(JSON.parse(await output.inputValue()), {...textDraft, roles:teamRoles});
  await expect(readiness).toHaveText([exportedDraft, teamNote, missingHandoff]);
  const handoff = draft.getByRole("checkbox", {name:"第二步核对第一步的产物", exact:true});
  await handoff.press("Space");
  await expect(handoff).toBeChecked();
  await expect(readiness).toHaveText([currentDraft, teamNote, declaredHandoff]);
  assert.ok(await review.evaluate(element => element.scrollWidth <= element.clientWidth + 1));
  await expect(output).toHaveCount(0);
  await show.press("Space");
  assert.deepEqual(JSON.parse(await output.inputValue()), {
   ...textDraft,
   roles: teamRoles,
   steps: [
    {...textDraft.steps[0], prompt:"整理已有材料，形成供核对的产物。", output:"artifact"},
    {...textDraft.steps[1], prompt:"核对前一步的产物并记录结果。",
     output:"artifact-check", artifactSource:"prepare"},
   ],
  });
  await expect(readiness).toHaveText([exportedDraft, teamNote, declaredHandoff]);
  assert.ok(await draft.evaluate(element => element.scrollWidth <= element.clientWidth + 1));
  assert.ok(await output.evaluate(element => {
   const bounds = element.getBoundingClientRect();
   return bounds.left >= 0 && bounds.right <= document.documentElement.clientWidth + 1;
  }));

  await second.fill("核对并记录");
  await expect(output).toHaveCount(0);
  await show.press("Enter");
  assert.equal(JSON.parse(await output.inputValue()).steps[1].name, "核对并记录");
  await handoff.press("Space");
  await expect(handoff).not.toBeChecked();
  await expect(readiness).toHaveText([currentDraft, teamNote, missingHandoff]);
  await expect(status).toHaveText("");
  await expect(output).toHaveCount(0);
  await binding.selectOption("invoker");
  await expect(binding).toHaveAccessibleDescription(invokerNote);
  await expect(readiness).toHaveText([currentDraft, invokerNote, missingHandoff]);
  await show.press("Enter");
  assert.deepEqual(JSON.parse(await output.inputValue()), {
   ...textDraft,
   steps: [textDraft.steps[0], {...textDraft.steps[1], name:"核对并记录"}],
  });
  await expect(readiness).toHaveText([exportedDraft, invokerNote, missingHandoff]);
  await expect(changes.getByRole("listitem")).toHaveText("第 1 步 事前审查（无 → 有）");
  await expect(changes).toHaveText(beforeComparison);
  await expect(preview.getByRole("group",{name:"旧版",exact:true}).getByRole("status")).toContainText("结构已预览");
  await expect(preview.getByRole("group",{name:"新版",exact:true}).getByRole("status")).toContainText("结构已预览");

  const separateReviewer = draft.getByRole("checkbox", {name:"为第二步使用核对角色", exact:true});
  const reviewerName = textbox("核对角色名称");
  const reviewerBinding = draft.getByRole("combobox", {name:"核对角色绑定", exact:true});
  const condition = draft.getByRole("combobox", {name:"第二步条件", exact:true});
  await expect(separateReviewer).not.toBeChecked();
  await expect(reviewerName).toHaveCount(0);
  await expect(reviewerBinding).toHaveCount(0);
  await handoff.press("Space");
  await condition.selectOption("材料待补充");
  await show.press("Enter");
  const sharedJson = await output.inputValue();
  const shared = JSON.parse(sharedJson);
  assert.equal(shared.steps[1].output, "artifact-check");
  assert.equal(shared.steps[1].artifactSource, "prepare");
  assert.deepEqual(shared.steps[1].when, {
   input:"follow-up-decision", equals:"材料待补充",
  });

  await separateReviewer.press("Space");
  await expect(separateReviewer).toBeFocused();
  await expect(output).toHaveCount(0);
  await expect(status).toHaveText("");
  await expect(show).toBeDisabled();
  await expect(reviewerName).toHaveAttribute("maxlength", "160");
  await expect(reviewerBinding).toHaveValue("");
  const nameIssue = groups.first().getByRole("button", {
   name:"填写核对角色名称（非空白，最多 160 个字符）", exact:true,
  });
  const bindingIssue = groups.first().getByRole("button", {name:"选择核对角色绑定", exact:true});
  await expect(groups).toHaveCount(1);
  await expect(groups.first().getByText("第 2 步", {exact:true})).toBeVisible();
  await reviewerName.fill("   ");
  await nameIssue.press("Enter");
  await expect(reviewerName).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(reviewerBinding).toBeFocused();
  await reviewerName.fill(" 材料核对人 ");
  await expect(show).toBeDisabled();
  await expect(nameIssue).toHaveCount(0);
  await bindingIssue.press("Space");
  await expect(reviewerBinding).toBeFocused();
  await reviewerBinding.selectOption("team");
  await expect(issues).toHaveCount(0);
  await show.press("Enter");
  await expect(status).toHaveText("草稿 JSON 已就绪。");
  await expect(output).toHaveValue(JSON.stringify({
   ...shared,
   roles: [...shared.roles, {id:"reviewer", name:"材料核对人", binding:"team"}],
   steps: [shared.steps[0], {...shared.steps[1], role:"reviewer"}],
  }, null, 2));
  await expect(readiness).toHaveText([
   "草稿 JSON · 第 1 步使用负责人角色；第 2 步使用核对角色。",
   invokerNote, "核对角色绑定 · 小队。", declaredHandoff,
  ]);
  assert.ok(await draft.evaluate(element => element.scrollWidth <= element.clientWidth + 1));

  await separateReviewer.press("Space");
  await expect(output).toHaveCount(0);
  await expect(status).toHaveText("");
  await expect(reviewerName).toHaveCount(0);
  await expect(reviewerBinding).toHaveCount(0);
  await expect(show).toBeEnabled();
  await show.press("Enter");
  await expect(output).toHaveValue(sharedJson);
  await separateReviewer.press("Space");
  await expect(reviewerName).toHaveValue("");
  await expect(reviewerBinding).toHaveValue("");
  await expect(show).toBeDisabled();
  await expect(output).toHaveCount(0);
 });
}

async function checkWorkflowDraftPrompts(browser, url) {
 await settingsFixture(browser, url, async page => {
  const summary = page.getByText("编写两步工作流草稿", { exact: true });
  const box = page.locator('section[aria-label="离线工作流草稿"]');
  const json = box.locator("textarea[readonly]");
  const show = box.getByRole("button", { name: "查看草稿 JSON", exact: true });
  const firstToggle = box.getByRole("checkbox", { name: "自定义第一步提示词", exact: true });
  const secondToggle = box.getByRole("checkbox", { name: "自定义第二步提示词", exact: true });
  const first = box.getByRole("textbox", { name: "第一步提示词", exact: true });
  const second = box.getByRole("textbox", { name: "第二步提示词", exact: true });
  const handoff = box.getByRole("checkbox", { name: "第二步核对第一步的产物", exact: true });
  const issues = box.getByRole("list", { name: "草稿待处理项", exact: true });
  const firstPrompt = '  整理 "{{示例}}"。\n保留反斜杠 \\ 和空格。  ';
  const secondPrompt = "核对示例。\n</textarea><span data-draft-probe>正文</span>";
  const expected = steps => JSON.stringify({
    schemaVersion: 1,
    id: "workflow-draft",
    name: "虚构草稿",
    version: "1.0.0",
    inputs: [],
    roles: [{ id: "owner", name: "编写者", binding: "invoker" }],
    steps,
  }, null, 2);
  const prepare = { id: "prepare", name: "整理", role: "owner" };
  const followUp = { id: "follow-up", name: "核对", role: "owner" };

  await page.getByText("预览工作流定义",{exact:true}).press("Enter");
  await summary.press("Enter");
  await expect(show).toBeDisabled();
  for (const [name, value] of [
    ["工作流名称", "虚构草稿"], ["负责人角色名称", "编写者"],
    ["第一步名称", "整理"], ["第二步名称", "核对"],
  ]) {
    await box.getByRole("textbox", { name, exact: true }).fill(value);
  }
  await expect(show).toBeEnabled();
  await expect(json).toHaveCount(0);

  await firstToggle.check();
  await expect(first).toHaveAttribute("maxlength", "4096");
  await expect(show).toBeDisabled();
  await first.fill(" \t\n");
  await expect(show).toBeDisabled();
  await expect(issues.getByRole("button")).toHaveText(["填写第一步提示词（非空白，最多 4096 个字符）"]);
  const undoFirst = box.getByRole("button", { name: "撤销清空第一步提示词", exact: true });
  await expect(undoFirst).toHaveCount(0);
  await first.fill(firstPrompt);
  await expect(json).toHaveCount(0);
  await show.press("Enter");
  await expect(json).toHaveValue(expected([
    { ...prepare, prompt: firstPrompt, output: "text" },
    { ...followUp, prompt: "概括已整理的要点。", output: "text" },
  ]));

  await secondToggle.check();
  await expect(json).toHaveCount(0);
  await expect(show).toBeDisabled();
  await expect(issues.getByRole("button")).toHaveText(["填写第二步提示词（非空白，最多 4096 个字符）"]);
  await second.fill(secondPrompt);
  const locateFirst = issues.getByRole("button", { name: "核对第一步提示词的交接方式", exact: true });
  const locateSecond = issues.getByRole("button", { name: "核对第二步提示词的交接方式", exact: true });
  const retainFirst = box.getByRole("button", { name: "确认保留第一步提示词", exact: true });
  const retainSecond = box.getByRole("button", { name: "确认保留第二步提示词", exact: true });

  await show.press("Enter");
  await expect(json).toBeVisible();
  await handoff.press("Space");
  await expect(json).toHaveCount(0);
  await expect(show).toBeDisabled();
  await expect(first).toHaveValue(firstPrompt);
  await expect(second).toHaveValue(secondPrompt);
  await expect(locateFirst).toBeVisible();
  await expect(locateSecond).toBeVisible();
  await handoff.press("Space");
  await expect(issues).toHaveCount(0);
  await expect(show).toBeEnabled();
  await handoff.press("Space");

  await locateFirst.press("Enter");
  await expect(first).toBeFocused();
  await expect(first).toHaveAccessibleDescription("交接方式已切换为产物交接。请核对此提示词。");
  await first.fill("");
  await first.fill(" \t\n");
  await expect(locateFirst).toHaveCount(0);
  await expect(show).toBeDisabled();
  await summary.press("Space");
  await expect(box).toBeHidden();
  await summary.press("Enter");
  await expect(first).toHaveValue(" \t\n");
  await first.press("Tab");
  await expect(undoFirst).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(first).toBeFocused();
  await expect(first).toHaveValue(firstPrompt);
  await expect(second).toHaveValue(secondPrompt);
  await expect(undoFirst).toHaveCount(0);
  await expect(locateFirst).toBeVisible();
  await expect(show).toBeDisabled();
  await expect(json).toHaveCount(0);
  await first.fill(" \t\n");
  await first.fill(`${firstPrompt}\n补充一行。`);
  await expect(undoFirst).toHaveCount(0);
  await expect(locateFirst).toBeVisible();
  await expect(show).toBeDisabled();
  await first.fill(firstPrompt);
  await page.keyboard.press("Tab");
  await expect(retainFirst).toBeFocused();
  await page.keyboard.press("Space");
  await expect(first).toBeFocused();
  await expect(locateFirst).toHaveCount(0);
  await expect(show).toBeDisabled();
  await locateSecond.press("Space");
  await expect(second).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(retainSecond).toBeFocused();
  await page.keyboard.press("Enter");
  await show.press("Enter");
  await expect(json).toHaveValue(expected([
    { ...prepare, prompt: firstPrompt, output: "artifact" },
    { ...followUp, prompt: secondPrompt, output: "artifact-check", artifactSource: "prepare" },
  ]));
  await expect(box.locator("[data-draft-probe]")).toHaveCount(0);

  await summary.press("Enter");
  await expect(json).toHaveCount(0);
  await summary.press("Enter");
  await expect(json).toHaveCount(0);
  await expect(second).toHaveValue(secondPrompt);
  await show.press("Enter");
  await expect(json).toBeVisible();
  await second.fill(" \n");
  await expect(show).toBeDisabled();
  await expect(json).toHaveCount(0);

  await secondToggle.uncheck();
  await show.press("Enter");
  await expect(json).toHaveValue(expected([
    { ...prepare, prompt: firstPrompt, output: "artifact" },
    { ...followUp, prompt: "核对前一步的产物并记录结果。", output: "artifact-check", artifactSource: "prepare" },
  ]));
  await secondToggle.check();
  await expect(second).toHaveValue("");
  await expect(box.getByRole("button", { name: "撤销清空第二步提示词", exact: true })).toHaveCount(0);
  await expect(show).toBeDisabled();
  await expect(json).toHaveCount(0);

  await handoff.press("Space");
  await second.fill(secondPrompt);
  await expect(issues.getByRole("button")).toHaveText(["核对第一步提示词的交接方式"]);
  await expect(show).toBeDisabled();
  await locateFirst.press("Space");
  await expect(first).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(box.getByRole("button", { name: "恢复默认提示词（第一步提示词）", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(firstToggle).toBeFocused();
  await expect(firstToggle).not.toBeChecked();
  await expect(first).toHaveCount(0);
  await expect(issues).toHaveCount(0);
  await show.press("Enter");
  await expect(json).toHaveValue(expected([
    { ...prepare, prompt: "整理已有材料的要点。", output: "text" },
    { ...followUp, prompt: secondPrompt, output: "text" },
  ]));

  const sidebar = page.locator(".sidebar");
  await sidebar.getByRole("button", { name: "接入配置", exact: true }).press("Enter");
  await expect(box).toHaveCount(0);
  await sidebar.getByRole("button", { name: "设置", exact: true }).press("Enter");
  await page.getByText("预览工作流定义",{exact:true}).press("Enter");
  await summary.press("Enter");
  await expect(firstToggle).not.toBeChecked();
  await expect(secondToggle).not.toBeChecked();
  await expect(first).toHaveCount(0);
  await expect(second).toHaveCount(0);
  await expect(json).toHaveCount(0);
 });
}


module.exports={checkWorkflowDraftPrompts,checkAcpBundlePeek,checkWorkflowRecipePreview,checkWorkflowFilePreview,checkWorkflowDraftBuilder,checkWorkflowDraftPanePreview};
