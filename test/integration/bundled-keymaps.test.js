const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const temp = require("@lumine-code/fs-temp");

describe("Bundled keymap source extraction", () => {
  let directory, resourcePath, metadataPath, view;
  const keymap = { "lumine-workspace": { "ctrl-alt-f9": "core:save" } };

  beforeEach(async (t) => {
    await lumine.packages.activatePackage("keybinding-resolver");
    // Resolve the constructor from the currently active package generation.
    const View = require("../../lib/keybinding-resolver-view");
    view = new View();
    directory = fs.mkdtempSync(path.join(os.tmpdir(), "lumine-resolver-keymaps-"));
    resourcePath = path.join(directory, "app.asar");
    metadataPath = path.join(resourcePath, "package.json");
    fs.mkdirSync(resourcePath);
    // The builder bakes these records into package.json; the original keymap
    // files need not exist beside the packaged metadata.
    fs.writeFileSync(
      metadataPath,
      JSON.stringify({
        name: "lumine",
        version: "1.0.0",
        lumineMetadata: {
          packages: {},
          menu: {},
          keymaps: { "base.json": keymap, "other.json": { unrelated: {} } },
        },
      }),
    );
    t.mock.method(lumine.application, "getResourcePath", () => resourcePath);
    t.mock.method(temp, "mkdirSync", (prefix) => fs.mkdtempSync(path.join(directory, prefix)));
    t.mock.method(lumine.workspace, "open", async () => null);
  });

  afterEach(async () => {
    await view?.destroy();
    if (metadataPath) delete require.cache[require.resolve(metadataPath)];
    if (directory) fs.rmSync(directory, { recursive: true, force: true });
  });

  for (const sourceKind of ["ASAR", "core:"]) {
    it(`opens the baked keymap contents from a ${sourceKind} source`, () => {
      const source =
        sourceKind === "ASAR"
          ? path.join(resourcePath, "keymaps", "base.json")
          : `core:${path.join("keymaps", "base.json")}`;
      assert.equal(view.isInAsarArchive(path.join(resourcePath, "keymaps", "base.json")), true);
      view.openKeybindingFile(source);

      assert.equal(lumine.workspace.open.mock.callCount(), 1);
      const extractedPath = lumine.workspace.open.mock.calls.at(-1).arguments[0];
      assert.equal(path.dirname(extractedPath).startsWith(directory + path.sep), true);
      assert.equal(path.basename(extractedPath), "base.json");
      assert.deepEqual(JSON.parse(fs.readFileSync(extractedPath, "utf8")), keymap);
    });
  }

  for (const metadata of [{ name: "lumine" }, { lumineMetadata: {} }]) {
    it(`extracts an empty keymap when ${metadata.name ? "the metadata namespace" : "keymaps"} is absent`, () => {
      fs.writeFileSync(metadataPath, JSON.stringify(metadata));
      const extractedPath = view.extractBundledKeymap("base.json");
      assert.deepEqual(JSON.parse(fs.readFileSync(extractedPath, "utf8")), {});
    });
  }

  it("extracts a bundled package keymap into its own temporary directory", (t) => {
    const source = path.join("node_modules", "example", "keymaps", "main.json");
    t.mock.getter(lumine.packages, "packagesCache", () => ({
      example: { keymaps: { [source]: keymap } },
    }));
    view.openKeybindingFile("core:" + source);
    const [extracted] = lumine.workspace.open.mock.calls.at(-1).arguments;
    assert.equal(path.dirname(path.dirname(extracted)), directory);
    assert.equal(path.basename(extracted), "main.json");
    assert.deepEqual(JSON.parse(fs.readFileSync(extracted, "utf8")), keymap);
  });

  it("extracts an empty keymap for a name absent from the baked metadata", () => {
    const extractedPath = view.extractBundledKeymap("missing.json");
    assert.deepEqual(JSON.parse(fs.readFileSync(extractedPath, "utf8")), {});
  });
});
