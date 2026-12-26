const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
describe("Keybinding Resolver copied directive syntax", () => {
  let main, view, directory, leases, clipboard;
  beforeEach(async (t) => {
    for (const method of ["openPath", "openExternal", "openApplication", "showItemInFolder"])
      t.mock.method(lumine.shell, method, async () => {});
    t.mock.method(lumine.application, "openWindow", async () => {});
    clipboard = t.mock.method(lumine.clipboard, "write", () => {});
    globalThis.attachToDOM(lumine.workspace.getElement());
    main = (await lumine.packages.activatePackage("keybinding-resolver")).mainModule;
    await main.toggle();
    view = lumine.workspace.getBottomDock().getActivePaneItem();
    leases = [];
    directory = fs.mkdtempSync(path.join(os.tmpdir(), "keybinding-copy-owned-"));
  });
  afterEach(async () => {
    for (const lease of leases) lease.dispose();
    await lumine.packages.deactivatePackage("keybinding-resolver");
    const target = path.resolve(directory);
    if (
      path.dirname(target) !== path.resolve(os.tmpdir()) ||
      !path.basename(target).startsWith("keybinding-copy-owned-")
    )
      throw Error("Unsafe keybinding fixture cleanup");
    fs.rmSync(target, { recursive: true, force: true });
  });
  async function copy(t, extension, selector, keystrokes, command) {
    const source = path.join(directory, "owned-binding.json");
    leases.push(lumine.keymaps.add(source, { [selector]: { [keystrokes]: command } }));
    const binding = lumine.keymaps
      .getKeyBindings()
      .find((entry) => entry.source === source && entry.command === command);
    assert.notEqual(binding, undefined);
    const output = path.join(directory, "copied" + extension);
    t.mock.method(lumine.keymaps, "getUserKeymapPath", () => output);
    await view.update({ usedKeyBinding: binding, keystrokes: binding.keystrokes });
    view.element.querySelector("tr.used .copy").click();
    assert.equal(clipboard.mock.callCount(), 1);
    const text = clipboard.mock.calls.at(-1).arguments[0];
    fs.writeFileSync(output, extension === ".cson" ? text : "{" + text + "}");
    return { bindings: lumine.keymaps.readKeymap(output), binding };
  }
  it("copies an actual quoted CSS selector and command into valid JSON", async (t) => {
    const { bindings, binding } = await copy(
      t,
      ".json",
      'lumine-text-editor[data-copy="O\'Reilly"]',
      "ctrl-\\",
      'audit:quoted"command\\value',
    );
    assert.deepEqual(bindings, { [binding.selector]: { [binding.keystrokes]: binding.command } });
  });
  it("escapes actual apostrophes and backslashes in the supported CSON directive", async (t) => {
    const { bindings, binding } = await copy(
      t,
      ".cson",
      'lumine-text-editor[data-copy="O\'Reilly"]',
      "ctrl-\\",
      "audit:quoted'command\\value",
    );
    assert.deepEqual(bindings, { [binding.selector]: { [binding.keystrokes]: binding.command } });
  });
  it("keeps an ordinary directive compatible with the user's JSON keymap", async (t) => {
    const { bindings, binding } = await copy(
      t,
      ".json",
      "lumine-text-editor:not([mini])",
      "ctrl-alt-k",
      "audit:ordinary-copy",
    );
    assert.deepEqual(bindings, { [binding.selector]: { [binding.keystrokes]: binding.command } });
  });
});
