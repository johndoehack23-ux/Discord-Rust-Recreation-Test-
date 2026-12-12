(() => {
  const { showToast } = vendetta.ui.toasts;
  const { findByProps, findByName } = vendetta.metro;
  const { before, after, instead } = vendetta.patcher;
  const { storage } = vendetta.plugin;
  const { React, ReactNative } = vendetta.metro.common;
  const { Forms } = vendetta.ui.components;
  const { FormSection, FormSwitchRow, FormDivider, FormRow, FormText } = Forms;

  storage.phoenixMode ??= true;
  storage.squareNavAvatar ??= true;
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
          label: "Square Bottom-Bar Profile Icon",
          subLabel: "Makes only your bottom navigation PFP square (keeps chat PFPs round)",
          value: storage.squareNavAvatar,
          onValueChange: (v) => {
            storage.squareNavAvatar = v;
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
          const MessageActions = findByProps("sendMessage", "editMessage");
          const ReactionActions = findByProps("addReaction", "removeReaction");
          const TypingActions = findByProps("startTyping");
          const Analytics = findByProps("track", "AnalyticEventConfigs");
          const TabBarAvatar =
            findByName("UserAvatarTabIcon", false) ||
            findByName("SelfAvatar", false) ||
            findByProps("UserAvatarTabIcon");

          // 1. Target ONLY the bottom navigation bar self-avatar
          if (TabBarAvatar?.default) {
            patches.push(
              after("default", TabBarAvatar, (_, res) => {
                if (!storage.phoenixMode || !storage.squareNavAvatar) return res;
                if (res?.props) {
                  res.props.style = [res.props.style, { borderRadius: 2, overflow: "hidden" }];
                }
                return res;
              })
            );
          }

          // Fallback matcher specifically for the small 22px-28px bottom bar avatar image
          if (ReactNative?.Image?.render) {
            patches.push(
              before("render", ReactNative.Image, (args) => {
                if (!storage.phoenixMode || !storage.squareNavAvatar) return;
                const props = args[0];
                const uri = props?.source?.uri || "";
                if (!uri.includes("/avatars/")) return;

                const flat = Array.isArray(props.style)
                  ? Object.assign({}, ...props.style)
                  : { ...(props.style || {}) };

                const w = flat.width;
                const h = flat.height;
                // Only match the tiny bottom-bar tab icon size (20px to 28px), NOT chat PFPs (36px-40px+)
                if (typeof w === "number" && w >= 20 && w <= 28 && w === h) {
                  props.style = [props.style, { borderRadius: 2 }];
                }
              })
            );
          }

          // 2. Fast Send & Reactions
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

          // 3. Block Typing & Analytics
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

          showToast("Phoenix Bottom-Bar Square Active");
        } catch (e) {
          console.error("[Phoenix Recreation]", e);
        }
      }, 800);
    },

    onUnload() {
      for (const unpatch of patches) {
        if (typeof unpatch === "function") unpatch();
      }
      patches.length = 0;
    }
  };
})();
  
