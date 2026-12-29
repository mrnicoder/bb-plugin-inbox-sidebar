// bb-plugin-inbox-sidebar — frontend entry: replaces bb's sidebar thread list.
// Compiled by `bb plugin build`; React and the SDK are provided by the host.
import { definePluginApp } from "@get-bb/plugin-sdk/app";
import { CommandHost, registerCommands } from "./components/command-host.tsx";
import { HeaderTitle } from "./components/header-title.tsx";
import { MenuTips } from "./components/menu-tips.tsx";
import { ProviderUsageIcons } from "./components/provider-usage-icons.tsx";
import { SettingsPage } from "./components/settings-page.tsx";
import { SidebarList } from "./components/sidebar-list.tsx";
import { StyleOverlay } from "./components/style-overlay.tsx";
import { UndoBar } from "./components/undo-bar.tsx";
import { DICTS, browserLanguage, resolveLanguage } from "./lib/i18n.ts";
import { registerThreadActions } from "./lib/thread-actions.ts";
import { toggleArchiveView } from "./lib/view-store.ts";

export default definePluginApp((app) => {
  // Registration texts are static strings (no React here), so they follow the `auto` rule, not the `language` setting.
  const t = DICTS[resolveLanguage("auto", browserLanguage())];
  app.slots.experimental_threadList({
    id: "sidebar",
    title: t.slotTitle,
    description: t.slotDescription,
    component: SidebarList,
  });
  app.experimental_sidebarFooter.register({ kind: "action", id: "archive", label: t.footerArchive, icon: "Archive", onActivate: toggleArchiveView });
  app.slots.experimental_threadHeaderTitle({ id: "project-title", component: HeaderTitle });
  app.slots.experimental_appOverlay({ id: "project-style", component: StyleOverlay });
  // One undo bar for the row buttons, the thread menu, the commands and the phone.
  app.slots.experimental_appOverlay({ id: "undo-bar", component: UndoBar });
  // Tooltips for our items in the host thread menu.
  app.slots.experimental_appOverlay({ id: "menu-tips", component: MenuTips });
  // Replaces bb's monochrome provider logos (e.g. Provider Usage panel) when the setting is on.
  app.slots.experimental_appOverlay({ id: "provider-usage-icons", component: ProviderUsageIcons });
  app.slots.experimental_appOverlay({ id: "command-host", component: CommandHost });
  // The rail icon opens the settings page; `list-checks` is the plugin's own icon from the manifest branding.
  app.slots.navPanel({ id: "settings", title: t.settingsTitle, icon: "list-checks", path: "settings", component: SettingsPage });
  registerThreadActions(app);
  registerCommands(app);
});
