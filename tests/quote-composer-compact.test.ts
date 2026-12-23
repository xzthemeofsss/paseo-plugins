import assert from "node:assert/strict";
import { test } from "node:test";
import { readQuotes, type DraftHost, type DraftInput } from "../client/host-draft-bridge";
import { installQuoteComposer } from "../client/quote-composer";
import { fixtureOwner, setup, settle } from "./dom";

function memoryHost(): DraftHost {
  const drafts = new Map<string, DraftInput>();
  const listeners = new Set<() => void>();
  return {
    key: (hostId, agentId) => `${hostId}\0${agentId}`,
    hasAgent: (hostId, agentId) => hostId === fixtureOwner.hostId && agentId === "agent-one",
    hydrate: async () => {},
    read: (key) => drafts.get(key),
    save: (key, input) => {
      drafts.set(key, structuredClone(input));
      for (const listener of listeners) listener();
    },
    flush: async () => {},
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    validateAttachment: () => {},
  };
}

test("hides Paseo 0.22.x CompactAttachments tray for 2+ quotes in both expanded and collapsed states", async () => {
  const host = memoryHost();
  const { binding, input, anchor, wrapper, dom } = setup();
  const key = host.key(binding.hostId, binding.agentId);
  const plugin = installQuoteComposer({ owner: fixtureOwner, discover: async () => host });
  try {
    await plugin.add({ composer: input, anchor, agentId: "agent-one", formattedText: "> first", preview: "first" });
    await plugin.add({ composer: input, anchor, agentId: "agent-one", formattedText: "> second", preview: "second" });
    await plugin.add({ composer: input, anchor, agentId: "agent-one", formattedText: "> third", preview: "third" });
    const entries = readQuotes(host.read(key));
    assert.equal(entries.length, 3);

    // Expanded CompactAttachments DOM (Paseo 0.22.2): all pills inside one attachment-line > chips container
    const tray = dom.window.document.createElement("div");
    tray.setAttribute("data-testid", "composer-attachment-tray");
    const line = dom.window.document.createElement("div");
    line.setAttribute("data-testid", "attachment-line");
    const chips = dom.window.document.createElement("div");
    for (const entry of entries) {
      const pill = dom.window.document.createElement("div");
      pill.setAttribute("data-testid", "composer-plugin-resource-attachment-pill");
      pill.textContent = `${entry.item.title} ${entry.item.identifier}`;
      chips.append(pill);
    }
    line.append(chips);
    tray.append(line);
    wrapper.prepend(tray);
    await settle();

    assert.equal(tray.hasAttribute("data-paseo-quote-hidden"), true, "expanded multi-quote attachment-line tray should be hidden");

    // Collapsed CompactAttachments DOM: hidden measurement row omits chip testIDs and adds attachment-summary
    chips.setAttribute("aria-hidden", "true");
    for (const child of Array.from(chips.children)) child.removeAttribute("data-testid");
    const summary = dom.window.document.createElement("div");
    summary.setAttribute("data-testid", "attachment-summary");
    summary.textContent = "3 attachments";
    line.append(summary);
    await settle();

    assert.equal(tray.hasAttribute("data-paseo-quote-hidden"), true, "collapsed multi-quote attachment-line tray should stay hidden");

    // Injected stylesheet includes the Paseo 0.22.2 naturalHidden max-content workaround
    const injectedCss = Array.from(dom.window.document.head.querySelectorAll("style"))
      .map((style) => style.textContent ?? "")
      .join("\n");
    assert.match(injectedCss, /\[data-testid="attachment-line"\]>\[aria-hidden="true"\].*width:max-content!important/);
  } finally {
    plugin.dispose();
    dom.window.close();
  }
});

test("preserves Paseo 0.22.x CompactAttachments tray when mixed with non-quote or pending attachments", async () => {
  const host = memoryHost();
  const { binding, input, anchor, wrapper, dom } = setup();
  const key = host.key(binding.hostId, binding.agentId);
  const plugin = installQuoteComposer({ owner: fixtureOwner, discover: async () => host });
  try {
    await plugin.add({ composer: input, anchor, agentId: "agent-one", formattedText: "> first", preview: "first" });
    await plugin.add({ composer: input, anchor, agentId: "agent-one", formattedText: "> second", preview: "second" });
    const entries = readQuotes(host.read(key));

    const tray = dom.window.document.createElement("div");
    tray.setAttribute("data-testid", "composer-attachment-tray");
    const line = dom.window.document.createElement("div");
    line.setAttribute("data-testid", "attachment-line");
    const chips = dom.window.document.createElement("div");
    for (const entry of entries) {
      const pill = dom.window.document.createElement("div");
      pill.setAttribute("data-testid", "composer-plugin-resource-attachment-pill");
      pill.textContent = `${entry.item.title} ${entry.item.identifier}`;
      chips.append(pill);
    }
    const pendingFile = dom.window.document.createElement("div");
    pendingFile.setAttribute("data-testid", "composer-pending-file-attachment");
    pendingFile.textContent = "diagram.png";
    chips.append(pendingFile);
    line.append(chips);
    tray.append(line);
    wrapper.prepend(tray);
    await settle();

    assert.equal(tray.hasAttribute("data-paseo-quote-hidden"), false, "tray with pending file must remain visible");

    pendingFile.remove();
    const current = host.read(key)!;
    host.save(key, {
      text: current.text,
      attachments: [...current.attachments, { kind: "workspace_file", path: "notes.md", selection: { kind: "whole_file" } }],
    });
    await settle();

    assert.equal(tray.hasAttribute("data-paseo-quote-hidden"), false, "tray with non-quote draft attachment must remain visible");
  } finally {
    plugin.dispose();
    dom.window.close();
  }
});
