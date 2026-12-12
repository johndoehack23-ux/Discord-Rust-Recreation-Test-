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
  let lastTapId = null;
  let lastTapTime = 0;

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
            showToast(v ? "Phoenix Mode Enabled" : "Phoenix Mode Disabled");
          }
        }),
        React.createElement(FormDivider, null),
        React.createElement(FormSwitchRow, {
          label: "Wind Message (Double-Tap Delete)",
          subLabel: "Double-tap any of your own messages to instantly delete it",
          value: storage.windMessage,
          onValueChange: (v) => {
            storage.windMessage = v;
            forceUpdate();
            showToast(v ? "Wind Message ON" : "Wind Message OFF");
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
          const ChatManager =
            findByProps("handleTapMessage") ||
            findByProps("onTapMessage") ||
            findByProps("handlePressMessage");

          // 1. Wind Message: Double-tap your own message to delete instantly
          const tapMethod = ChatManager?.handleTapMessage
            ? "handleTapMessage"
            : ChatManager?.onTapMessage
            ? "onTapMessage"
            : ChatManager?.handlePressMessage
            ? "handlePressMessage"
            : null;

          if (ChatManager && tapMethod && MessageActions?.deleteMessage) {
            patches.push(
              instead(tapMethod, ChatManager, (args, orig) => {
                if (storage.phoenixMode && storage.windMessage) {
                  const event = args[0]?.nativeEvent || args[0];
                  const msg = event?.message || args[0]?.message || args[1];
                  const currentUser = UserStore?.getCurrentUser?.();

                  if (msg?.id && msg?.channel_id && currentUser?.id === msg?.author?.id) {
                    const now = Date.now();
                    if (lastTapId === msg.id && now - lastTapTime < 350) {
                      lastTapId = null;
                      lastTapTime = 0;
                      MessageActions.deleteMessage(msg.channel_id, msg.id);
                      showToast("💨 Wind deleted");
                      return;
                    }
                    lastTapId = msg.id;
                    lastTapTime = now;
                  }
                }
                return orig(...args);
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

          showToast("Phoenix + Wind Message Ready!");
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
        
