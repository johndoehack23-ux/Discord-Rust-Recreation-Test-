(() => {
  const { showToast } = vendetta.ui.toasts;
  const { findByProps, findByStoreName } = vendetta.metro;
  const { before, instead } = vendetta.patcher;
  const { storage } = vendetta.plugin;
  const { React } = vendetta.metro.common;
  const { Forms } = vendetta.ui.components;
  const { FormSection, FormSwitchRow, FormDivider, FormRow, FormText } = Forms;

  storage.phoenixMode ??= true;
  storage.fastActions ??= true;
  storage.blockTelemetry ??= true;
  storage.windMessage ??= true;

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
          subLabel: "Master toggle for all Phoenix features",
          value: storage.phoenixMode,
          onValueChange: (v) => {
            storage.phoenixMode = v;
            forceUpdate();
          }
        }),
        React.createElement(FormDivider, null),
        React.createElement(FormSwitchRow, {
          label: "Wind Message (Double-Tap Delete)",
          subLabel: "Replaces double-tap react on your own messages with instant delete",
          value: storage.windMessage,
          onValueChange: (v) => {
            storage.windMessage = v;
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
          const MessageActions = findByProps("sendMessage", "deleteMessage");
          const ReactionActions = findByProps("addReaction", "removeReaction");
          const TypingActions = findByProps("startTyping");
          const Analytics = findByProps("track", "AnalyticEventConfigs");
          const UserStore = findByStoreName("UserStore");
          const MessageStore = findByStoreName("MessageStore");

          // 1. Intercept Discord's native Double-Tap-to-React handler
          const DoubleTapModule =
            findByProps("onDoubleTapMessage") ||
            findByProps("handleDoubleTapMessage");

          const dtMethod = DoubleTapModule?.onDoubleTapMessage
            ? "onDoubleTapMessage"
            : DoubleTapModule?.handleDoubleTapMessage
            ? "handleDoubleTapMessage"
            : null;

          if (DoubleTapModule && dtMethod) {
            patches.push(
              instead(dtMethod, DoubleTapModule, (args, orig) => {
                if (storage.phoenixMode && storage.windMessage) {
                  const ev = args[0]?.nativeEvent || args[0];
                  const channelId = ev?.channelId || ev?.message?.channel_id;
                  const messageId = ev?.messageId || ev?.message?.id;

                  if (channelId && messageId) {
                    const msg = MessageStore?.getMessage?.(channelId, messageId);
                    const me = UserStore?.getCurrentUser?.();
                    if (msg && me && msg.author?.id === me.id) {
                      MessageActions?.deleteMessage?.(channelId, messageId);
                      return; // Block the double-tap reaction!
                    }
                  }
                }
                return orig(...args);
              })
            );
          }

          // 2. Backup Interceptor: Catch double-tap reactions directly inside addReaction
          if (ReactionActions?.addReaction) {
            patches.push(
              instead("addReaction", ReactionActions, (args, orig) => {
                // args: [channelId, messageId, emoji, burst, options/location]
                const channelId = args[0];
                const messageId = args[1];
                const extra = args[4] || args[3];
                const isDoubleTap =
                  extra === "Message Double Tap" ||
                  extra?.location === "Message Double Tap" ||
                  (typeof extra === "string" && extra.toLowerCase().includes("double"));

                if (storage.phoenixMode && storage.windMessage && isDoubleTap) {
                  const msg = MessageStore?.getMessage?.(channelId, messageId);
                  const me = UserStore?.getCurrentUser?.();
                  if (msg && me && msg.author?.id === me.id) {
                    MessageActions?.deleteMessage?.(channelId, messageId);
                    return; // Cancel reaction and delete message instead
                  }
                }

                // Fast reaction tweak
                if (storage.phoenixMode && storage.fastActions && typeof args[3] === "boolean") {
                  args[3] = false;
                }
                return orig(...args);
              })
            );
          }

          // 3. Fast Send
          if (MessageActions) {
            patches.push(
              before("sendMessage", MessageActions, (args) => {
                if (!storage.phoenixMode || !storage.fastActions) return;
                if (args[3]) args[3].tts = false;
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

          showToast("Phoenix Rust [Recreation TEST]");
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
