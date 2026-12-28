import assert from "node:assert/strict";
import { test } from "node:test";
import { fixtureOwner, setup } from "./dom";
import { discoverSourceHost, extractLazySourceChunkUrls, resolveSemanticModuleIds } from "../client/host-source-bridge";

test("extractLazySourceChunkUrls extracts same-origin workspace panel chunks and skips locales/cross-origin", () => {
  const mainSource = [
    `"paths":{"4320":"/_expo/static/js/web/ar-111.js","4327":"/_expo/static/js/web/zh-CN-222.js"}`,
    `"paths":{"4328":"/_expo/static/js/web/catalog-333.js","4335":"/_expo/static/js/web/html-444.js"}`,
    `"paths":{"4340":"/_expo/static/js/web/terminal-pane-aaa.js"}`,
    `"paths":{"4341":"/_expo/static/js/web/pane-bbb.js"}`,
    `"paths":{"4343":"/_expo/static/js/web/diff-panel-content-ccc.js"}`,
    `"paths":{"4344":"/_expo/static/js/web/terminal-pane-aaa.js"}`,
    `"paths":{"4345":"https://evil.example/_expo/static/js/web/terminal-pane-ddd.js"}`,
  ].join(";");
  const base = new URL("https://app.paseo.test/_expo/static/js/web/index-main.js");
  assert.deepEqual(extractLazySourceChunkUrls(mainSource, base), [
    "https://app.paseo.test/_expo/static/js/web/terminal-pane-aaa.js",
    "https://app.paseo.test/_expo/static/js/web/pane-bbb.js",
    "https://app.paseo.test/_expo/static/js/web/diff-panel-content-ccc.js",
  ]);
});

test("resolveSemanticModuleIds matches terminal modules across Paseo 0.22.4 split chunks", () => {
  const splitTerminalChunk = [
    `__d(function(g,r,i,a,m,e,d){e.TerminalPane=function({serverId,cwd,terminalId}){return jsx("div",{testId:"terminal-surface",onRendererReadyChange:fn})}},4340,[1,2]);`,
    `__d(function(g,r,i,a,m,e,d){Object.defineProperty(e,"default",{get:()=>C});function C(){useDOMImperativeHandle();onRendererReadyChange();return "data-terminal-scrollbar-root"}},6141,[1]);`,
    `__d(function(g,r,i,a,m,e,d){e.createTerminalResizeEvent=f;e.encodeTerminalOutput=g;e.TerminalEmulatorRuntime=class{mount(){window.__paseoTerminal=this}}},6144,[1]);`,
  ].join("\n");
  assert.deepEqual(
    resolveSemanticModuleIds(splitTerminalChunk, {
      terminalComponent: ["data-terminal-scrollbar-root", "onRendererReadyChange", "useDOMImperativeHandle"],
      terminalRuntime: ["TerminalEmulatorRuntime", "createTerminalResizeEvent", "encodeTerminalOutput", "window.__paseoTerminal"],
      terminalPane: ["TerminalPane=function", "terminal-surface", "onRendererReadyChange"],
    }),
    { terminalComponent: 6141, terminalRuntime: 6144, terminalPane: 4340 },
  );
});

