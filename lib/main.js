const { CompositeDisposable } = require("lumine");

const KEYBINDING_RESOLVER_URI = "lumine://keybinding-resolver";
const VIEW_OWNER = Symbol.for("keybinding-resolver.activation-owner");

module.exports = {
  provideBackgroundTips() {
    return {
      packageName: "keybinding-resolver",
      tips: [
        "You can see which command a keystroke resolves to with {{ 'keybinding-resolver:toggle' | keystroke }}",
      ],
    };
  },

  activate() {
    const activation = Symbol("keybinding-resolver activation");
    this.activation = activation;
    this.subscriptions = new CompositeDisposable();

    this.subscriptions.add(
      lumine.workspace.addOpener((uri) => {
        if (uri === KEYBINDING_RESOLVER_URI) {
          return this.createView(activation);
        }
      }),
    );

    this.subscriptions.add(
      lumine.commands.add("lumine-workspace", {
        "keybinding-resolver:toggle": () => this.toggle(),
      }),
    );
  },

  async deactivate() {
    const activation = this.activation;
    this.activation = null;
    this.subscriptions?.dispose();
    this.subscriptions = null;
    await this.destroyViews(activation);
  },

  createView(activation = this.activation) {
    require("@lumine-code/etch").setScheduler(lumine.views);
    const KeyBindingResolverView = require("./keybinding-resolver-view");
    const item = new KeyBindingResolverView();
    item[VIEW_OWNER] = activation;
    return item;
  },

  async destroyView(item, activation = this.activation) {
    if (!item || item.disposables?.disposed) return;
    const canDestroy = () => item[VIEW_OWNER] == null || item[VIEW_OWNER] === activation;
    if (!canDestroy()) return;
    const pane = lumine.workspace.paneForItem(item);
    if (pane) await pane.destroyItem(item, true, { canDestroy });
    else if (canDestroy()) await item.destroy?.();
  },

  async destroyViews(activation = this.activation) {
    const closures = [];
    for (const item of lumine.workspace.getPaneItems()) {
      if (item?.getURI?.() !== KEYBINDING_RESOLVER_URI) continue;
      if (item[VIEW_OWNER] != null && item[VIEW_OWNER] !== activation) continue;
      closures.push(this.destroyView(item, activation));
    }
    await Promise.all(closures);
  },

  toggle() {
    const activation = this.activation;
    if (!activation) return;
    const pane = lumine.workspace.paneForURI(KEYBINDING_RESOLVER_URI);
    const existing = pane?.itemForURI(KEYBINDING_RESOLVER_URI);
    const item = existing ?? this.createView(activation);
    item[VIEW_OWNER] = activation;
    const shown = lumine.workspace.toggleDockItem(item);
    if (!existing && shown !== item && !lumine.workspace.paneForItem(item)) item.destroy();
    return shown;
  },

  deserializeKeyBindingResolverView(_serialized) {
    return this.createView();
  },
};
