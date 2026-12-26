const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
const etch = require("@lumine-code/etch");

describe("KeyBindingResolverView", () => {
  let workspaceElement, bottomDockElement;

  beforeEach(async () => {
    workspaceElement = lumine.views.getView(lumine.workspace);
    bottomDockElement = lumine.views.getView(lumine.workspace.getBottomDock());
    await lumine.packages.activatePackage("keybinding-resolver");
    globalThis.attachToDOM(workspaceElement);
  });

  describe("empty results", () => {
    it("replaces the initial prompt with real binding rows and clears stale results", async () => {
      await lumine.commands.dispatch(workspaceElement, "keybinding-resolver:toggle");
      const view = lumine.workspace.getBottomDock().getActivePaneItem();
      const empty = () => view.element.querySelector(".panel-empty-state");
      assert.equal(empty().textContent, "Press any key");
      const binding = {
        command: "example:command",
        keystrokes: "ctrl-x",
        selector: "body",
        source: "example.json",
      };
      for (const result of [
        { usedKeyBinding: binding },
        { unusedKeyBindings: [binding] },
        { unmatchedKeyBindings: [binding] },
        { partiallyMatchedBindings: [binding] },
      ]) {
        await view.update({ keystrokes: "ctrl-x", ...result });
        assert.equal(empty(), null);
        assert.equal(view.element.querySelectorAll("tbody tr").length, 1);
        assert.ok(view.element.textContent.includes("example:command"));
        await view.update({ keystrokes: "ctrl-z" });
        assert.equal(empty().textContent, "No matching keybindings");
        assert.equal(view.element.querySelector("tbody tr"), null);
        assert.equal(view.element.querySelector(".panel-heading").textContent, "ctrl-z");
      }
    });

    it("starts with the initial prompt again after the previous resolver closes", async () => {
      await lumine.commands.dispatch(workspaceElement, "keybinding-resolver:toggle");
      const previous = lumine.workspace.getBottomDock().getActivePaneItem();
      await previous.update({ keystrokes: "ctrl-z" });
      await lumine.workspace.paneForItem(previous).destroyItem(previous, true);
      await lumine.commands.dispatch(workspaceElement, "keybinding-resolver:toggle");
      const current = lumine.workspace.getBottomDock().getActivePaneItem();
      assert.notEqual(current, previous);
      assert.equal(previous.disposables.disposed, true);
      assert.equal(
        current.element.querySelector(".panel-empty-state").textContent,
        "Press any key",
      );
    });
  });

  describe("when the keybinding-resolver:toggle event is triggered", () => {
    it("reuses and retires the indexed resolver without enumerating unrelated tabs", async (t) => {
      const workspace = lumine.workspace;
      const main = lumine.packages.getActivePackage("keybinding-resolver").mainModule;
      const item = main.toggle();
      const scan = t.mock.method(workspace, "getPaneItems");
      const paneLookup = t.mock.method(workspace, "paneForURI");
      const create = t.mock.method(main, "createView");
      main.toggle();
      assert.equal(main.toggle(), item);
      await main.destroyViews();
      assert.equal(item.isDestroyed(), true);
      assert.equal(create.mock.callCount(), 0);
      assert.equal(scan.mock.callCount(), 0);
      assert.equal(paneLookup.mock.callCount(), 0);
    });

    it("releases a newly built resolver if its dock rejects the reveal", (t) => {
      const main = lumine.packages.getActivePackage("keybinding-resolver").mainModule;
      const create = t.mock.method(main, "createView");
      t.mock.method(lumine.workspace, "toggleDockItem", () => {
        throw new Error("reveal failed");
      });
      assert.throws(
        () => main.toggle(),
        (error) => error instanceof Error && error.message === "reveal failed",
      );
      assert.equal(create.mock.calls.at(-1).result.isDestroyed(), true);
    });

    it("keeps a view reclaimed by the next activation while its old close is awaiting listeners", async () => {
      const workspace = lumine.workspace;
      const main = lumine.packages.getActivePackage("keybinding-resolver").mainModule;
      const item = main.toggle();
      const gate = Promise.withResolvers();
      const listener = workspace.onWillDestroyPaneItem((event) => {
        if (event.item === item) return gate.promise;
      });
      const closing = main.deactivate();
      try {
        main.activate();
        workspace.getBottomDock().hide();
        assert.equal(main.toggle(), item);
      } finally {
        gate.resolve();
        listener.dispose();
        await closing;
      }
      assert.equal(item.isDestroyed(), false);
      assert.equal(workspace.getPaneItemForURI(item.getURI()), item);
    });

    it("opens immediately without moving focus out of the editor", async () => {
      const editor = await lumine.workspace.open();
      const focused = document.activeElement;
      assert.equal(editor.getElement().contains(focused), true);
      const main = lumine.packages.getActivePackage("keybinding-resolver").mainModule;
      const dock = lumine.workspace.getBottomDock();

      const item = main.toggle();
      assert.equal(dock.isVisible(), true);
      assert.equal(dock.getActivePaneItem(), item);
      assert.equal(item.element.querySelector(".panel-empty-state").textContent, "Press any key");
      assert.equal(document.activeElement, focused);

      main.toggle();
      assert.equal(dock.isVisible(), false);
      assert.equal(main.toggle(), item);
      assert.deepEqual(dock.getPaneItems(), [item]);
      assert.equal(document.activeElement, focused);
    });

    it("removes a revealed item on deactivate and creates one for the next activation", async () => {
      const main = lumine.packages.getActivePackage("keybinding-resolver").mainModule;
      const item = main.toggle();
      await lumine.packages.deactivatePackage("keybinding-resolver");
      assert.equal(lumine.workspace.paneForItem(item), undefined);
      assert.equal(item.disposables.disposed, true);
      assert.equal(main.toggle(), undefined);

      const current = (await lumine.packages.activatePackage("keybinding-resolver")).mainModule;
      assert.notEqual(current.toggle(), item);
    });

    it("toggles the view", async () => {
      assert.equal(lumine.workspace.getBottomDock().isVisible(), false);
      assert.ok(!(bottomDockElement.querySelector(".keybinding-resolver") instanceof HTMLElement));

      await lumine.commands.dispatch(workspaceElement, "keybinding-resolver:toggle");
      assert.equal(lumine.workspace.getBottomDock().isVisible(), true);
      assert.ok(bottomDockElement.querySelector(".keybinding-resolver") instanceof HTMLElement);

      await lumine.commands.dispatch(workspaceElement, "keybinding-resolver:toggle");
      assert.equal(lumine.workspace.getBottomDock().isVisible(), false);
      assert.ok(bottomDockElement.querySelector(".keybinding-resolver") instanceof HTMLElement);

      await lumine.commands.dispatch(workspaceElement, "keybinding-resolver:toggle");
      assert.equal(lumine.workspace.getBottomDock().isVisible(), true);
      assert.ok(bottomDockElement.querySelector(".keybinding-resolver") instanceof HTMLElement);
    });

    it("focuses the view if it is not visible instead of destroying it", async () => {
      assert.equal(lumine.workspace.getBottomDock().isVisible(), false);
      assert.ok(!(bottomDockElement.querySelector(".keybinding-resolver") instanceof HTMLElement));

      await lumine.commands.dispatch(workspaceElement, "keybinding-resolver:toggle");
      assert.equal(lumine.workspace.getBottomDock().isVisible(), true);
      assert.ok(bottomDockElement.querySelector(".keybinding-resolver") instanceof HTMLElement);

      lumine.workspace.getBottomDock().hide();
      await lumine.commands.dispatch(workspaceElement, "keybinding-resolver:toggle");

      assert.equal(lumine.workspace.getBottomDock().isVisible(), true);
      assert.ok(bottomDockElement.querySelector(".keybinding-resolver") instanceof HTMLElement);
    });

    it("destroys the old view when the package is deactivated", async () => {
      await lumine.commands.dispatch(workspaceElement, "keybinding-resolver:toggle");
      const oldView = lumine.workspace.getBottomDock().getActivePaneItem();

      await lumine.packages.deactivatePackage("keybinding-resolver");

      assert.equal(lumine.workspace.paneForItem(oldView), undefined);
      assert.ok(!(bottomDockElement.querySelector(".keybinding-resolver") instanceof HTMLElement));

      await lumine.packages.activatePackage("keybinding-resolver");
      await lumine.commands.dispatch(workspaceElement, "keybinding-resolver:toggle");
      assert.notEqual(lumine.workspace.getBottomDock().getActivePaneItem(), oldView);
    });
  });

  describe("capturing keybinding events", () => {
    it("does not restart capture when a hidden dock changes its active tab", () => {
      const main = lumine.packages.getActivePackage("keybinding-resolver").mainModule;
      const item = main.toggle();
      const dock = lumine.workspace.getBottomDock();
      const pane = dock.getActivePane();
      pane.activateItem({
        element: document.createElement("div"),
        getTitle: () => "Other panel",
        getAllowedLocations: () => ["bottom"],
      });
      dock.hide();
      pane.activateItem(item);
      assert.equal(dock.isContentVisible(), false);
      assert.equal(item.keybindingDisposables, null);
      dock.show();
      assert.notEqual(item.keybindingDisposables, null);
    });

    it("captures events when the keybinding resolver is visible", async () => {
      await lumine.commands.dispatch(workspaceElement, "keybinding-resolver:toggle");
      const keybindingResolverView = lumine.workspace.getBottomDock().getActivePaneItem();
      assert.notEqual(keybindingResolverView.keybindingDisposables, null);

      document.dispatchEvent(
        lumine.keymaps.constructor.buildKeydownEvent("x", { target: bottomDockElement }),
      );
      await etch.getScheduler().getNextUpdatePromise();
      assert.equal(
        bottomDockElement.querySelector(".keybinding-resolver .keystroke").textContent,
        "x",
      );
    });

    it("does not capture events when the keybinding resolver is not the active pane item", async () => {
      await lumine.commands.dispatch(workspaceElement, "keybinding-resolver:toggle");
      const keybindingResolverView = lumine.workspace.getBottomDock().getActivePaneItem();
      assert.notEqual(keybindingResolverView.keybindingDisposables, null);

      lumine.workspace.getBottomDock().getActivePane().splitRight();
      assert.equal(keybindingResolverView.keybindingDisposables, null);

      lumine.workspace.getBottomDock().getActivePane().destroy();
      document.dispatchEvent(
        lumine.keymaps.constructor.buildKeydownEvent("x", { target: bottomDockElement }),
      );
      await etch.getScheduler().getNextUpdatePromise();
      assert.equal(
        bottomDockElement.querySelector(".keybinding-resolver .keystroke").textContent,
        "x",
      );
    });

    it("does not capture events when the dock the keybinding resolver is in is not visible", async () => {
      await lumine.commands.dispatch(workspaceElement, "keybinding-resolver:toggle");
      const keybindingResolverView = lumine.workspace.getBottomDock().getActivePaneItem();
      assert.notEqual(keybindingResolverView.keybindingDisposables, null);

      lumine.workspace.getBottomDock().hide();
      assert.equal(keybindingResolverView.keybindingDisposables, null);

      lumine.workspace.getBottomDock().show();
      document.dispatchEvent(
        lumine.keymaps.constructor.buildKeydownEvent("x", { target: bottomDockElement }),
      );
      await etch.getScheduler().getNextUpdatePromise();
      assert.equal(
        bottomDockElement.querySelector(".keybinding-resolver .keystroke").textContent,
        "x",
      );
    });
  });

  describe("when a keydown event occurs", () => {
    it("displays all commands for the keydown event but does not clear for the keyup when there is no keyup binding", async (t) => {
      lumine.keymaps.add("name", {
        ".workspace": {
          x: "match-1",
        },
      });
      lumine.keymaps.add("name", {
        ".workspace": {
          x: "match-2",
        },
      });
      lumine.keymaps.add("name", {
        ".never-again": {
          x: "unmatch-2",
        },
      });

      await lumine.commands.dispatch(workspaceElement, "keybinding-resolver:toggle");

      document.dispatchEvent(
        lumine.keymaps.constructor.buildKeydownEvent("x", { target: bottomDockElement }),
      );
      await etch.getScheduler().getNextUpdatePromise();
      assert.equal(
        bottomDockElement.querySelector(".keybinding-resolver .keystroke").textContent,
        "x",
      );
      assert.equal(bottomDockElement.querySelectorAll(".keybinding-resolver .used").length, 1);
      assert.equal(bottomDockElement.querySelectorAll(".keybinding-resolver .unused").length, 1);
      assert.equal(bottomDockElement.querySelectorAll(".keybinding-resolver .unmatched").length, 1);

      // It should not render the keyup event data because there is no match
      t.mock.method(etch.getScheduler(), "updateDocument");
      document.dispatchEvent(
        lumine.keymaps.constructor.buildKeyupEvent("x", { target: bottomDockElement }),
      );
      assert.equal(etch.getScheduler().updateDocument.mock.callCount(), 0);
      assert.equal(
        bottomDockElement.querySelector(".keybinding-resolver .keystroke").textContent,
        "x",
      );
      assert.equal(bottomDockElement.querySelectorAll(".keybinding-resolver .used").length, 1);
      assert.equal(bottomDockElement.querySelectorAll(".keybinding-resolver .unused").length, 1);
      assert.equal(bottomDockElement.querySelectorAll(".keybinding-resolver .unmatched").length, 1);
    });

    it("displays keyup bindings and dispatches keydown matches with keyup-only remainders", async () => {
      lumine.keymaps.add("name", {
        ".workspace": {
          x: "match-1",
        },
      });
      lumine.keymaps.add("name", {
        ".workspace": {
          "x ^x": "match-2",
        },
      });
      lumine.keymaps.add("name", {
        ".workspace": {
          "a ^a": "match-3",
        },
      });
      lumine.keymaps.add("name", {
        ".never-again": {
          x: "unmatch-2",
        },
      });

      await lumine.commands.dispatch(workspaceElement, "keybinding-resolver:toggle");

      // Not partial because it dispatches the command for `x` immediately due to only having keyup events in remainder of partial match
      document.dispatchEvent(
        lumine.keymaps.constructor.buildKeydownEvent("x", { target: bottomDockElement }),
      );
      await etch.getScheduler().getNextUpdatePromise();
      assert.equal(
        bottomDockElement.querySelector(".keybinding-resolver .keystroke").textContent,
        "x",
      );
      assert.equal(bottomDockElement.querySelectorAll(".keybinding-resolver .used").length, 1);
      assert.equal(bottomDockElement.querySelectorAll(".keybinding-resolver .unused").length, 0);
      assert.equal(bottomDockElement.querySelectorAll(".keybinding-resolver .unmatched").length, 1);

      // It should not render the keyup event data because there is no match
      document.dispatchEvent(
        lumine.keymaps.constructor.buildKeyupEvent("x", { target: bottomDockElement }),
      );
      await etch.getScheduler().getNextUpdatePromise();
      assert.equal(
        bottomDockElement.querySelector(".keybinding-resolver .keystroke").textContent,
        "x ^x",
      );
      assert.equal(bottomDockElement.querySelectorAll(".keybinding-resolver .used").length, 1);
      assert.equal(bottomDockElement.querySelectorAll(".keybinding-resolver .unused").length, 0);
      assert.equal(bottomDockElement.querySelectorAll(".keybinding-resolver .unmatched").length, 0);

      document.dispatchEvent(
        lumine.keymaps.constructor.buildKeydownEvent("a", { target: bottomDockElement }),
      );
      await etch.getScheduler().getNextUpdatePromise();
      assert.equal(
        bottomDockElement.querySelector(".keybinding-resolver .keystroke").textContent,
        "a (partial)",
      );
      assert.equal(bottomDockElement.querySelectorAll(".keybinding-resolver .used").length, 0);
      assert.equal(bottomDockElement.querySelectorAll(".keybinding-resolver .unused").length, 1);
      assert.equal(bottomDockElement.querySelectorAll(".keybinding-resolver .unmatched").length, 0);

      document.dispatchEvent(
        lumine.keymaps.constructor.buildKeyupEvent("a", { target: bottomDockElement }),
      );
      await etch.getScheduler().getNextUpdatePromise();
      assert.equal(
        bottomDockElement.querySelector(".keybinding-resolver .keystroke").textContent,
        "a ^a",
      );
      assert.equal(bottomDockElement.querySelectorAll(".keybinding-resolver .used").length, 1);
      assert.equal(bottomDockElement.querySelectorAll(".keybinding-resolver .unused").length, 0);
      assert.equal(bottomDockElement.querySelectorAll(".keybinding-resolver .unmatched").length, 0);
    });
  });
});