test("discoverSourceHost combines initial scripts and lazy chunks and tolerates missing optional chunks", async () => {
  const { dom } = setup();
  const originalFetch = globalThis.fetch;
  const originalRequire = Reflect.get(globalThis, "__r");
  try {
    const commonScript = document.createElement("script");
    commonScript.src = "/_expo/static/js/web/__common-111.js";
    const indexScript = document.createElement("script");
    indexScript.src = "/_expo/static/js/web/index-222.js";
    document.body.append(commonScript, indexScript);

    const mainBundle = [
      `__d(function(g,r,i,a,m,e,d){e.parseHostWorkspaceRouteFromPathname=f;e.decodeWorkspaceIdFromPathSegment=f},1,[]);`,
      `__d(function(g,r,i,a,m,e,d){e.normalizeWorkspaceOpaqueId=f;e.resolveWorkspaceMapKeyByIdentity=f},2,[]);`,
      `__d(function(g,r,i,a,m,e,d){e.buildWorkspaceTabPersistenceKey=f},3,[]);`,
      `__d(function(g,r,i,a,m,e,d){e.selectWorkspaceDirectory=f;e.selectWorkspaceExists=f},4,[]);`,
      `__d(function(g,r,i,a,m,e,d){e.useWorkspaceLayoutStore=s;e.collectAllTabs=f;e.findPaneById=f},5,[]);`,
      `__d(function(g,r,i,a,m,e,d){e.useSessionStore=s;e.normalizeWorkspaceDescriptor=f},6,[]);`,
      `__d(function(g,r,i,a,m,e,d){e.PaneProvider=f;e.usePaneContext=f;e.PaneFocusProvider=f},7,[]);`,
      `__d(function(g,r,i,a,m,e,d){e.buildDraftStoreKey=f;e.buildNewWorkspaceDraftKey=f},8,[]);`,
      `__d(function(g,r,i,a,m,e,d){const x=1},9,{"0":4340,"paths":{"4340":"/_expo/static/js/web/terminal-pane-333.js","4343":"/_expo/static/js/web/diff-panel-content-444.js"}});`,
    ].join("\n");
    const commonBundle = `__d(function(g,r,i,a,m,e,d){e.EditorView=f;e.Decoration=f;e.ViewPlugin=f},20,[]);`;
    const terminalBundle = [
      `__d(function(g,r,i,a,m,e,d){e.TerminalPane=function(){return "terminal-surface" && onRendererReadyChange}},4340,[]);`,
      `__d(function(g,r,i,a,m,e,d){e.default=function(){return "data-terminal-scrollbar-root" && onRendererReadyChange && useDOMImperativeHandle}},6141,[]);`,
      `__d(function(g,r,i,a,m,e,d){e.TerminalEmulatorRuntime=class{};e.createTerminalResizeEvent=f;e.encodeTerminalOutput=f;window.__paseoTerminal=1},6144,[]);`,
    ].join("\n");

    const requestedUrls: string[] = [];
    const responses: Record<string, { ok: boolean; text: string }> = {
      "https://app.paseo.test/_expo/static/js/web/__common-111.js": { ok: true, text: commonBundle },
      "https://app.paseo.test/_expo/static/js/web/index-222.js": { ok: true, text: mainBundle },
      "https://app.paseo.test/_expo/static/js/web/terminal-pane-333.js": { ok: true, text: terminalBundle },
      "https://app.paseo.test/_expo/static/js/web/diff-panel-content-444.js": { ok: false, text: "" },
    };
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      requestedUrls.push(url);
      const entry = responses[url] ?? { ok: false, text: "" };
      return new Response(entry.text, { status: entry.ok ? 200 : 404 });
    }) as typeof fetch;

    const noopStore = { getState: () => ({ sessions: {}, layoutByWorkspace: {}, sheetsByWorkspace: {} }), subscribe: () => () => {} };
    const noop = () => {};
    let terminalRequireCount = 0;
    const modules: Record<number, unknown> = {
      1: { parseHostWorkspaceRouteFromPathname: () => ({ serverId: "fixture-host", workspaceId: "workspace-one" }) },
      2: { resolveWorkspaceMapKeyByIdentity: () => "workspace-one" },
      3: { buildWorkspaceTabPersistenceKey: () => "fixture-host:workspace-one" },
      4: { selectWorkspaceDirectory: () => "/tmp" },
      5: { useWorkspaceLayoutStore: noopStore, collectAllTabs: () => [], findPaneById: () => null },
      6: { useSessionStore: noopStore },
      7: { PaneProvider: noop },
      8: { buildDraftStoreKey: () => "draft" },
      4340: { TerminalPane: noop },
      6141: { default: noop },
      6144: { TerminalEmulatorRuntime: class {} },
    };
    Reflect.set(globalThis, "__r", (id: number) => {
      if (id === 6141) terminalRequireCount++;
      return modules[id];
    });

    const controller = new AbortController();
    const host = await discoverSourceHost({ owner: fixtureOwner, signal: controller.signal });
    assert.deepEqual(requestedUrls.sort(), Object.keys(responses).sort());

    const surface = document.createElement("div");
    surface.setAttribute("data-testid", "terminal-surface");
    surface.setAttribute("data-terminal-scrollbar-root", "true");
    document.body.append(surface);

    const first = host.capture(surface);
    const second = host.capture(surface);
    assert.equal(first?.kind, "unavailable");
    assert.equal(second?.kind, "unavailable");
    // Reaches React fiber validation instead of failing on terminalComponent module lookup.
    assert.equal(first.reason, "无法验证原文组件。");
    assert.equal(second.reason, "无法验证原文组件。");
    assert.equal(terminalRequireCount, 2);
    host.dispose();
  } finally {
    globalThis.fetch = originalFetch;
    if (originalRequire === undefined) Reflect.deleteProperty(globalThis, "__r");
    else Reflect.set(globalThis, "__r", originalRequire);
    dom.window.close();
  }
});
