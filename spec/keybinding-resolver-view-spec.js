const etch = require("@lumine-code/etch");

describe("KeyBindingResolverView", () => {
  let workspaceElement, bottomDockElement;

  beforeEach(async () => {
    workspaceElement = lumine.views.getView(lumine.workspace);
    bottomDockElement = lumine.views.getView(lumine.workspace.getBottomDock());
    await lumine.packages.activatePackage("keybinding-resolver");
    jasmine.attachToDOM(workspaceElement);
  });

  describe("empty results", () => {
    it("replaces the initial prompt with real binding rows and clears stale results", async () => {
      await lumine.commands.dispatch(workspaceElement, "keybinding-resolver:toggle");
      const view = lumine.workspace.getBottomDock().getActivePaneItem();
      const empty = () => view.element.querySelector(".panel-empty-state");
      expect(empty().textContent).toBe("Press any key");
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
        expect(empty()).toBeNull();
        expect(view.element.querySelectorAll("tbody tr").length).toBe(1);
        expect(view.element.textContent).toContain("example:command");
        await view.update({ keystrokes: "ctrl-z" });
        expect(empty().textContent).toBe("No matching keybindings");
        expect(view.element.querySelector("tbody tr")).toBeNull();
        expect(view.element.querySelector(".panel-heading").textContent).toBe("ctrl-z");
      }
    });

    it("starts with the initial prompt again after the previous resolver closes", async () => {
      await lumine.commands.dispatch(workspaceElement, "keybinding-resolver:toggle");
      const previous = lumine.workspace.getBottomDock().getActivePaneItem();
      await previous.update({ keystrokes: "ctrl-z" });
      await lumine.workspace.paneForItem(previous).destroyItem(previous, true);
      await lumine.commands.dispatch(workspaceElement, "keybinding-resolver:toggle");
      const current = lumine.workspace.getBottomDock().getActivePaneItem();
      expect(current).not.toBe(previous);
      expect(previous.disposables.disposed).toBeTrue();
      expect(current.element.querySelector(".panel-empty-state").textContent).toBe("Press any key");
    });
  });

  describe("when the keybinding-resolver:toggle event is triggered", () => {
    it("reuses and retires the indexed resolver without enumerating unrelated tabs", async () => {
      const workspace = lumine.workspace;
      const main = lumine.packages.getActivePackage("keybinding-resolver").mainModule;
      const item = main.toggle();
      const scan = spyOn(workspace, "getPaneItems").and.callThrough();
      const paneLookup = spyOn(workspace, "paneForURI").and.callThrough();
      const create = spyOn(main, "createView").and.callThrough();
      main.toggle();
      expect(main.toggle()).toBe(item);
      await main.destroyViews();
      expect(item.isDestroyed()).toBeTrue();
      expect(create).not.toHaveBeenCalled();
      expect(scan).not.toHaveBeenCalled();
      expect(paneLookup).not.toHaveBeenCalled();
    });

    it("releases a newly built resolver if its dock rejects the reveal", () => {
      const main = lumine.packages.getActivePackage("keybinding-resolver").mainModule;
      const create = spyOn(main, "createView").and.callThrough();
      spyOn(lumine.workspace, "toggleDockItem").and.throwError("reveal failed");
      expect(() => main.toggle()).toThrowError("reveal failed");
      expect(create.calls.mostRecent().returnValue.isDestroyed()).toBeTrue();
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
        expect(main.toggle()).toBe(item);
      } finally {
        gate.resolve();
        listener.dispose();
        await closing;
      }
      expect(item.isDestroyed()).toBeFalse();
      expect(workspace.getPaneItemForURI(item.getURI())).toBe(item);
    });

    it("opens immediately without moving focus out of the editor", async () => {
      const editor = await lumine.workspace.open();
      const focused = document.activeElement;
      expect(editor.getElement().contains(focused)).toBeTrue();
      const main = lumine.packages.getActivePackage("keybinding-resolver").mainModule;
      const dock = lumine.workspace.getBottomDock();

      const item = main.toggle();
      expect(dock.isVisible()).toBeTrue();
      expect(dock.getActivePaneItem()).toBe(item);
      expect(item.element.querySelector(".panel-empty-state").textContent).toBe("Press any key");
      expect(document.activeElement).toBe(focused);

      main.toggle();
      expect(dock.isVisible()).toBeFalse();
      expect(main.toggle()).toBe(item);
      expect(dock.getPaneItems()).toEqual([item]);
      expect(document.activeElement).toBe(focused);
    });

    it("removes a revealed item on deactivate and creates one for the next activation", async () => {
      const main = lumine.packages.getActivePackage("keybinding-resolver").mainModule;
      const item = main.toggle();
      await lumine.packages.deactivatePackage("keybinding-resolver");
      expect(lumine.workspace.paneForItem(item)).toBeUndefined();
      expect(item.disposables.disposed).toBeTrue();
      expect(main.toggle()).toBeUndefined();

      const current = (await lumine.packages.activatePackage("keybinding-resolver")).mainModule;
      expect(current.toggle()).not.toBe(item);
    });

    it("toggles the view", async () => {
      expect(lumine.workspace.getBottomDock().isVisible()).toBe(false);
      expect(bottomDockElement.querySelector(".keybinding-resolver")).not.toExist();

      await lumine.commands.dispatch(workspaceElement, "keybinding-resolver:toggle");
      expect(lumine.workspace.getBottomDock().isVisible()).toBe(true);
      expect(bottomDockElement.querySelector(".keybinding-resolver")).toExist();

      await lumine.commands.dispatch(workspaceElement, "keybinding-resolver:toggle");
      expect(lumine.workspace.getBottomDock().isVisible()).toBe(false);
      expect(bottomDockElement.querySelector(".keybinding-resolver")).toExist();

      await lumine.commands.dispatch(workspaceElement, "keybinding-resolver:toggle");
      expect(lumine.workspace.getBottomDock().isVisible()).toBe(true);
      expect(bottomDockElement.querySelector(".keybinding-resolver")).toExist();
    });

    it("focuses the view if it is not visible instead of destroying it", async () => {
      expect(lumine.workspace.getBottomDock().isVisible()).toBe(false);
      expect(bottomDockElement.querySelector(".keybinding-resolver")).not.toExist();

      await lumine.commands.dispatch(workspaceElement, "keybinding-resolver:toggle");
      expect(lumine.workspace.getBottomDock().isVisible()).toBe(true);
      expect(bottomDockElement.querySelector(".keybinding-resolver")).toExist();

      lumine.workspace.getBottomDock().hide();
      await lumine.commands.dispatch(workspaceElement, "keybinding-resolver:toggle");

      expect(lumine.workspace.getBottomDock().isVisible()).toBe(true);
      expect(bottomDockElement.querySelector(".keybinding-resolver")).toExist();
    });

    it("destroys the old view when the package is deactivated", async () => {
      await lumine.commands.dispatch(workspaceElement, "keybinding-resolver:toggle");
      const oldView = lumine.workspace.getBottomDock().getActivePaneItem();

      await lumine.packages.deactivatePackage("keybinding-resolver");

      expect(lumine.workspace.paneForItem(oldView)).toBeUndefined();
      expect(bottomDockElement.querySelector(".keybinding-resolver")).not.toExist();

      await lumine.packages.activatePackage("keybinding-resolver");
      await lumine.commands.dispatch(workspaceElement, "keybinding-resolver:toggle");
      expect(lumine.workspace.getBottomDock().getActivePaneItem()).not.toBe(oldView);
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
      expect(dock.isContentVisible()).toBeFalse();
      expect(item.keybindingDisposables).toBeNull();
      dock.show();
      expect(item.keybindingDisposables).not.toBeNull();
    });

    it("captures events when the keybinding resolver is visible", async () => {
      await lumine.commands.dispatch(workspaceElement, "keybinding-resolver:toggle");
      const keybindingResolverView = lumine.workspace.getBottomDock().getActivePaneItem();
      expect(keybindingResolverView.keybindingDisposables).not.toBe(null);

      document.dispatchEvent(
        lumine.keymaps.constructor.buildKeydownEvent("x", { target: bottomDockElement }),
      );
      await etch.getScheduler().getNextUpdatePromise();
      expect(bottomDockElement.querySelector(".keybinding-resolver .keystroke").textContent).toBe(
        "x",
      );
    });

    it("does not capture events when the keybinding resolver is not the active pane item", async () => {
      await lumine.commands.dispatch(workspaceElement, "keybinding-resolver:toggle");
      const keybindingResolverView = lumine.workspace.getBottomDock().getActivePaneItem();
      expect(keybindingResolverView.keybindingDisposables).not.toBe(null);

      lumine.workspace.getBottomDock().getActivePane().splitRight();
      expect(keybindingResolverView.keybindingDisposables).toBe(null);

      lumine.workspace.getBottomDock().getActivePane().destroy();
      document.dispatchEvent(
        lumine.keymaps.constructor.buildKeydownEvent("x", { target: bottomDockElement }),
      );
      await etch.getScheduler().getNextUpdatePromise();
      expect(bottomDockElement.querySelector(".keybinding-resolver .keystroke").textContent).toBe(
        "x",
      );
    });

    it("does not capture events when the dock the keybinding resolver is in is not visible", async () => {
      await lumine.commands.dispatch(workspaceElement, "keybinding-resolver:toggle");
      const keybindingResolverView = lumine.workspace.getBottomDock().getActivePaneItem();
      expect(keybindingResolverView.keybindingDisposables).not.toBe(null);

      lumine.workspace.getBottomDock().hide();
      expect(keybindingResolverView.keybindingDisposables).toBe(null);

      lumine.workspace.getBottomDock().show();
      document.dispatchEvent(
        lumine.keymaps.constructor.buildKeydownEvent("x", { target: bottomDockElement }),
      );
      await etch.getScheduler().getNextUpdatePromise();
      expect(bottomDockElement.querySelector(".keybinding-resolver .keystroke").textContent).toBe(
        "x",
      );
    });
  });

  describe("when a keydown event occurs", () => {
    it("displays all commands for the keydown event but does not clear for the keyup when there is no keyup binding", async () => {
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
      expect(bottomDockElement.querySelector(".keybinding-resolver .keystroke").textContent).toBe(
        "x",
      );
      expect(bottomDockElement.querySelectorAll(".keybinding-resolver .used")).toHaveLength(1);
      expect(bottomDockElement.querySelectorAll(".keybinding-resolver .unused")).toHaveLength(1);
      expect(bottomDockElement.querySelectorAll(".keybinding-resolver .unmatched")).toHaveLength(1);

      // It should not render the keyup event data because there is no match
      spyOn(etch.getScheduler(), "updateDocument").and.callThrough();
      document.dispatchEvent(
        lumine.keymaps.constructor.buildKeyupEvent("x", { target: bottomDockElement }),
      );
      expect(etch.getScheduler().updateDocument).not.toHaveBeenCalled();
      expect(bottomDockElement.querySelector(".keybinding-resolver .keystroke").textContent).toBe(
        "x",
      );
      expect(bottomDockElement.querySelectorAll(".keybinding-resolver .used")).toHaveLength(1);
      expect(bottomDockElement.querySelectorAll(".keybinding-resolver .unused")).toHaveLength(1);
      expect(bottomDockElement.querySelectorAll(".keybinding-resolver .unmatched")).toHaveLength(1);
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
      expect(bottomDockElement.querySelector(".keybinding-resolver .keystroke").textContent).toBe(
        "x",
      );
      expect(bottomDockElement.querySelectorAll(".keybinding-resolver .used")).toHaveLength(1);
      expect(bottomDockElement.querySelectorAll(".keybinding-resolver .unused")).toHaveLength(0);
      expect(bottomDockElement.querySelectorAll(".keybinding-resolver .unmatched")).toHaveLength(1);

      // It should not render the keyup event data because there is no match
      document.dispatchEvent(
        lumine.keymaps.constructor.buildKeyupEvent("x", { target: bottomDockElement }),
      );
      await etch.getScheduler().getNextUpdatePromise();
      expect(bottomDockElement.querySelector(".keybinding-resolver .keystroke").textContent).toBe(
        "x ^x",
      );
      expect(bottomDockElement.querySelectorAll(".keybinding-resolver .used")).toHaveLength(1);
      expect(bottomDockElement.querySelectorAll(".keybinding-resolver .unused")).toHaveLength(0);
      expect(bottomDockElement.querySelectorAll(".keybinding-resolver .unmatched")).toHaveLength(0);

      document.dispatchEvent(
        lumine.keymaps.constructor.buildKeydownEvent("a", { target: bottomDockElement }),
      );
      await etch.getScheduler().getNextUpdatePromise();
      expect(bottomDockElement.querySelector(".keybinding-resolver .keystroke").textContent).toBe(
        "a (partial)",
      );
      expect(bottomDockElement.querySelectorAll(".keybinding-resolver .used")).toHaveLength(0);
      expect(bottomDockElement.querySelectorAll(".keybinding-resolver .unused")).toHaveLength(1);
      expect(bottomDockElement.querySelectorAll(".keybinding-resolver .unmatched")).toHaveLength(0);

      document.dispatchEvent(
        lumine.keymaps.constructor.buildKeyupEvent("a", { target: bottomDockElement }),
      );
      await etch.getScheduler().getNextUpdatePromise();
      expect(bottomDockElement.querySelector(".keybinding-resolver .keystroke").textContent).toBe(
        "a ^a",
      );
      expect(bottomDockElement.querySelectorAll(".keybinding-resolver .used")).toHaveLength(1);
      expect(bottomDockElement.querySelectorAll(".keybinding-resolver .unused")).toHaveLength(0);
      expect(bottomDockElement.querySelectorAll(".keybinding-resolver .unmatched")).toHaveLength(0);
    });
  });
});
