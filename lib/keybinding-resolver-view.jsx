/** @jsx etch.dom */
const fs = require("node:fs");
const etch = require("@lumine-code/etch");
const { CompositeDisposable } = require("lumine");
const path = require("path");

function sameBindings(previous, next) {
  return previous.length === next.length && previous.every((item, index) => item === next[index]);
}

function writeKeymap(name, bindings) {
  const directory = fs.mkdtempSync(
    path.join(require("node:os").tmpdir(), "lumine-bundled-keymap-"),
  );
  const file = path.join(directory, name);
  fs.writeFileSync(file, JSON.stringify(bindings || {}, null, 2));
  return file;
}

module.exports = class KeyBindingResolverView {
  constructor() {
    this.keystrokes = null;
    this.usedKeyBinding = null;
    this.unusedKeyBindings = [];
    this.unmatchedKeyBindings = [];
    this.partiallyMatchedBindings = [];
    this.disposables = new CompositeDisposable();
    this.keybindingDisposables = null;

    this.disposables.add(
      lumine.workspace.observeDockItemVisibility(this, (visible) => {
        if (visible) this.attach();
        else this.detach();
      }),
    );

    etch.initialize(this);
  }

  getTitle() {
    return "Key Binding Resolver";
  }

  getIconName() {
    return "keyboard";
  }

  getDefaultLocation() {
    return "bottom";
  }

  getAllowedLocations() {
    // TODO: Support left and right possibly
    return ["bottom"];
  }

  getURI() {
    return "lumine://keybinding-resolver";
  }

  getSingletonKey() {
    return this.getURI();
  }

  serialize() {
    return {
      deserializer: "keybinding-resolver/KeyBindingResolverView",
    };
  }

  isDestroyed() {
    return this.disposables.disposed;
  }

  destroy() {
    if (this.isDestroyed()) return;
    this.disposables.dispose();
    this.detach();
    this.scroller?.dispose();
    this.scroller = this.scrollport = null;
    return etch.destroy(this);
  }

  attach() {
    if (this.keybindingDisposables || this.isDestroyed()) return;

    const owner = (this.keybindingDisposables = new CompositeDisposable());
    const capture = ({ keystrokes, binding, keyboardEventTarget, eventType }) => {
      if (owner.disposed || (eventType === "keyup" && binding == null)) return;
      const all = lumine.keymaps.findKeyBindings({ keystrokes });
      // Most typed characters have no binding in any scope. Skip a second
      // registry scan and the walk up the target's ancestors in that case.
      if (!all.length) return this.update({ keystrokes, usedKeyBinding: binding });
      const matching = lumine.keymaps.findKeyBindings({ keystrokes, target: keyboardEventTarget });
      const matched = new Set(matching);
      if (binding) matched.add(binding);
      this.update({
        keystrokes,
        usedKeyBinding: binding,
        unusedKeyBindings: matching.filter((candidate) => candidate !== binding),
        unmatchedKeyBindings: all.filter((candidate) => !matched.has(candidate)),
      });
    };
    owner.add(
      lumine.keymaps.onDidMatchBinding(capture),
      lumine.keymaps.onDidFailToMatchBinding(capture),
      lumine.keymaps.onDidPartiallyMatchBindings(({ keystrokes, partiallyMatchedBindings }) => {
        if (!owner.disposed) this.update({ keystrokes, partiallyMatchedBindings });
      }),
    );
  }

  detach() {
    this.keybindingDisposables?.dispose();
    this.keybindingDisposables = null;
  }

  update(props) {
    const { keystrokes, usedKeyBinding } = props;
    const unusedKeyBindings = props.unusedKeyBindings || [];
    const unmatchedKeyBindings = props.unmatchedKeyBindings || [];
    const partiallyMatchedBindings = props.partiallyMatchedBindings || [];
    if (
      this.keystrokes === keystrokes &&
      this.usedKeyBinding === usedKeyBinding &&
      sameBindings(this.unusedKeyBindings, unusedKeyBindings) &&
      sameBindings(this.unmatchedKeyBindings, unmatchedKeyBindings) &&
      sameBindings(this.partiallyMatchedBindings, partiallyMatchedBindings)
    )
      return this.pendingUpdate ?? Promise.resolve();
    this.revealWinner ||= this.hasKeyBindings();
    this.keystrokes = keystrokes;
    this.usedKeyBinding = usedKeyBinding;
    this.unusedKeyBindings = unusedKeyBindings;
    this.unmatchedKeyBindings = unmatchedKeyBindings;
    this.partiallyMatchedBindings = partiallyMatchedBindings;
    return (this.pendingUpdate = etch.update(this));
  }

  readAfterUpdate() {
    if (this.isDestroyed()) return;
    const body = this.element.querySelector(".panel-body");
    // The result table is replaced by the empty state. Own the wheel
    // controller only while the table exists and stop it before a reveal.
    if (body !== this.scrollport) {
      this.scroller?.dispose();
      this.scrollport = body;
      this.scroller = body ? lumine.scrollbars.createPageScroller(body, { wheel: true }) : null;
    }
    if (!this.revealWinner) return;
    this.revealWinner = false;
    if (!body) return;
    this.scroller.interrupt();
    body.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }

  render() {
    return (
      <div className="keybinding-resolver tab-content-separated">
        <div className="panel-heading">{this.renderKeystrokes()}</div>
        {this.hasKeyBindings() ? (
          <div className="panel-body">{this.renderKeyBindings()}</div>
        ) : (
          <div className="panel-empty-state">
            <background-tips>
              <ul className="centered background-message">
                <li>{this.keystrokes ? "No matching keybindings" : "Press any key"}</li>
              </ul>
            </background-tips>
          </div>
        )}
      </div>
    );
  }

  hasKeyBindings() {
    return Boolean(
      this.usedKeyBinding ||
      this.unusedKeyBindings.length ||
      this.unmatchedKeyBindings.length ||
      this.partiallyMatchedBindings.length,
    );
  }

  renderKeystrokes() {
    if (this.keystrokes) {
      if (this.partiallyMatchedBindings.length > 0) {
        return <span className="keystroke highlight-info">{this.keystrokes} (partial)</span>;
      } else {
        return <span className="keystroke highlight-info">{this.keystrokes}</span>;
      }
    } else {
      return <span>Press any key</span>;
    }
  }

  renderKeyBindings() {
    if (this.partiallyMatchedBindings.length > 0) {
      return (
        <table className="table-condensed">
          <tbody>
            {this.partiallyMatchedBindings.map((binding) => (
              <tr className="unused">
                {this.renderCopyButton(binding)}
                <td className="command">{binding.command}</td>
                <td className="keystrokes">{binding.keystrokes}</td>
                <td className="selector">{binding.selector}</td>
                <td className="source" onclick={() => this.openKeybindingFile(binding.source)}>
                  {binding.source}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    } else {
      const binding = this.usedKeyBinding;
      let usedKeyBinding = "";
      if (binding) {
        usedKeyBinding = (
          <tr className="used">
            {this.renderCopyButton(binding)}
            <td className="command">{binding.command}</td>
            <td className="selector">{binding.selector}</td>
            <td className="source" onclick={() => this.openKeybindingFile(binding.source)}>
              {binding.source}
            </td>
          </tr>
        );
      }
      return (
        <table className="table-condensed">
          <tbody>
            {usedKeyBinding}
            {this.unusedKeyBindings.map((binding) => (
              <tr className="unused">
                {this.renderCopyButton(binding)}
                <td className="command">{binding.command}</td>
                <td className="selector">{binding.selector}</td>
                <td className="source" onclick={() => this.openKeybindingFile(binding.source)}>
                  {binding.source}
                </td>
              </tr>
            ))}
            {this.unmatchedKeyBindings.map((binding) => (
              <tr className="unmatched">
                {this.renderCopyButton(binding)}
                <td className="command">{binding.command}</td>
                <td className="selector">{binding.selector}</td>
                <td className="source" onclick={() => this.openKeybindingFile(binding.source)}>
                  {binding.source}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
  }

  renderCopyButton(binding) {
    return (
      <td>
        <button
          type="button"
          className="copy native-key-bindings icon icon-clippy"
          attributes={{ "aria-label": `Copy keybinding for ${binding.command}` }}
          title="Copy keybinding"
          onclick={() => this.copyKeybinding(binding)}
        />
      </td>
    );
  }

  isInAsarArchive(pathToCheck) {
    const resourcePath = lumine.application.getResourcePath();
    return (
      pathToCheck.startsWith(`${resourcePath}${path.sep}`) && path.extname(resourcePath) === ".asar"
    );
  }

  extractBundledKeymap(bundledKeymapPath) {
    const metadata = require(path.join(lumine.application.getResourcePath(), "package.json"));
    const bundledKeymaps = metadata?.lumineMetadata?.keymaps || {};
    const keymapName = path.basename(bundledKeymapPath);
    return writeKeymap(keymapName, bundledKeymaps[keymapName]);
  }

  extractBundledPackageKeymap(keymapRelativePath) {
    const packageName = keymapRelativePath.split(path.sep)[1];
    const keymapName = path.basename(keymapRelativePath);
    const metadata = lumine.packages.packagesCache[packageName] || {};
    const keymaps = metadata.keymaps || {};
    return writeKeymap(keymapName, keymaps[keymapRelativePath]);
  }

  openKeybindingFile(keymapPath) {
    if (this.isInAsarArchive(keymapPath)) {
      keymapPath = this.extractBundledKeymap(keymapPath);
    } else if (keymapPath.startsWith("core:node_modules")) {
      keymapPath = this.extractBundledPackageKeymap(keymapPath.replace("core:", ""));
    } else if (keymapPath.startsWith("core:")) {
      keymapPath = this.extractBundledKeymap(keymapPath.replace("core:", ""));
    }

    lumine.workspace.open(keymapPath);
  }

  copyKeybinding(binding) {
    let content;
    const keymapExtension = path.extname(lumine.keymaps.getUserKeymapPath());
    if (keymapExtension === ".cson") {
      const quote = (value) =>
        `'${value.replace(/[\\'\r\n\t]/g, (character) => ({ "\\": "\\\\", "'": "\\'", "\r": "\\r", "\n": "\\n", "\t": "\\t" })[character])}'`;
      content = `\
${quote(binding.selector)}:
  ${quote(binding.keystrokes)}: ${quote(binding.command)}
`;
    } else {
      content = `\
${JSON.stringify(binding.selector)}: {
  ${JSON.stringify(binding.keystrokes)}: ${JSON.stringify(binding.command)}
}
`;
    }

    lumine.notifications.addInfo("Keybinding Copied");
    return lumine.clipboard.write(content);
  }
};
