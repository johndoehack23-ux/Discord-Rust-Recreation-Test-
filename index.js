(() => {
  const { showToast } = vendetta.ui.toasts;
  const { findByProps, findByName } = vendetta.metro;
  const { before, after, instead } = vendetta.patcher;
  const { storage } = vendetta.plugin;
  const { React } = vendetta.metro.common;
  const { Forms } = vendetta.ui.components;
  const { FormSection, FormSwitchRow, FormDivider, FormRow, FormText } = Forms;

  storage.phoenixMode ??= true;
  storage.squircleAvatars ??= true;
  storage.fastActions ??= true;
  storage.blockTelemetry ??= true;

  const patches = [];

  function PhoenixSettingsPage() {
    const [, forceUpdate] = React.useReducer((x) => x + 1, 0);

    return React.createElement(
      React.Fragment,
      null,
      React.createElement(
        FormSection,
        { title: "Discord Phoenix [Recreation]" },
        React.createElement(FormSwitchRow, {
          label: "Phoenix Core Mode",
          subLabel: "Master toggle for Phoenix visual and speed tweaks",
          value: storage.phoenixMode,
          onValueChange: (v) => {
            storage.phoenixMode = v;
            forceUpdate();
            showToast(v ? "Phoenix Mode Enabled" : "Phoenix Mode Disabled");
          }
        }),
        React.createElement(FormDivider, null),
        React.createElement(FormSwitchRow, {
          label: "Squircle Avatars & Icons",
          subLabel: "Turns square main-screen PFPs into rounded Phoenix squircles",
          value: storage.squircleAvatars,
          onValueChange: (v) => {
            storage.squircleAvatars = v;
            forceUpdate();
          }
        }),
        React.createElement(FormDivider, null),
        React.createElement(FormSwitchRow, {
          label: "Fast Send, Edit & Reactions",
          subLabel: "Skips burst reaction checks and extra send overhead",
          value: storage.fastActions,
          onValueChange: (v) => {
            storage.fastActions = v;
            forceUpdate();
          }
        }),
        React.createElement(FormDivider, null),
        React.createElement(FormSwitchRow, {
          label: "Silent Typing & No Analytics",
          subLabel: "Blocks background telemetry and typing packets",
          value: storage.blockTelemetry,
          onValueChange: (v) => {
            storage.blockTelemetry = v;
            forceUpdate();
          }
        })
      ),
      React.createElement(
        FormSection,
        { title: "Info" },
        React.createElement(FormRow, {
          label: "Author",
          trailing: () => React.createElement(FormText, null, "N...")
        })
      )
    );
  }

  return {
    settings: PhoenixSettingsPage,

    onLoad() {
      setTimeout(() => {
        try {
          const Navigation = findByProps("push", "pop", "replace");
          const SettingsOverview = findByName("SettingsOverviewScreen", false) || findByProps("getSettingListItems");
          const MessageActions = findByProps("sendMessage", "editMessage");
          const ReactionActions = findByProps("addReaction", "removeReaction");
          const TypingActions = findByProps("startTyping");
          const Analytics = findByProps("track", "AnalyticEventConfigs");
          const Avatar = findByName("Avatar", false) || findByProps("Avatar");

          // 1. Inject "Phoenix" row directly into Discord Settings (like Account Switcher)
          if (vendetta.ui.settings?.registerSection) {
            patches.push(
              vendetta.ui.settings.registerSection({
                name: "Revenge",
                items: [
                  {
                    key: "PHOENIX_RECREATION_BTN",
                    title: () => "Phoenix",
                    icon: vendetta.ui.assets.getAssetIDByName("ic_fire_24px") || vendetta.ui.assets.getAssetIDByName("ic_settings_24px"),
                    render: PhoenixSettingsPage
                  }
                ]
              })
            );
          } else if (SettingsOverview?.default) {
            // Fallback for Classic Revenge builds without registerSection
            patches.push(
              after("default", SettingsOverview, (_, res) => {
                const sections = res?.props?.sections;
                if (!Array.isArray(sections)) return res;

                const revengeSection = sections.find((s) => s?.label === "Revenge" || s?.title === "Revenge");
                if (revengeSection && Array.isArray(revengeSection.settings)) {
                  if (!revengeSection.settings.includes("PHOENIX_CUSTOM")) {
                    revengeSection.settings.push("PHOENIX_CUSTOM");
                  }
                }
                return res;
              })
            );
          }

          // 2. Squircle PFPs
          if (Avatar?.default) {
            patches.push(
              after("default", Avatar, (_, res) => {
                if (!storage.phoenixMode || !storage.squircleAvatars) return res;
                if (res?.props?.style) {
                  const flat = Array.isArray(res.props.style)
                    ? Object.assign({}, ...res.props.style)
                    : { ...res.props.style };
                  if (!flat.borderRadius || flat.borderRadius < 10) {
                    res.props.style = [res.props.style, { borderRadius: 12, overflow: "hidden" }];
                  }
                }
                return res;
              })
            );
          }

          // 3. Fast Send & Reactions
          if (MessageActions) {
            patches.push(
              before("sendMessage", MessageActions, (args) => {
                if (!storage.phoenixMode || !storage.fastActions) return;
                if (args[3]) args[3].tts = false;
              })
            );
          }

          if (ReactionActions?.addReaction) {
            patches.push(
              before("addReaction", ReactionActions, (args) => {
                if (!storage.phoenixMode || !storage.fastActions) return;
                if (typeof args[3] === "boolean") args[3] = false;
              })
            );
          }

          // 4. Block Typing & Analytics
          if (TypingActions?.startTyping) {
            patches.push(
              instead("startTyping", TypingActions, (args, orig) => {
                if (storage.phoenixMode && storage.blockTelemetry) return;
                return orig(...args);
              })
            );
          }

          if (Analytics?.track) {
            patches.push(
              instead("track", Analytics, (args, orig) => {
                if (storage.phoenixMode && storage.blockTelemetry) return;
                return orig(...args);
              })
            );
          }

          showToast("Phoenix Ready!");
        } catch (e) {
          console.error("[Phoenix Recreation]", e);
        }
      }, 1000);
    },

    onUnload() {
      for (const unpatch of patches) {
        if (typeof unpatch === "function") unpatch();
      }
      patches.length = 0;
    }
  };
})();
